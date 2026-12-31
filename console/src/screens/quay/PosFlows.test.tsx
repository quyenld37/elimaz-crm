// @vitest-environment jsdom
// Luật chạm tiền, tồn, quyền của trả hàng tại quầy, đổi hàng và kết ca (docs/plan/kenh-ban.md, việc A5, A6).
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { PosBill, PosReturn } from "../../api";
import { emptyWrites, meReply, renderScreens, reply, stubApi, type WriteQueue } from "../../app/screenTestkit";
import { BILLS_STORAGE_KEY, newBill } from "./bills";
import { cleanScreenAfterEach, grant } from "./quayTestkit";
import { screens } from "./route";

// jsdom không có scrollTo; danh sách cuộn về đầu khi đổi trang.
beforeEach(() => {
  Element.prototype.scrollTo = vi.fn();
});

cleanScreenAfterEach();

const NOW = new Date().toISOString();
const YESTERDAY = new Date(Date.now() - 2 * 86_400_000).toISOString();

const BILL: PosBill = {
  id: "b1",
  code: "DH260002",
  createdAt: NOW,
  createdByName: "Thu ngân",
  sellerName: "Thu ngân",
  customerId: "c1",
  customerCode: "KH0001",
  customerName: "Trần Thị Mẫu",
  customerPhone: "0900000102",
  lines: [
    {
      id: "l1",
      variantId: "v1",
      sku: "EA27.044-XANH-S",
      name: "Sơ mi dài tay linen nữ",
      color: "Xanh",
      size: "S",
      unitPrice: 400_000,
      qty: 3,
      discount: 0,
      total: 1_200_000,
      netTotal: 1_200_000,
      returnedQty: 1,
      refunded: 400_000,
    },
  ],
  goods: 1_200_000,
  orderDiscount: 0,
  couponDiscount: 0,
  grandTotal: 1_200_000,
  payment: { cash: 1_200_000, bankTransfer: 0, tendered: 1_200_000, change: 0, returnCredit: 0 },
  note: "",
  shiftId: "s1",
  shiftOpenedAt: NOW,
  returnState: "partial",
  returns: [],
  history: [],
};
const RETURN: PosReturn = {
  id: "r1",
  code: "THQ2001",
  createdAt: NOW,
  createdByName: "Thu ngân",
  saleId: "b1",
  saleCode: "DH260002",
  customerId: "c1",
  customerCode: "KH0001",
  customerName: "Trần Thị Mẫu",
  customerPhone: "0900000102",
  lines: [],
  goods: 800_000,
  fee: 20_000,
  refundAmount: 780_000,
  method: "cash",
  note: "",
  shiftId: "s1",
};
const TOTALS = {
  saleCount: 4,
  revenue: 2_400_000,
  cashSales: 1_500_000,
  bankSales: 900_000,
  cashRefunds: 200_000,
  bankRefunds: 0,
  expenses: 100_000,
};

interface Fake extends WriteQueue {
  perms: string[];
  openedAt: string;
  /** Ca đang mở lúc này. */
  shiftId: string;
  returned: number;
  /** Hóa đơn danh sách Bán lẻ trả về. */
  listed: PosBill[];
}

function api(over: Partial<Fake> = {}): Fake {
  return stubApi<Fake>(
    {
      ...emptyWrites(),
      perms: ["pos.sell", "pos.return", "pos.shift"],
      openedAt: NOW,
      shiftId: "s1",
      returned: 1,
      listed: [BILL],
      ...over,
    },
    (fake, path) => {
      const shift = { id: fake.shiftId, openedAt: fake.openedAt, openingCash: 2_000_000, openedByName: "Thu ngân" };
      if (path === "/api/v1/me") return meReply(fake.perms.map(grant), { displayName: "Thu ngân" });
      if (path === "/api/v1/pos/shifts/current") return reply({ shift });
      if (path === "/api/v1/pos/shifts/s1") return reply({ shift, totals: TOTALS, expenses: [] });
      if (path === "/api/v1/pos/sales/b1")
        return reply({ ...BILL, lines: BILL.lines.map((l) => ({ ...l, returnedQty: fake.returned })) });
      if (path === "/api/v1/pos/sales") return reply({ items: fake.listed });
      return reply({ items: [] });
    },
    (_fake, path, body) => {
      if (path === "/api/v1/pos/returns") return reply(RETURN, 201);
      if (path === "/api/v1/pos/shifts/s1/close") return reply({ id: "s1" }, 201);
      if (path === "/api/v1/orders/campaign-prices") return reply({ items: [{ variantId: "v1", listPrice: 400_000 }] });
      if (path === "/api/v1/pos/sales")
        return reply({ orderId: "o9", code: "DH260009", grandTotal: body.grandTotal }, 201);
      return reply({ error: "not_found", request_id: "t" }, 404);
    },
  );
}

