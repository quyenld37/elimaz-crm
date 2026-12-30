// Hóa đơn điện tử: chữ, luật thuần và lời gọi API dùng chung cho màn Hóa đơn điện tử và phần nằm trong màn Đơn hàng
// (docs/plan/hoa-don-dien-tu.md; máy chủ: docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md). Bộ giả: console/qa/fakeHoaDon.ts.
import type { QueryClient } from "@tanstack/react-query";
import {
  checkInvoiceEntity,
  countInvoiceVariants,
  countInvoices,
  createInvoice as createInvoiceApi,
  createInvoiceName,
  deleteInvoices,
  getInvoice,
  getInvoiceEntity,
  getInvoiceFile,
  getInvoiceSettings,
  getOrderInvoiceBuyer,
  issueInvoices,
  listInvoiceNames,
  listInvoiceProviders,
  listInvoiceVariants,
  listInvoices,
  listOrderInvoices,
  putInvoiceEntity,
  putInvoiceSettings,
  putInvoiceVariantName,
  putOrderInvoiceBuyer,
  rebuildInvoices,
  refreshInvoices,
  unmatchInvoiceVariants,
  updateInvoiceName,
  type InvoiceAction,
  type InvoiceBulkResult,
  type InvoiceEntity,
  type InvoiceEvent,
  type InvoiceReason,
  type InvoiceSettings,
  type InvoiceStatus,
  type ListInvoicesData,
  type ListInvoiceNamesData,
  type ListInvoiceVariantsData,
  type OrderInvoiceBuyer,
  type PutInvoiceEntityRequest,
  type PutInvoiceSettingsRequest,
  type UpdateInvoiceNameRequest,
} from "../api";
import { ApiError, ERROR_MESSAGES, TEXT_UNKNOWN_ERROR, unwrap } from "../app/errors";
import { queryKey } from "../app/queryClient";
import { rangeQuery, type Range } from "./khung/range";
import type { Hue } from "./khung/status";

export type { InvoiceEntity, InvoiceSettings, InvoiceStatus, OrderInvoiceBuyer, PutInvoiceSettingsRequest };

/** Sáu quyền của module (plan việc 11). */
export const INVOICE_PERM = {
  settings: "invoice.settings.manage",
  product: "invoice.product.manage",
  read: "invoice.read",
  create: "invoice.draft.create",
  remove: "invoice.draft.delete",
  issue: "invoice.issue",
} as const;

export const INVOICE_PATH = "/kenh-ban/hoa-don-dien-tu";

// ---------- Chữ trên màn ----------

export const APPLY_MODES = [
  { id: "draft", name: "Tự động xuất hóa đơn nháp" },
  { id: "issue", name: "Tự động phát hành hóa đơn" },
  { id: "manual", name: "Tự chọn thủ công" },
] as const;
export const ZERO_MODES = [
  { id: "show", name: "Hiển thị sản phẩm giá 0đ" },
  { id: "hide", name: "Không hiển thị sản phẩm" },
  { id: "full", name: "Xuất nguyên giá" },
] as const;
export const SHIP_MODES = [
  { id: "none", name: "Không xuất hóa đơn" },
  { id: "spread", name: "Tự động cộng vào giá sản phẩm" },
  { id: "line", name: 'Tự động thêm dòng sản phẩm "Phí vận chuyển"' },
] as const;
export const PAY_MODES = [
  { id: "auto", name: "Tự động theo thông tin thanh toán" },
  { id: "tm", name: "TM" },
  { id: "ck", name: "CK" },
  { id: "tmck", name: "TM / CK" },
] as const;
export const BLOCK_RULES = [
  { id: "noName", name: "Chưa khai báo tên sản phẩm xuất hóa đơn" },
  { id: "noUnit", name: "Sản phẩm chưa có đơn vị tính" },
  { id: "belowCost", name: "Sản phẩm có giá bán nhỏ hơn giá nhập" },
  { id: "negativeStock", name: "Sản phẩm có tồn âm" },
  { id: "zeroTotal", name: "Tổng tiền hóa đơn bằng 0đ" },
] as const;

export const KEYWORDS = ["ORDER_ID", "CUSTOMER_NAME", "CUSTOMER_MOBILE", "CUSTOMER_ADDRESS"] as const;
/** Từ khóa chỉ máy chủ nhận ở ô Số điện thoại (rà soát bảo mật 30/12/2026). */
export const PHONE_KEYWORD = "CUSTOMER_MOBILE";
export const TEXT_PHONE_KEYWORD = `Từ khóa ${PHONE_KEYWORD} chỉ dùng ở ô Số điện thoại`;

