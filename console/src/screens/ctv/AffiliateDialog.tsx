// Hồ sơ CTV (plan docs/plan/ctv.md việc 2): khung to trên danh sách, mở bằng ?ctv=<mã nội bộ>&the=<tab>. Tab Đơn và
// hoa hồng là bảng của Sổ hoa hồng (CommissionTable).
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Copy } from "lucide-react";
import { getAffiliate, type AffiliateDetail } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import {
  FullDialog,
  Money,
  StatusBadge,
  patchParams,
  usePerms,
  DialogBar,
  DialogPending,
  useLinkParams,
  useTabInView,
} from "../../shared/khung";
import { ActionButtons, ActionPopup } from "./AffiliateActions";
import { AttachPopup } from "./AttachPopup";
import { AffiliateEditForm } from "./AffiliateForm";
import { BalanceTab } from "./BalanceTab";
import { OwnRequests } from "./ChangeRequests";
import { CommissionTable } from "./CommissionTable";
import { copyText } from "./copyText";
import { STATUS_HUE, STATUS_TEXT, actionsOf, identityNext, primaryOf, type ActionId } from "./ctvRules";
import { InfoTab } from "./InfoTab";
import { PayoutProfileTab } from "./PayoutProfileTab";
import { usePilotFull } from "./useCtvSettings";
import { DialogSkeleton } from "./ctvParts";

const TABS = [
  { key: "tin", text: "Thông tin" },
  { key: "nhan-tien", text: "Nhận tiền" },
  { key: "don", text: "Đơn và hoa hồng" },
  { key: "so", text: "Lịch sử số dư" },
] as const;

function AffiliateDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({
    queryKey: queryKey("affiliate", "detail", id),
    queryFn: () => unwrap(getAffiliate({ path: { id } })),
  });
  return (
    <FullDialog title="Hồ sơ CTV" text="Thông tin, số dư và thao tác của một cộng tác viên" onClose={onClose}>
      {q.data !== undefined ? (
        <View detail={q.data} onClose={onClose} />
      ) : (
        <>
          <DialogBar className="items-start border-b md:items-center" onClose={onClose} />
          <DialogPending
            q={q}
            what="hồ sơ CTV này"
            missing={{ title: "Không tìm thấy CTV", text: "Hồ sơ không còn hoặc đường link sai." }}
            onClose={onClose}
          >
            <DialogSkeleton />
          </DialogPending>
        </>
      )}
    </FullDialog>
  );
}

/** Hồ sơ đang mở theo đường link (?ctv=…); đóng thì bỏ luôn tham số của các tab trong hồ sơ. */
export function AffiliateFromLink() {
  const [sp, change] = useLinkParams();
  const id = sp.get("ctv");
  if (id === null) return null;
  return (
    <AffiliateDialog
      key={id}
      id={id}
      onClose={() => {
        change({ ctv: "", the: "", "hh-tt": "", hh: "" });
      }}
    />
  );
}

