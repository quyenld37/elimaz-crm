// API giả (fetch) và cách dựng cho test vitest của màn Khách. Chỉ test nhập tệp này. Trả đúng kiểu của client sinh.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { clearDialogs, clearToasts } from "../../ui";
import type {
  ChannelAccount,
  Customer,
  CustomerCounts,
  CustomerSegmentSettings,
  DeletedItem,
  CustomerImport,
  CustomerListItem,
  CustomerTag,
  CustomerTagRule,
  Feedback,
  Grant,
  MergeCandidate,
  Me,
  TimelineItem,
} from "../../api";
import { NOT_FOUND, bodyOf, page, renderScreens, reply, type Write } from "../../app/screenTestkit";
import { screens } from "./route";

/** Hộp thoại trong jsdom: dùng chung bản của màn Đơn. */
import { stubDialog } from "../don/donTestkit";
export { stubDialog };

export const C1 = "0195f3b2-0000-7000-8000-00000000c001";
export const C2 = "0195f3b2-0000-7000-8000-00000000c002";
export const C3 = "0195f3b2-0000-7000-8000-00000000c003";
export const T1 = "0195f3b2-0000-7000-8000-00000000a001";
export const T2 = "0195f3b2-0000-7000-8000-00000000a002";
export const T3 = "0195f3b2-0000-7000-8000-00000000a003";
export const M1 = "0195f3b2-0000-7000-8000-00000000b001";
export const M2 = "0195f3b2-0000-7000-8000-00000000b002";
export const ME = "0195f3b2-0000-7000-8000-0000000000e1";
export const IMP = "0195f3b2-0000-7000-8000-00000000f001";
export const FILE = "0195f3b2-0000-7000-8000-00000000f101";

export const LONG_COMPANY = "Công ty TNHH Thương mại Dịch vụ Thời trang Hoàng Gia Minh Châu";

export const STATS = {
  orderCount: 12,
  deliveredCount: 9,
  returnedCount: 2,
  totalSpent: 8_450_000,
  lastOrderAt: "2026-11-18T07:31:00Z",
  returnRateBp: 1818,
};

export const COUNTS: CustomerCounts = {
  total: 4511,
  common: 2300,
  lapsed: 640,
  frequent: 312,
  bigSpender: 55,
  prospect: 1204,
  tags: [{ tagId: T2, count: 27 }],
  thresholds: { frequentMinDelivered: 3, bigSpendMin: 5_000_000, lapsedDays: 90 },
};

export function listItem(p: Partial<CustomerListItem> = {}): CustomerListItem {
  return {
    id: C1,
    code: "KH000231",
    fullName: "Trần Thị Thu Hà",
    phones: ["+84912345678"],
    stats: STATS,
    ...p,
  };
}

export const TAG_QUEN: CustomerTag = { id: T1, name: "Khách quen", color: "gray", version: 1 };
export const TAG_HOAN: CustomerTag = { id: T2, name: "Hay hoàn", color: "red", version: 2 };
export const TAG_SI: CustomerTag = { id: T3, name: "Khách sỉ", color: "blue", version: 1 };

export function customer(p: Partial<Customer> = {}): Customer {
  return {
    id: C1,
    rootId: C1,
    code: "KH000231",
    fullName: "Trần Thị Thu Hà",
    lifecycle: "customer",
    birthday: "1990-08-12",
    stats: STATS,
    memberIds: [C1, C3],
    identities: [
      {
        id: "i1",
        customerId: C1,
        kind: "phone",
        value: "+84912345678",
        source: "order",
        createdAt: "2026-03-01T00:00:00Z",
      },
      {
        id: "i2",
        customerId: C3,
        kind: "phone",
        value: "+84355999000",
        source: "staff",
        createdAt: "2026-04-01T00:00:00Z",
      },
      {
        id: "i3",
        customerId: C1,
        kind: "fb_psid",
        scope: "page-1",
        value: "psid-123",
        source: "chat",
        createdAt: "2026-04-01T00:00:00Z",
      },
    ],
    addresses: [
      {
        id: "a1",
        customerId: C1,
        isDefault: true,
        version: 1,
        address: {
          name: "Trần Thị Thu Hà",
          phone: "+84912345678",
          line: "Số 12 ngõ 68 Trần Thái Tông",
          provinceName: "Hà Nội",
          wardName: "Phường Cầu Giấy",
        },
      },
    ],
    tags: [
      { tag: TAG_QUEN, source: "staff" },
      { tag: TAG_HOAN, source: "rule" },
    ],
    version: 4,
    createdAt: "2026-03-01T00:00:00Z",
    ...p,
  };
}

export const grantsOf = (...perms: string[]): Grant[] =>
  ["customer.read", ...perms].map((permission) => ({ permission, scope: { type: "all", id: "" } }));

