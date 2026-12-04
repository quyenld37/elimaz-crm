// API giả (fetch) và cách dựng khối Vận chuyển cho test vitest. Chỉ test nhập tệp này. Trả đúng kiểu của client sinh.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect } from "vitest";
import { MemoryRouter } from "react-router";
import { vi } from "vitest";
import type {
  AddressChange,
  AddressFeeEstimate,
  AdminUnit,
  DeliveryStats,
  FulfillmentSettings,
  Grant,
  Me,
  Order,
  Return,
  ShipAccount,
  Shipment,
  ShipmentCod,
  ShipmentEvent,
  ShippingQuote,
} from "../../api";
import { NOT_FOUND, bodyOf, reply, type Write } from "../../app/screenTestkit";
import { ME, order } from "../don/donTestkit";
import { ShippingPanel } from "./ShippingPanel";

export { O1, C1 } from "../don/donTestkit";

export const WH = "0195f3b2-0000-7000-8000-0000000000a1";
export const WH2 = "0195f3b2-0000-7000-8000-0000000000a2";
export const A_VTP = "0195f3b2-0000-7000-8000-00000000ac01";
export const A_BEST = "0195f3b2-0000-7000-8000-00000000ac02";
export const A_BEST2 = "0195f3b2-0000-7000-8000-00000000ac03";
export const A_GHN = "0195f3b2-0000-7000-8000-00000000ac04";
export const A_SELF = "0195f3b2-0000-7000-8000-00000000ac05";
export const Q_VTP = "0195f3b2-0000-7000-8000-00000000ad01";
export const Q_BEST = "0195f3b2-0000-7000-8000-00000000ad02";
export const REQ1 = "0195f3b2-0000-7000-8000-00000000ae01";
export const REQ2 = "0195f3b2-0000-7000-8000-00000000ae02";
export const SH1 = "0195f3b2-0000-7000-8000-00000000af01";

export const LONG_ACCOUNT = "BestExpressTaiKhoanPhuChoDonSiCuaKhoChinhChiNhanhMienBacSo02";

/** Đơn đã xác nhận, chưa gửi hãng, ở kho WH. */
export function confirmedOrder(p: Partial<Order> = {}): Order {
  return order({ status: "confirmed", label: "confirmed", warehouseId: WH, codAmount: 1_960_000, ...p });
}

const future = () => new Date(Date.now() + 25 * 60_000).toISOString();

export function quote(p: Partial<ShippingQuote> = {}): ShippingQuote {
  return {
    quoteId: Q_VTP,
    carrierAccountId: A_VTP,
    accountName: "Viettel Post — Kho chính",
    carrierKey: "vtp",
    status: "ok",
    service: "VCN",
    serviceName: "Chuyển phát nhanh",
    feeTotal: 32_000,
    expectedDays: 2,
    validUntil: future(),
    ...p,
  };
}

/** Tài khoản hãng của API giả: ShipAccount kèm kho (máy chủ chỉ trả tài khoản của kho của đơn, không trả kho). */
export type FakeAccount = ShipAccount & { warehouseId: string };

export function account(p: Partial<FakeAccount> = {}): FakeAccount {
  return {
    id: A_GHN,
    carrierKey: "ghn",
    mode: "manual",
    name: "GHN — nhập mã tay",
    status: "active",
    warehouseId: WH,
    ...p,
  };
}

export function shipment(p: Partial<Shipment> = {}): Shipment {
  return {
    id: SH1,
    orderId: "0195f3b2-0000-7000-8000-00000000d001",
    code: "E261121K7Q2MX",
    carrierKey: "vtp",
    carrierAccountId: A_VTP,
    accountName: "Viettel Post — Kho chính",
    mode: "api",
    status: "creating",
    createState: "pending",
    label: "Đang gửi hãng",
    codAmount: 1_960_000,
    createdAt: "2026-11-21T03:42:00Z",
    version: 1,
    ...p,
  };
}

export const grantsAt = (warehouse: string, ...perms: string[]): Grant[] =>
  ["order.read", "customer.read", "fulfillment.read", ...perms].map((permission) => ({
    permission,
    scope: permission.startsWith("fulfillment.") ? { type: "warehouse", id: warehouse } : { type: "all", id: "" },
  }));

/** Quyền gửi của vai Bán hàng (sale) ở kho: không có fulfillment.carrier_accounts.read (Task 449). */
export const SENDER = ["fulfillment.quote", "fulfillment.ship"];

