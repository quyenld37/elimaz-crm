// Khách giả cho hồ sơ "thuong" của dev:gia (màn Khách hàng): 120 khách tên, SĐT bịa. Tám khách đầu là khách của đơn giả
// (fakeDon.ts) nên "Lọc đơn của khách" ra đơn. Trường và đường chưa có ở máy chủ: src/screens/khach/pendingApi.ts.
import { TAB_PRESET, type Ranges } from "../src/screens/khach/tabRules.ts";
import type { CustomerAddress, CustomerPurchase, TimelineItem } from "../src/api/index.ts";
import type { CustomerRow } from "../src/screens/khach/pendingApi.ts";
import { donGia, PEOPLE_ROWS } from "./fakeDon.ts";

const DAY = 86_400_000;
const FAMILY = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Ngô", "Dương", "Lý"];
const MIDDLE = ["Thị", "Thu", "Ngọc", "Minh", "Phương"];
const GIVEN = ["Hạnh", "Vân", "Trang", "Yến", "Nhung", "Loan", "Thảo", "Quỳnh", "Tâm", "Huệ", "Ly", "Sen", "Xuân"];

const pick = (list: readonly string[], n: number) => list[n % list.length] ?? "";
const phoneOf = (n: number) => `09${String(10_000_000 + ((n * 7_654_321) % 89_999_999))}`;

const hex = (n: number, len: number) => n.toString(16).padStart(len, "0");
const orderIdOf = (i: number, k: number) => `0195f3b2-0013-7000-8000-${hex(i, 6)}${hex(k, 6)}`;

/** Món đã mua, đã trả của khách i, mới nhất trước: mỗi đơn 412.000đ (đơn chẵn hai món), vài đơn có trả một món. */
function purchasesOf(i: number, delivered: number, cycle: number, last: number): CustomerPurchase[] {
  return Array.from({ length: delivered }, (_, k) => {
    const at = last - cycle * k * DAY;
    const code = `DH${String(20_000_000 + i * 1_000 + delivered - k)}`;
    const line = (
      n: number,
      productName: string,
      color: string,
      size: string,
      unitPrice: number,
      discount: number,
    ): CustomerPurchase => ({
      type: "sale",
      at: new Date(at).toISOString(),
      code,
      orderId: orderIdOf(i, k),
      orderCode: code,
      variantId: `0195f3b2-0022-7000-8000-${hex(n, 12)}`,
      sku: `EA27.0${String(30 + n)}-${size}`,
      productName,
      color,
      size,
      quantity: 1,
      unitPrice,
      discount,
      total: unitPrice - discount,
    });
    const sales =
      k % 2 === 0
        ? [
            line(1, "Sơ mi dài tay linen nữ", "Xanh", "S", 279_000, 0),
            line(2, "Áo thun cotton cổ tròn nữ", "Trắng", "M", 159_000, 26_000),
          ]
        : [line(3, "Sơ mi dài tay thô boi thêu hoa tay bồng cổ đức nữ", "Hồng phấn", "L", 449_000, 37_000)];
    const back = sales[0];
    if (k % 5 !== 1 || back === undefined) return sales;
    const { discount, ...rest } = back;
    const returned: CustomerPurchase = {
      ...rest,
      type: "return",
      at: new Date(at + DAY / 2).toISOString(),
      code: `TH${String(30_000 + i * 100 + k)}`,
      total: -(rest.unitPrice - (discount ?? 0)),
    };
    return [returned, ...sales];
  }).flat();
}

