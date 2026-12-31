// Khóa truy vấn của khoản cần hoàn khách, dùng chung cho thẻ trên đơn, danh sách và hộp tài khoản.
import { queryKey } from "../../app/queryClient";
import { ORDER_TOPIC } from "./orderData";

/** Máy ghi khoản hoàn sau lệnh hủy, sửa vài giây và không báo hiệu riêng, nên màn tự đọc lại. */
export const DEBT_REFRESH = 15_000;
export const debtKey = (...rest: readonly unknown[]) => queryKey(ORDER_TOPIC, "refunds", ...rest);
