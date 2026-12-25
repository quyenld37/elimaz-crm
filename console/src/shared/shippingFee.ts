// Phí ship báo khách gợi ý trên form đơn (docs/plan/cai-dat.md, việc 3). Bảng mức phí sửa ở màn Cài đặt đơn.
import type { ShippingFeePick } from "../api";
import { moneyInput } from "./khung/format";

/** Shop chưa đặt mức phí nào: giữ phí đang dùng từ trước. */
export const DEFAULT_FEE = 30_000;
export const TEXT_NO_RULE = "Chưa có mức phí nào khớp đơn này";

/** Ô phí ship sau khi có kết quả tính. `current`: chữ đang có trong ô. Nhân viên đã gõ tay thì không bao giờ đè. */
export function nextFee({ touched, current, pick }: { touched: boolean; current: string; pick: ShippingFeePick }): {
  fee: string;
  note: string | null;
} {
  if (touched) return { fee: current, note: null };
  if (!pick.hasRules) return { fee: moneyInput(DEFAULT_FEE), note: null };
  if (pick.ruleId === null) return { fee: "0", note: TEXT_NO_RULE };
  return { fee: moneyInput(pick.fee), note: `Theo mức phí ${pick.ruleName}` };
}