function build(i: number): CustomerRow {
  const base = PEOPLE_ROWS[i];
  const id = base?.id ?? `0195f3b2-0012-7000-8000-${i.toString(16).padStart(12, "0")}`;
  const long = i === 12;
  const name =
    base?.name ??
    (long
      ? "Nguyễn Hoàng Phương Thảo Quỳnh Anh (chị Sen, giao cho bảo vệ tòa nhà)"
      : `${pick(FAMILY, i)} ${pick(MIDDLE, i * 3)} ${pick(GIVEN, i * 7)}`);
  // Khách của đơn giả giữ đúng số của fakeDon để danh sách, popup và màn Đơn khớp nhau.
  const delivered = base?.delivered ?? (i === 10 ? 200 : i % 9 === 0 ? 0 : (i % 7) + 1);
  const returned = base?.returned ?? (i % 13 === 3 ? delivered + 2 : i % 11 === 5 ? 1 : 0);
  const cycle = i === 10 ? 4 : 10 + ((i * 17) % 100);
  const idle = 1 + ((i * 29) % 150);
  const last = Date.now() - idle * DAY;
  const phones = [base?.phone ?? phoneOf(i)];
  if (i === 11) phones.push(phoneOf(500), phoneOf(501));
  const address =
    (base?.address as CustomerAddress["address"] | undefined) ??
    (i % 17 === 16
      ? undefined
      : {
          name,
          phone: phones[0] ?? "",
          line: long
            ? "Số 15 ngách 82 ngõ 310 đường Nghi Tàm, tập thể giả lập khu B, cạnh cổng sau trường tiểu học"
            : `${String(i + 3)} đường Thử`,
          wardName: "Phường Mẫu",
          provinceName: "Hà Nội",
          provinceCode: "T1",
          wardCode: "T1X0",
        });
  return {
    id,
    code: base?.code ?? `KH${String(1000 + i)}`,
    fullName: name,
    phones,
    ...(i % 4 === 0
      ? {}
      : {
          birthday: `19${String(70 + (i % 30))}-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 27) + 1).padStart(2, "0")}`,
        }),
    ...(address === undefined ? {} : { defaultAddress: { id, customerId: id, address, isDefault: true, version: 1 } }),
    stats: {
      orderCount: delivered + returned,
      deliveredCount: delivered,
      returnedCount: returned,
      totalSpent: purchasesOf(i, delivered, cycle, last).reduce((n, x) => n + x.total, 0),
      returnRateBp: returned === 0 ? 0 : Math.round((returned * 10_000) / (delivered + returned)),
      ...(delivered === 0
        ? {}
        : {
            firstPurchaseAt: new Date(last - cycle * (delivered - 1) * DAY).toISOString(),
            lastPurchaseAt: new Date(last).toISOString(),
            idleDays: idle,
          }),
      ...(delivered < 2 ? {} : { cycleDays: cycle }),
    },
  };
}

const CUSTOMERS = Array.from({ length: 120 }, (_, i) => build(i));

// ---- Một khách: địa chỉ, gộp, lịch sử mua, ghi chú.
/** Đường /khach/<mã này> là hồ sơ đã gộp vào khách thứ 14 (KH1013). */
export const MERGED_ID = "0195f3b2-0012-7000-8000-00000000ffff";
const MERGED_ROOT = 13;
/** Khách thứ 15 (KH1014): lịch sử mua luôn lỗi, để thử Thử lại. */
const PURCHASE_ERROR = 14;
/** Khách thứ 12 (KH1011): 3 SĐT và 5 địa chỉ. */
const MANY_ADDRESSES = 11;

const NOTES = new Map<number, TimelineItem[]>();
function timelineOf(i: number): TimelineItem[] {
  let list = NOTES.get(i);
  if (list !== undefined) return list;
  const note = (k: number, text: string): TimelineItem => ({
    at: new Date(Date.now() - k * DAY).toISOString(),
    kind: "note",
    refId: `note-${String(i)}-${String(k)}`,
    actor: { id: "0195f3b2-0000-7000-8000-000000000002", name: "Thu Hà" },
    note: text,
  });
  // Khách 200 đơn: ghi chú nằm sau hơn một trang hoạt động.
  const busy = Array.from({ length: i === 10 ? 150 : 0 }, (_, k) => ({
    at: new Date(Date.now() - k * 3_600_000).toISOString(),
    kind: "order_status",
    refId: `status-${String(k)}`,
  }));
  list = [
    ...busy,
    ...(i === 12
      ? [
          note(
            2,
            "Khách dặn giao giờ hành chính, gọi trước 30 phút; không nghe máy thì gửi bảo vệ tòa nhà.\n" +
              "Thích form rộng, hay đổi từ size M sang L. Lần trước phàn nàn vải bị nhăn sau khi giặt, shop đã gửi " +
              "kèm hướng dẫn giặt và tặng mã giảm cho đơn sau. " +
              "linkanhsanpham".repeat(8),
          ),
        ]
      : []),
    ...(i % 4 === 2 || i === 10 ? [note(20, "Hẹn chiều gọi lại, muốn đổi sang size M nếu còn")] : []),
  ];
  NOTES.set(i, list);
  return list;
}

