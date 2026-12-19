// API giả (fetch) và cách dựng cho test vitest của màn Đơn. Chỉ test nhập tệp này. Trả đúng kiểu của client sinh.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { expect, vi } from "vitest";
import type {
  FulfillmentSettings,
  DeliveryStats,
  Grant,
  Me,
  Order,
  OrderCounts,
  OrderGroup,
  OrderDuplicate,
  OrderItem,
  OrderLabel,
  OrderListItem,
  OrderPackStep,
  Payment,
  RefundObligation,
  Return,
  Shipment,
  ShippingQuote,
  StaffMember,
  TimelineItem,
  TrafficSource,
  VariantSearchHit,
} from "../../api";
import { LABEL_ORDER } from "./labels";

const SETTINGS: FulfillmentSettings = {
  stuckHours: {},
  callbackDeadlineHours: 24,
  pollMinutes: {},
  defaultWeightGramsPerItem: 300,
  quoteValidMinutes: 30,
  returnRisk: { watchMinReturned: 1, highMinReturned: 2, highRateBp: 3000 },
  codOverdueDays: 14,
  agedDays: { held: 20, inTransit: 180 },
  version: 1,
};
import { screens } from "./route";

// Bảng nhóm của MÁY CHỦ (orderview.Groups(), Task 635) cho máy chủ giả: màn không giữ bảng này, chỉ test mới cần.
const FAKE_GROUPS: { group: OrderGroup; labels: OrderLabel[] }[] = [
  { group: "confirm", labels: ["draft", "new", "awaiting_discount_approval", "awaiting_customer", "out_of_stock"] },
  { group: "pack", labels: ["confirmed", "packing", "packed", "sending", "awaiting_pickup"] },
  { group: "ship", labels: ["shipping", "delivery_failed"] },
  { group: "done", labels: ["delivered"] },
  { group: "returns", labels: ["returning", "returned"] },
  { group: "cancel", labels: ["cancel_requested", "cancelled"] },
];
/** Ô con của tab Đóng gói như orderview.PackStepOf (Task 693). */
function fakePackStep(o: OrderListItem): OrderPackStep | undefined {
  if (o.label === "awaiting_pickup") return o.packingStatus === "packed" ? "to_pickup" : "to_pack";
  return FAKE_GROUPS[1]?.labels.includes(o.label) === true ? "to_send" : undefined;
}
const FAKE_ATTENTION: ReadonlySet<OrderLabel> = new Set([
  "awaiting_discount_approval",
  "out_of_stock",
  "delivery_failed",
  "cancel_requested",
]);

export const O1 = "0195f3b2-0000-7000-8000-00000000d001";
export const O2 = "0195f3b2-0000-7000-8000-00000000d002";
export const O3 = "0195f3b2-0000-7000-8000-00000000d003";
export const C1 = "0195f3b2-0000-7000-8000-00000000c001";
export const V1 = "0195f3b2-0000-7000-8000-00000000b001";
export const V2 = "0195f3b2-0000-7000-8000-00000000b002";
export const V3 = "0195f3b2-0000-7000-8000-00000000b003";
export const I1 = "0195f3b2-0000-7000-8000-00000000e001";
export const I2 = "0195f3b2-0000-7000-8000-00000000e002";
export const R1 = "0195f3b2-0000-7000-8000-00000000a101";
export const R2 = "0195f3b2-0000-7000-8000-00000000a102";
export const S_ZALO = "0195f3b2-0000-7000-8000-00000000f002";
export const ME = "0195f3b2-0000-7000-8000-0000000000e1";
export const U2 = "0195f3b2-0000-7000-8000-0000000000e2";

export const LONG_COMPANY = "Công ty TNHH Thương mại Dịch vụ Thời trang Hoàng Gia Minh Châu";

