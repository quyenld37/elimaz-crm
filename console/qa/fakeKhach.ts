// Khách giả cho hồ sơ "thuong" của dev:gia (màn Khách hàng): 120 khách tên, SĐT bịa. Tám khách đầu là khách của đơn giả
// (fakeDon.ts) nên "Lọc đơn của khách" ra đơn. Luật lọc, tìm, ghi theo máy chủ thật (internal/httpapi, internal/queries).
import { TAB_PRESET, searchable, type Ranges } from "../src/screens/khach/tabRules.ts";
import type {
  AddressInput,
  Customer,
  CustomerAddress,
  CustomerIdentity,
  CustomerListItem as CustomerRow,
  CustomerPurchase,
  DeletedItem,
  Order,
  TimelineItem,
} from "../src/api/index.ts";
import { donGia, PEOPLE_ROWS } from "./fakeDon.ts";
import { dangKyKhach, diemCuaKhach, hangCuaKhach } from "./fakeTichDiem.ts";
import { normPhone } from "./normPhone.ts";
import { oldAreaOf } from "./oldAreas.ts";

const DAY = 86_400_000;
const FAMILY = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Ngô", "Dương", "Lý"];
const MIDDLE = ["Thị", "Thu", "Ngọc", "Minh", "Phương"];
const GIVEN = ["Hạnh", "Vân", "Trang", "Yến", "Nhung", "Loan", "Thảo", "Quỳnh", "Tâm", "Huệ", "Ly", "Sen", "Xuân"];

const pick = (list: readonly string[], n: number) => list[n % list.length] ?? "";
const phoneOf = (n: number) => `09${String(10_000_000 + ((n * 7_654_321) % 89_999_999))}`;

const hex = (n: number, len: number) => n.toString(16).padStart(len, "0");
const orderIdOf = (i: number, k: number) => `0195f3b2-0013-7000-8000-${hex(i, 6)}${hex(k, 6)}`;

/** Tên tỉnh (parent null) hay xã theo danh mục giả của fakeDon. */
function unitName(parent: string | null, code: string): string {
  const q = parent === null ? "" : `?parent=${parent}`;
  const found = donGia("GET", new URL(`http://gia/api/v1/admin-units${q}`), {})?.body;
  return (found as { items: { code: string; name: string }[] }).items.find((u) => u.code === code)?.name ?? "";
}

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
      productName: `${productName} - ${color} / ${size}`,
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
  // Máy chủ trả chu kỳ số lẻ.
  const cycle = i === 10 ? 4 : 10 + ((i * 17) % 100) + (i % 3) / 3;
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
          wardName: unitName("T1", "T1X0"),
          provinceName: unitName(null, "T1"),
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
// Điểm và hạng của từng khách: fakeTichDiem.ts giữ, danh sách và chi tiết ghép vào lúc trả.
CUSTOMERS.forEach((c, i) => {
  dangKyKhach(c.id, i, c.stats.deliveredCount);
});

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