/** Lỗi của một ô mẫu người mua ở Cài đặt; `phone`: ô Số điện thoại. */
export function keywordError(text: string, phone: boolean): string | undefined {
  const used = text.match(/\b[A-Z]+_[A-Z_]+\b/gu) ?? [];
  if (used.some((k) => !KEYWORDS.some((x) => x === k))) return "Từ khóa không đúng";
  return !phone && used.some((k) => k === PHONE_KEYWORD) ? TEXT_PHONE_KEYWORD : undefined;
}

export const TABS = [
  { key: "all", text: "Tất cả" },
  { key: "todo", text: "Cần xử lý" },
  { key: "draft", text: "Hóa đơn nháp" },
  { key: "issuing", text: "Đang phát hành" },
  { key: "issued", text: "Đã phát hành" },
  { key: "skipped", text: "Không xuất hóa đơn" },
] as const;
export type InvoiceTab = (typeof TABS)[number]["key"];

export const REASONS: readonly { id: InvoiceReason; label: string }[] = [
  { id: "noUnit", label: "Sản phẩm chưa có đơn vị tính" },
  { id: "belowCost", label: "Sản phẩm có giá bán nhỏ hơn giá nhập" },
  { id: "negativeStock", label: "Sản phẩm có tồn âm" },
  { id: "noName", label: "Sản phẩm chưa ghép nối" },
  { id: "noTaxCode", label: "Hóa đơn gốc chưa có mã cơ quan thuế" },
  { id: "noBuyer", label: "Chưa có thông tin tên người mua" },
  { id: "zeroTotal", label: "Tổng tiền hóa đơn bằng 0đ" },
];
export const ACTIONS: readonly { id: InvoiceAction; label: string }[] = [
  { id: "draft", label: "Nháp" },
  { id: "issue", label: "Phát hành" },
  { id: "adjust", label: "Điều chỉnh" },
];
export const ACTION_TEXT: Readonly<Record<InvoiceAction, string>> = {
  draft: "Nháp",
  issue: "Phát hành",
  adjust: "Điều chỉnh",
};

export const STATUS_TEXT: Readonly<Record<InvoiceStatus, string>> = {
  todo: "Cần xử lý",
  draft: "Nháp",
  issuing: "Đang phát hành",
  issued: "Đã phát hành",
  skipped: "Không xuất hóa đơn",
};
export const STATUS_HUE: Readonly<Record<InvoiceStatus, Hue>> = {
  todo: "red",
  draft: "gray",
  issuing: "sky",
  issued: "green",
  skipped: "gray",
};

const EVENT_TEXT: Readonly<Record<string, string>> = {
  created: "Tạo hóa đơn nháp",
  rebuilt: "Tạo lại hóa đơn",
  issue_requested: "Gửi hãng phát hành",
  issued: "Hãng đã phát hành",
  issue_rejected: "Hãng từ chối",
  issue_not_sent: "Chưa gửi được tới hãng, hóa đơn về nháp",
  issue_unknown: "Chưa rõ kết quả, bấm Cập nhật thông tin",
  tax_code: "Nhận mã cơ quan thuế",
};
/** Một dòng lịch sử thành chữ; loại lạ (màn cũ hơn máy chủ) vẫn có dòng. */
export function eventText(e: InvoiceEvent): string {
  const text = EVENT_TEXT[e.kind] ?? "Cập nhật hóa đơn";
  return e.byName === undefined || e.byName === "" ? text : `${text} · ${e.byName}`;
}

// ---------- Nút theo trạng thái và theo quyền (plan việc 8, 11) ----------

export type InvoiceAct = "issue" | "rebuild" | "refresh" | "remove";
/** Bảng nút theo trạng thái của plan việc 8. Đang phát hành: chỉ còn Cập nhật thông tin. */
const ACTS: Readonly<Record<InvoiceStatus, readonly InvoiceAct[]>> = {
  todo: ["rebuild", "remove"],
  draft: ["issue", "refresh", "remove"],
  issuing: ["refresh"],
  issued: ["refresh"],
  skipped: ["rebuild"],
};
export const ACT_NEED: Readonly<Record<InvoiceAct, string>> = {
  issue: INVOICE_PERM.issue,
  refresh: INVOICE_PERM.issue,
  rebuild: INVOICE_PERM.create,
  remove: INVOICE_PERM.remove,
};
/** Nút của một hóa đơn: theo trạng thái, bỏ nút người xem thiếu quyền. */
export const actsOf = (status: InvoiceStatus, can: (p: string) => boolean): InvoiceAct[] =>
  ACTS[status].filter((a) => can(ACT_NEED[a]));