const writesTo = (fake: Fake, path: string) => fake.writes.filter((w) => w.path === path);
const QTY = "Số trả Sơ mi dài tay linen nữ Xanh S";

async function openReturnForm() {
  renderScreens(screens, "/kenh-ban/ban-le?hd=b1");
  fireEvent.click(await screen.findByRole("button", { name: /Tạo phiếu trả hàng/u }));
  return screen.findByLabelText(QTY);
}

it("trả quá số còn trả được: báo dưới ô, không gửi lệnh; sửa đúng thì gửi một lệnh có khóa chống trùng, tiền trả đã trừ phí", async () => {
  const fake = api();
  const qty = await openReturnForm();
  // Mua 3, đã trả 1: chỉ còn trả được 2.
  fireEvent.change(qty, { target: { value: "3" } });
  expect(await screen.findByText("Chỉ còn trả được 2.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Lưu phiếu trả/u }));
  fireEvent.change(qty, { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("Phí trả hàng"), { target: { value: "20.000" } });
  fireEvent.click(screen.getByRole("button", { name: /Lưu phiếu trả/u }));
  fireEvent.click(screen.getByRole("button", { name: /Lưu phiếu trả/u }));
  await screen.findByText("Đã lưu phiếu trả THQ2001");
  const sent = writesTo(fake, "/api/v1/pos/returns");
  expect(sent).toHaveLength(1);
  expect(sent[0]?.key).toMatch(/^[0-9a-f-]{36}$/u);
  expect(sent[0]?.body).toEqual({
    saleId: "b1",
    lines: [{ saleLineId: "l1", qty: 2 }],
    fee: 20_000,
    refundAmount: 780_000,
    method: "cash",
  });
});

it("đổi hàng: Bán món mới cho khách này mở hóa đơn có sẵn khách và khoản trừ, SĐT không lên đường link", async () => {
  api();
  const qty = await openReturnForm();
  fireEvent.change(qty, { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: /Lưu phiếu trả/u }));
  fireEvent.click(await screen.findByRole("button", { name: /Bán món mới cho khách này/u }));
  await screen.findByText("Trừ tiền trả hàng THQ2001");
  expect(window.location.href).not.toContain("0900000102");
  const saved = localStorage.getItem(BILLS_STORAGE_KEY) ?? "";
  expect(saved).toContain('"owner":"me"');
  expect(saved).toContain('"returnId":"r1"');
});

it("hóa đơn đổi hàng: lệnh bán mang khoản trừ tiền trả hàng, khách chỉ trả phần chênh", async () => {
  const fake = api();
  const line = {
    variantId: "v1",
    sku: "EA27.044-XANH-S",
    name: "Sơ mi dài tay linen nữ",
    color: "Xanh",
    size: "S",
    listPrice: 400_000,
    price: "",
    qty: "3",
    discount: "",
    discountKind: "money",
  };
  const bill = { ...newBill(1, "x1"), lines: [line], credit: { returnId: "r1", code: "THQ2001", amount: 780_000 } };
  localStorage.setItem(BILLS_STORAGE_KEY, JSON.stringify({ bills: [bill], activeId: "x1", owner: "me" }));
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  // Tổng 1.200.000, trừ 780.000: khách trả thêm 420.000.
  await waitFor(() => {
    expect(screen.getByText("Khách trả thêm").parentElement?.textContent).toContain("420.000");
  });
  fireEvent.change(screen.getByLabelText("Tiền mặt khách đưa"), { target: { value: "420.000" } });
  fireEvent.keyDown(window, { key: "F9" });
  await screen.findByText("Chưa có món nào");
  const sent = writesTo(fake, "/api/v1/pos/sales");
  expect(sent).toHaveLength(1);
  expect(sent[0]?.body).toMatchObject({
    grandTotal: 1_200_000,
    payment: { cash: 420_000, bankTransfer: 0 },
    returnCredit: { returnId: "r1", amount: 780_000 },
  });
});

it("danh sách Bán lẻ: giảm tay và coupon hiện hai dòng riêng, coupon kèm tên mã", async () => {
  api({ listed: [{ ...BILL, orderDiscount: 20_000, couponCode: "QUAY3112", couponDiscount: 30_000 }] });
  renderScreens(screens, "/kenh-ban/ban-le");
  const coupon = await screen.findByText(/Coupon QUAY3112/u);
  expect(coupon.textContent).toMatch(/Coupon QUAY3112 30\.000/u);
  expect(screen.getByText(/Giảm hóa đơn 20\.000/u)).toBeTruthy();
});

it("thiếu quyền trả hàng: xem được hóa đơn nhưng không có nút Tạo phiếu trả hàng", async () => {
  api({ perms: ["pos.sell"] });
  renderScreens(screens, "/kenh-ban/ban-le?hd=b1");
  await screen.findByText("Hóa đơn DH260002");
  expect(screen.queryByRole("button", { name: /Tạo phiếu trả hàng/u })).toBeNull();
});

it("ca hôm trước chưa kết: không lập được phiếu trả", async () => {
  api({ openedAt: YESTERDAY });
  renderScreens(screens, "/kenh-ban/ban-le?hd=b1");
  fireEvent.click(await screen.findByRole("button", { name: /Tạo phiếu trả hàng/u }));
  await screen.findByText("Ca hôm trước chưa kết nên chưa trả hàng được.");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: /Lưu phiếu trả/u }).disabled).toBe(true);
});

