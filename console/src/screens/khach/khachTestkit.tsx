// API giả (fetch) và cách dựng cho test vitest của màn Khách, Góp ý. Chỉ test nhập tệp này. Trả đúng kiểu của client sinh.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { vi } from "vitest";
import type {
  Customer,
  CustomerCounts,
  CustomerListItem,
  DeletedItem,
  Feedback,
  Grant,
  Me,
  MergeCandidate,
} from "../../api";
import { screens as feedbackScreens } from "../feedback/route";
import { screens } from "./route";

export const K1 = "0195f3b2-0000-7000-8000-00000000c101";
export const K2 = "0195f3b2-0000-7000-8000-00000000c102";
export const LONG =
  "Nguyễn Thị Phương Thảo Ngọc Bích Hoàng Mai Lan Hương Trang Đài Các Tiểu Thư Khuê Các Đoan Trang Thục Nữ";

export const grantsOf = (...perms: string[]): Grant[] =>
  ["customer.read", ...perms].map((permission) => ({ permission, scope: { type: "all", id: "" } }));

const stats = (orderCount: number, returnedCount: number, totalSpent: number) => ({
  orderCount,
  deliveredCount: orderCount - returnedCount,
  returnedCount,
  totalSpent,
  lastOrderAt: "2026-12-01T03:00:00Z",
  returnRateBp: orderCount === 0 ? 0 : Math.round((returnedCount * 10000) / orderCount),
});

export const ROWS: CustomerListItem[] = [
  {
    id: K1,
    code: "KH000231",
    fullName: LONG,
    phones: ["0912345678", "0988000111"],
    stats: stats(40, 10, 1_250_000_000),
  },
  { id: K2, code: "KH004410", fullName: "Lê Hà My", phones: ["0912345678"], stats: stats(1, 0, 450_000) },
];

export function customerOf(r: CustomerListItem, p: Partial<Customer> = {}): Customer {
  return {
    id: r.id,
    rootId: r.id,
    code: r.code,
    fullName: r.fullName,
    lifecycle: "customer",
    stats: r.stats,
    memberIds: [r.id],
    identities: r.phones.map((v, i) => ({
      id: `${r.id.slice(0, -3)}9${String(i).padStart(2, "0")}`,
      customerId: r.id,
      kind: "phone",
      value: v,
      source: "staff",
      createdAt: "2026-01-01T00:00:00Z",
    })),
    addresses: [],
    tags: [],
    version: 3,
    createdAt: "2026-01-01T00:00:00Z",
    ...p,
  };
}

/** Một nhãn tên dài, chưa có quy tắc (rule trả 404). */
export const TAGS = [
  { id: "0195f3b2-0000-7000-8000-00000000d101", name: `Khách sỉ ${LONG}`.slice(0, 50), color: "teal", version: 2 },
];

export interface Write {
  method: string;
  path: string;
  key: string | null;
  body: unknown;
}

export interface Fake {
  grants: Grant[];
  rows: CustomerListItem[];
  customers: Map<string, Customer>;
  candidates: MergeCandidate[];
  deleted: DeletedItem[];
  feedback: Feedback[];
  listCalls: URLSearchParams[];
  writes: Write[];
  /** Trả lời cho lệnh ghi kế tiếp; hết thì 200 với hồ sơ đầu. */
  replies: { status: number; body: unknown }[];
  listStatus: number;
}

const json = (b: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } }));

const COUNTS = (total: number): CustomerCounts => ({
  total,
  common: 1,
  frequent: 1,
  bigSpender: 1,
  lapsed: 0,
  prospect: 0,
  tags: [],
  thresholds: { frequentMinDelivered: 3, bigSpendMin: 5_000_000, lapsedDays: 90 },
});

export function installFake(): Fake {
  const fake: Fake = {
    grants: grantsOf("customer.write", "customer.merge", "order.create", "order.read", "customer.feedback.read"),
    rows: ROWS,
    customers: new Map(ROWS.map((r) => [r.id, customerOf(r)])),
    candidates: [],
    deleted: [],
    feedback: [],
    listCalls: [],
    writes: [],
    replies: [],
    listStatus: 200,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const url = new URL(req.url);
      const p = url.pathname;
      if (req.method !== "GET") {
        const text = await req.text();
        fake.writes.push({
          method: req.method,
          path: p,
          key: req.headers.get("Idempotency-Key"),
          body: text === "" ? undefined : JSON.parse(text),
        });
        const r = fake.replies.shift() ?? { status: 200, body: fake.customers.get(K1) };
        return json(r.body, r.status);
      }
      if (p === "/api/v1/me") {
        const me: Me = { userId: "0195f3b2-0000-7000-8000-0000000000e1", email: "sale@elimaz.vn", grants: fake.grants };
        return json(me);
      }
      if (p === "/api/v1/customers") {
        fake.listCalls.push(url.searchParams);
        if (fake.listStatus !== 200) return json({ error: "forbidden", request_id: "t" }, fake.listStatus);
        return json({ items: fake.rows });
      }
      if (p === "/api/v1/customers/counts") return json(COUNTS(fake.rows.length));
      if (p === "/api/v1/customer-tags") return json({ items: TAGS });
      if (p === "/api/v1/customer-segment-settings") {
        return json({ frequentMinDelivered: 3, bigSpendMin: 5_000_000, lapsedDays: 90, version: 4 });
      }
      if (/^\/api\/v1\/customer-tags\/[^/]+\/rule$/u.test(p)) return json({ error: "not_found", request_id: "t" }, 404);
      if (p === "/api/v1/deleted-customers") return json(fake.deleted);
      if (p === "/api/v1/feedback/counts") return json({ states: [], total: fake.feedback.length });
      if (p === "/api/v1/feedback") return json({ items: fake.feedback });
      if (p === "/api/v1/orders") return json({ items: [] });
      const m = /^\/api\/v1\/customers\/([^/]+)(\/[a-z-]+)?$/u.exec(p);
      if (m !== null) {
        const id = m[1] ?? "";
        if (m[2] === "/timeline") return json({ items: [] });
        if (m[2] === "/merge-candidates") return json({ items: fake.candidates });
        const c = fake.customers.get(id);
        return c === undefined ? json({ error: "not_found", request_id: "t" }, 404) : json(c);
      }
      return json({ error: "not_found", request_id: "t" }, 404);
    }),
  );
  return fake;
}

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}

export function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          {[...screens, ...feedbackScreens].map((s) => (
            <Route key={s.path} path={s.path} element={s.element} />
          ))}
        </Routes>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