/** Việc của nút Thao tác (nhiều dòng) mà người xem làm được. */
export const bulkActs = (can: (p: string) => boolean): InvoiceAct[] =>
  (["refresh", "issue", "rebuild", "remove"] as const).filter((a) => can(ACT_NEED[a]));

const BULK_DONE: Readonly<Record<InvoiceAct, string>> = {
  issue: "Đã gửi phát hành",
  rebuild: "Đã tạo lại",
  remove: "Đã xóa",
  refresh: "Đã hỏi hãng về",
};
/** Câu báo sau một lệnh nhiều dòng: làm được mấy, bỏ qua dòng nào và vì sao. */
export function bulkSummary(
  what: InvoiceAct,
  // `deleted`: Tạo lại gặp đơn không còn Thành công thì máy chủ xóa hóa đơn (người có quyền xóa nháp), số này nằm trong
  // `done`. Trường tùy chọn tới khi hợp đồng sinh lại có nó.
  r: InvoiceBulkResult,
): { tone: "success" | "warning" | "error"; title: string; description?: string } {
  const deleted = r.deleted ?? 0;
  const rebuilt = r.done - deleted;
  const done =
    deleted === 0
      ? `${BULK_DONE[what]} ${String(r.done)} hóa đơn`
      : rebuilt > 0
        ? `Đã tạo lại ${String(rebuilt)}, xóa ${String(deleted)} hóa đơn`
        : `Đã xóa ${String(deleted)} hóa đơn`;
  const gone = deleted === 0 ? [] : ["Hóa đơn bị xóa vì đơn không còn ở trạng thái Thành công"];
  if (r.skipped.length === 0) {
    if (what === "refresh") return { tone: "success", title: done, description: "Kết quả hiện sau ít giây." };
    return gone.length === 0
      ? { tone: "success", title: done }
      : { tone: "success", title: done, description: gone[0] };
  }
  const why = r.skipped
    .slice(0, 5)
    .map((s) => `${s.ref === "" ? "Hóa đơn không còn" : s.ref}: ${ERROR_MESSAGES[s.code] ?? TEXT_UNKNOWN_ERROR}`);
  if (r.skipped.length > 5) why.push(`và ${String(r.skipped.length - 5)} hóa đơn nữa`);
  const description = [...gone, ...why].join(" · ");
  return r.done === 0
    ? { tone: "error", title: `Không làm được với ${String(r.skipped.length)} hóa đơn`, description }
    : { tone: "warning", title: `${done}, bỏ qua ${String(r.skipped.length)}`, description };
}

// ---------- Tự đọc lại ----------

export const POLL_FAST_MS = 4000;
export const POLL_SLOW_MS = 30_000;
/**
 * Nhịp tự đọc lại danh sách, chi tiết hóa đơn. Còn dòng Đang phát hành: 4 giây trong lúc `fastUntil` chưa qua, sau đó
 * 30 giây (hãng chưa trả lời có thể kéo dài). Không còn dòng nào đang phát hành: dừng, trừ khi vừa bấm Cập nhật thông
 * tin (`watchUntil`, kết quả về sau).
 */
export function pollMs(p: { issuing: boolean; now: number; fastUntil: number; watchUntil: number }): number | false {
  if (p.now < p.watchUntil) return POLL_FAST_MS;
  if (!p.issuing) return false;
  return p.now < p.fastUntil ? POLL_FAST_MS : POLL_SLOW_MS;
}

/**
 * Nhịp hỏi lại pháp nhân: đang kiểm kết nối, hoặc vừa bấm Kiểm tra kết nối mà lần kiểm chưa có kết quả mới
 * (`waitingFrom` là `lastCheckAt` lúc bấm; quá `until` thì thôi).
 */
export function entityPollMs(
  e: Pick<InvoiceEntity, "status" | "lastCheckAt"> | null | undefined,
  wait: { from: string; until: number } | undefined,
  now: number,
): number | false {
  if (e === null || e === undefined) return false;
  if (e.status === "checking") return 2500;
  return wait !== undefined && now < wait.until && (e.lastCheckAt ?? "") === wait.from ? 2500 : false;
}

/** Nhãn trạng thái của pháp nhân. */
export function entityBadge(e: Pick<InvoiceEntity, "active" | "status">): { hue: Hue; text: string } {
  if (!e.active) return { hue: "gray", text: "Không hoạt động" };
  switch (e.status) {
    case "active":
      return { hue: "green", text: "Hoạt động" };
    case "checking":
      return { hue: "sky", text: "Đang kiểm tra kết nối" };
    case "auth_failed":
      return { hue: "red", text: "Hãng không nhận tài khoản" };
    case "draft":
      return { hue: "amber", text: "Chưa có mật khẩu hãng" };
  }
}

