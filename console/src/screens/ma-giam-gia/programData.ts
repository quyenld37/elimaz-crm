import type { QueryClient } from "@tanstack/react-query";
import { queryKey } from "../../app/queryClient";

/**
 * Mọi truy vấn của màn; ghi xong thì đọc lại cả nhóm. Số lượt đổi vì đơn hàng ở màn khác, nên truy vấn đọc đều để
 * staleTime 0: vào màn là tải lại. Trùng chủ đề máy chủ báo khi mã đổi (promotion.signalTopic).
 */
export const PROGRAM_TOPIC = "promotion.coupon";
export const reloadPrograms = (qc: QueryClient) => void qc.invalidateQueries({ queryKey: queryKey(PROGRAM_TOPIC) });

export const TEXT_CONFLICT = "Chương trình vừa đổi ở chỗ khác. Đã tải bản mới, xem lại rồi bấm lại.";
