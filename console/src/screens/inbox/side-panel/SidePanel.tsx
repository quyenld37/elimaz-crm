// Khung phải (cột 400, hay ngăn kéo): hai tab Thông tin, Tạo đơn. Tab Tạo đơn làm ở việc 4, giờ có khóa. Thiếu
// order.create thì ẩn hẳn tab đó.
import { UserRound } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyBlock, LockedTabs, usePerms } from "../../../shared/khung";
import { InfoTab } from "./InfoTab";

const TAB = "flex-none px-3 max-md:h-11";

export function SidePanel({ conversationId }: { conversationId: string | undefined }) {
  const { can } = usePerms();
  if (conversationId === undefined) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <EmptyBlock icon={UserRound} title="Chưa chọn hội thoại" text="Thông tin khách hiện ở đây." />
      </div>
    );
  }
  return (
    <Tabs defaultValue="info" className="min-h-0 flex-1 gap-0">
      <div className="shrink-0 border-b px-2">
        <TabsList variant="line" aria-label="Phần của khung khách" className="h-11 group-data-horizontal/tabs:h-11">
          <TabsTrigger value="info" className={TAB}>
            Thông tin
          </TabsTrigger>
          {can("order.create") && <LockedTabs items={["Tạo đơn"]} className={TAB} />}
        </TabsList>
      </div>
      <TabsContent value="info" className="min-h-0 overflow-y-auto">
        {/* Khóa theo hội thoại: số đang gõ, hộp đang mở của khách trước không sang khách sau. */}
        <InfoTab key={conversationId} conversationId={conversationId} />
      </TabsContent>
    </Tabs>
  );
}