// ---------- Bộ lọc ngày ----------

export const DAY_RANGES: readonly Range[] = ["today", "yesterday", "7d", "30d"];
export const asRange = (v: string | null, fallback: Range): Range =>
  v === "all" ? "all" : (DAY_RANGES.find((r) => r === v) ?? fallback);

/** Ba ô lọc ngày thành tham số của listInvoices. `today`: 0 giờ hôm nay, giờ Việt Nam. */
export function dayFilters(f: { sold: Range; created: Range; issued: Range }, today: number) {
  const [s, c, i] = [rangeQuery(f.sold, today), rangeQuery(f.created, today), rangeQuery(f.issued, today)];
  return {
    ...(s.createdFrom === undefined ? {} : { soldFrom: s.createdFrom }),
    ...(s.createdTo === undefined ? {} : { soldTo: s.createdTo }),
    ...(c.createdFrom === undefined ? {} : { createdFrom: c.createdFrom }),
    ...(c.createdTo === undefined ? {} : { createdTo: c.createdTo }),
    ...(i.createdFrom === undefined ? {} : { issuedFrom: i.createdFrom }),
    ...(i.createdTo === undefined ? {} : { issuedTo: i.createdTo }),
  };
}

// ---------- Thông tin xuất hóa đơn của đơn ----------

export const NO_BUYER: OrderInvoiceBuyer = {
  wantsInvoice: false,
  kind: "company",
  name: "",
  taxCode: "",
  address: "",
  receiver: "",
  phone: "",
  email: "",
};

/** Lỗi từng ô của tab Xuất hóa đơn; khách không lấy hóa đơn thì không xét. SĐT còn dấu * là số đang che. */
export function buyerErrors(d: OrderInvoiceBuyer) {
  if (!d.wantsInvoice) return {};
  const tax = d.taxCode.trim();
  return {
    taxCode:
      tax === ""
        ? d.kind === "person"
          ? undefined
          : "Nhập mã số thuế"
        : /^(\d{10}|\d{13})$/u.test(tax)
          ? undefined
          : "Mã số thuế gồm 10 hoặc 13 chữ số",
    name: d.name.trim() === "" ? "Nhập tên trên hóa đơn" : undefined,
    address: d.address.trim() === "" ? "Nhập địa chỉ" : undefined,
    phone: d.phone.includes("*") ? ERROR_MESSAGES.phone_masked : undefined,
    email: d.email.trim() === "" || /^\S+@\S+\.\S+$/u.test(d.email.trim()) ? undefined : "Email chưa đúng",
  };
}

/** Bản gửi máy chủ: bỏ khoảng trắng đầu cuối. */
export const cleanBuyer = (d: OrderInvoiceBuyer): OrderInvoiceBuyer => ({
  ...d,
  name: d.name.trim(),
  taxCode: d.taxCode.trim(),
  address: d.address.trim(),
  receiver: d.receiver.trim(),
  phone: d.phone.trim(),
  email: d.email.trim(),
});

// ---------- Lời gọi API ----------

const key = (...parts: unknown[]) => queryKey("invoice", ...parts);
/** Mọi dữ liệu hóa đơn điện tử đang mở đọc lại. */
export const reloadInvoices = (qc: QueryClient) => qc.invalidateQueries({ queryKey: key() });

const entityKey = key("entity");
export const reloadEntity = (qc: QueryClient) => qc.invalidateQueries({ queryKey: entityKey });
/** Quyền invoice.settings.manage. Shop chưa có pháp nhân (404 invoice_entity_missing) → null. */
export const entityQuery = {
  queryKey: entityKey,
  queryFn: async (): Promise<InvoiceEntity | null> => {
    try {
      return await unwrap(getInvoiceEntity());
    } catch (e) {
      if (e instanceof ApiError && e.code === "invoice_entity_missing") return null;
      throw e;
    }
  },
  // Trạng thái đổi ở việc nền (kiểm kết nối, hãng không nhận tài khoản lúc phát hành): vào màn là đọc lại.
  staleTime: 0,
};
export const providersQuery = {
  queryKey: key("providers"),
  queryFn: () => unwrap(listInvoiceProviders()),
};
export const saveEntity = (k: string, body: PutInvoiceEntityRequest) =>
  unwrap(putInvoiceEntity({ body, headers: { "Idempotency-Key": k } }));
export const checkEntity = (k: string) => unwrap(checkInvoiceEntity({ headers: { "Idempotency-Key": k } }));

