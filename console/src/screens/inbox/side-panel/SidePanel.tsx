// Khung bên phải của /inbox/:conversationId (kế hoạch M4 Task 36, số toàn cục 176; mockup
// docs/mockups/m4/khung-ben-phai.html trạng thái A–C; HV24–HV31; Task 621 theo ux-2911/hop-chat.html). Thứ tự: thẻ khách
// (nút ⋯ có Gọi điện, Ghi kết quả cuộc gọi, không liên hệ, hai hồ sơ trùng), đơn nháp đang mở và nút "Lên đơn cho khách
// này", người phụ trách, nhãn, nhắc việc, đơn gần đây. Quyền hộp chat
// xét theo Page của hội thoại (canOnPage); quyền khách, đơn xét toàn shop như máy chủ. Lúc đang tải, lỗi: không vẽ như
// khách rỗng. Màn hẹp: khung là tấm trượt từ dưới mở bằng nút ⓘ (C9, InboxPage).
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getCustomer } from "../../../api";
import { errorMessage, unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { Tabs } from "../../../ui/Tabs";
import { CUSTOMER_TOPIC } from "../../len-don/CustomerPicker";
import { PLATFORM_LABEL, platformOf } from "../platform";
import { CustomerCard, RecentOrders } from "./CustomerCard";
import { OrderPanel } from "./OrderPanel";
import { ReminderForm } from "./ReminderForm";
import { canOnPage, hasPermission, useCard, useDetail, useMe } from "./sidePanelData";
import { TagPicker } from "./TagPicker";
import "./side-panel.css";

export interface SidePanelProps {
  conversationId: string;
}

// Hai tab theo bố cục Pancake (mockup ux-1612, chủ shop chốt 16/12/2026): Thông tin (khách, người nhận, nhãn, nhắc việc,
// đơn gần đây) và Tạo đơn. Cả hai luôn được dựng, tab không chọn chỉ ẩn: đổi tab không mất đơn đang soạn.
export const PANEL_TABS = [
  { key: "info", label: "Thông tin" },
  { key: "order", label: "Tạo đơn" },
] as const;

export default function SidePanel({ conversationId }: SidePanelProps) {
  const [tab, setTab] = useState<string>("info");
  const me = useMe();
  const detail = useDetail(conversationId);
  const card = useCard(conversationId);
  const grants = me.data?.grants ?? [];
  const canReadCustomer = hasPermission(grants, "customer.read");
  const customerId = card.data?.customer.id ?? "";
  const profile = useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "detail", customerId),
    enabled: canReadCustomer && customerId !== "",
    queryFn: () => unwrap(getCustomer({ path: { id: customerId } })),
  });

  const failed = [me, detail, card].find((q) => q.isError);
  if (failed !== undefined) {
    return (
      <div className="side">
        <div className="sec">
          <div className="box box-err" role="alert">
            {errorMessage(failed.error)}
          </div>
        </div>
      </div>
    );
  }
  if (me.data === undefined || detail.data === undefined || card.data === undefined) {
    return (
      <div className="side">
        <p className="sec muted small">Đang tải thông tin khách…</p>
      </div>
    );
  }
  const d = detail.data;
  const c = card.data;
  const pageId = d.page.id;
  const canReply = canOnPage(grants, "conversation.reply", pageId);
  const p = profile.data;
  return (
    <div className="side">
      <Tabs label="Khung thông tin" fill tabs={PANEL_TABS} value={tab} onChange={setTab} />
      <div className="side-tab" hidden={tab !== "info"}>
        <section aria-label="Khách">
          <CustomerCard
            card={c}
            newLead={d.conversation.newLead === true}
            profile={p}
            canWriteCustomer={hasPermission(grants, "customer.write")}
            canReply={canReply}
            conversationId={conversationId}
            platform={PLATFORM_LABEL[platformOf(d.page)]}
            assigneeName={
              d.conversation.assignee === undefined
                ? undefined
                : d.conversation.assignee.id === me.data.userId
                  ? `${d.conversation.assignee.name} (bạn)`
                  : d.conversation.assignee.name
            }
          />
        </section>
        <TagPicker conversationId={conversationId} tags={d.conversation.tags} canEdit={canReply} />
        <ReminderForm conversationId={conversationId} canEdit={canReply} />
        <RecentOrders card={c} canOpenProfile={p !== undefined} />
      </div>
      <div className="side-tab" hidden={tab !== "order"}>
        <OrderPanel
          conversationId={conversationId}
          pageId={pageId}
          customer={{ id: c.customer.id, code: p?.code ?? "", fullName: c.customer.name }}
          drafts={c.openDrafts}
          grants={grants}
        />
      </div>
    </div>
  );
}
