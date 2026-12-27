// Một kỳ chi (plan docs/plan/ctv.md việc 5), mở bằng ?ky=<mã>: dải 4 bước, bảng từng CTV, khoản không chi gom xuống dưới.
// Mọi số là số máy chủ trả. Đang ghi, đang tải bản mới hay bản đang xem đã cũ thì khóa mọi nút.
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  BadgeCheck,
  Check,
  ChevronDown,
  CircleSlash,
  Download,
  FileCheck2,
  Landmark,
  RefreshCw,
  Undo2,
  X,
} from "lucide-react";
import { getAffiliatePayoutRun, getAffiliateSettings, type Payout, type PayoutRun } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  EmptyBlock,
  ErrorBlock,
  FullDialog,
  LockedItem,
  Money,
  Section,
  StatusBadge,
  TEXT_LATER,
  formatCount,
  formatDate,
  usePerms,
} from "../../shared/khung";
import {
  ApprovePopup,
  CancelPopup,
  CompletePopup,
  ExportPopup,
  FailedPopup,
  PaidPopup,
  detailKey,
  usePayoutWrite,
} from "./PayoutRunActions";
import {
  PAYOUT_HUE,
  PAYOUT_TEXT,
  RUN_HUE,
  RUN_TEXT,
  groupPayouts,
  payoutLock,
  runActions,
  runName,
  runSteps,
  whyNotPaid,
  type RunAction,
  type RunActionId,
} from "./payoutRules";
import type { PayoutRow } from "./newApi";
import { reviewCounts } from "./requestRules";

export const usePayoutSettings = () =>
  useQuery({ queryKey: queryKey("affiliate", "settings"), queryFn: () => unwrap(getAffiliateSettings()) });

const WARN = "text-sm rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg";

/** Sổ lệch: mọi nút chi khóa, dẫn sang đối soát. */
export function LedgerLocked() {
  return (
    <p role="alert" className="rounded-lg bg-st-red-bg px-3 text-sm py-2 text-st-red-fg">
      Sổ lệch nên kỳ chi đang khóa.{" "}
      <Link to="/ctv/cai-dat?tab=doi-soat" className="font-semibold underline">
        Sang Đối soát
      </Link>
    </p>
  );
}

export function SettingsFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <p role="alert" className={WARN}>
      Chưa đọc được cài đặt CTV nên các nút chi đang khóa.{" "}
      <Button variant="link" className="h-auto p-0 font-semibold text-st-amber-fg underline" onClick={onRetry}>
        Thử lại
      </Button>
    </p>
  );
}

export function PayoutRunDialog({
  id,
  listed,
  onClose,
}: {
  id: string;
  /** Dòng của kỳ này trên danh sách: chỉ ở đó máy chủ mới trả tên người lập, người duyệt. */
  listed: PayoutRun | undefined;
  onClose: () => void;
}) {
  const q = useQuery({
    queryKey: detailKey(id),
    queryFn: () => unwrap(getAffiliatePayoutRun({ path: { id } })),
  });
  return (
    <FullDialog title="Kỳ chi" text="Các khoản chi hoa hồng của một kỳ" onClose={onClose}>
      {q.data !== undefined ? (
        <View
          run={q.data.run}
          payouts={q.data.payouts}
          listed={listed}
          fetching={q.isFetching}
          failed={q.isError}
          onRetry={() => void q.refetch()}
          onClose={onClose}
        />
      ) : (
        <>
          <TopBar onClose={onClose} />
          <div className="mx-auto w-full max-w-7xl p-4 md:p-6">
            {q.error instanceof ApiError && q.error.status === 404 ? (
              <EmptyBlock
                title="Không tìm thấy kỳ chi"
                text="Kỳ không còn hoặc đường link sai."
                action={
                  <Button variant="outline" onClick={onClose}>
                    Về danh sách
                  </Button>
                }
              />
            ) : q.isError ? (
              <ErrorBlock error={q.error} what="kỳ chi này" onRetry={() => void q.refetch()} />
            ) : (
              <div className="flex flex-col gap-4" role="status" aria-label="Đang tải">
                <Skeleton className="h-24 rounded-xl" />
                <Skeleton className="h-80 rounded-xl" />
              </div>
            )}
          </div>
        </>
      )}
    </FullDialog>
  );
}