function View({ detail, onClose }: { detail: AffiliateDetail; onClose: () => void }) {
  const [sp, setSp] = useSearchParams();
  const tab = TABS.find((t) => t.key === sp.get("the"))?.key ?? "tin";
  const { can } = usePerms();
  const [doing, setDoing] = useState<ActionId | null>(null);
  const a = detail.affiliate;
  const erased = a.erasedAt !== undefined;

  const actions = actionsOf(detail, can, usePilotFull());
  // Chờ duyệt đã ghi lý do khóa ở dải 3 bước; còn lại (Kích hoạt lại) ghi ở đầu thân.
  const main = primaryOf(actions);
  const why = main !== undefined && a.status !== "pending" ? main.locked : undefined;
  const tabs = useTabInView(tab);
  const go = (next: string) => {
    setSp((prev) => patchParams(prev, { the: next === "tin" ? "" : next }), { replace: true });
  };
  const buttons = !erased && (actions.length > 0 || can("affiliate.manage"));
  const bar = <ActionButtons actions={actions} manage={!erased && can("affiliate.manage")} onDo={setDoing} />;

  return (
    <>
      <DialogBar className="items-start border-b md:items-center" onClose={onClose}>
        <h2 className="max-w-full text-2xl font-bold tracking-tight break-words">{a.fullName}</h2>
        <span className="flex items-center gap-1 text-foreground-mid tabular-nums">
          {a.code ?? "Chưa có mã"}
          {a.code !== undefined && !erased && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="max-md:size-9"
              aria-label="Sao chép mã"
              onClick={() => {
                copyText(a.code ?? "", "Đã sao chép mã");
              }}
            >
              <Copy />
            </Button>
          )}
        </span>
        <StatusBadge hue={STATUS_HUE[a.status]}>{STATUS_TEXT[a.status]}</StatusBadge>
        {erased && <StatusBadge hue="gray">Đã xóa</StatusBadge>}
        {buttons && <span className="ml-auto flex gap-2 max-md:hidden">{bar}</span>}
      </DialogBar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-4 pt-4 pb-2 md:px-6">
          {!erased && !a.identityVerified && (a.status === "active" || a.status === "suspended") && (
            <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
              Chưa xác thực danh tính nên chưa chi được hoa hồng. {identityNext(detail.profile)}
            </p>
          )}
          {why !== undefined && (
            <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">Chưa kích hoạt lại được. {why}.</p>
          )}
          <Balances detail={detail} />
        </div>
        <Tabs value={tab} onValueChange={go} className="sticky top-0 z-10">
          <div
            ref={tabs}
            className="no-scrollbar mx-auto w-full max-w-7xl overflow-x-auto border-b bg-page px-2 md:px-4"
          >
            <TabsList
              variant="line"
              aria-label="Phần của hồ sơ"
              className="h-11 min-w-max justify-start group-data-horizontal/tabs:h-11"
            >
              {TABS.map((t) => (
                <TabsTrigger
                  key={t.key}
                  value={t.key}
                  className="flex-none px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong"
                >
                  {t.text}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        <div className="mx-auto w-full max-w-7xl p-4 md:p-6">
          {tab === "tin" ? (
            <div className="flex flex-col gap-4 md:gap-6">
              {!erased && <OwnRequests affiliateId={a.id} />}
              <InfoTab
                detail={detail}
                actions={actions}
                onDo={setDoing}
                onPayout={
                  can("affiliate.manage")
                    ? () => {
                        go("nhan-tien");
                      }
                    : undefined
                }
              />
            </div>
          ) : tab === "nhan-tien" ? (
            <PayoutProfileTab detail={detail} />
          ) : tab === "so" ? (
            <BalanceTab id={a.id} />
          ) : (
            <Card className="gap-0 py-0">
              <CommissionTable affiliateId={a.id} />
            </Card>
          )}
        </div>
      </div>
      {buttons && (
        <div className="flex shrink-0 justify-end gap-2 border-t bg-background p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden">
          {bar}
        </div>
      )}
      {doing === "edit" && (
        <AffiliateEditForm
          detail={detail}
          gone={!actions.some((x) => x.id === "edit")}
          onClose={() => {
            setDoing(null);
          }}
          onOpen={(id) => {
            setDoing(null);
            setSp((prev) => patchParams(prev, { ctv: id, the: "" }), { replace: true });
          }}
        />
      )}
      {doing === "attach" && (
        <AttachPopup
          detail={detail}
          action={actions.find((x) => x.id === doing)}
          onClose={() => {
            setDoing(null);
          }}
        />
      )}
      {doing !== null && doing !== "edit" && doing !== "attach" && (
        <ActionPopup
          id={doing}
          detail={detail}
          action={actions.find((x) => x.id === doing)}
          onClose={() => {
            setDoing(null);
          }}
        />
      )}
    </>
  );
}

/** Dòng tiền, số của máy chủ; Được duyệt (tiền sẽ chi) to nhất. Đang giữ: hoa hồng của đơn chờ người xem. */
function Balances({ detail }: { detail: AffiliateDetail }) {
  const { balances: b, held } = detail;
  const items = [
    { text: "Dự kiến", value: b.estimated - held.estimated },
    { text: "Đang giữ", value: held.estimated + held.pending },
    { text: "Chờ duyệt", value: b.pending - held.pending },
    { text: "Được duyệt", value: b.approved, big: true },
    { text: "Đã trả", value: b.paid },
    { text: "Thuế đã khấu trừ", value: b.taxWithheld },
  ];
  return (
    <Card className="py-0">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 md:grid-cols-[1fr_1fr_1fr_1.4fr_1fr_1fr]">
        {items.map((i) => (
          <div
            key={i.text}
            className={cn("flex flex-col justify-end", i.big && "max-md:order-first max-md:col-span-2")}
          >
            <dt className="text-small text-foreground-mid">{i.text}</dt>
            <dd>
              <Money
                value={i.value}
                className={cn(
                  i.big ? "text-big font-bold" : "text-base font-semibold",
                  i.value < 0 && "text-st-red-fg [&>span]:text-st-red-fg",
                )}
              />
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
