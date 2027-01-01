// Khóa truy vấn và lần đọc lại của khoản cần hoàn khách, dùng chung cho thẻ trên đơn, danh sách và các hộp ghi đã trả.
import { listRefundObligations, type RefundObligation } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { ORDER_TOPIC } from "./orderData";

/** Máy ghi khoản hoàn sau lệnh hủy, sửa vài giây và không báo hiệu riêng, nên màn tự đọc lại. */
export const DEBT_REFRESH = 15_000;
export const debtKey = (...rest: readonly unknown[]) => queryKey(ORDER_TOPIC, "refunds", ...rest);

/** Khoản hoàn d đọc lại thẳng từ máy chủ (không qua bộ nhớ đệm của màn); undefined: không còn thấy. */
export const freshDebt = (d: RefundObligation) =>
  unwrap(listRefundObligations({ query: { orderId: d.orderId } })).then((p) => p.items.find((x) => x.id === d.id));