function TopBar({ onClose, children }: { onClose: () => void; children?: ReactNode }) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b bg-background px-4 py-2.5 md:px-6">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">{children}</div>
      <Button variant="ghost" size="icon-lg" aria-label="Đóng" onClick={onClose}>
        <X />
      </Button>
    </div>
  );
}

type Doing = { id: Exclude<RunActionId, "refresh" | "paid" | "failed"> } | { id: "paid" | "failed"; payout: string };

function View({
  run,
  payouts,
  listed,
  fetching,
  failed,
  onRetry,
  onClose,
}: {
  run: PayoutRun;
  payouts: readonly Payout[];
  listed: PayoutRun | undefined;
  fetching: boolean;
  failed: boolean;
  onRetry: () => void;
  onClose: () => void;
}) {
  const { can, userId } = usePerms();
  const settings = usePayoutSettings();
  const write = usePayoutWrite();
  const [doing, setDoing] = useState<Doing | null>(null);
  const actions = runActions(run, userId, can, settings.data);
  const of = (id: RunActionId) => actions.find((a) => a.id === id);
  const groups = groupPayouts(payouts);
  // Số trên màn có thể đã cũ: chưa cho bấm việc nào.
  const still = write.busy || fetching || failed;
  const start = (next: Doing) => {
    write.reset();
    setDoing(next);
  };
  const close = () => {
    setDoing(null);
  };

  const approve = of("approve");
  const ledgerLocked = settings.data?.payoutsLocked === true && run.status !== "closed" && run.status !== "cancelled";
  // Lý do chung (sổ lệch, chưa có cài đặt) đã có dải riêng.
  const why = payoutLock(settings.data) === undefined ? approve?.locked : undefined;
  const refresh = of("refresh");
  const becomesPreparer =
    refresh !== undefined &&
    approve !== undefined &&
    approve.locked === undefined &&
    settings.data?.twoPersonPayout === true &&
    run.preparedBy !== userId;
  const open = run.status === "draft" || run.status === "approved";

  const bar = (
    <RunButtons
      actions={actions}
      later={open && (can("affiliate.payout.prepare") || can("affiliate.payout.approve"))}
      still={still}
      refreshing={write.busy && doing === null}
      onRefresh={() => {
        write.reset();
        void write.run({ act: "refresh", run: run.id, version: run.version });
      }}
      onDo={(id) => {
        start({ id });
      }}
    />
  );
  const hasBar = actions.some((a) => a.id !== "paid" && a.id !== "failed");

  return (
    <>
      <TopBar onClose={onClose}>
        <h2 className="text-2xl font-bold tracking-tight tabular-nums">{runName(run)}</h2>
        <StatusBadge hue={RUN_HUE[run.status]}>{RUN_TEXT[run.status]}</StatusBadge>
        {hasBar && <span className="ml-auto flex gap-2 max-md:hidden">{bar}</span>}
      </TopBar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-4 md:gap-6 md:p-6">
          <div className="flex flex-col gap-3">
            {run.kind === "trial" && <p className={WARN}>Kỳ thử, không chuyển tiền</p>}
            {failed && (
              <p role="alert" className={WARN}>
                Chưa tải được bản mới nên số có thể đã cũ, các nút đang khóa.{" "}
                <Button
                  variant="link"
                  className="h-auto p-0 font-semibold text-st-amber-fg underline"
                  disabled={fetching}
                  onClick={onRetry}
                >
                  Thử lại
                </Button>
              </p>
            )}
            {ledgerLocked && <LedgerLocked />}
            {settings.data === undefined && settings.isError && actions.length > 0 && (
              <SettingsFailed onRetry={() => void settings.refetch()} />
            )}
            {why !== undefined && <p className={WARN}>Chưa duyệt được. {why}.</p>}
            {run.status !== "cancelled" && <Steps run={run} listed={listed} />}
            {run.kind === "real" && open && (
              <p className="text-foreground-mid">
                CRM không tự chuyển tiền: chuyển ở ngân hàng rồi ghi lại từng khoản ở đây.
                {becomesPreparer && " Bấm Làm mới thì bạn thành người lập, phải có người khác duyệt."}
              </p>
            )}
            {run.status === "cancelled" && (
              <p className="rounded-lg bg-muted px-3 py-2 text-foreground-mid tabular-nums">
                Kỳ đã hủy{run.closedAt === undefined ? "" : ` ngày ${formatDate(run.closedAt)}`}.
                {run.kind === "real" && " Khoản chưa trả đã quay về số dư; khoản chuyển lỗi vẫn giữ ở dưới."}
              </p>
            )}
            {run.note !== undefined && (
              <p className="rounded-lg bg-muted px-3 py-2 break-words">
                <span className="text-foreground-mid">Kết quả đối soát: </span>
                {run.note}
              </p>
            )}
          </div>
          {run.status !== "cancelled" && (
            <Payable
              run={run}
              rows={groups.payable}
              canPay={of("paid") !== undefined}
              locked={still || of("paid")?.locked !== undefined}
              onDo={(id, payout) => {
                start({ id, payout });
              }}
            />
          )}
          <NotPaid title="Chuyển khoản lỗi" money="Thực nhận" rows={groups.failed} run={run} />
          <NotPaid title="Bị chặn" money="Số tiền" rows={groups.blocked} run={run} />
          <NotPaid title="Dồn sang kỳ sau" money="Số dư" rows={groups.carried} run={run} />
          {run.status === "cancelled" && groups.failed.length === 0 && (
            <Card className="py-0">
              <EmptyBlock title="Kỳ này không có khoản chuyển lỗi" />
            </Card>
          )}
        </div>
      </div>
      {hasBar && (
        <div className="flex shrink-0 flex-wrap gap-2 border-t bg-background p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden">
          {bar}
        </div>
      )}
      {doing !== null && <RunPopupOf doing={doing} run={run} payouts={payouts} of={of} write={write} onClose={close} />}
    </>
  );
}

