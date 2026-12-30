// Bán tại quầy giả: chưa mở ca thì từ chối, không bán âm, cùng khóa chỉ ghi một hóa đơn.
import { expect, it } from "vitest";
import { shiftCash } from "../src/screens/quay/shiftMoney.ts";
import { quayVariant } from "./fakeDon.ts";
import { khachCuaQuay, khachGia } from "./fakeKhach.ts";
import { CLOSED, QUAY_CUSTOMER, RETURNS, SALES, quayGia } from "./fakeQuay.ts";
import { tongQuanGia } from "./fakeTongQuan.ts";
import { uuid } from "./reply.ts";

const url = (p: string) => new URL(`http://gia/api/v1${p}`);
const VID = "0195f3b2-0022-7000-8000-000000000000";
const sale = (qty: number, note = "", vid = VID) => {
  const price = quayVariant(vid)?.price ?? 0;
  return {
    lines: [{ variantId: vid, qty, unitPrice: price, lineDiscount: 0 }],
    orderDiscount: 0,
    couponDiscount: 0,
    grandTotal: qty * price,
    payment: { cash: qty * price, bankTransfer: 0, tendered: qty * price },
    note,
  };
};
const post = (body: Record<string, unknown>, key: string) => quayGia("POST", url("/pos/sales"), body, key, "chu");
const call = (method: string, path: string, body: Record<string, unknown> = {}, key?: string) => {
  const r = quayGia(method, url(path), body, key, "chu");
  if (r === undefined || "drop" in r) throw new Error("máy chủ giả không trả lời");
  return r;
};
const bodyOf = (r: { body: unknown }) => r.body;

it("dữ liệu mẫu: ba ca đã kết, hóa đơn đã trả một phần và trả hết; tiền từng ca cộng khớp sổ", () => {
  expect(CLOSED).toHaveLength(3);
  expect(SALES.map((s) => s.returnState).sort()).toEqual(["full", "none", "none", "none", "none", "none", "partial"]);
  expect(RETURNS).toHaveLength(2);
  for (const s of SALES) {
    expect(s.lines.reduce((t, l) => t + l.netTotal, 0)).toBe(s.grandTotal);
    expect(s.payment.cash + s.payment.bankTransfer + s.payment.returnCredit).toBe(s.grandTotal);
  }
  const off = CLOSED.map((c) => c.countedCash - shiftCash({ openingCash: c.openingCash, ...c.totals }).expected);
  expect(off).toEqual([10_000, -20_000, 0]);
  expect(CLOSED[1]?.totals).toMatchObject({ saleCount: 2, expenses: 35_000 });
  expect(CLOSED[1]?.totals.cashRefunds).toBe(RETURNS[1]?.refundAmount);
});

it("danh sách hóa đơn: lọc theo ID, SĐT, sản phẩm; còn trang sau thì có nextCursor", () => {
  const list = (q: string) =>
    bodyOf(call("GET", `/pos/sales?${q}`)) as { items: { code: string }[]; nextCursor?: string };
  expect(list("limit=50").items).toHaveLength(SALES.length);
  expect(list("limit=50").nextCursor).toBeUndefined();
  expect(list("limit=2").nextCursor).toBe("2");
  expect(list("limit=2&cursor=2").items.map((s) => s.code)).toEqual(SALES.slice(2, 4).map((s) => s.code));
  expect(list("limit=50&phone=0900000102").items).toHaveLength(2);
  expect(list("limit=50&phone=0900000999").items).toHaveLength(0);
  expect(list(`limit=50&code=${SALES[0]?.code ?? ""}`).items).toHaveLength(1);
  expect(list("limit=50&customer=le van thu").items).toHaveLength(1);
});

it("món mẫu có trong bộ giả", () => {
  expect(uuid(0x22, 0)).toBe(VID);
  expect(quayVariant(VID)?.available).toBeGreaterThan(1);
});

it("tài khoản thiếu quyền thì bị từ chối, đủ quyền theo bảng tích thì được", () => {
  expect(quayGia("GET", url("/pos/shifts"), {}, undefined, "giamdoc")).toMatchObject({ status: 200 });
  expect(quayGia("GET", url("/pos/shifts/current"), {}, undefined, "thukho")).toMatchObject({ status: 403 });
});

