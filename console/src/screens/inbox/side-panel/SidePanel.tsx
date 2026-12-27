// Khung phải (cột 400, hay ngăn kéo): hai tab Thông tin, Tạo đơn. Thiếu quyền tạo đơn thì ẩn hẳn tab Tạo đơn; đang mở mà
// mất quyền thì về Thông tin.
import { useState } from "react";
import { UserRound } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyBlock, PERM, usePerms } from "../../../shared/khung";
import { InfoTab } from "./InfoTab";
import { orderDrafts } from "./orderDrafts";
import { OrderTab } from "./OrderTab";

const TAB = "flex-none px-3 max-md:h-11";

export function SidePanel({ conversationId }: { conversationId: string | undefined }) {
  const { can } = usePerms();
  // Ngăn kéo mở lại khi đơn đang soạn dở: vào thẳng đơn đó.
  const [chosen, setTab] = useState(() =>
    conversationId !== undefined && orderDrafts.drafting(conversationId) ? "order" : "info",
  );
  const canOrder = can(PERM.orderCreate);
  if (conversationId === undefined) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <EmptyBlock icon={UserRound} title="Chưa chọn hội thoại" text="Thông tin khách hiện ở đây." />
      </div>
    );
  }
  return (
    <Tabs value={canOrder ? chosen : "info"} onValueChange={setTab} className="min-h-0 flex-1 gap-0">
      <div className="shrink-0 border-b px-2">
        <TabsList variant="line" aria-label="Phần của khung khách" className="h-11 group-data-horizontal/tabs:h-11">
          <TabsTrigger value="info" className={TAB}>
            Thông tin
          </TabsTrigger>
          {canOrder && (
            <TabsTrigger value="order" className={TAB}>
              Tạo đơn
            </TabsTrigger>
          )}
        </TabsList>
      </div>
      <TabsContent value="info" className="min-h-0 overflow-y-auto">
        {/* Khóa theo hội thoại: số đang gõ, hộp đang mở của khách trước không sang khách sau. */}
        <InfoTab key={conversationId} conversationId={conversationId} />
      </TabsContent>
      {canOrder && (
        <TabsContent value="order" className="min-h-0">
          <OrderTab key={conversationId} conversationId={conversationId} />
        </TabsContent>
      )}
    </Tabs>
  );
}