export interface Fake {
  grants: Grant[];
  list: CustomerListItem[];
  listCalls: URLSearchParams[];
  customers: Map<string, Customer>;
  candidates: MergeCandidate[];
  timeline: TimelineItem[];
  /** Tài khoản kênh của listChannelAccounts (tên Page của mục hội thoại trong dòng thời gian, C7). */
  channels: ChannelAccount[];
  tags: CustomerTag[];
  rules: Map<string, CustomerTagRule>;
  imports: CustomerImport[];
  /** Góp ý: GET /api/v1/feedback trả theo trang limit (con trỏ là vị trí), lọc customerId. */
  feedback: Feedback[];
  feedbackCalls: URLSearchParams[];
  /** Lỗi trả cho mọi lần đọc góp ý (ví dụ 403). */
  feedbackError: { status: number; body: unknown } | null;
  /** Số nhóm khách của countCustomers (Task 573). */
  counts: CustomerCounts;
  /** "Đã xóa" của khách (listDeletedCustomers). */
  deleted: DeletedItem[];
  /** Ngưỡng nhóm khách (getCustomerSegmentSettings); PUT thành công tăng version. */
  segmentSettings: CustomerSegmentSettings;
  writes: Write[];
  /** Đường đọc trả 500 internal (ca lỗi API). */
  failReads: RegExp[];
  /** Trả lần lượt cho mỗi yêu cầu ghi: mã HTTP và thân. Hết thì trả đối tượng hiện tại. */
  replies: { status: number; body: unknown }[];
  /** Khác null: mọi yêu cầu ghi chờ cho tới khi promise này xong (giữ một lần ghi đang chạy để thử khóa nút). */
  gate: Promise<void> | null;
}

const found = (v: unknown) => (v === undefined ? reply(NOT_FOUND, 404) : reply(v));

type Handler = (m: RegExpExecArray, q: URLSearchParams) => Response;

/** Đường đọc của API giả: mẫu đường dẫn → trả lời (đường đầu tiên khớp thắng). */
function readRoutes(fake: Fake): [RegExp, Handler][] {
  return [
    [/^\/api\/v1\/me$/, () => reply({ userId: ME, email: "sale@elimaz.vn", grants: fake.grants } satisfies Me)],
    [
      /^\/api\/v1\/customers$/,
      (_m, q) => {
        fake.listCalls.push(q);
        const term = q.get("q");
        const items = term === null ? fake.list : search(fake.list, term);
        return reply({ items: q.get("tagId") === null ? items : items.slice(0, 1) });
      },
    ],
    [/^\/api\/v1\/customers\/counts$/, () => reply(fake.counts)],
    [/^\/api\/v1\/deleted-customers$/, () => reply(fake.deleted)],
    [/^\/api\/v1\/customer-segment-settings$/, () => reply(fake.segmentSettings)],
    [/^\/api\/v1\/customers\/[^/]+\/timeline$/, () => reply({ items: fake.timeline })],
    [/^\/api\/v1\/customers\/[^/]+\/merge-candidates$/, () => reply({ items: fake.candidates })],
    [/^\/api\/v1\/customers\/([^/]+)$/, (m) => found(fake.customers.get(m[1] ?? ""))],
    [/^\/api\/v1\/customer-tags$/, () => reply({ items: fake.tags })],
    [/^\/api\/v1\/channels$/, () => reply({ items: fake.channels })],
    [
      /^\/api\/v1\/feedback$/,
      (_m, q) => {
        fake.feedbackCalls.push(q);
        if (fake.feedbackError !== null) return reply(fake.feedbackError.body, fake.feedbackError.status);
        const cust = q.get("customerId");
        return reply(page(cust === null ? fake.feedback : fake.feedback.filter((f) => f.customerId === cust), q));
      },
    ],
    [/^\/api\/v1\/customer-tags\/([^/]+)\/rule$/, (m) => found(fake.rules.get(m[1] ?? ""))],
    [
      /^\/api\/v1\/customer-imports\/[^/]+$/,
      () => found(fake.imports.length > 1 ? fake.imports.shift() : fake.imports[0]),
    ],
  ];
}

/** Trả lời mặc định cho yêu cầu ghi (khi không có câu trả lời xếp sẵn trong fake.replies). */
function writeReply(fake: Fake, p: string): Response {
  if (p === "/api/v1/files/uploads") {
    return reply({ fileId: FILE, putUrl: "https://kho.test/put", headers: {}, expiresAt: "2026-11-19T02:00:00Z" }, 201);
  }
  if (p.startsWith("/api/v1/files/")) return reply({ id: FILE, status: "ready" });
  if (p === "/api/v1/customer-imports") return reply({ importId: IMP }, 202);
  if (p === "/api/v1/customer-segment-settings")
    return reply({ ...fake.segmentSettings, version: fake.segmentSettings.version + 1 });
  if (/^\/api\/v1\/customers\/[^/]+\/restore$/.test(p)) return reply({}, 200);
  if (p.endsWith("/notes")) {
    return reply({ id: "n1", body: "x", author: { id: ME, name: "Tôi" }, createdAt: "2026-11-19T01:00:00Z" }, 201);
  }
  const id = /^\/api\/v1\/customers\/([^/]+)/.exec(p)?.[1];
  return id === undefined ? reply({}) : found(fake.customers.get(id));
}

