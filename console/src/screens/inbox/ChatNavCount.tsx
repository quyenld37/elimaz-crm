// Số đỏ cạnh mục "Hộp chat" của menu (rà UI 29/11, Task 592): tổng số hội thoại còn tin chưa đọc trên các Page người xem
// được thấy (countConversations, tải lại theo báo hiệu conversation.changed). Chưa đọc được số (đang tải, lỗi) → không
// vẽ gì, không vẽ 0 giả.
import { NavCount } from "../../shared";
import { useConversationCounts } from "./useConversationCounts";

export function ChatNavCount() {
  const counts = useConversationCounts().data;
  if (counts === undefined) return null;
  return <NavCount n={counts.byPage.reduce((sum, p) => sum + p.unread, 0)} />;
}