function buildDetail(i: number, one: CustomerRow): Customer {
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

// Hồ sơ đã mở hay đã ghi: giữ lại để thêm, sửa thấy ngay ở danh sách và popup.
const DETAILS = new Map<number, Customer>();
function detailOf(i: number, one: CustomerRow): Customer {
  let d = DETAILS.get(i);
  if (d === undefined) {
    d = buildDetail(i, one);
    DETAILS.set(i, d);
  }
  return d;
}

/** Chép hồ sơ vừa ghi sang dòng danh sách. */
function syncRow(i: number, d: Customer) {
  const old = CUSTOMERS[i];
  if (old === undefined) return;
  // Không có địa chỉ mặc định thì lấy địa chỉ thêm gần nhất, như pickAddress của máy chủ.
  const main = d.addresses.find((a) => a.isDefault) ?? d.addresses.at(-1);
  const next: CustomerRow = {
    ...old,
    fullName: d.fullName,
    // Dạng 0… như khách giả có sẵn, để ô tìm của bản giả ra khách vừa thêm.
    phones: d.identities.filter((x) => x.kind === "phone").map((x) => x.value.replace(/^\+84/u, "0")),
  };
  if (d.birthday === undefined) delete next.birthday;
  else next.birthday = d.birthday;
  if (main === undefined) delete next.defaultAddress;
  else next.defaultAddress = main;
  CUSTOMERS[i] = next;
}

// ---- Ghi: cùng luật với máy chủ ở chỗ màn hình thấy được (SĐT trùng, phiên bản lệch, khóa chống trùng).
const fail = (status: number, error: string, more: Record<string, unknown> = {}): Answer => ({
  status,
  body: { error, request_id: "gia-1", ...more },
});

function ownerIndex(phone: string): number {
  return CUSTOMERS.findIndex((c, i) => !GONE.has(i) && c.phones.some((p) => normPhone(p) === phone));
}

// ---- Đã xóa: như máy chủ, SĐT được cất riêng (nhả cho khách mới), khôi phục trong 30 ngày.
const GONE = new Map<number, { at: number; identities: CustomerIdentity[] }>();
const live = () => CUSTOMERS.filter((_, i) => !GONE.has(i));

/** Đơn chưa giao xong của khách trong đơn giả (không tính nháp, đã hủy), để số đơn khớp với màn Đơn hàng. */
function openOrders(customerId: string): number {
  const found = donGia("GET", new URL(`http://gia/api/v1/orders?customerId=${customerId}&limit=200`), {})?.body;
  const items = (found as { items: { status: string }[] } | undefined)?.items ?? [];
  return items.filter((o) => !["draft", "cancelled", "delivered", "returned"].includes(o.status)).length;
}

function deletedItem(i: number, at: number): DeletedItem | undefined {
  const d = DETAILS.get(i);
  if (d === undefined) return undefined;
  return {
    id: d.id,
    code: d.code,
    name: d.fullName,
    version: d.version,
    deletedAt: new Date(at).toISOString(),
    restoreUntil: new Date(at + 30 * DAY).toISOString(),
  };
}

function softDelete(i: number, action: string, body: Record<string, unknown>): Answer {
  const row = CUSTOMERS[i];
  if (row === undefined) return fail(404, "not_found");
  const d = detailOf(i, row);
  const gone = GONE.get(i);
  if ((action === "delete") !== (gone === undefined)) return fail(404, "not_found");
  if (gone !== undefined && Date.now() >= gone.at + 30 * DAY) return fail(410, "restore_expired");
  if (body.version !== d.version) return fail(409, "version_conflict");
  if (gone === undefined) {
    const at = Date.now();
    GONE.set(i, { at, identities: d.identities });
    d.identities = [];
    d.deletedAt = new Date(at).toISOString();
    d.version += 1;
    syncRow(i, d);
    return { status: 200, body: deletedItem(i, at) };
  }
  for (const x of gone.identities) {
    const taken = ownerIndex(normPhone(x.value) ?? x.value);
    if (taken >= 0) return fail(409, "identity_taken", { ownerId: CUSTOMERS[taken]?.id });
  }
  GONE.delete(i);
  d.identities = gone.identities;
  delete d.deletedAt;
  d.version += 1;
  syncRow(i, d);
  return { status: 200, body: d };
}

const identity = (customerId: string, value: string): CustomerIdentity => ({
  customerId,
  id: `${customerId}-${value.slice(1)}`,
  kind: "phone",
  value,
  source: "staff",
  createdAt: new Date().toISOString(),
});

let addressSeq = 0;
function addressOf(customerId: string, a: AddressInput, isDefault: boolean): CustomerAddress {
  addressSeq += 1;
  const oldArea = oldAreaOf(a.oldWardCode);
  return {
    id: `0195f3b2-0014-7000-8000-${hex(addressSeq, 12)}`,
    customerId,
    isDefault,
    version: 1,
    address: {
      ...a,
      phone: normPhone(a.phone) ?? a.phone,
      provinceName: unitName(null, a.provinceCode),
      wardName: unitName(a.provinceCode, a.wardCode),
      ...(oldArea === undefined ? {} : { oldArea }),
    },
  };
}

function createCustomer(body: Record<string, unknown>): Answer {
  const phone = body.phone === undefined ? undefined : normPhone(body.phone);
  if (phone === null) return fail(422, "invalid_phone");
  const taken = phone === undefined ? -1 : ownerIndex(phone);
  if (taken >= 0) return fail(409, "identity_taken", { ownerId: CUSTOMERS[taken]?.id });
  const i = CUSTOMERS.length;
  const id = `0195f3b2-0012-7000-8000-${hex(i, 12)}`;
  const row: CustomerRow = {
    id,
    code: `KH${String(1000 + i)}`,
    fullName: String(body.fullName),
    phones: phone === undefined ? [] : [phone],
    ...(typeof body.birthday === "string" ? { birthday: body.birthday } : {}),
    stats: { orderCount: 0, deliveredCount: 0, returnedCount: 0, totalSpent: 0, returnRateBp: 0 },
  };
  CUSTOMERS.push(row);
  NOTES.set(i, []);
  const d = detailOf(i, row);
  if (body.address !== undefined) d.addresses = [addressOf(id, body.address as AddressInput, true)];
  syncRow(i, d);
  return { status: 201, body: d };
}

function writeCustomer(
  method: string,
  i: number,
  sub: string,
  subId: string | undefined,
  body: Record<string, unknown>,
): Answer | undefined {
  const row = CUSTOMERS[i];
  if (row === undefined) return undefined;
  // Khách đã xóa: máy chủ không cho ghi.
  if (GONE.has(i)) return fail(404, "not_found");
  const d = detailOf(i, row);
  const done = (status = 200): Answer => {
    syncRow(i, d);
    return { status, body: d };
  };
  if (sub === "" && method === "PATCH") {
    if (body.version !== d.version) return fail(409, "version_conflict");
    if (typeof body.fullName === "string") d.fullName = body.fullName;
    if (typeof body.birthday === "string") d.birthday = body.birthday;
    if (body.clearBirthday === true) delete d.birthday;
    d.version += 1;
    return done();
  }
  if (sub === "identities" && method === "POST") {
    const phone = normPhone(body.value);
    if (phone === null) return fail(422, "invalid_phone");
    const taken = ownerIndex(phone);
    if (taken >= 0) return fail(409, "identity_taken", { ownerId: CUSTOMERS[taken]?.id });
    d.identities = [...d.identities, identity(d.id, phone)];
    return done(201);
  }
  if (sub === "identities" && method === "DELETE") {
    if (!d.identities.some((x) => x.id === subId)) return fail(404, "not_found");
    d.identities = d.identities.filter((x) => x.id !== subId);
    return done();
  }
  if (sub !== "addresses") return undefined;
  if (method === "POST") {
    const isDefault = body.isDefault === true || !d.addresses.some((a) => a.isDefault);
    const added = addressOf(d.id, body.address as AddressInput, isDefault);
    d.addresses = [...d.addresses.map((a) => (isDefault ? { ...a, isDefault: false } : a)), added];
    return done(201);
  }
  const cur = d.addresses.find((a) => a.id === subId);
  if (cur === undefined) return fail(404, "not_found");
  // Máy chủ xóa địa chỉ mặc định thì không tự chọn địa chỉ khác làm mặc định.
  if (method === "DELETE") {
    d.addresses = d.addresses.filter((a) => a !== cur);
    return done();
  }
  if (body.version !== cur.version) return fail(409, "version_conflict");
  const isDefault = body.isDefault === true || cur.isDefault;
  const next: CustomerAddress = {
    // Thân không có phone (SĐT đang che, không gõ lại): giữ số cũ như máy chủ.
    ...(body.address === undefined
      ? cur
      : addressOf(d.id, Object.assign({ phone: cur.address.phone }, body.address as AddressInput), isDefault)),
    id: cur.id,
    isDefault,
    version: cur.version + 1,
  };
  d.addresses = d.addresses.map((a) => (a === cur ? next : isDefault ? { ...a, isDefault: false } : a));
  return done();
}

/** Câu trả lời đã ghi của từng khóa chống trùng: gửi lại cùng khóa thì không làm lần nữa. */
const SEEN = new Map<string, Answer>();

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
      name: x.productName,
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

/** Lịch sử mua đã dựng của từng khách: dựng một lần từ số ban đầu, rồi đơn giao thành công thêm vào đầu. */
const LINES = new Map<number, CustomerPurchase[]>();
function linesOf(i: number, c: CustomerRow): CustomerPurchase[] {
  let list = LINES.get(i);
  if (list === undefined) {
    const last = c.stats.lastPurchaseAt;
    list = last === undefined ? [] : purchasesOf(i, c.stats.deliveredCount, c.stats.cycleDays ?? 30, Date.parse(last));
    LINES.set(i, list);
  }
  return list;
}

// ---- Nối với đơn giả (fakeDon.ts)
/** Trước khi fakeDon tạo đơn: cho nó biết khách của màn này, để đơn mang đúng tên, mã, số đơn. */
function shareWithOrders(customerId: unknown) {
  const i = CUSTOMERS.findIndex((c) => c.id === customerId);
  const c = CUSTOMERS[i];
  if (c === undefined) return;
  const person = {
    id: c.id,
    code: c.code,
    name: c.fullName,
    phone: c.phones[0] ?? "",
    address: { ...c.defaultAddress?.address },
    delivered: c.stats.deliveredCount,
    returned: c.stats.returnedCount,
  };
  const known = PEOPLE_ROWS.find((p) => p.id === c.id);
  if (known === undefined) PEOPLE_ROWS.push(person);
  else Object.assign(known, person);
}

/** Thêm các dòng mua hay trả vào đầu lịch sử mua của khách và cộng lại các số tổng. Chứng từ đã ghi thì bỏ qua. */
function addPurchases(customerId: unknown, bought: readonly CustomerPurchase[]) {
  const i = CUSTOMERS.findIndex((c) => c.id === customerId);
  const c = CUSTOMERS[i];
  const head = bought[0];
  if (c === undefined || head === undefined) return;
  const lines = linesOf(i, c);
  if (lines.some((x) => x.type === head.type && x.code === head.code)) return;
  lines.unshift(...bought);
  const s = c.stats;
  const spent = s.totalSpent + bought.reduce((n, x) => n + x.total, 0);
  // Hàng trả chỉ trừ tổng mua; số lần mua, ngày mua gần nhất không đổi.
  if (head.type === "return") {
    setStats(i, c, { ...s, totalSpent: spent });
    return;
  }
  const delivered = s.deliveredCount + 1;
  const first = s.firstPurchaseAt ?? head.at;
  setStats(i, c, {
    ...s,
    orderCount: s.orderCount + 1,
    deliveredCount: delivered,
    totalSpent: spent,
    returnRateBp: Math.round((s.returnedCount * 10_000) / (delivered + s.returnedCount)),
    firstPurchaseAt: first,
    lastPurchaseAt: head.at,
    idleDays: 0,
    ...(delivered < 2
      ? {}
      : { cycleDays: Math.round((Date.parse(head.at) - Date.parse(first)) / DAY / (delivered - 1)) }),
  });
}

function setStats(i: number, c: CustomerRow, stats: CustomerRow["stats"]) {
  CUSTOMERS[i] = { ...c, stats };
  const detail = DETAILS.get(i);
  if (detail !== undefined) detail.stats = stats;
}

/** Đơn vừa Giao thành công: thêm vào lịch sử mua và các số tổng của khách. */
function recordDelivery(o: Order) {
  const at = new Date().toISOString();
  addPurchases(
    o.customerId,
    o.items.map((x): CustomerPurchase => {
      // Tên món của đơn giả: "Tên - Màu - Size".
      const [product = x.name, color = "", size = ""] = x.name.split(" - ");
      return {
        type: "sale",
        at,
        code: o.code,
        orderId: o.id,
        orderCode: o.code,
        variantId: x.variantId,
        sku: x.sku,
        productName: `${product} - ${color} / ${size}`,
        color,
        size,
        quantity: x.qty,
        unitPrice: x.unitPrice,
        discount: x.unitPrice * x.qty - x.netAmount,
        total: x.netAmount,
      };
    }),
  );
}

/** Một khách có hồ sơ, cho hóa đơn mẫu của quầy (qa/fakeQuay.ts). */
export function khachCuaQuay(i: number): { customerId: string; name: string; phone: string } | undefined {
  const c = CUSTOMERS[i];
  return c === undefined ? undefined : { customerId: c.id, name: c.fullName, phone: c.phones[0] ?? "" };
}

/**
 * Hóa đơn bán tại quầy hay phiếu trả tại quầy của khách có hồ sơ (docs/plan/kenh-ban.md, việc A8): tính vào số lần mua,
 * tổng mua và Lịch sử mua hàng như đơn Thành công. Khách lẻ không có hồ sơ nên không ghi gì. `total` của dòng trả là số âm.
 */
export function recordCounter(
  customerId: string,
  doc: { type: CustomerPurchase["type"]; at: string; code: string; orderId: string; orderCode: string },
  lines: readonly {
    variantId: string;
    sku: string;
    name: string;
    color: string;
    size: string;
    qty: number;
    unitPrice: number;
    total: number;
  }[],
) {
  addPurchases(
    customerId,
    lines.map((l): CustomerPurchase => ({
      ...doc,
      variantId: l.variantId,
      sku: l.sku,
      productName: `${l.name} - ${l.color} / ${l.size}`,
      color: l.color,
      size: l.size,
      quantity: l.qty,
      unitPrice: l.unitPrice,
      ...(doc.type === "sale" ? { discount: l.qty * l.unitPrice - l.total } : {}),
      total: l.total,
    })),
  );
}

const fold = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/gu, "d").toLowerCase();

