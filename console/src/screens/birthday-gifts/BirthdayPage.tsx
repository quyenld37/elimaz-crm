// Màn Quà sinh nhật: Cần nhắn, Tất cả khách, Cài đặt (plan docs/plan/khuyen-mai.md việc 8).
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader, formatCount, useLinkParams, usePerms, useTabInView } from "../../shared/khung";
import { CustomersTab } from "./CustomersTab";
import { SettingsTab } from "./SettingsTab";
import { TodoTab } from "./TodoTab";
import { MANAGE, TODO_MAX, settingsQuery, todoQuery } from "./birthdayApi";

const TABS = [
  { key: "can-nhan", text: "Cần nhắn" },
  { key: "khach", text: "Tất cả khách" },
  { key: "cai-dat", text: "Cài đặt" },
] as const;

export function BirthdayPage() {
  const [sp, change] = useLinkParams();
  const canManage = usePerms().can(MANAGE);
  const tabs = TABS.filter((t) => canManage || t.key !== "cai-dat");
  const tab = tabs.find((t) => t.key === sp.get("tab"))?.key ?? "can-nhan";
  const todo = useQuery(todoQuery);
  const settings = useQuery(settingsQuery);
  const n = todo.data?.items.length;
  const list = useTabInView(tab);

  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader title="Quà sinh nhật" />
      {settings.data?.enabled === false && tab !== "cai-dat" && (
        <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
          Quà sinh nhật đang tắt: máy không tạo mã mới. Mã đã tạo vẫn dùng được tới hạn.
        </p>
      )}
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <Tabs
          value={tab}
          onValueChange={(v) => {
            change({ tab: v === "can-nhan" ? "" : v });
          }}
        >
          <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
            <TabsList
              ref={list}
              variant="line"
              aria-label="Quà sinh nhật"
              className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
            >
              {tabs.map((t) => (
                <TabsTrigger
                  key={t.key}
                  value={t.key}
                  className="flex-none gap-1.5 px-3 group-data-horizontal/tabs:after:bottom-[-2px] after:bg-primary data-active:text-primary-strong"
                >
                  {t.text}
                  {t.key === "can-nhan" && n !== undefined && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {formatCount(n)}
                      {n >= TODO_MAX && "+"}
                    </span>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        {tab === "can-nhan" && <TodoTab todo={todo} canManage={canManage} />}
        {tab === "khach" && <CustomersTab canManage={canManage} />}
        {tab === "cai-dat" && <SettingsTab settings={settings} />}
      </Card>
    </div>
  );
}