function detailOf(i: number, one: CustomerRow) {
  const link = { customerId: one.id };
  const first = one.defaultAddress;
  const addresses = first === undefined ? [] : [first];
  if (i === MANY_ADDRESSES && first !== undefined) {
    const lines = ["Kho gửi hàng, 12 đường Láng", "Cơ quan: tầng 9, 5 đường Thử", "Nhà mẹ đẻ, xóm 3", "Số 2 ngõ 4"];
    for (const [k, line] of lines.entries()) {
      addresses.push({ ...first, id: `${one.id}-${String(k)}`, isDefault: false, address: { ...first.address, line } });
    }
  }
  return {
    ...one,
    rootId: one.id,
    lifecycle: "customer",
    memberIds: i === MERGED_ROOT ? [one.id, MERGED_ID] : [one.id],
    identities: one.phones.map((value) => ({
      ...link,
      id: value,
      kind: "phone",
      value,
      source: "order",
      createdAt: new Date().toISOString(),
    })),
    addresses,
    tags: [],
    version: 1,
    createdAt: new Date().toISOString(),
  };
}

/** Đơn của một dòng lịch sử mua: mượn khung một đơn Thành công của fakeDon, thay khách, mã, món. */
function orderOf(orderId: string) {
  const i = Number.parseInt(orderId.slice(-12, -6), 16);
  const one = CUSTOMERS[i];
  if (one === undefined) return undefined;
  const lines = linesOf(i, one).filter((x) => x.orderId === orderId && x.type === "sale");
  const [head] = lines;
  const found = donGia("GET", new URL("http://gia/api/v1/orders?label=delivered&limit=1"), {})?.body;
  const sample = (found as { items: { id: string }[] } | undefined)?.items[0];
  if (head === undefined || sample === undefined) return undefined;
  const base = donGia("GET", new URL(`http://gia/api/v1/orders/${sample.id}`), {})?.body as Record<string, unknown>;
  const total = lines.reduce((n, x) => n + x.total, 0);
  return {
    ...base,
    id: orderId,
    code: head.orderCode,
    createdAt: head.at,
    customerId: one.id,
    customer: { id: one.id, rootId: one.id, code: one.code, fullName: one.fullName, stats: one.stats },
    shipAddress: one.defaultAddress?.address,
    items: lines.map((x, k) => ({
      id: `${orderId}-${String(k)}`,
      position: k,
      variantId: x.variantId,
      sku: x.sku,
      name: `${x.productName} - ${x.color} - ${x.size}`,
      qty: x.quantity,
      unitPrice: x.unitPrice,
      lineDiscount: x.discount,
      netAmount: x.total,
    })),
    // Đơn mẫu có thể là đơn trả: bỏ dấu vết đó.
    kind: undefined,
    sourceOrderId: undefined,
    sourceOrderCode: undefined,
    currentShipmentId: undefined,
    returns: [],
    returnOrders: [],
    couponCode: undefined,
    carrierNote: undefined,
    shippingFee: 0,
    prepaidTotal: 0,
    subtotal: lines.reduce((n, x) => n + x.unitPrice * x.quantity, 0),
    discountTotal: lines.reduce((n, x) => n + (x.discount ?? 0), 0),
    grandTotal: total,
    codAmount: total,
  };
}

const linesOf = (i: number, c: CustomerRow) =>
  c.stats.lastPurchaseAt === undefined
    ? []
    : purchasesOf(i, c.stats.deliveredCount, c.stats.cycleDays ?? 30, Date.parse(c.stats.lastPurchaseAt));

const fold = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/gu, "d").toLowerCase();
const squash = (t: string) => fold(t).replace(/\s/gu, "");

/** Ô số đang lọc mà khách không có số đó (chưa mua, mới mua một lần) thì khách không khớp. */
function within(v: number | undefined, from: number | undefined, to: number | undefined): boolean {
  if (from === undefined && to === undefined) return true;
  return v !== undefined && v >= (from ?? 0) && v <= (to ?? Infinity);
}
const matches = (c: CustomerRow, r: Ranges) =>
  within(c.stats.deliveredCount, r.purchasesFrom, r.purchasesTo) &&
  within(c.stats.cycleDays, r.cycleFrom, r.cycleTo) &&
  within(c.stats.idleDays, r.idleFrom, r.idleTo);

