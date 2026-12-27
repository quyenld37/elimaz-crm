// Khóa truy vấn của khung khách, dùng chung giữa tab và các hộp thoại.
import { getConversationCustomerCard } from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import type { CustomerCard } from "../pendingApi";
import { CONVERSATION_TOPIC } from "../useConversationList";

export const cardKey = (id: string) => queryKey(CONVERSATION_TOPIC, "card", id);
export const remindersKey = (id: string) => queryKey(CONVERSATION_TOPIC, "reminders", id);
export const callsKey = (id: string) => queryKey(CONVERSATION_TOPIC, "calls", id);
export const orderContextKey = (id: string) => queryKey(CONVERSATION_TOPIC, "order-context", id);

/** Thẻ khách của hội thoại: tab Thông tin, tab Tạo đơn và đơn mở to đọc chung một bản. */
export const cardQuery = (id: string) => ({
  queryKey: cardKey(id),
  queryFn: (): Promise<CustomerCard> => unwrap(getConversationCustomerCard({ path: { id } })),
  meta: { realtimeEntity: id },
});
