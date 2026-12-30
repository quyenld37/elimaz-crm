// Tích điểm, hạng thành viên: phép tính dùng chung và các chỗ màn cần mà API chưa có (docs/plan/tich-diem.md; máy chủ
// làm ở TD-1 đến TD-6, docs/plan/ky-thuat/tich-diem-may-chu.md). Nối API thì thay phần "API chờ" bằng client sinh.
// Đường và thân ở phần đó là ĐỀ XUẤT theo plan kỹ thuật, chưa có trong openapi.yaml; bộ giả: console/qa/fakeTichDiem.ts.
import type { QueryClient } from "@tanstack/react-query";
import { getLoyaltySettings, putLoyaltySettings as putLoyaltySettingsApi } from "../api";
import { client } from "../api/client.gen";
import { unwrap } from "../app/errors";
import { queryKey } from "../app/queryClient";

/** Sửa cài đặt tích điểm và hạng. */
export const PERM_LOYALTY = "promotion.loyalty.manage";
/** Tặng, trừ điểm tay. */
export const PERM_POINTS_ADJUST = "customer.points.adjust";

// ---------- Phép tính (khớp mục "Cách tính" của plan) ----------

export interface LoyaltySettings {
  enabled: boolean;
  /** Số đồng cho 1 điểm. */
  earnUnit: number;
  /** 1 điểm đáng bao nhiêu đồng. */
  redeemValue: number;
  /** Tiêu ít nhất chừng này điểm mỗi lần. */
  minRedeem: number;
  /** Tiền giảm bằng điểm không quá chừng này % tiền hàng của đơn. */
  maxRedeemPct: number;
  /** Không tích cho đơn có chiết khấu hoặc mã giảm giá. */
  skipDiscounted: boolean;
  /** Không tích cho đơn có tiêu điểm. */
  skipRedeemed: boolean;
  version: number;
}

/** Điểm cộng: tiền × hệ số ÷ (tỷ lệ × 100), làm tròn xuống một lần ở cuối. multiplierPct 150 = ×1,5. */
export function earnPoints(amount: number, earnUnit: number, multiplierPct: number): number {
  if (!(amount > 0) || !(earnUnit > 0) || !(multiplierPct > 0)) return 0;
  return Math.floor((amount * multiplierPct) / (earnUnit * 100));
}

/** Số điểm tối đa tiêu được cho một đơn: không quá số đang có, tiền giảm không quá % tiền hàng. Dưới mức tối thiểu → 0. */
export function maxRedeemPoints(
  goods: number,
  balance: number,
  s: Pick<LoyaltySettings, "redeemValue" | "minRedeem" | "maxRedeemPct">,
): number {
  if (!(goods > 0) || !(s.redeemValue > 0)) return 0;
  const byGoods = Math.floor((goods * s.maxRedeemPct) / 100 / s.redeemValue);
  const max = Math.min(balance, byGoods);
  return max >= s.minRedeem ? max : 0;
}

/** ×1 · ×1,5 · ×2,5 */
export const multiplierText = (pct: number) => `×${(pct / 100).toLocaleString("vi-VN")}`;

// ---------- Cài đặt (API thật, TD-1) và các API chờ (TD-2 trở đi) ----------

const json = (key: string) => ({ "Content-Type": "application/json", "Idempotency-Key": key });
const key = (...parts: unknown[]) => queryKey("loyalty", ...parts);
export const reloadLoyalty = (qc: QueryClient) => void qc.invalidateQueries({ queryKey: key() });

/** Ai đăng nhập cũng đọc được (form lên đơn cần). Chưa lưu lần nào: số mặc định, tắt, version 0. */
export const loyaltySettingsQuery = {
  queryKey: key("settings"),
  queryFn: () => unwrap(getLoyaltySettings()),
};

/** Quyền promotion.loyalty.manage; lệch version → 409 version_conflict; ô ngoài khoảng → 422 setting_out_of_range. */
export const putLoyaltySettings = (k: string, body: LoyaltySettings) =>
  unwrap(putLoyaltySettingsApi({ body, headers: { "Idempotency-Key": k } }));

export interface CustomerLevel {
  id: string;
  /** 1 thấp nhất, 5 cao nhất. */
  position: number;
  name: string;
  /** Tổng tiền 12 tháng nhỏ nhất để vào hạng; hạng 1 luôn là 0. */
  minSpent: number;
  multiplierPct: number;
  /** Số khách đang ở hạng. */
  customers: number;
  version: number;
}

/** GET /api/v1/customer-levels: quyền customer.read. `recalcRunning`: đang tính lại hạng cho cả shop. */
export const levelsQuery = {
  queryKey: key("levels"),
  queryFn: () =>
    unwrap(client.get<{ 200: { items: CustomerLevel[]; recalcRunning: boolean } }>({ url: "/api/v1/customer-levels" })),
};

/** PATCH /api/v1/customer-levels/{id}: mức tiền phải tăng dần theo hạng → 422 level_order; lệch version → 409. */
export const updateLevel = (
  k: string,
  body: { id: string; version: number; name?: string; minSpent?: number; multiplierPct?: number },
) => {
  const { id, ...rest } = body;
  return unwrap(
    client.patch<{ 200: CustomerLevel }>({
      url: "/api/v1/customer-levels/{id}",
      path: { id },
      body: rest,
      headers: json(k),
    }),
  );
};

