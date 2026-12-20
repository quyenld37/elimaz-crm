// Truy vấn và quyền của khung phải Hộp chat (chức năng từ màn cũ 41cddb47 sidePanelData). Khóa truy vấn bắt đầu bằng
// chủ đề realtime (queryKey): chi tiết hội thoại, nhắc việc, cuộc gọi theo conversation.changed; thẻ khách theo
// order.changed (đơn mới, đơn đổi trạng thái làm đổi số đơn, đơn nháp).
import { useQuery } from "@tanstack/react-query";
import { getConversationCustomerCard, type Grant } from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { ORDER_TOPIC } from "../../don/orderData";
import { CONVERSATION_TOPIC } from "../useConversationList";

export const cardKey = (id: string) => queryKey(ORDER_TOPIC, "conversation-card", id);
/** Cùng khóa với danh sách nhãn của thanh nhãn nhanh (dùng chung bộ đệm). */
export const tagsKey = () => queryKey("conversation.tags", "list");
export const remindersKey = () => queryKey(CONVERSATION_TOPIC, "my-reminders");
export const callsKey = (customerId: string) => queryKey(CONVERSATION_TOPIC, "calls", customerId);

export function useCard(id: string) {
  return useQuery({ queryKey: cardKey(id), queryFn: () => unwrap(getConversationCustomerCard({ path: { id } })) });
}

/**
 * Lên đơn được ngay ở khung chat (HV28, Task 411): máy chủ đòi order.create ở kho giữ hàng (toàn shop hoặc theo kho);
 * gán theo Page không đủ.
 */
export function canCreateOrder(grants: readonly Grant[]): boolean {
  return grants.some(
    (g) => g.permission === "order.create" && (g.scope.type === "all" || g.scope.type === "warehouse"),
  );
}