it("chưa mở ca thì không bán; mở ca rồi bán: trừ tồn, cùng khóa chỉ một hóa đơn; quá tồn thì từ chối", () => {
  expect(post(sale(1), "k0")).toMatchObject({ status: 409, body: { error: "shift_not_open" } });
  expect(quayGia("POST", url("/pos/shifts"), { openingCash: 500_000 }, "s1", "chu")).toMatchObject({ status: 201 });
  expect(quayGia("POST", url("/pos/shifts"), { openingCash: 0 }, "s2", "chu")).toMatchObject({ status: 409 });
  const before = quayVariant(VID)?.available ?? 0;
  const had = SALES.length;
  const first = post(sale(1), "k1");
  expect(first).toMatchObject({ status: 201 });
  expect(post(sale(1), "k1")).toBe(first);
  expect(SALES).toHaveLength(had + 1);
  expect(quayVariant(VID)?.available).toBe(before - 1);
  expect(post(sale(before), "k2")).toMatchObject({
    status: 409,
    body: { error: "out_of_stock", variantId: VID, available: before - 1 },
  });
  expect(post({ ...sale(1), grandTotal: 1 }, "k2b")).toMatchObject({ status: 409, body: { error: "quote_changed" } });
  expect(post({ ...sale(1), payment: { cash: 1, bankTransfer: 0, tendered: 1 } }, "k3")).toMatchObject({
    status: 422,
    body: { error: "payment_short" },
  });
});

it("ghi chú thử lỗi: mất mạng thì không trả lời; mạng chập chờn thì ghi xong mới rớt, gửi lại cùng khóa nhận hóa đơn cũ", () => {
  expect(post(sale(1, "mất mạng"), "k4")).toEqual({ drop: true });
  const n = SALES.length;
  expect(post(sale(1, "Mạng chập chờn"), "k5")).toEqual({ drop: true });
  expect(SALES).toHaveLength(n + 1);
  expect(post(sale(1, "Mạng chập chờn"), "k5")).toMatchObject({ status: 201 });
  expect(SALES).toHaveLength(n + 1);
  expect(post(sale(1, "đổi giá"), "k6")).toMatchObject({ status: 409, body: { error: "campaign_changed" } });
  expect(post(sale(1, "đổi giá"), "k7")).toMatchObject({ status: 201 });
});

it("trả hàng tại quầy: quá số đã mua thì từ chối; trả được thì nhập lại kho, tiền trả vào ca; đổi hàng trừ tiền một lần", () => {
  const V2 = uuid(0x22, 1);
  const price = quayVariant(V2)?.price ?? 0;
  expect(post(sale(2, "", V2), "r0")).toMatchObject({ status: 201 });
  const bill = SALES[0];
  const line = bill?.lines[0];
  if (bill === undefined || line === undefined) throw new Error("thiếu hóa đơn");
  const ret = (qty: number, fee: number, refundAmount: number, key: string) =>
    call(
      "POST",
      "/pos/returns",
      { saleId: bill.id, lines: [{ saleLineId: line.id, qty }], fee, refundAmount, method: "cash" },
      key,
    );
  expect(ret(3, 0, 3 * price, "r1")).toMatchObject({ status: 422, body: { error: "return_qty_exceeds" } });
  expect(ret(1, 20_000, price, "r2")).toMatchObject({ status: 422, body: { error: "refund_mismatch" } });
  const stock = quayVariant(V2)?.available ?? 0;
  const first = ret(1, 20_000, price - 20_000, "r3");
  expect(first).toMatchObject({ status: 201, body: { refundAmount: price - 20_000, saleCode: bill.code } });
  expect(ret(1, 20_000, price - 20_000, "r3")).toBe(first);
  expect(quayVariant(V2)?.available).toBe(stock + 1);
  expect(bill).toMatchObject({ returnState: "partial", lines: [{ returnedQty: 1, refunded: price }] });
  const returnId = RETURNS[0]?.id ?? "";
  // Đổi sang một món cùng giá: tiền trả hàng trừ hết, khách trả thêm 20.000 (phần phí).
  const swap = {
    ...sale(1, "", V2),
    payment: { cash: 20_000, bankTransfer: 0, tendered: 20_000 },
    returnCredit: { returnId, amount: price - 20_000 },
  };
  expect(post(swap, "r4")).toMatchObject({ status: 201 });
  expect(SALES[0]?.creditFrom?.id).toBe(returnId);
  expect(post(swap, "r5")).toMatchObject({ status: 409, body: { error: "return_credit_used" } });
  expect(ret(1, 0, price, "r6")).toMatchObject({ status: 201 });
  expect(bill.returnState).toBe("full");
  expect(ret(1, 0, price, "r7")).toMatchObject({ status: 409, body: { error: "sale_fully_returned" } });
});