export const settingsQuery = {
  queryKey: key("settings"),
  queryFn: () => unwrap(getInvoiceSettings()),
};
/** Thân lưu không có skipVariants: tên sản phẩm "không tạo hóa đơn" máy chủ chỉ trả, không nhận. */
export const saveSettings = (k: string, body: PutInvoiceSettingsRequest) =>
  unwrap(putInvoiceSettings({ body, headers: { "Idempotency-Key": k } }));

type NameQuery = NonNullable<ListInvoiceNamesData["query"]>;
export const namesQuery = (query: NameQuery) => ({
  queryKey: key("names", query),
  queryFn: () => unwrap(listInvoiceNames({ query })),
});
/** Các tên đang Hoạt động cho ô chọn trên dòng ghép và ô lọc (tối đa 200 tên của máy chủ). */
export const activeNamesQuery = namesQuery({ active: true, limit: 200 });
export const addName = (k: string, body: { name: string; active: boolean }) =>
  unwrap(createInvoiceName({ body, headers: { "Idempotency-Key": k } }));
export const editName = (k: string, body: UpdateInvoiceNameRequest & { id: string }) => {
  const { id, ...rest } = body;
  return unwrap(updateInvoiceName({ path: { id }, body: rest, headers: { "Idempotency-Key": k } }));
};

type VariantQuery = NonNullable<ListInvoiceVariantsData["query"]>;
export const variantsQuery = (query: VariantQuery) => ({
  queryKey: key("variants", query),
  queryFn: () => unwrap(listInvoiceVariants({ query })),
});
export const variantCountsQuery = {
  queryKey: key("variants", "counts"),
  queryFn: () => unwrap(countInvoiceVariants()),
};
export const matchVariant = (k: string, body: { variantId: string; nameId: string }) =>
  unwrap(
    putInvoiceVariantName({
      path: { variantId: body.variantId },
      body: { nameId: body.nameId },
      headers: { "Idempotency-Key": k },
    }),
  );
export const unmatchVariants = (k: string, body: { variantIds: string[] }) =>
  unwrap(unmatchInvoiceVariants({ body, headers: { "Idempotency-Key": k } }));

export type InvoiceListQuery = NonNullable<ListInvoicesData["query"]>;
export const invoicesQuery = (query: InvoiceListQuery) => ({
  queryKey: key("list", query),
  queryFn: () => unwrap(listInvoices({ query })),
});
export const invoiceCountsQuery = {
  queryKey: key("counts"),
  queryFn: () => unwrap(countInvoices()),
};
export const invoiceQuery = (id: string) => ({
  queryKey: key("one", id),
  queryFn: () => unwrap(getInvoice({ path: { id } })),
});

// Hàm, không phải hằng: file test giả `../api` thiếu mấy lời gọi này vẫn nạp được module.
const bulkApi = (what: InvoiceAct) =>
  ({ issue: issueInvoices, rebuild: rebuildInvoices, refresh: refreshInvoices, remove: deleteInvoices })[what];
/** Một lệnh nhiều dòng (tối đa 100 mã); dòng không hợp lệ nằm ở `skipped` kèm mã lỗi, không làm hỏng cả lệnh. */
export const bulkInvoices = (k: string, body: { what: InvoiceAct; ids: string[] }) =>
  unwrap(bulkApi(body.what)({ body: { ids: body.ids }, headers: { "Idempotency-Key": k } }));

/** Tạo nháp từ đơn Thành công; đơn đã có hóa đơn thì trả hóa đơn đó. */
export const createInvoice = (k: string, body: { orderId: string }) =>
  unwrap(createInvoiceApi({ body, headers: { "Idempotency-Key": k } }));

/** Tệp PDF hãng giữ. Chưa phát hành → 409; hãng không trả → 502; thiếu quyền xem SĐT mà hóa đơn có SĐT → 403. */
export const invoiceFile = (id: string) => unwrap(getInvoiceFile({ path: { id }, parseAs: "blob" }));

export const orderInvoicesQuery = (orderId: string) => ({
  queryKey: key("order", orderId),
  queryFn: () => unwrap(listOrderInvoices({ path: { id: orderId } })),
});
export const orderBuyerQuery = (orderId: string) => ({
  queryKey: key("buyer", orderId),
  queryFn: () => unwrap(getOrderInvoiceBuyer({ path: { id: orderId } })),
});
export const saveOrderBuyer = (k: string, body: { orderId: string; buyer: OrderInvoiceBuyer }) =>
  unwrap(putOrderInvoiceBuyer({ path: { id: body.orderId }, body: body.buyer, headers: { "Idempotency-Key": k } }));
