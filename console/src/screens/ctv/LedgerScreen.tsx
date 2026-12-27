// Sổ hoa hồng /ctv/so (plan docs/plan/ctv.md việc 4): hai tab Hoa hồng và Cần xem (?muc=can-xem). Hồ sơ CTV mở tại chỗ
// (?ctv=…), đóng lại vẫn đúng chỗ đang xem.
import { useSearchParams } from "react-router";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import { PageHeader, patchParams } from "../../shared/khung";
import { AffiliateDialog } from "./AffiliateDialog";
import { CommissionTable } from "./CommissionTable";
import { ReviewList } from "./ReviewList";
import { useReview } from "./useReview";

const TRIGGER =
  "flex-none gap-1.5 px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong";

export function LedgerScreen() {
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("muc") === "can-xem" ? "can-xem" : "hoa-hong";
  const review = useReview();
  const opened = sp.get("ctv");
  const change = (patch: Record<string, string>) => {
    setSp((prev) => patchParams(prev, patch), { replace: true });
  };

  const tabs = (
    <Tabs
      value={tab}
      onValueChange={(v) => {
        change({ muc: v === "can-xem" ? v : "", hh: "" });
      }}
    >
      <TabsList
        variant="line"
        aria-label="Phần của sổ"
        className="h-11 justify-start px-2 group-data-horizontal/tabs:h-11"
      >
        <TabsTrigger value="hoa-hong" className={TRIGGER}>
          Hoa hồng
        </TabsTrigger>
        <TabsTrigger value="can-xem" className={TRIGGER}>
          Cần xem
          {review.badge !== null && (
            <span
              className={cn(
                "text-xs tabular-nums",
                review.badge.count > 0
                  ? "rounded-full bg-primary px-1.5 font-semibold text-primary-foreground"
                  : "text-muted-foreground",
              )}
            >
              {review.badge.text}
            </span>
          )}
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );

  return (
    <div className={cn("flex flex-col gap-3 p-4 md:gap-4 md:px-6 md:pt-5 md:pb-4", tab === "hoa-hong" && "md:h-svh")}>
      <PageHeader title="Sổ hoa hồng" />
      {tab === "hoa-hong" ? (
        <Card className="min-h-0 flex-1 gap-0 py-0">
          <div className="shrink-0 border-b">{tabs}</div>
          <CommissionTable />
        </Card>
      ) : (
        <>
          <Card className="gap-0 py-0">{tabs}</Card>
          <ReviewList review={review} onTop={opened === null} />
        </>
      )}
      {opened !== null && (
        <AffiliateDialog
          key={opened}
          id={opened}
          onClose={() => {
            change({ ctv: "", the: "", "hh-tt": "", hh: "" });
          }}
        />
      )}
    </div>
  );
}
