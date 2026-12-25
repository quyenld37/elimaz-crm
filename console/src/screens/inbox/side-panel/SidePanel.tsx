// Khung phải (cột 400, hay ngăn kéo). Việc 1 chỉ giữ chỗ; việc 3 và 4 lắp hai tab Thông tin, Tạo đơn vào đây.
import { UserRound } from "lucide-react";
import { EmptyBlock } from "../../../shared/khung";

export function SidePanel({ conversationId }: { conversationId: string | undefined }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {conversationId === undefined ? (
        <EmptyBlock icon={UserRound} title="Chưa chọn hội thoại" text="Thông tin khách hiện ở đây." />
      ) : (
        <EmptyBlock icon={UserRound} title="Thông tin khách đang làm" text="Làm xong sẽ mở ở đúng chỗ này." />
      )}
    </div>
  );
}
