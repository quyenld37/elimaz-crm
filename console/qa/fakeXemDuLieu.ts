// Giới hạn xem đơn của dev:gia: công tắc đang lưu, API đọc ghi, và luật lọc đúng từng luật PQ-5
// (docs/plan/ky-thuat/phan-quyen-may-chu.md). Khởi động lại dev server thì mọi công tắc tắt.
import type { ViewLimits } from "../src/screens/staff/pendingApi.ts";
import { accountPerms, type Account } from "./taiKhoanGia.ts";

export interface Viewee {
  id: string;
  isOwner: boolean;
  roleKey: string | null;
  /** null: mọi kho. */
  warehouseIds: readonly string[] | null;
}

/** Trường vắng là không lọc theo nó; rỗng là thấy hết. */
export interface OrderView {
  createdBy?: string;
  careBy?: string;
  since?: number;
  warehouses?: readonly string[];
  openOthers?: boolean;
}

export interface OrderFacts {
  /** "": không có người tạo (đơn website). */
  createdBy: string;
  careBy: string;
  createdAt: number;
  warehouseId: string;
}

const DAY = 86_400_000;
const VN = 7 * 3_600_000;

export function orderViewOf(u: Viewee, l: ViewLimits, now: Date): OrderView {
  if (u.isOwner) return {};
  const view: OrderView = {};
  if (u.warehouseIds !== null) view.warehouses = u.warehouseIds;
  const role = l.byRole[u.roleKey ?? ""];
  if (l.ownOrders || role?.on === true) {
    view.createdBy = u.id;
    const days = u.roleKey === "director" ? null : ((role?.on === true ? role.days : null) ?? l.ownOrdersDays);
    // n ngày gần nhất tính cả hôm nay, giờ Việt Nam.
    if (days !== null) view.since = Math.floor((now.getTime() + VN) / DAY) * DAY - VN - (days - 1) * DAY;
  }
  if (l.salesAssignedOnly && u.roleKey === "sales") view.careBy = u.id;
  if (l.openOtherOrders) view.openOthers = true;
  return view;
}

/** "read": mở được chi tiết nhưng không ghi được, không có trong danh sách. */
export function access(o: OrderFacts, v: OrderView): "full" | "read" | "none" {
  if (v.warehouses !== undefined && !v.warehouses.includes(o.warehouseId)) return "none";
  const inView =
    (v.createdBy === undefined || o.createdBy === v.createdBy) &&
    (v.careBy === undefined || o.careBy === v.careBy) &&
    (v.since === undefined || o.createdAt >= v.since);
  if (inView) return "full";
  return v.openOthers === true ? "read" : "none";
}

let saved: ViewLimits = {
  ownOrders: false,
  ownOrdersDays: null,
  byRole: {},
  salesAssignedOnly: false,
  openOtherOrders: false,
  version: 1,
};

export const viewLimits = (): ViewLimits => saved;

interface Answer {
  status: number;
  body: unknown;
}
const fail = (status: number, error: string): Answer => ({ status, body: { error, request_id: "gia-xem-1" } });
const badDays = (d: number | null) => d !== null && !(Number.isInteger(d) && d >= 1 && d <= 3650);
const SEEN = new Map<string, Answer>();

/** Trả lời giả cho /identity/view-limits; undefined: đường khác. */
export function xemDuLieuGia(
  method: string,
  url: URL,
  body: Record<string, unknown>,
  idem: string | undefined,
  account: Account,
): Answer | undefined {
  if (url.pathname !== "/api/v1/identity/view-limits") return undefined;
  if (!accountPerms(account, []).includes("identity.view_limits.manage")) return fail(403, "forbidden");
  if (method === "GET") return { status: 200, body: structuredClone(saved) };
  const seen = idem === undefined ? undefined : SEEN.get(idem);
  if (seen !== undefined) return seen;
  const next = body as unknown as ViewLimits;
  let answer: Answer;
  if (next.version !== saved.version) answer = fail(409, "version_conflict");
  else if (badDays(next.ownOrdersDays) || Object.values(next.byRole).some((r) => badDays(r.days))) {
    answer = fail(422, "invalid_input");
  } else {
    saved = { ...structuredClone(next), version: saved.version + 1 };
    answer = { status: 200, body: structuredClone(saved) };
  }
  if (idem !== undefined) SEEN.set(idem, answer);
  return answer;
}