/** Ô tìm như máy chủ: mã đúng; SĐT đúng cả số hay đúng đuôi; tên chứa đủ mọi từ. */
function found(c: CustomerRow, text: string): boolean {
  if (text === "") return true;
  if (/^KH\d+$/iu.test(text)) return c.code === text.toUpperCase();
  const digits = text.replace(/[\s.+-]/gu, "");
  if (/^\d+$/u.test(digits)) {
    const phone = normPhone(text);
    return c.phones.some((p) => (phone === null ? normPhone(p)?.endsWith(digits) === true : normPhone(p) === phone));
  }
  const name = fold(c.fullName);
  return fold(text)
    .split(/\s+/u)
    .every((w) => name.includes(w));
}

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
export function khachGia(method: string, url: URL, body: Record<string, unknown>, idem?: string): Answer | undefined {
  if (method === "GET") return answer(method, url, body);
  const key = idem === undefined ? undefined : `${method} ${url.pathname} ${idem}`;
  const seen = key === undefined ? undefined : SEEN.get(key);
  if (seen !== undefined) return seen;
  const r = answer(method, url, body);
  // Chụp lại: hồ sơ còn đổi tiếp sau câu trả lời này.
  if (key !== undefined && r !== undefined && r.status < 500) SEEN.set(key, structuredClone(r));
  return r;
}

