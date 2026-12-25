// Khung chat (cột giữa). Việc 1 chỉ giữ chỗ: đầu khung có nút quay lại và nút mở thông tin khách; việc 2 lắp tin nhắn
// và ô soạn vào đây.
import type { ReactNode } from "react";
import { MessageSquare, MessagesSquare } from "lucide-react";
import { EmptyBlock } from "../../../shared/khung";

export function Thread({
  conversationId,
  back,
  info,
}: {
  conversationId: string | undefined;
  /** Nút quay lại danh sách (chỉ hiện trên điện thoại). */
  back: ReactNode;
  /** Nút mở khung phải khi màn không đủ chỗ cho ba cột. */
  info: ReactNode;
}) {
  if (conversationId === undefined) {
    return (
      <div className="m-auto">
        <EmptyBlock icon={MessagesSquare} title="Chọn một hội thoại" text="Bấm một khách ở danh sách để xem tin." />
      </div>
    );
  }
  return (
    <>
      <header className="flex min-h-14 items-center gap-2 border-b bg-background px-3 py-1.5">
        {back}
        <div className="ml-auto">{info}</div>
      </header>
      <div className="m-auto">
        <EmptyBlock icon={MessageSquare} title="Khung tin nhắn đang làm" text="Làm xong sẽ mở ở đúng chỗ này." />
      </div>
    </>
  );
}