it("kết ca lệch tiền: bắt ghi chú; có ghi chú thì gửi một lệnh có khóa, kèm số máy tính đã thấy", async () => {
  const fake = api();
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  fireEvent.click(await screen.findByRole("tab", { name: /Ca làm việc/u }));
  fireEvent.click(await screen.findByRole("button", { name: /Kết ca/u }));
  // Phải có: 2.000.000 + 1.500.000 − 200.000 − 100.000 = 3.200.000.
  await waitFor(() => {
    expect(screen.getByText("Tiền mặt cuối ca phải có").parentElement?.textContent).toContain("3.200.000");
  });
  fireEvent.change(screen.getByLabelText("Tiền bàn giao thực tế"), { target: { value: "3.150.000" } });
  const confirm = screen.getAllByRole("button", { name: /Kết ca/u }).at(-1);
  if (confirm === undefined) throw new Error("thiếu nút Kết ca");
  fireEvent.click(confirm);
  await screen.findByRole("alert");
  expect(writesTo(fake, "/api/v1/pos/shifts/s1/close")).toHaveLength(0);
  fireEvent.change(screen.getByLabelText(/Ghi chú \(bắt buộc/u), { target: { value: "Thối nhầm 50.000" } });
  fireEvent.click(confirm);
  await waitFor(() => {
    expect(writesTo(fake, "/api/v1/pos/shifts/s1/close")).toHaveLength(1);
  });
  const sent = writesTo(fake, "/api/v1/pos/shifts/s1/close")[0];
  expect(sent?.key).toMatch(/^[0-9a-f-]{36}$/u);
  expect(sent?.body).toEqual({ countedCash: 3_150_000, expectedCash: 3_200_000, note: "Thối nhầm 50.000" });
});

it("ca hôm trước chưa kết: màn Bán lẻ chặn lưu hóa đơn và chỉ sang Kết ca", async () => {
  api({ openedAt: YESTERDAY });
  renderScreens(screens, "/kenh-ban/ban-le/moi");
  await screen.findByText("Ca hôm trước chưa kết nên chưa lưu được hóa đơn. Kết ca cũ rồi mở ca mới.");
});

it("người khác vừa trả hàng (return_qty_exceeds): phiếu nạp lại số còn trả được, chữ đang gõ còn nguyên", async () => {
  const fake = api({ replies: [{ status: 422, body: { error: "return_qty_exceeds", request_id: "t" } }] });
  const qty = await openReturnForm();
  fireEvent.change(qty, { target: { value: "2" } });
  fake.returned = 2;
  fireEvent.click(screen.getByRole("button", { name: /Lưu phiếu trả/u }));
  expect(await screen.findByText("Chỉ còn trả được 1.")).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>(QTY).value).toBe("2");
  fireEvent.click(screen.getByRole("button", { name: /Lưu phiếu trả/u }));
  expect(writesTo(fake, "/api/v1/pos/returns")).toHaveLength(1);
});

it("phiếu trả thuộc ca khác ca đang mở: không có nút đổi hàng, có câu giải thích", async () => {
  const fake = api();
  const qty = await openReturnForm();
  fireEvent.change(qty, { target: { value: "2" } });
  // Ca s1 vừa kết ở máy khác, ca mới là s2; phiếu trả ghi vào s1.
  fake.shiftId = "s2";
  fireEvent.click(screen.getByRole("button", { name: /Lưu phiếu trả/u }));
  await screen.findByText("Phiếu trả này thuộc ca khác ca đang mở nên không trừ tiền vào hóa đơn mới được.");
  expect(screen.queryByRole("button", { name: /Bán món mới cho khách này/u })).toBeNull();
});