export const SOURCES: TrafficSource[] = [
  { id: S_ZALO, name: "Zalo", active: true, position: 1, version: 1 },
  {
    id: "0195f3b2-0000-7000-8000-00000000f001",
    key: "manual",
    name: "Nhập tay",
    active: true,
    position: 2,
    version: 1,
  },
];

export function listItem(p: Partial<OrderListItem> = {}): OrderListItem {
  return {
    id: O1,
    code: "DH0001236",
    label: "new",
    status: "new",
    customerId: C1,
    customerName: "Trần Thị Thu Hà",
    shipPhone: "+84987654321",
    grandTotal: 1_800_000,
    codAmount: 1_800_000,
    itemCount: 4,
    trafficSourceId: S_ZALO,
    careBy: { id: ME, name: "Phạm Thu Trang" },
    createdAt: "2026-11-18T07:31:00Z",
    duplicateSuspect: false,
    ...p,
  };
}

export function orderItem(p: Partial<OrderItem> = {}): OrderItem {
  return {
    id: I1,
    position: 1,
    variantId: V1,
    sku: "DAM0123-BE-M",
    name: "Đầm maxi lụa Hàn",
    qty: 3,
    unitPrice: 690_000,
    netAmount: 1_860_000,
    lineDiscount: 210_000,
    ...p,
  };
}

const ALL_SCOPE = {
  lines: true,
  discounts: true,
  coupon: true,
  address: true,
  shipping: true,
  carrierNote: true,
  careBy: true,
  trafficSource: true,
};
export const CARE_ONLY = {
  lines: false,
  discounts: false,
  coupon: false,
  address: false,
  shipping: false,
  carrierNote: false,
  careBy: true,
  trafficSource: false,
};

export function order(p: Partial<Order> = {}): Order {
  return {
    id: O1,
    code: "DH0001235",
    status: "new",
    label: "new",
    version: 3,
    customerId: C1,
    customer: {
      id: C1,
      rootId: C1,
      code: "KH000877",
      fullName: LONG_COMPANY,
      stats: {
        orderCount: 23,
        deliveredCount: 21,
        returnedCount: 1,
        totalSpent: 96_400_000,
        lastOrderAt: "2026-11-18T06:05:00Z",
        returnRateBp: 500,
      },
    },
    subtotal: 2_070_000,
    lineDiscountTotal: 210_000,
    orderDiscount: 0,
    couponDiscount: 0,
    discountTotal: 210_000,
    shippingFee: 0,
    grandTotal: 1_860_000,
    prepaidTotal: 0,
    codAmount: 1_860_000,
    createdAt: "2026-11-18T06:05:00Z",
    createdBy: { id: U2, name: "Lê Văn Đức" },
    careBy: { id: U2, name: "Lê Văn Đức" },
    channel: "manual",
    trafficSourceId: S_ZALO,
    shipAddress: {
      name: "Chị Châu",
      phone: "+84903111222",
      line: "Tầng 3, 45 Lê Lợi",
      provinceCode: "79",
      provinceName: "TP. Hồ Chí Minh",
      wardCode: "26734",
      wardName: "Phường Bến Thành",
    },
    addressComplete: true,
    carrierNote: "Hàng sỉ, kiểm số lượng khi nhận.",
    items: [orderItem()],
    editScope: ALL_SCOPE,
    returns: [],
    ...p,
  };
}

export const grantsOf = (...perms: string[]): Grant[] =>
  ["order.read", "customer.read", "catalog.read", ...perms].map((permission) => ({
    permission,
    scope: { type: "all", id: "" },
  }));

export interface Write {
  method: string;
  path: string;
  key: string | null;
  body: Record<string, unknown>;
}

