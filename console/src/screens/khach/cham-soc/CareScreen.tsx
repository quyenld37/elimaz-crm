// Màn Chăm sóc khách hàng (docs/plan/cham-soc-khach.md, việc 1–9): Việc hôm nay, Kịch bản, Lịch sử, Nhóm khách, Chờ hàng, Báo
// cáo; Lý do ở nút Cài đặt.
import { useState } from "react";
import { Plus, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  LockedTabs,
  PageHeader,
  formatCount,
  orderSlots,
  useLinkParams,
  usePerms,
  useTabInView,
} from "../../../shared/khung";
import { GroupsTab } from "./GroupsTab";
import { HistoryTab } from "./HistoryTab";
import { NEXT_OPEN } from "./nextApi";
import { ReasonsPopup } from "./ReasonsPopup";
import { ReportTab } from "./ReportTab";
import { RulesTab } from "./RulesTab";
import { TaskForm } from "./TaskForm";
import { TaskList } from "./TaskList";
import { useCareCounts } from "./useCare";
import { WaitTab } from "./WaitTab";

const TABS = [
  { key: "viec", text: "Việc hôm nay" },
  { key: "kich-ban", text: "Kịch bản" },
  { key: "lich-su", text: "Lịch sử" },
  ...(NEXT_OPEN
    ? ([
        { key: "nhom", text: "Nhóm khách" },
        { key: "cho-hang", text: "Chờ hàng" },
        { key: "bao-cao", text: "Báo cáo" },
      ] as const)
    : []),
] as const;
const TAB =
  "flex-none gap-1.5 px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong";

export function CareScreen() {
  const [sp, change] = useLinkParams();
  const { can } = usePerms();
  const manage = can("customer.care.manage");
  const tab = TABS.find((t) => t.key === sp.get("muc"))?.key ?? "viec";
  const counts = useCareCounts().data;
  const due = counts === undefined ? undefined : counts.overdue + counts.today;
  const bar = useTabInView(tab, counts !== undefined);
  const [open, setOpen] = useState<"add" | "reasons" | null>(null);
  const slots = orderSlots();
  const close = () => {
    setOpen(null);
  };
  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Chăm sóc khách hàng"
        actions={
          <>
            {manage && (
              <Button
                variant="outline"
                size="lg"
                className="h-10"
                onClick={() => {
                  setOpen("reasons");
                }}
              >
                <Settings2 /> Cài đặt
              </Button>
            )}
            {can("customer.care.work") && can("customer.read") && (
              <Button
                size="lg"
                className="h-10"
                onClick={() => {
                  setOpen("add");
                }}
              >
                <Plus /> Thêm việc
              </Button>
            )}
          </>
        }
      />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <Tabs
          value={tab}
          onValueChange={(v) => {
            change({ muc: v === "viec" ? "" : v, viec: "" });
          }}
        >
          <div ref={bar} className="no-scrollbar shrink-0 overflow-x-auto border-b">
            <TabsList
              variant="line"
              aria-label="Phần của Chăm sóc khách hàng"
              className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
            >
              {TABS.map((t) => (
                <TabsTrigger key={t.key} value={t.key} className={TAB}>
                  {t.text}
                  {t.key === "viec" && due !== undefined && (
                    <span className="text-xs text-muted-foreground tabular-nums">{formatCount(due)}</span>
                  )}
                </TabsTrigger>
              ))}
              {!NEXT_OPEN && <LockedTabs items={["Nhóm khách", "Chờ hàng", "Báo cáo"]} className={TAB} />}
            </TabsList>
          </div>
        </Tabs>
        {tab === "viec" && <TaskList />}
        {tab === "kich-ban" && <RulesTab manage={manage} />}
        {tab === "lich-su" && <HistoryTab />}
        {tab === "nhom" && <GroupsTab manage={manage} />}
        {tab === "cho-hang" && <WaitTab />}
        {tab === "bao-cao" && <ReportTab />}
      </Card>
      {open === "add" && <TaskForm onClose={close} />}
      {open === "reasons" && <ReasonsPopup onClose={close} />}
      {slots !== undefined && can("order.read") && <slots.Peek ids={[]} />}
    </div>
  );
}