function RunPopupOf({
  doing,
  run,
  payouts,
  of,
  write,
  onClose,
}: {
  doing: Doing;
  run: PayoutRun;
  payouts: readonly Payout[];
  of: (id: RunActionId) => RunAction | undefined;
  write: ReturnType<typeof usePayoutWrite>;
  onClose: () => void;
}) {
  const action = of(doing.id);
  const gone =
    action === undefined ? "Kỳ này vừa đổi trạng thái, không làm được việc này nữa. Đóng hộp để xem." : action.locked;
  const common = { run, write, onClose };
  switch (doing.id) {
    case "approve":
      return <ApprovePopup {...common} gone={gone} />;
    case "cancel":
      return <CancelPopup {...common} gone={gone} />;
    case "complete":
      return <CompletePopup {...common} gone={gone} />;
    case "export":
      return <ExportPopup run={run} onClose={onClose} />;
    case "paid":
    case "failed": {
      const payout = payouts.find((p) => p.id === doing.payout);
      if (payout === undefined) return null;
      // Người khác, hay chính lần gửi vừa rớt mạng, đã ghi khoản này: không cho ghi lần nữa.
      const settled =
        payout.status === "approved"
          ? gone
          : `Khoản này đã được ghi "${PAYOUT_TEXT[payout.status]}". Đóng hộp, không ghi lần nữa.`;
      const Dialog = doing.id === "paid" ? PaidPopup : FailedPopup;
      return <Dialog {...common} payout={payout} gone={settled} />;
    }
  }
}