export interface Fake {
  grants: Grant[];
  /** Kết quả listShippingQuotes theo requestId ("" = lần gần nhất). */
  quotes: Map<string, { requestId?: string; items: ShippingQuote[] }>;
  quoteCalls: (string | null)[];
  accounts: FakeAccount[];
  /** Đường đã đọc của listOrderShippingAccounts và listCarrierAccounts (khối Vận chuyển chỉ được dùng đường đầu). */
  accountReads: string[];
  shipments: Map<string, Shipment>;
  orderShipments: Shipment[];
  stats: DeliveryStats | null;
  writes: Write[];
  /** Trả lần lượt cho mỗi yêu cầu ghi: mã HTTP, thân, header. Hết thì câu trả lời mặc định theo đường. */
  replies: { status: number; body: unknown; headers?: Record<string, string> }[];
  /** Thân trả mặc định của createShipment (202). */
  created: Shipment;
  /** Trang sự kiện của vận đơn theo con trỏ ("" = trang đầu). */
  events: Map<string, { items: ShipmentEvent[]; nextCursor?: string }>;
  /** Khung COD (null → 403 như người thiếu cash.cod.read). */
  cod: ShipmentCod | null;
  /** Yêu cầu đổi địa chỉ đang mở (listShipmentAddressChanges). */
  addressChanges: AddressChange[];
  settings: FulfillmentSettings;
  /** Danh mục địa giới: tỉnh (parent rỗng) và xã theo mã tỉnh. */
  adminUnits: AdminUnit[];
  /** Phiếu trả theo id (getReturn: phiếu đổi của đơn thay thế, Task 138). */
  returns: Map<string, Return>;
  /** getAddressFeeEstimate theo mã lần ước tính: trả lần lượt, phần tử cuối giữ nguyên (Task 624). */
  addressFees: Map<string, AddressFeeEstimate[]>;
}

const FORBIDDEN = { error: "forbidden", request_id: "t" };

