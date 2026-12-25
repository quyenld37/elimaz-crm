// Cài đặt CTV /ctv/cai-dat (plan docs/plan/ctv.md việc 6): bốn tab, tab đang mở nằm trên đường link (?tab=).
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader, patchParams, usePerms } from "../../../shared/khung";
import { ProgramTab } from "./ProgramTab";
import { ReconcileTab } from "./ReconcileTab";
import { RulesTab } from "./RulesTab";
import { TermsTab } from "./TermsTab";

const TABS = [
  { key: "chuong-trinh", text: "Chương trình" },
  { key: "quy-tac", text: "Quy tắc hoa hồng" },
  { key: "dieu-khoan", text: "Điều khoản" },
  { key: "doi-soat", text: "Đối soát sổ" },
] as const;

const TRIGGER =
  "flex-none gap-1.5 px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong";

export function CtvSettings() {
  const [sp, setSp] = useSearchParams();
  const tab = TABS.find((t) => t.key === sp.get("tab"))?.key ?? "chuong-trinh";
  const { can } = usePerms();
  // Đang ghi ở tab nào thì chưa cho sang tab khác.
  const [busy, setBusy] = useState(false);
  // Màn hẹp: dải tab cuộn ngang, đưa tab đang mở vào tầm nhìn (đến từ link "Sang đối soát").
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab]);
  return (
    <div className="flex flex-col gap-3 p-4 md:gap-4 md:px-6 md:pt-5">
      <PageHeader
        title="Cài đặt CTV"
        sub={can("affiliate.settings.manage") ? undefined : "Bạn chỉ xem được cài đặt chương trình."}
      />
      <Tabs
        value={tab}
        onValueChange={(v) => {
          setSp((prev) => patchParams(prev, { tab: v === "chuong-trinh" ? "" : v }), { replace: true });
        }}
      >
        <Card className="gap-0 overflow-x-auto py-0">
          <TabsList
            variant="line"
            aria-label="Phần cài đặt"
            className="h-11 justify-start px-2 group-data-horizontal/tabs:h-11"
          >
            {TABS.map((t) => (
              <TabsTrigger
                key={t.key}
                ref={t.key === tab ? active : undefined}
                value={t.key}
                className={TRIGGER}
                disabled={busy && t.key !== tab}
              >
                {t.text}
              </TabsTrigger>
            ))}
          </TabsList>
        </Card>
      </Tabs>
      {tab === "chuong-trinh" && <ProgramTab onBusy={setBusy} />}
      {tab === "quy-tac" && <RulesTab />}
      {tab === "dieu-khoan" && <TermsTab />}
      {tab === "doi-soat" && <ReconcileTab onBusy={setBusy} />}
    </div>
  );
}
