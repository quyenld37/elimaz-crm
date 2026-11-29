// Số hội thoại theo Page (countConversations): một khóa chung cho cột Page của Hộp chat và số đỏ cạnh mục menu, nên một
// báo hiệu conversation.changed làm mới cả hai. Máy chủ đã lọc theo Page của người xem.
import { useQuery } from "@tanstack/react-query";
import { countConversations } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { CONVERSATION_TOPIC } from "./useConversationList";

export function useConversationCounts() {
  return useQuery({
    queryKey: queryKey(CONVERSATION_TOPIC, "counts"),
    queryFn: () => unwrap(countConversations()),
  });
}
