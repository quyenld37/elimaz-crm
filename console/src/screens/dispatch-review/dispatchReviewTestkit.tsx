// API giả (fetch) cho test vitest của màn Cần duyệt trước khi gửi (Task 583). Chỉ test nhập tệp này.
import type { DispatchReviewItem, DispatchReviewPage, Grant, ShipAccount } from "../../api";
import {
  NOT_FOUND,
  emptyWrites,
  meReply,
  page,
  renderScreens,
  reply,
  stubApi,
  type WriteQueue,
} from "../../app/screenTestkit";
import { screens } from "./route";

export const STAFF = ["fulfillment.read", "fulfillment.ship", "order.cancel"];

export function grantsOf(...perms: string[]): Grant[] {
  return perms.map((permission) => ({ scope: { type: "all", id: "" }, permission }));
}

export const item = (n: number, over: Partial<DispatchReviewItem> = {}): DispatchReviewItem => ({
  orderId: `o-${String(n)}`,
  orderCode: `WEB-${String(20480 + n)}`,
  orderVersion: 3,
  channel: "web",
  codAmount: 2_100_000,
  carrierKey: "viettelpost",
  groups: ["order"],
  reasons: [
    { code: "D1", status: "block", reason: "COD 2.100.000đ vượt 1.500.000đ" },
    { code: "K8", status: "warn", reason: "Địa chỉ này có khách khác từng hoàn" },
  ],
  decidedAt: "2026-11-29T01:00:00Z",
  changed: false,
  ...over,
});

export interface Fake extends WriteQueue {
  grants: Grant[];
  items: DispatchReviewItem[];
  counts: DispatchReviewPage["counts"];
  /** Số dòng mỗi trang. */
  pageSize: number;
  listStatus: number;
  accounts: ShipAccount[];
  shadow: boolean;
  listQueries: URLSearchParams[];
}

export function installFake(): Fake {
  const fake: Fake = {
    ...emptyWrites(),
    grants: grantsOf(...STAFF),
    items: [item(1)],
    counts: { total: 1, customer: 0, order: 1, address: 0, stock: 0, changed: 0 },
    pageSize: 100,
    listStatus: 200,
    accounts: [
      { id: "a-1", name: "Giao tiết kiệm", carrierKey: "ghtk", mode: "api", status: "active" },
      { id: "a-2", name: "Viettel Post · Kho chính", carrierKey: "viettelpost", mode: "api", status: "active" },
      { id: "a-3", name: "Tài khoản tạm dừng", carrierKey: "viettelpost", mode: "api", status: "paused" },
    ],
    shadow: true,
    listQueries: [],
  };
  return stubApi(
    fake,
    (f, path, q) => {
      if (path === "/api/v1/me") return meReply(f.grants);
      if (path === "/api/v1/fulfillment-auto-dispatch/settings") {
        return reply({ shadow: f.shadow, enabled: false, catalog: [], version: 1 });
      }
      if (path.endsWith("/shipping-accounts")) return reply({ items: f.accounts });
      if (path === "/api/v1/fulfillment-dispatch-reviews") {
        f.listQueries.push(q);
        if (f.listStatus !== 200) return reply({ error: "internal", request_id: "t" }, f.listStatus);
        const sized = new URLSearchParams(q);
        sized.set("limit", String(f.pageSize));
        return reply({ ...page(f.items, sized), counts: f.counts });
      }
      return reply(NOT_FOUND, 404);
    },
    () => reply({ id: "x" }),
  );
}

export const renderAt = (path: string) =>
  renderScreens(screens, path, [{ path: "/don/:id", element: <p>Trang đơn</p> }]);
