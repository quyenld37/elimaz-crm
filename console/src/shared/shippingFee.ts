// Phí ship báo khách gợi ý trên form đơn (docs/plan/cai-dat.md, việc 3). Bảng mức phí sửa ở màn Cài đặt đơn.
// API chưa có (plan docs/plan/ky-thuat/cai-dat-may-chu.md, PR CD-2): có rồi thì thay bằng client sinh.
import { client } from "../api/client.gen";
import { unwrap } from "../app/errors";
import { moneyInput } from "./khung/format";

export interface FeePick {
  ruleId: string | null;
  ruleName: string;
  fee: number;
  hasRules: boolean;
}

export interface FeeQuestion {
  lines: { variantId: string; qty: number }[];
  /** Tiền hàng sau giảm từng dòng, trước giảm cả đơn và mã giảm giá. */
  subtotal: number;
  provinceCode: string;
  wardCode: string;
}

/** Chỉ tính, không ghi gì. */
export const pickShippingFee = (b: FeeQuestion) =>
  unwrap(
    client.post<{ 200: FeePick }>({
      url: "/api/v1/orders/shipping-fee",
      body: b,
      headers: { "Content-Type": "application/json" },
    }),
  );

/** Shop chưa đặt mức phí nào: giữ phí đang dùng từ trước. */
export const DEFAULT_FEE = 30_000;
export const TEXT_NO_RULE = "Chưa có mức phí nào khớp đơn này";

/** Ô phí ship sau khi có kết quả tính. `current`: chữ đang có trong ô. Nhân viên đã gõ tay thì không bao giờ đè. */
export function nextFee({ touched, current, pick }: { touched: boolean; current: string; pick: FeePick }): {
  fee: string;
  note: string | null;
} {
  if (touched) return { fee: current, note: null };
  if (!pick.hasRules) return { fee: moneyInput(DEFAULT_FEE), note: null };
  if (pick.ruleId === null) return { fee: "0", note: TEXT_NO_RULE };
  return { fee: moneyInput(pick.fee), note: `Theo mức phí ${pick.ruleName}` };
}