/** POST /api/v1/customer-levels/recalc: chạy nền (202); đang chạy thì trả lại lần đang chạy. */
export const recalcLevels = (k: string) =>
  unwrap(
    client.post<{ 202: { changed: number | null } }>({
      url: "/api/v1/customer-levels/recalc",
      headers: json(k),
    }),
  );

export type PointKind = "earn" | "earn_reversal" | "redeem" | "redeem_release" | "adjust";

/** Một dòng sổ điểm. Sổ chỉ thêm dòng. */
export interface PointEntry {
  id: string;
  createdAt: string;
  kind: PointKind;
  /** Phần định ghi: dương là cộng. */
  points: number;
  /** Phần trừ không thực hiện được vì khách đã hết điểm. */
  shortfall: number;
  /** Số dư sau dòng này. */
  balance: number;
  orderId?: string;
  orderCode?: string;
  /** earn_reversal: "returned" khách trả hàng, "carrier_return" hãng hoàn. */
  cause?: "returned" | "carrier_return" | "cancelled";
  reason?: string;
  actorName?: string;
}

/** GET /api/v1/customers/{id}/point-entries: quyền customer.read; dòng của cả nhóm hồ sơ cùng SĐT, mới nhất trước. */
export const pointEntriesQuery = (customerId: string, query: { limit: number; cursor?: string }) => ({
  queryKey: key("entries", customerId, query),
  queryFn: () =>
    unwrap(
      client.get<{ 200: { items: PointEntry[]; nextCursor?: string } }>({
        url: "/api/v1/customers/{id}/point-entries",
        path: { id: customerId },
        query,
      }),
    ),
});

/** Điểm và hạng của một khách. */
export interface CustomerPoints {
  points: number;
  level: { id: string; name: string; position: number; multiplierPct: number } | null;
  spent12m: number;
  /** Còn bao nhiêu tiền nữa lên hạng kế; hạng cao nhất hoặc chưa có hạng → null. */
  spentToNextLevel: number | null;
  nextLevelName: string | null;
}

const num = (o: object, k: string): number | null => {
  const v: unknown = k in o ? Object.getOwnPropertyDescriptor(o, k)?.value : undefined;
  return typeof v === "number" ? v : null;
};
const text = (o: object, k: string): string | null => {
  const v: unknown = k in o ? Object.getOwnPropertyDescriptor(o, k)?.value : undefined;
  return typeof v === "string" ? v : null;
};

/**
 * Điểm và hạng trên một khách của listCustomers, getCustomer. Hai API này sẽ trả `points`, `level`, `spent12m`,
 * `spentToNextLevel` (TD-2, TD-3); kiểu sinh chưa có nên tạm đọc bằng tay. Thiếu trường (máy chủ chưa lên) → 0 điểm,
 * chưa có hạng.
 */
export function loyaltyOf(customer: object): CustomerPoints {
  const raw: unknown = "level" in customer ? customer.level : null;
  const level =
    typeof raw === "object" && raw !== null
      ? {
          id: text(raw, "id") ?? "",
          name: text(raw, "name") ?? "",
          position: num(raw, "position") ?? 0,
          multiplierPct: num(raw, "multiplierPct") ?? 100,
        }
      : null;
  return {
    points: num(customer, "points") ?? 0,
    level,
    spent12m: num(customer, "spent12m") ?? 0,
    spentToNextLevel: num(customer, "spentToNextLevel"),
    nextLevelName: text(customer, "nextLevelName"),
  };
}

/** POST /api/v1/customers/{id}/points/adjust: quyền customer.points.adjust. Trừ quá số dư → 409 points_insufficient {balance}. */
export const adjustPoints = (k: string, body: { customerId: string; points: number; reason: string }) =>
  unwrap(
    client.post<{ 200: { balance: number } }>({
      url: "/api/v1/customers/{id}/points/adjust",
      path: { id: body.customerId },
      body: { points: body.points, reason: body.reason },
      headers: json(k),
    }),
  );

/** Số để form đơn vẽ ô Tiêu điểm. */
export interface PointsPreview {
  enabled: boolean;
  balance: number;
  /** Tối đa tiêu được cho đơn này; 0 khi chưa đủ mức tối thiểu. */
  maxPoints: number;
  /** 1 điểm đáng bao nhiêu đồng. */
  value: number;
  minRedeem: number;
  /** Ước tính điểm được cộng khi giao thành công, theo hạng hiện tại. */
  pointsToEarn: number;
  levelName: string | null;
}

/** POST /api/v1/orders/points-preview: chỉ tính, không ghi. `pointsRedeemed`: số điểm định tiêu, để ước tính điểm cộng. */
export const pointsPreviewQuery = (body: {
  customerId: string;
  goodsAfterDiscounts: number;
  pointsRedeemed: number;
}) => ({
  queryKey: key("preview", body),
  queryFn: () =>
    unwrap(
      client.post<{ 200: PointsPreview }>({
        url: "/api/v1/orders/points-preview",
        body,
        headers: {
          "Content-Type": "application/json",
        },
      }),
    ),
});