const digits = (s: string) => s.replace(/\D/g, "");

/** Tìm giả theo luật của customer.Search: số → đuôi SĐT; chữ → tên (không dấu đơn giản: chứa chuỗi). */
function search(list: CustomerListItem[], q: string): CustomerListItem[] {
  if (/^KH\d+$/i.test(q))
    return list.filter((c) => c.code === q.toUpperCase()).map((c) => ({ ...c, matchedBy: "code" }));
  if (/^[\d\s.+-]+$/.test(q)) {
    const d = digits(q);
    return list
      .filter((c) => c.phones.some((p) => digits(p).endsWith(d)))
      .map((c) => ({ ...c, matchedBy: "phone_tail" as const }));
  }
  return list
    .filter((c) => c.fullName.toLowerCase().includes(q.toLowerCase()))
    .map((c) => ({ ...c, matchedBy: "name" }));
}

export function installFake(): Fake {
  const fake: Fake = {
    grants: grantsOf(),
    list: [],
    listCalls: [],
    customers: new Map(),
    candidates: [],
    timeline: [],
    channels: [],
    tags: [TAG_QUEN, TAG_HOAN, TAG_SI],
    rules: new Map(),
    imports: [],
    feedback: [],
    feedbackCalls: [],
    feedbackError: null,
    counts: COUNTS,
    deleted: [],
    segmentSettings: { frequentMinDelivered: 3, bigSpendMin: 5_000_000, lapsedDays: 90, version: 0 },
    writes: [],
    replies: [],
    gate: null,
    failReads: [],
  };
  const routes = readRoutes(fake);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const url = new URL(req.url);
      const p = url.pathname;
      if (req.method === "GET") {
        if (fake.failReads.some((re) => re.test(p))) return reply({ error: "internal", request_id: "t" }, 500);
        for (const [re, handle] of routes) {
          const m = re.exec(p);
          if (m !== null) return handle(m, url.searchParams);
        }
        return reply(NOT_FOUND, 404);
      }
      const body = await bodyOf(req);
      fake.writes.push({ method: req.method, path: p, key: req.headers.get("Idempotency-Key"), body });
      if (fake.gate !== null) await fake.gate;
      const queued = fake.replies.shift();
      return queued === undefined ? writeReply(fake, p) : reply(queued.body, queued.status);
    }),
  );
  return fake;
}

/** Dựng các màn của route.tsx ở đường `path` (cùng trang đơn giả cho liên kết sang màn Đơn). */
export function renderAt(path: string) {
  return renderScreens(screens, path, [{ path: "/don/:id", element: <p>Trang đơn</p> }]);
}

/** Phần tử thứ i; thiếu thì test hỏng với câu rõ (thay cho ép kiểu hay dấu !). */
export function nth<T>(xs: readonly T[], i: number): T {
  const x = xs[i];
  if (x === undefined) throw new Error(`thiếu phần tử thứ ${String(i)}`);
  return x;
}

/** Đầu mỗi test: hộp thoại giả và API giả mới. */
export function freshFake(): Fake {
  stubDialog();
  return installFake();
}

/** Cuối mỗi test: dọn màn, toast, hộp thoại, đồng hồ giả và API giả. */
export function cleanupKhach() {
  cleanup();
  clearToasts();
  clearDialogs();
  vi.useRealTimers();
  vi.unstubAllGlobals();
}

/** Mở menu Công cụ rồi bấm một mục. */
export async function openTool(name: string) {
  fireEvent.click(await screen.findByRole("button", { name: "Công cụ" }));
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

/** Mở hộp Thêm khách, điền họ tên và một ô nữa, bấm Thêm khách; trả hộp thoại. */
export async function submitAddCustomer(fullName: string, field: string, value: string) {
  fireEvent.click(await screen.findByRole("button", { name: "Thêm khách" }));
  const dlg = screen.getByRole("dialog", { name: "Thêm khách" });
  fireEvent.change(within(dlg).getByLabelText("Họ tên"), { target: { value: fullName } });
  fireEvent.change(within(dlg).getByLabelText(field), { target: { value } });
  fireEvent.click(within(dlg).getByRole("button", { name: "Thêm khách" }));
  return dlg;
}