function answer(method: string, url: URL, body: Record<string, unknown>): Answer | undefined {
  const path = url.pathname.replace("/api/v1", "");
  const ok = (b: unknown, status = 200) => ({ status, body: b });
  const order = /^\/orders\/(0195f3b2-0013-[0-9a-f-]+)(\/timeline)?$/u.exec(path);
  if (order !== null && method === "GET") {
    if (order[2] !== undefined) return ok({ items: [] });
    const found = orderOf(order[1] ?? "");
    return found === undefined ? undefined : ok(found);
  }
  if (method === "POST" && path === "/orders") {
    shareWithOrders(body.customerId);
    return undefined; // fakeDon tạo đơn
  }
  if (method === "POST" && path === "/gia/hang") {
    const moved = donGia(method, url, body);
    if (moved?.status === 200 && body.to === "delivered") recordDelivery(moved.body as Order);
    return moved;
  }
  if (method === "POST" && path === "/customers") return createCustomer(body);
  const remove = /^\/customers\/([^/]+)\/(delete|restore)$/u.exec(path);
  if (remove !== null && method === "POST") {
    const i = CUSTOMERS.findIndex((c) => c.id === remove[1]);
    return softDelete(i, remove[2] ?? "", body);
  }
  if (method === "GET" && path === "/deleted-customers") {
    const items = [...GONE].sort((a, b) => b[1].at - a[1].at).flatMap(([i, g]) => deletedItem(i, g.at) ?? []);
    return ok(items.slice(0, 200));
  }
  const write = /^\/customers\/([^/]+)(?:\/(addresses|identities)(?:\/([^/]+))?)?$/u.exec(path);
  if (write !== null && method !== "GET") {
    const i = CUSTOMERS.findIndex((c) => c.id === write[1]);
    return writeCustomer(method, i, write[2] ?? "", write[3], body);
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
      if (GONE.has(i)) return fail(404, "not_found");
      const text = typeof body.body === "string" ? body.body : "";
      const actor = { id: "0195f3b2-0000-7000-8000-000000000001", name: "Quyên" };
      const createdAt = new Date().toISOString();
      const id = `note-${String(i)}-${createdAt}`;
      timelineOf(i).unshift({ at: createdAt, kind: "note", refId: id, actor, note: text });
      return ok({ id, body: text, author: actor, createdAt }, 201);
    }
    if (method !== "GET") return undefined;
    if (one[2] === undefined) {
      const d = detailOf(i, c);
      const { deliveredCount, returnedCount } = d.stats;
      return ok({
        ...d,
        ...diemCuaKhach(d.id),
        stats: { ...d.stats, orderCount: deliveredCount + returnedCount + openOrders(d.id) },
      });
    }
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
    const count = (r: Ranges) => live().filter((c) => matches(c, r)).length;
    return ok({
      total: live().length,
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
    const bounds = [
      ["purchasesFrom", "purchasesTo"],
      ["cycleFrom", "cycleTo"],
      ["idleFrom", "idleTo"],
    ] as const;
    if (bounds.some(([from, to]) => (num(from) ?? 0) > (num(to) ?? Infinity))) return fail(400, "invalid_input");
    const text = (q.get("q") ?? "").trim();
    if (text !== "" && !searchable(text)) return fail(422, "query_too_short");
    const code = (q.get("code") ?? "").toUpperCase();
    const levelId = q.get("levelId");
    const hits = live().filter(
      (c) =>
        matches(c, ranges) &&
        (code === "" || c.code === code) &&
        found(c, text) &&
        (levelId === null || hangCuaKhach(c.id) === levelId),
    );
    const at = Number(q.get("cursor") ?? "0");
    const end = at + Number(q.get("limit") ?? "50");
    return ok({
      items: hits.slice(at, end).map((c) => ({ ...c, ...diemCuaKhach(c.id) })),
      total: hits.length,
      ...(end < hits.length ? { nextCursor: String(end) } : {}),
    });
  }
  return undefined;
}