export const SETTINGS: FulfillmentSettings = {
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

/** Như máy chủ: quyền p toàn shop hoặc đúng kho wh. */
const hasAt = (f: Fake, p: string, wh: string) =>
  f.grants.some((g) => g.permission === p && (g.scope.type === "all" || g.scope.id === wh));

export function installFake(): Fake {
  const fake: Fake = {
    grants: grantsAt(WH, ...SENDER),
    quotes: new Map(),
    quoteCalls: [],
    accounts: [],
    accountReads: [],
    shipments: new Map(),
    orderShipments: [],
    stats: { delivered: 9, returned: 1, returnRateBp: 1000, risk: "none" },
    writes: [],
    replies: [],
    created: shipment(),
    events: new Map(),
    cod: null,
    addressChanges: [],
    settings: SETTINGS,
    adminUnits: [],
    returns: new Map(),
    addressFees: new Map(),
  };
  // Yêu cầu ghi: ghi lại; trả câu trả lời xếp sẵn (kèm header như Retry-After) hoặc mặc định theo đường.
  const onWrite = async (req: Request, path: string): Promise<Response> => {
    fake.writes.push({ method: req.method, path, key: req.headers.get("Idempotency-Key"), body: await bodyOf(req) });
    const queued = fake.replies.shift();
    if (queued !== undefined)
      return Response.json(queued.body, { status: queued.status, headers: queued.headers ?? {} });
    if (path.endsWith("/shipping-quotes")) {
      return reply(
        { requestId: REQ2, accounts: [{ id: A_VTP, name: "Viettel Post — Kho chính", carrierKey: "vtp" }] },
        202,
      );
    }
    if (path.endsWith("/shipments")) return reply(fake.created, 202);
    const id = /^\/api\/v1\/shipments\/([^/]+)\//.exec(path)?.[1];
    return id === undefined ? reply({}) : reply(fake.shipments.get(id) ?? NOT_FOUND);
  };
  // Đọc: theo bảng đường → câu trả lời; không khớp → 404.
  const onRead = (path: string, q: URLSearchParams): Response => {
    const me: Me = { userId: ME, email: "sale@elimaz.vn", grants: fake.grants };
    if (path === "/api/v1/me") return reply(me);
    if (path === "/api/v1/fulfillment-settings") return reply(fake.settings);
    if (path === "/api/v1/admin-units") {
      const parent = q.get("parent") ?? "";
      return reply({ items: fake.adminUnits.filter((u) => (u.parentCode ?? "") === parent) });
    }
    const sub = /^\/api\/v1\/shipments\/[^/]+\/(events|cod|address-changes)$/.exec(path)?.[1];
    if (sub === "events") return reply(fake.events.get(q.get("cursor") ?? "") ?? { items: [] });
    if (sub === "cod") return fake.cod === null ? reply(FORBIDDEN, 403) : reply(fake.cod);
    if (sub === "address-changes") return reply({ items: fake.addressChanges });
    if (path === "/api/v1/carrier-accounts") {
      fake.accountReads.push(path);
      return reply(FORBIDDEN, 403);
    }
    // listOrderShippingAccounts: đơn của test luôn ở kho WH (confirmedOrder); fulfillment.ship ở WH, không thì 403.
    if (/^\/api\/v1\/orders\/[^/]+\/shipping-accounts$/.test(path)) {
      fake.accountReads.push(path);
      if (!hasAt(fake, "fulfillment.ship", WH)) return reply(FORBIDDEN, 403);
      const items = fake.accounts
        .filter((a) => a.warehouseId === WH && a.status === "active")
        .map((a): ShipAccount => ({
          id: a.id,
          name: a.name,
          carrierKey: a.carrierKey,
          mode: a.mode,
          status: a.status,
        }));
      return reply({ items });
    }
    if (/^\/api\/v1\/orders\/[^/]+\/shipping-quotes$/.test(path)) {
      const rid = q.get("requestId");
      fake.quoteCalls.push(rid);
      return reply(fake.quotes.get(rid ?? "") ?? { items: [] });
    }
    if (/^\/api\/v1\/orders\/[^/]+\/shipments$/.test(path)) return reply({ items: fake.orderShipments });
    if (/^\/api\/v1\/customers\/[^/]+\/delivery-stats$/.test(path)) {
      return fake.stats === null ? reply(NOT_FOUND, 404) : reply(fake.stats);
    }
    const feeId = /^\/api\/v1\/shipments\/[^/]+\/address-fee-estimates\/([^/]+)$/.exec(path)?.[1];
    if (feeId !== undefined) {
      const seq = fake.addressFees.get(feeId) ?? [];
      const next = seq.length > 1 ? seq.shift() : seq[0];
      return next === undefined ? reply(NOT_FOUND, 404) : reply(next);
    }
    const rid = /^\/api\/v1\/returns\/([^/]+)$/.exec(path)?.[1];
    if (rid !== undefined) {
      const r = fake.returns.get(rid);
      return r === undefined ? reply(NOT_FOUND, 404) : reply(r);
    }
    const sid = /^\/api\/v1\/shipments\/([^/]+)$/.exec(path)?.[1];
    const s = sid === undefined ? undefined : fake.shipments.get(sid);
    return s === undefined ? reply(NOT_FOUND, 404) : reply(s);
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const u = new URL(req.url);
      return req.method === "GET" ? onRead(u.pathname, u.searchParams) : onWrite(req, u.pathname);
    }),
  );
  return fake;
}

/** Dựng khối Vận chuyển của đơn o; trả QueryClient để test bắn báo hiệu realtime. */
export function renderPanel(o: Order, onEdit?: () => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ShippingPanel order={o} {...(onEdit === undefined ? {} : { onEdit })} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { qc, ...view };
}

/** Mở menu "Thêm ▾" của thẻ vận đơn (D10) trong root và trả mục tên name (chờ tới khi có). */
export async function moreItem(root: HTMLElement, name: string): Promise<HTMLElement> {
  const trigger = await within(root).findByRole("button", { name: "Thêm" });
  if (trigger.getAttribute("aria-expanded") !== "true") fireEvent.click(trigger);
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return screen.findByRole("menuitem", { name: new RegExp(`^${esc}`) });
}

export const isOff = (el: HTMLElement) => el.getAttribute("aria-disabled") === "true";

/** Mở "Thêm ▾", chờ mục name bấm được, bấm. */
export async function pickMore(root: HTMLElement, name: string): Promise<void> {
  const item = await moreItem(root, name);
  await waitFor(() => {
    expect(isOff(item)).toBe(false);
  });
  fireEvent.click(item);
}

/** Chờ mục "Đổi địa chỉ" của menu Thêm bấm được, bấm, trả hộp "Đổi địa chỉ giao". */
export async function openAddressDialog(): Promise<HTMLElement> {
  await pickMore(screen.getByRole("region", { name: "Vận chuyển" }), "Đổi địa chỉ");
  return screen.getByRole("dialog", { name: "Đổi địa chỉ giao" });
}