export interface Fake {
  grants: Grant[];
  list: OrderListItem[];
  listNextCursor: string | undefined;
  listCalls: URLSearchParams[];
  /** Tham số của mỗi lần đếm đơn theo nhãn (countOrders); số đếm tính từ `list` theo nhãn khi `counts` để trống. */
  countCalls: URLSearchParams[];
  counts: OrderCounts | undefined;
  orders: Map<string, Order>;
  getCalls: string[];
  timeline: TimelineItem[];
  timelineCalls: number;
  returns: Map<string, Return>;
  duplicates: OrderDuplicate[];
  writes: Write[];
  /** Trả lần lượt cho mỗi yêu cầu ghi: mã HTTP và thân. Hết thì 200 (201 cho tạo) với đơn hiện tại hay phiếu. */
  replies: { status: number; body: unknown }[];
  /** Có thì mọi yêu cầu ghi chờ lời hứa này rồi mới trả (giữ một lần ghi "đang chạy" trong test). */
  gate: Promise<void> | undefined;
  /** Có thì mỗi lần đọc một đơn (getOrder) chờ lời hứa này (giữ đơn "đang tải" trong test). */
  readGate: Promise<void> | undefined;
  /** Có thì mỗi lần đọc danh sách đơn chờ lời hứa này (giữ danh sách "đang tải" trong test). */
  listGate: Promise<void> | undefined;
  /** Có thì đọc danh sách, số đếm trả mã lỗi này (403: người xem không còn quyền). */
  listError: number | undefined;
  returnWarningDays: number;
  /** Kết quả tìm biến thể (ô thêm sản phẩm của hộp thoại đổi hàng); mặc định rỗng. */
  variantHits: VariantSearchHit[];
  /** Số lần gọi /api/v1/coupon-check (kiểm mã trước khi lưu). */
  couponChecks: number;
  /** Mức nhận/hoàn của khách (getCustomerDeliveryStats); null → 404 (huy hiệu không hiện). */
  deliveryStats: DeliveryStats | null;
  /** Phiếu thu, cọc, hoàn của đơn (listOrderPayments, Task 138); null → 403 như người thiếu cash.payments.record. */
  payments: Payment[] | null;
  /** Nghĩa vụ hoàn (listRefundObligations, Task 524): lọc theo orderId của truy vấn; null → 403. */
  obligations: RefundObligation[] | null;
  /** Tham số truy vấn của mỗi lần đọc nghĩa vụ hoàn. */
  obligationCalls: URLSearchParams[];
  /** Vận đơn hiện hành của đơn (getShipment); null → 404 (hộp hủy dùng câu chung). */
  shipment: Shipment | null;
  /** Báo phí gần nhất theo mã đơn (listShippingQuotes, mọi requestId); không có → rỗng. */
  quotes: Map<string, ShippingQuote[]>;
  /** Vận đơn của đơn theo mã đơn (listOrderShipments, mới nhất trước). */
  orderShipments: Map<string, Shipment[]>;
  /** Có thì tạo vận đơn (createShipment) trả mã lỗi này (409 quote_stale: giá đã cũ). */
  shipError: { status: number; code: string } | undefined;
}

export const WH1 = "0195f3b2-0000-7000-8000-0000000000a1";
export const A_SPX = "0195f3b2-0000-7000-8000-00000000ac09";
export const SH1 = "0195f3b2-0000-7000-8000-00000000af01";

/** Báo phí SPX còn hạn 25 phút, phí 32.000 đ. */
export function spxQuote(p: Partial<ShippingQuote> = {}): ShippingQuote {
  return {
    quoteId: "0195f3b2-0000-7000-8000-00000000ad09",
    carrierAccountId: A_SPX,
    accountName: "SPX — Kho chính",
    carrierKey: "spx",
    status: "ok",
    feeTotal: 32_000,
    validUntil: new Date(Date.now() + 25 * 60_000).toISOString(),
    ...p,
  };
}