function RunButtons({
  actions,
  later,
  still,
  refreshing,
  onRefresh,
  onDo,
}: {
  actions: readonly RunAction[];
  /** Hiện các việc chưa làm, có ổ khóa. */
  later: boolean;
  still: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onDo: (id: Exclude<RunActionId, "refresh" | "paid" | "failed">) => void;
}) {
  const of = (id: RunActionId) => actions.find((a) => a.id === id);
  const refresh = of("refresh");
  const cancel = of("cancel");
  const main = (["approve", "complete", "export"] as const).find((id) => of(id) !== undefined);
  const MAIN = {
    approve: { text: "Duyệt", icon: BadgeCheck },
    complete: { text: "Đối soát thử xong", icon: FileCheck2 },
    export: { text: "Xuất bảng chuyển khoản", icon: Download },
  } as const;
  const Icon = main === undefined ? undefined : MAIN[main].icon;
  return (
    <>
      {(cancel !== undefined || later) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="lg" className="h-10 max-md:h-11 max-md:grow max-md:px-3">
              Thao tác <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" collisionPadding={12} className="w-64">
            {cancel !== undefined && (
              <DropdownMenuItem
                variant="destructive"
                className="py-1.5"
                disabled={still || cancel.locked !== undefined}
                onSelect={() => {
                  onDo("cancel");
                }}
              >
                <CircleSlash />
                <span>
                  Hủy kỳ
                  {cancel.locked !== undefined && <span className="block text-xs">{cancel.locked}</span>}
                </span>
              </DropdownMenuItem>
            )}
            {later && (
              <>
                <LockedItem text="Chuyển khoản tự động" />
                <LockedItem text="Chứng từ khấu trừ thuế" />
                <LockedItem text="Tệp 05/KK-TNCN" />
                <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {refresh !== undefined && (
        <Button
          variant="outline"
          size="lg"
          className="h-10 max-md:h-11 max-md:grow max-md:px-3"
          disabled={still || refresh.locked !== undefined}
          onClick={onRefresh}
        >
          {refreshing ? <Spinner /> : <RefreshCw />} Làm mới
        </Button>
      )}
      {main !== undefined && Icon !== undefined && (
        <Button
          size="lg"
          className="h-10 max-md:h-11 max-md:grow"
          disabled={still || of(main)?.locked !== undefined}
          onClick={() => {
            onDo(main);
          }}
        >
          <Icon /> {MAIN[main].text}
        </Button>
      )}
    </>
  );
}

function Steps({ run, listed }: { run: PayoutRun; listed: PayoutRun | undefined }) {
  // Điện thoại hẹp: tên một dòng, ngày một dòng.
  const by = (name: string | undefined, at: string) => (
    <>
      {name !== undefined && name !== "" && (
        <>
          <span className="max-md:block">{name}</span>
          <span className="max-md:hidden"> · </span>
        </>
      )}
      {formatDate(at)}
    </>
  );
  // Tên lấy ở danh sách: chỉ dùng khi còn đúng là người đó.
  const prepared = listed?.preparedBy === run.preparedBy ? listed?.preparedByName : undefined;
  const approved = listed?.approvedBy === run.approvedBy ? listed?.approvedByName : undefined;
  const notes = [
    by(prepared, run.preparedAt),
    run.approvedAt === undefined ? "" : by(approved, run.approvedAt),
    run.status === "draft" ? "" : `Đã trả ${formatCount(run.paidCount)}/${formatCount(run.payable)}`,
    run.closedAt === undefined ? "" : formatDate(run.closedAt),
  ];
  return (
    <Card className="gap-0 overflow-hidden py-0">
      <ol className="grid grid-cols-2 md:grid-cols-4 md:divide-x">
        {runSteps(run).map((s, i) => (
          <li
            key={s.text}
            {...(s.state === "now" ? { "aria-current": "step" } : {})}
            className={cn("flex items-start gap-2.5 p-3 md:gap-3 md:p-4", s.state === "now" && "bg-primary-soft")}
          >
            <span
              className={cn(
                "grid size-7 shrink-0 place-items-center rounded-full border text-sm font-semibold tabular-nums",
                s.state === "done" && "border-transparent bg-st-green-bg text-st-green-fg",
                s.state === "now" && "border-transparent bg-primary text-primary-foreground",
              )}
            >
              {s.state === "done" ? <Check aria-label="Đã xong" className="size-4" /> : i + 1}
            </span>
            <div className="min-w-0 pt-1">
              <div className={cn("font-semibold", (s.state === "next" || s.state === "skip") && "text-foreground-mid")}>
                {s.text}
              </div>
              <div className="text-xs text-foreground-mid tabular-nums">
                {s.state === "skip" ? "Kỳ thử bỏ qua" : notes[i]}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

const Person = ({ p }: { p: Payout }) => (
  <div className="min-w-0">
    <div className="font-semibold break-words whitespace-normal">{p.affiliateName}</div>
    <div className="text-xs text-foreground-mid tabular-nums">{p.affiliateCode}</div>
  </div>
);

function PayoutStatus({ p }: { p: Payout }) {
  return (
    <>
      {p.trial && p.status === "draft" ? (
        <StatusBadge hue="gray">Tính thử</StatusBadge>
      ) : (
        <StatusBadge hue={PAYOUT_HUE[p.status]}>{PAYOUT_TEXT[p.status]}</StatusBadge>
      )}
      {p.status === "paid" && (
        <div className="mt-1 text-xs break-all text-foreground-mid tabular-nums">
          {p.paidAt !== undefined && formatDate(p.paidAt)} · {p.bankReference}
        </div>
      )}
    </>
  );
}

/** Bốn số để soát trước khi duyệt (việc 11): số đơn, số người nhận, đơn gắn tay, đơn từng giữ rồi cho tính. */
function ReviewCounts({ p }: { p: PayoutRow }) {
  const counts = reviewCounts(p);
  if (counts === null) return null;
  return (
    <div className="text-xs tabular-nums">
      <div className="text-foreground-mid">{counts.orders}</div>
      {counts.marks.length > 0 && <div className="font-semibold text-st-amber-fg">{counts.marks.join(", ")}</div>}
    </div>
  );
}

/** Khoản chi được. Dòng tổng chỉ có Thực nhận: máy chủ không trả tổng trước thuế, tổng thuế; màn không tự cộng. */
function Payable({
  run,
  rows,
  canPay,
  locked,
  onDo,
}: {
  run: PayoutRun;
  rows: readonly Payout[];
  canPay: boolean;
  locked: boolean;
  onDo: (id: "paid" | "failed", payout: string) => void;
}) {
  const phone = useIsMobile();
  const counted = rows.some((p) => reviewCounts(p) !== null);
  const title = "Khoản chi";
  if (rows.length === 0) {
    return (
      <Section title={title} className="p-0">
        <EmptyBlock icon={Landmark} title="Không có khoản nào để chi trong kỳ này" />
      </Section>
    );
  }
  const total = `Tổng cộng ${formatCount(run.payable)} khoản`;
  // Số máy chủ trả; bản máy chủ cũ chưa có hai tổng này thì chỉ hiện Thực nhận.
  const sums =
    run.grossTotal === undefined || run.taxTotal === undefined
      ? undefined
      : { gross: run.grossTotal, tax: run.taxTotal };
  const buttons = (p: Payout) =>
    canPay &&
    p.status === "approved" && (
      <div className="flex gap-2 md:justify-end">
        <Button
          variant="outline"
          className="h-9 max-md:h-11 max-md:flex-1"
          aria-label={`Chuyển lỗi ${p.affiliateCode}`}
          disabled={locked}
          onClick={() => {
            onDo("failed", p.id);
          }}
        >
          <Undo2 /> Chuyển lỗi
        </Button>
        <Button
          variant="outline"
          className="h-9 max-md:h-11 max-md:flex-1"
          aria-label={`Ghi đã trả ${p.affiliateCode}`}
          disabled={locked}
          onClick={() => {
            onDo("paid", p.id);
          }}
        >
          <Check /> Ghi đã trả
        </Button>
      </div>
    );
  if (phone) {
    return (
      <Section title={title} className="p-0">
        <ul className="divide-y">
          {rows.map((p) => (
            <li key={p.id} className="flex flex-col gap-2 p-3">
              <div className="flex items-start justify-between gap-3">
                <Person p={p} />
                <div className="shrink-0 text-right">
                  <Money value={p.net} className="text-base font-semibold" />
                  {p.taxWithheld > 0 && (
                    <div className="text-xs text-foreground-mid">
                      <Money value={p.gross} /> − thuế <Money value={p.taxWithheld} />
                    </div>
                  )}
                </div>
              </div>
              <ReviewCounts p={p} />
              <div>
                <PayoutStatus p={p} />
              </div>
              {buttons(p)}
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between gap-3 border-t bg-muted p-3 font-semibold">
          <span>{total}</span>
          {sums === undefined && (
            <span className="text-right">
              <span className="block text-xs font-normal text-foreground-mid">Thực nhận</span>
              <Money value={run.netTotal} className="text-base" />
            </span>
          )}
        </div>
        {sums !== undefined && (
          <dl className="grid grid-cols-[1fr_auto] items-baseline gap-y-1 bg-muted px-3 pb-3 [&>dd]:text-right [&>dt]:text-foreground-mid">
            <dt>Tổng</dt>
            <dd>
              <Money value={sums.gross} />
            </dd>
            <dt>Thuế</dt>
            <dd>
              <Money value={sums.tax} />
            </dd>
            <dt>Thực nhận</dt>
            <dd>
              <Money value={run.netTotal} className="text-base font-semibold" />
            </dd>
          </dl>
        )}
      </Section>
    );
  }
  return (
    <Section title={title} className="p-0">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted hover:bg-muted">
            <TableHead className="min-w-40 pl-4">CTV</TableHead>
            {counted && <TableHead className="w-48 max-lg:hidden">Đơn trong khoản</TableHead>}
            <TableHead className="w-36 text-right">Tổng</TableHead>
            <TableHead className="w-32 text-right">Thuế</TableHead>
            <TableHead className="w-36 text-right">Thực nhận</TableHead>
            <TableHead className="w-56 pl-6">Trạng thái</TableHead>
            {canPay && <TableHead className="w-72 pr-4" aria-label="Việc" />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((p) => (
            <TableRow key={p.id}>
              <TableCell className="pl-4">
                <Person p={p} />
                {/* Máy tính bảng không đủ chỗ cho cột riêng. */}
                <div className="whitespace-normal lg:hidden">
                  <ReviewCounts p={p} />
                </div>
              </TableCell>
              {counted && (
                <TableCell className="whitespace-normal max-lg:hidden">
                  <ReviewCounts p={p} />
                </TableCell>
              )}
              <TableCell className="text-right">
                <Money value={p.gross} />
              </TableCell>
              <TableCell className="text-right">
                <Money value={p.taxWithheld} />
              </TableCell>
              <TableCell className="text-right">
                <Money value={p.net} className="font-semibold" />
              </TableCell>
              <TableCell className="pl-6 whitespace-normal">
                <PayoutStatus p={p} />
              </TableCell>
              {canPay && <TableCell className="pr-4">{buttons(p)}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow className="hover:bg-transparent">
            <TableCell className="pl-4 font-semibold" colSpan={sums === undefined ? 3 : 1}>
              {total}
            </TableCell>
            {counted && <TableCell className="max-lg:hidden" />}
            {sums !== undefined && (
              <>
                <TableCell className="text-right">
                  <Money value={sums.gross} className="font-semibold" />
                </TableCell>
                <TableCell className="text-right">
                  <Money value={sums.tax} className="font-semibold" />
                </TableCell>
              </>
            )}
            <TableCell className="text-right">
              <Money value={run.netTotal} className="text-base font-semibold" />
            </TableCell>
            <TableCell colSpan={canPay ? 2 : 1} />
          </TableRow>
        </TableFooter>
      </Table>
    </Section>
  );
}

function NotPaid({
  title,
  money,
  rows,
  run,
}: {
  title: string;
  /** Tên của số tiền trong nhóm này. */
  money: string;
  rows: readonly Payout[];
  run: PayoutRun;
}) {
  if (rows.length === 0) return null;
  return (
    <Section title={`${title} (${formatCount(rows.length)})`} className="p-0">
      <ul className="divide-y">
        {rows.map((p) => (
          <li
            key={p.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-3 py-2.5 md:grid-cols-[minmax(0,1fr)_10rem_minmax(0,1.4fr)] md:px-4"
          >
            <Person p={p} />
            <div className="text-right">
              <div className="text-xs text-foreground-mid">{money}</div>
              <Money
                value={p.net}
                className={cn("font-semibold", p.net < 0 && "text-st-red-fg [&>span]:text-st-red-fg")}
              />
            </div>
            <div className="break-words text-foreground-mid max-md:col-span-2 md:pl-6">
              {whyNotPaid(p, run.threshold)}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
