// Khóa truy vấn của khung khách, dùng chung giữa tab và các hộp thoại.
import { queryKey } from "../../../app/queryClient";
import { CONVERSATION_TOPIC } from "../useConversationList";

export const cardKey = (id: string) => queryKey(CONVERSATION_TOPIC, "card", id);
export const remindersKey = (id: string) => queryKey(CONVERSATION_TOPIC, "reminders", id);
export const callsKey = (id: string) => queryKey(CONVERSATION_TOPIC, "calls", id);
export const orderContextKey = (id: string) => queryKey(CONVERSATION_TOPIC, "order-context", id);