/** Vận đơn SPX chờ thu gom của đơn O1. */
export function spxShipment(p: Partial<Shipment> = {}): Shipment {
  return {
    id: SH1,
    orderId: O1,
    code: "E261212K7Q2MX",
    carrierKey: "spx",
    carrierAccountId: A_SPX,
    accountName: "SPX — Kho chính",
    mode: "api",
    trackingCode: "SPXVN0418492203",
    status: "awaiting_pickup",
    createState: "created",
    codAmount: 1_860_000,
    fee: 32_000,
    createdAt: "2026-12-12T03:42:00Z",
    version: 1,
    ...p,
  };
}

const json = (b: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } }));

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

const NOT_FOUND = { error: "not_found", request_id: "t" };

export function installFake(): Fake {
  const fake: Fake = {
    grants: grantsOf(),
    list: [],
    listNextCursor: undefined,
    listCalls: [],
    countCalls: [],
    counts: undefined,
    orders: new Map(),
    getCalls: [],
    timeline: [],
    timelineCalls: 0,
    returns: new Map(),
    duplicates: [],
    writes: [],
    replies: [],
    gate: undefined,
    readGate: undefined,
    listGate: undefined,
    listError: undefined,
    returnWarningDays: 7,
    variantHits: [],
    couponChecks: 0,
    deliveryStats: null,
    payments: [],
    obligations: [],
    obligationCalls: [],
    shipment: null,
    quotes: new Map(),
    shipError: undefined,
    orderShipments: new Map(),
  };
  // Yêu cầu ghi: ghi lại khóa, thân; trả câu trả lời xếp sẵn hoặc đối tượng hiện tại.
  const onWrite = async (req: Request, p: string): Promise<Response> => {
    const raw = await req.text();
    const parsed: unknown = raw === "" ? {} : JSON.parse(raw);
    fake.writes.push({
      method: req.method,
      path: p,
      key: req.headers.get("Idempotency-Key"),
      body: isRecord(parsed) ? parsed : {},
    });
    if (fake.gate !== undefined) await fake.gate;
    const r = fake.replies.shift();
    if (r !== undefined) return json(r.body, r.status);
    if (p.endsWith("/payments")) {
      const pay: Payment = {
        id: "0195f3b2-0000-7000-8000-0000000pa999",
        orderId: O1,
        method: "deposit",
        amount: 1,
        receivedAt: "2026-11-19T01:00:00Z",
        createdAt: "2026-11-19T01:00:00Z",
      };
      return json(pay, 201);
    }
    if (p.endsWith("/notes")) {
      return json({ id: "n1", body: "x", author: { id: ME, name: "Tôi" }, createdAt: "2026-11-19T01:00:00Z" }, 201);
    }
    if (p === "/api/v1/label-batches") return json({ batches: [], skipped: [] }, 202);
    if (p === "/api/v1/orders/packing") {
      const raw = fake.writes.at(-1)?.body.orderIds;
      const ids = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
      return json({ items: ids.map((orderId) => ({ orderId, result: "updated" })) });
    }
    if (/^\/api\/v1\/orders\/[^/]+\/shipping-quotes$/.test(p)) {
      return json({ requestId: "0195f3b2-0000-7000-8000-00000000ae09", accounts: [] }, 202);
    }
    const sm = /^\/api\/v1\/orders\/([^/]+)\/shipments$/.exec(p);
    if (sm?.[1] !== undefined && fake.shipError !== undefined)
      return json({ error: fake.shipError.code, request_id: "t" }, fake.shipError.status);
    if (sm?.[1] !== undefined)
      return json(spxShipment({ orderId: sm[1], status: "creating", createState: "pending" }), 202);
    if (/^\/api\/v1\/shipments\/[^/]+\/cancel$/.test(p)) {
      return json(spxShipment({ ...(fake.shipment ?? {}), status: "cancel_requested" }));
    }
    const rm = /^\/api\/v1\/returns\/([^/]+)/.exec(p);
    if (rm?.[1] !== undefined) return json(fake.returns.get(rm[1]) ?? NOT_FOUND, 200);
    const om = /^\/api\/v1\/orders\/([^/]+)/.exec(p);
    if (om?.[1] !== undefined) return json(fake.orders.get(om[1]) ?? NOT_FOUND);
    return json({});
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const { pathname: p, searchParams: q } = new URL(req.url);
      if (req.method !== "GET") return onWrite(req, p);
      if (p === "/api/v1/me") {
        const me: Me = { userId: ME, email: "sale@elimaz.vn", grants: fake.grants };
        return json(me);
      }
      if (fake.listError !== undefined && (p === "/api/v1/orders/counts" || p === "/api/v1/orders")) {
        return json({ error: fake.listError === 403 ? "forbidden" : "internal", request_id: "t" }, fake.listError);
      }
      if (p === "/api/v1/orders/counts") {
        fake.countCalls.push(q);
        if (fake.counts !== undefined) return json(fake.counts);
        const by = new Map<string, number>();
        for (const o of fake.list) by.set(o.label, (by.get(o.label) ?? 0) + 1);
        const cancelled = new Map<string, number>();
        for (const o of fake.list) {
          if (o.cancelKind !== undefined) cancelled.set(o.cancelKind, (cancelled.get(o.cancelKind) ?? 0) + 1);
        }
        return json({
          labels: LABEL_ORDER.map((label) => ({ label, count: by.get(label) ?? 0 })),
          groups: FAKE_GROUPS.map(({ group, labels }) => ({
            group,
            labels,
            count: labels.reduce((n, l) => n + (by.get(l) ?? 0), 0),
            attention: labels.filter((l) => FAKE_ATTENTION.has(l)).reduce((n, l) => n + (by.get(l) ?? 0), 0),
          })),
          cancelKinds: (["customer", "out_of_stock", "system", "carrier"] as const).map((kind) => ({
            kind,
            count: cancelled.get(kind) ?? 0,
          })),
          total: fake.list.length,
          packSteps: (["to_send", "to_pack", "to_pickup"] as const).map((step) => ({
            step,
            count: fake.list.filter((o) => fakePackStep(o) === step).length,
          })),
          toPackUnprinted: fake.list.filter(
            (o) => fakePackStep(o) === "to_pack" && o.shipment?.labelPrintedAt === undefined,
          ).length,
        } satisfies OrderCounts);
      }
      if (p === "/api/v1/orders") {
        fake.listCalls.push(q);
        if (fake.listGate !== undefined) await fake.listGate;
        const code = q.get("q");
        if (code !== null && /^DH\d+$/.test(code)) return json({ items: fake.list.filter((o) => o.code === code) });
        const cursor = q.get("cursor");
        const step = q.get("packStep");
        const rows = fake.list.filter(
          (o) =>
            (step === null || fakePackStep(o) === step) &&
            (q.get("labelPrinted") !== "false" || o.shipment?.labelPrintedAt === undefined),
        );
        return json({
          items: cursor === null ? rows : [],
          ...(fake.listNextCursor === undefined || cursor !== null ? {} : { nextCursor: fake.listNextCursor }),
        });
      }
      if (/^\/api\/v1\/customers\/[^/]+\/delivery-stats$/.test(p)) {
        return fake.deliveryStats === null ? json(NOT_FOUND, 404) : json(fake.deliveryStats);
      }
      if (p === "/api/v1/refund-obligations") {
        fake.obligationCalls.push(q);
        const id = q.get("orderId");
        return fake.obligations === null
          ? json({ error: "forbidden", request_id: "t" }, 403)
          : json({ items: fake.obligations.filter((o) => id === null || o.orderId === id) });
      }
      if (/^\/api\/v1\/orders\/[^/]+\/payments$/.test(p)) {
        return fake.payments === null
          ? json({ error: "forbidden", request_id: "t" }, 403)
          : json({ items: fake.payments });
      }
      const tm = /^\/api\/v1\/orders\/([^/]+)\/timeline$/.exec(p);
      if (tm !== null) {
        fake.timelineCalls += 1;
        return json({ items: fake.timeline });
      }
      const qm = /^\/api\/v1\/orders\/([^/]+)\/shipping-quotes$/.exec(p);
      if (qm?.[1] !== undefined) return json({ items: fake.quotes.get(qm[1]) ?? [] });
      const lm = /^\/api\/v1\/orders\/([^/]+)\/shipments$/.exec(p);
      if (lm?.[1] !== undefined) return json({ items: fake.orderShipments.get(lm[1]) ?? [] });
      if (/^\/api\/v1\/orders\/[^/]+\/shipping-accounts$/.test(p)) return json({ items: [] });
      if (p === "/api/v1/fulfillment-settings") {
        return json(SETTINGS);
      }
      const om = /^\/api\/v1\/orders\/([^/]+)$/.exec(p);
      if (om?.[1] !== undefined) {
        fake.getCalls.push(om[1]);
        if (fake.readGate !== undefined) await fake.readGate;
        const o = fake.orders.get(om[1]);
        return o === undefined ? json(NOT_FOUND, 404) : json(o);
      }
      if (/^\/api\/v1\/shipments\/[^/]+$/.test(p))
        return fake.shipment === null ? json(NOT_FOUND, 404) : json(fake.shipment);
      const rm = /^\/api\/v1\/returns\/([^/]+)$/.exec(p);
      if (rm?.[1] !== undefined) {
        const r = fake.returns.get(rm[1]);
        return r === undefined ? json(NOT_FOUND, 404) : json(r);
      }
      if (p === "/api/v1/order-duplicates") return json({ items: fake.duplicates });
      if (p === "/api/v1/traffic-sources") return json({ items: SOURCES });
      if (p === "/api/v1/order-settings") {
        return json({
          draftTtlMinutes: 1440,
          duplicateWindowMinutes: 1440,
          discountApprovalThresholdBp: 1000,
          returnWarningDays: fake.returnWarningDays,
          version: 1,
        });
      }
      if (p === "/api/v1/identity/users") {
        const staff: StaffMember[] = [
          {
            id: U2,
            email: "duc@elimaz.vn",
            displayName: "Lê Văn Đức",
            status: "active",
            version: 1,
            createdAt: "",
            grants: [],
          },
          {
            id: ME,
            email: "sale@elimaz.vn",
            displayName: "Phạm Thu Trang",
            status: "active",
            version: 1,
            createdAt: "",
            grants: [],
          },
        ];
        return json(staff);
      }
      if (p === "/api/v1/catalog/variants/search") return json(fake.variantHits);
      if (p === "/api/v1/order-duplicate-check") return json({ items: [] });
      if (p === "/api/v1/coupon-check") {
        fake.couponChecks += 1;
        return json({ ok: true, discount: 0 });
      }
      if (p === "/api/v1/admin-units") return json({ items: [] });
      const cm = /^\/api\/v1\/customers\/([^/]+)$/.exec(p);
      if (cm !== null) return json(NOT_FOUND, 404);
      if (p === "/api/v1/customers") return json({ items: [] });
      if (p === "/api/v1/inventory/warehouses") return json([]);
      return json(NOT_FOUND, 404);
    }),
  );
  return fake;
}

/** Dựng các màn của route.tsx ở đường `path`; trả QueryClient để test bắn báo hiệu realtime. */
export function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          {screens.map((s) => (
            <Route key={s.path} path={s.path} element={s.element} />
          ))}
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { qc, ...view };
}

/** Chờ đúng một lệnh ghi tới `path`, trả body của nó. */
export async function onlyWrite(fake: Fake, path: string) {
  await waitFor(() => {
    expect(fake.writes.filter((w) => w.path === path)).toHaveLength(1);
  });
  return fake.writes.find((w) => w.path === path)?.body;
}