interface Answer {
  status: number;
  body: unknown;
}

/** Trả lời giả cho các đường của màn Khách hàng; undefined: đường khác. */
export function khachGia(method: string, url: URL, body: Record<string, unknown>): Answer | undefined {
  const path = url.pathname.replace("/api/v1", "");
  const ok = (b: unknown, status = 200) => ({ status, body: b });
  const order = /^\/orders\/(0195f3b2-0013-[0-9a-f-]+)(\/timeline)?$/u.exec(path);
  if (order !== null && method === "GET") {
    if (order[2] !== undefined) return ok({ items: [] });
    const found = orderOf(order[1] ?? "");
    return found === undefined ? undefined : ok(found);
  }
  const one = /^\/customers\/([^/]+)(\/purchases|\/timeline|\/notes)?$/u.exec(path);
  if (one !== null && one[1] !== "counts") {
    const i = one[1] === MERGED_ID ? MERGED_ROOT : CUSTOMERS.findIndex((c) => c.id === one[1]);
    const c = CUSTOMERS[i];
    // Khách mới tạo từ đơn giả: để fakeDon trả.
    if (c === undefined) return undefined;
    const q = url.searchParams;
    const at = Number(q.get("cursor") ?? "0");
    const end = at + Number(q.get("limit") ?? "50");
    const next = (n: number) => (end < n ? { nextCursor: String(end) } : {});
    if (method === "POST" && one[2] === "/notes") {
      const text = typeof body.body === "string" ? body.body : "";
      const actor = { id: "0195f3b2-0000-7000-8000-000000000001", name: "Quyên" };
      const createdAt = new Date().toISOString();
      const id = `note-${String(i)}-${createdAt}`;
      timelineOf(i).unshift({ at: createdAt, kind: "note", refId: id, actor, note: text });
      return ok({ id, body: text, author: actor, createdAt }, 201);
    }
    if (method !== "GET") return undefined;
    if (one[2] === undefined) return ok(detailOf(i, c));
    if (one[2] === "/timeline") {
      const all = timelineOf(i);
      return ok({ items: all.slice(at, end), ...next(all.length) });
    }
    if (i === PURCHASE_ERROR) return ok({ error: "internal", request_id: "gia-1" }, 500);
    const from = Date.parse(q.get("from") ?? "1970-01-01");
    const to = Date.parse(q.get("to") ?? "2100-01-01");
    const type = q.get("type");
    const all = linesOf(i, c).filter(
      (x) => Date.parse(x.at) >= from && Date.parse(x.at) < to && (type === null || x.type === type),
    );
    return ok({ items: all.slice(at, end), total: all.length, ...next(all.length) });
  }
  if (method !== "GET") return undefined;
  if (path === "/customers/counts") {
    const count = (r: Ranges) => CUSTOMERS.filter((c) => matches(c, r)).length;
    return ok({
      total: CUSTOMERS.length,
      tabs: { buyMany: count(TAB_PRESET.many), buyOften: count(TAB_PRESET.often), buyLapsed: count(TAB_PRESET.lapsed) },
    });
  }
  if (path === "/customers") {
    const q = url.searchParams;
    const num = (k: string) => (q.has(k) ? Number(q.get(k)) : undefined);
    const ranges = Object.fromEntries(
      ["purchasesFrom", "purchasesTo", "cycleFrom", "cycleTo", "idleFrom", "idleTo"].flatMap((k) => {
        const v = num(k);
        return v === undefined ? [] : [[k, v]];
      }),
    );
    const text = squash(q.get("q") ?? "");
    const code = squash(q.get("code") ?? "");
    const hits = CUSTOMERS.filter(
      (c) =>
        matches(c, ranges) &&
        squash(c.code).includes(code) &&
        [c.fullName, c.code, ...c.phones].some((x) => squash(x).includes(text)),
    );
    const at = Number(q.get("cursor") ?? "0");
    const end = at + Number(q.get("limit") ?? "50");
    return ok({
      items: hits.slice(at, end),
      total: hits.length,
      ...(end < hits.length ? { nextCursor: String(end) } : {}),
    });
  }
  return undefined;
}