it("ca làm việc: chi phí trừ tiền mặt; kết ca lệch bắt ghi chú; số đổi lúc đang đếm thì báo; kết xong về chưa mở ca", () => {
  const current = bodyOf(call("GET", "/pos/shifts/current")) as { shift: { id: string; openingCash: number } };
  const id = current.shift.id;
  expect(call("POST", `/pos/shifts/${id}/expenses`, { amount: 0, reason: "x" }, "e0")).toMatchObject({ status: 400 });
  expect(call("POST", `/pos/shifts/${id}/expenses`, { amount: 35_000, reason: "Mua túi" }, "e1")).toMatchObject({
    status: 201,
  });
  const sum = bodyOf(call("GET", `/pos/shifts/${id}`)) as {
    totals: Parameters<typeof shiftCash>[0];
    expenses: unknown[];
  };
  expect(sum.expenses).toHaveLength(1);
  const expected = shiftCash({ ...sum.totals, openingCash: current.shift.openingCash }).expected;
  expect(expected).toBe(500_000 + sum.totals.cashSales - sum.totals.cashRefunds - 35_000);
  const shut = (countedCash: number, expectedCash: number, note?: string) =>
    call(
      "POST",
      `/pos/shifts/${id}/close`,
      { countedCash, expectedCash, ...(note === undefined ? {} : { note }) },
      `c${String(countedCash)}${note ?? ""}`,
    );
  expect(shut(expected, expected - 1)).toMatchObject({ status: 409, body: { error: "shift_changed" } });
  expect(shut(expected - 5_000, expected)).toMatchObject({ status: 422, body: { error: "note_required" } });
  expect(shut(expected - 5_000, expected, "Thiếu 5k")).toMatchObject({
    status: 201,
    body: { countedCash: expected - 5_000 },
  });
  expect(call("GET", "/pos/shifts/current")).toMatchObject({ body: { shift: null } });
  expect(CLOSED).toHaveLength(4);
  const report = bodyOf(call("GET", "/pos/shifts?limit=2")) as {
    items: unknown[];
    nextCursor?: string;
    summary: { shiftCount: number; variance: number };
  };
  expect(report.items).toHaveLength(2);
  expect(report.nextCursor).toBe("2");
  expect(report.summary).toMatchObject({ shiftCount: 4, variance: -15_000 });
});

// ---- Việc A8: số bán tại quầy ở module khác.
const vnDay = (iso: string) => new Date(Date.parse(iso) + 7 * 3_600_000).toISOString().slice(0, 10);

it("Khách hàng: hóa đơn quầy của khách có hồ sơ vào lịch sử mua và tổng mua; trả hàng thì trừ lại", () => {
  const who = khachCuaQuay(QUAY_CUSTOMER);
  const bill = SALES.find((s) => s.customerId === who?.customerId && s.lines.length === 15);
  if (who === undefined || bill === undefined) throw new Error("thiếu hóa đơn mẫu 15 món");
  const get = (tail: string) =>
    khachGia("GET", url(`/customers/${who.customerId}${tail}`), {}) as { body: Record<string, unknown> };
  const lines = () => get("/purchases?limit=100").body.items as { code: string; type: string; total: number }[];
  const spent = () => (get("").body.stats as { totalSpent: number; deliveredCount: number }).totalSpent;
  const mine = lines().filter((l) => l.code === bill.code);
  expect(mine).toHaveLength(15);
  expect(mine.reduce((n, l) => n + l.total, 0)).toBe(bill.grandTotal);

  // Trả một món của hóa đơn đó ở ca đang mở: thêm một dòng trả, tổng mua giảm đúng tiền trả.
  const before = spent();
  call("POST", "/pos/shifts", { openingCash: 0 }, "a8-ca");
  const first = bill.lines[0];
  const refund = Math.floor((first?.netTotal ?? 0) / (first?.qty ?? 1));
  const r = call(
    "POST",
    "/pos/returns",
    { saleId: bill.id, lines: [{ saleLineId: first?.id, qty: 1 }], fee: 0, refundAmount: refund, method: "cash" },
    "a8-tra",
  );
  expect(r.status).toBe(201);
  expect(lines().filter((l) => l.type === "return" && l.total === -refund)).toHaveLength(1);
  expect(spent()).toBe(before - refund);
});

it("Tổng quan: khối Kênh bán có dòng Cửa hàng, doanh thu bằng tổng các hóa đơn quầy trong kỳ", () => {
  const today = vnDay(new Date().toISOString());
  const from = vnDay(new Date(Date.now() - 6 * 86_400_000).toISOString());
  const r = tongQuanGia(
    url(`/reports/sales/overview?from=${from}&to=${today}`),
    "http://gia/bao-cao/tong-quan",
    () => ({ status: 200, body: {} }),
  );
  const body = r?.body as { channels: { channel: string; now: { revenue: number; orders: number } }[] };
  const store = body.channels.find((c) => c.channel === "store");
  const inPeriod = SALES.filter((s) => vnDay(s.createdAt) >= from && vnDay(s.createdAt) <= today);
  expect(inPeriod.length).toBeGreaterThan(0);
  expect(store?.now.orders).toBe(inPeriod.length);
  expect(store?.now.revenue).toBe(inPeriod.reduce((n, s) => n + s.grandTotal, 0));
});
