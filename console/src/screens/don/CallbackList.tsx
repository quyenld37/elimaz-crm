// Tab con Cần gọi lại (docs/plan/giao-hang.md việc 2): đơn hãng báo giao thất bại, chờ nhân viên gọi khách.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronDown, UserRound } from "lucide-react";
import { assignCallbackTask, listCallbackTasks, type CallbackTask } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import {
  FilterSelect,
  ListPager,
  failToast,
  formatCount,
  formatDateTime,
  isConflict,
  listTime,
  sizeParam,
  useCursors,
  useLinkParams,
  vnMidnight,
  SIZES,
} from "../../shared/khung";
import { CallbackPanel } from "./CallbackPanel";
import { CALLBACK_TOPIC, callNow, dueFirst, isOpen, outcomeText, overdueLabel } from "./callbackRules";
import { ListBody } from "./ListBody";
import { useStaff } from "./useStaff";

const REFRESH_MS = 60_000;
const STATUSES = [
  { id: "open", label: "Chưa gọi" },
  { id: "in_progress", label: "Đang hẹn" },
  { id: "done", label: "Đã xong" },
] as const;

/** Số việc còn mở, cho chữ trên tab con. */
export const useCallbackCount = (enabled: boolean) =>
  useQuery({
    queryKey: queryKey(CALLBACK_TOPIC, "count"),
    enabled,
    refetchInterval: REFRESH_MS,
    queryFn: () => unwrap(listCallbackTasks({ query: { limit: 1 } })),
    select: (p) => p.openCount,
  }).data;

export function CallbackList({ onOpenOrder }: { onOpenOrder: (id: string) => void }) {
  const [sp, change] = useLinkParams();
  const phone = useIsMobile();
  const now = useNow();
  const today = vnMidnight(now, 0);
  const status = STATUSES.find((s) => s.id === sp.get("goi"))?.id;
  const mine = sp.get("cuatoi") === "1";
  // Việc đã xong thì không còn quá hạn.
  const late = sp.get("quahan") === "1" && status !== "done";
  const size = SIZES.find((s) => s === sp.get("dong")) ?? "50";
  const [open, setOpen] = useState<CallbackTask | null>(null);
  const filter = { status, mine, late, size };
  const pages = useCursors(filter);
  const list = useQuery({
    queryKey: queryKey(CALLBACK_TOPIC, "list", filter, pages.cursor ?? ""),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
    queryFn: () =>
      unwrap(
        listCallbackTasks({
          query: {
            ...(status === undefined ? {} : { status }),
            ...(mine ? { assignee: "me" as const } : {}),
            ...(late ? { dueBefore: new Date().toISOString() } : {}),
            limit: Number(size),
            ...pages.page,
          },
        }),
      ),
  });
  const rows = dueFirst(list.data?.items ?? [], now);
  const filtered = status !== undefined || mine || late;
  const row = { now, today, onOpenOrder, onWrite: setOpen };
  const tick = (id: string, text: string, on: boolean, disabled = false) => (
    <Label htmlFor={`goi-${id}`} className="h-9 font-normal">
      <Checkbox
        id={`goi-${id}`}
        checked={on}
        disabled={disabled}
        onCheckedChange={(v) => {
          change({ [id]: v === true ? "1" : "" });
        }}
      />
      {text}
    </Label>
  );
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b p-3">
        <div className="max-md:w-full">
          <FilterSelect
            label="Còn phải gọi"
            value={status ?? ""}
            options={STATUSES}
            onChange={(v) => {
              change({ goi: v });
            }}
          />
        </div>
        {tick("cuatoi", "Việc của tôi", mine)}
        {tick("quahan", "Quá hạn", late, status === "done")}
      </div>
      <ListBody
        list={list}
        empty={rows.length === 0}
        what="việc cần gọi lại"
        title={filtered ? "Không có việc nào khớp bộ lọc" : "Không còn khách nào phải gọi"}
        text={filtered ? "Thử bỏ bớt bộ lọc." : "Hãng báo giao thất bại thì đơn tự vào đây, hạn gọi trong 24 giờ."}
      >
        {phone ? (
          <ul className="divide-y">
            {rows.map((t) => (
              <PhoneRow key={t.id} t={t} {...row} />
            ))}
          </ul>
        ) : (
          <DesktopTable rows={rows} {...row} />
        )}
      </ListBody>
      <ListPager
        list={list}
        pages={pages}
        size={size}
        onSize={(v) => {
          change(sizeParam(v));
        }}
      />
      {open !== null && (
        <CallbackPanel
          key={open.id}
          task={open}
          onOpenOrder={onOpenOrder}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

interface RowProps {
  now: number;
  today: number;
  onOpenOrder: (id: string) => void;
  onWrite: (t: CallbackTask) => void;
}

function OrderCode({ t, onOpenOrder }: { t: CallbackTask; onOpenOrder: RowProps["onOpenOrder"] }) {
  return (
    <Button
      variant="link"
      className="h-auto p-0 font-semibold tabular-nums"
      onClick={() => {
        onOpenOrder(t.orderId);
      }}
    >
      {t.orderCode}
    </Button>
  );
}

function Customer({ t }: { t: CallbackTask }) {
  const s = t.deliveryStats;
  const done = s === undefined ? 0 : s.delivered + s.returned;
  return (
    <div className="min-w-0">
      <div className="truncate font-semibold">{t.customerName ?? "Khách"}</div>
      {s !== undefined && (
        <div className={cn("text-xs text-foreground-mid", s.risk === "high" && "text-st-red-fg")}>
          {done === 0 ? "Chưa nhận đơn nào" : `Nhận ${formatCount(s.delivered)}/${formatCount(done)} đơn`}
          {s.risk === "high" && " · Hay hoàn"}
        </div>
      )}
    </div>
  );
}

function Failed({ t, today }: { t: CallbackTask; today: number }) {
  return (
    <div className="min-w-0">
      <div>
        Lần {t.attemptNo} <span className="text-xs text-foreground-mid">· {listTime(t.failedAt, today)}</span>
      </div>
      <div className="line-clamp-2 text-small text-foreground-mid">
        {t.failedReason === undefined || t.failedReason === "" ? "Hãng không ghi lý do" : t.failedReason}
      </div>
    </div>
  );
}

function Due({ t, now }: { t: CallbackTask; now: number }) {
  if (!isOpen(t)) return <span className="text-foreground-mid">{outcomeText(t.outcome ?? "")}</span>;
  const late = overdueLabel(t, now);
  const red = "font-medium text-st-red-fg";
  return (
    <div className="tabular-nums">
      {t.nextCallAt === undefined ? (
        <div className={cn(late !== null && red)}>{formatDateTime(t.dueAt)}</div>
      ) : (
        <div className={cn(callNow(t, now) && red)}>
          {callNow(t, now) ? "Tới giờ gọi" : "Hẹn"} {formatDateTime(t.nextCallAt)}
        </div>
      )}
      {late !== null && <div className="text-xs text-st-red-fg">{late}</div>}
    </div>
  );
}

/** Người nhận việc; bấm tên để giao cho người khác. */
function Assignee({ t }: { t: CallbackTask }) {
  const staff = useStaff();
  const qc = useQueryClient();
  const assign = useWriteAction((key, b: { assigneeId: string; version: number }) =>
    unwrap(assignCallbackTask({ path: { id: t.id }, body: b, headers: { "Idempotency-Key": key } })),
  );
  const name = t.assignee?.name ?? "";
  if (!isOpen(t)) return <span className="text-foreground-mid">{name}</span>;
  const give = async (id: string) => {
    const r = await assign.run({ assigneeId: id, version: t.version });
    if (!r.ok) {
      failToast(
        "Chưa giao được việc",
        isConflict(r.error)
          ? "Người khác vừa đổi việc này. Đã tải bản mới, xem lại rồi bấm lại."
          : r.error instanceof ApiError && r.error.code === "invalid_input"
            ? "Người này chưa có quyền gọi lại khách, chọn người khác."
            : r.error,
      );
    }
    void qc.invalidateQueries({ queryKey: queryKey(CALLBACK_TOPIC) });
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={assign.pending}
          className={cn("-ml-2 max-w-full px-2 font-normal max-md:h-9", name === "" && "text-foreground-mid")}
          aria-label={`Người nhận việc: ${name === "" ? "chưa có" : name}`}
        >
          <UserRound />
          <span className="min-w-0 truncate">{name === "" ? "Chưa có" : name}</span>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-72 w-56">
        {staff.map((s) => (
          <DropdownMenuItem key={s.id} disabled={s.id === t.assignee?.id} onSelect={() => void give(s.id)}>
            <span className="truncate">{s.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function WriteButton({ t, onWrite }: { t: CallbackTask; onWrite: RowProps["onWrite"] }) {
  return (
    <Button
      variant="outline"
      size="sm"
      className="max-md:h-9"
      onClick={() => {
        onWrite(t);
      }}
    >
      {isOpen(t) ? "Ghi kết quả" : "Xem"}
    </Button>
  );
}

function DesktopTable({ rows, ...p }: RowProps & { rows: readonly CallbackTask[] }) {
  const head = "text-small font-semibold text-foreground-mid";
  const cell = "py-2.5 whitespace-normal";
  return (
    <Table className="min-w-260 table-fixed">
      <TableHeader className="sticky top-0 z-10 bg-muted">
        <TableRow className="hover:bg-transparent">
          <TableHead className={cn(head, "w-32 pl-4")}>ID đơn</TableHead>
          <TableHead className={head}>Khách</TableHead>
          <TableHead className={cn(head, "w-44")}>Mã vận đơn</TableHead>
          <TableHead className={cn(head, "w-64")}>Lần thất bại, lý do</TableHead>
          <TableHead className={cn(head, "w-52")}>Hạn gọi</TableHead>
          <TableHead className={cn(head, "w-44")}>Người nhận việc</TableHead>
          <TableHead className="w-32" aria-label="Thao tác" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((t) => (
          <TableRow key={t.id}>
            <TableCell className={cn(cell, "pl-4")}>
              <OrderCode t={t} onOpenOrder={p.onOpenOrder} />
            </TableCell>
            <TableCell className={cell}>
              <Customer t={t} />
            </TableCell>
            <TableCell className={cn(cell, "break-all tabular-nums")}>{t.trackingCode}</TableCell>
            <TableCell className={cell}>
              <Failed t={t} today={p.today} />
            </TableCell>
            <TableCell className={cell}>
              <Due t={t} now={p.now} />
            </TableCell>
            <TableCell className={cell}>
              <Assignee t={t} />
            </TableCell>
            <TableCell className={cn(cell, "pr-4 text-right")}>
              <WriteButton t={t} onWrite={p.onWrite} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function PhoneRow({ t, now, today, onOpenOrder, onWrite }: RowProps & { t: CallbackTask }) {
  return (
    <li className="flex flex-col gap-2 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <OrderCode t={t} onOpenOrder={onOpenOrder} />
          <Customer t={t} />
        </div>
        <div className="shrink-0 text-right">
          <Due t={t} now={now} />
        </div>
      </div>
      <Failed t={t} today={today} />
      {t.trackingCode !== undefined && (
        <div className="text-xs break-all text-foreground-mid tabular-nums">{t.trackingCode}</div>
      )}
      <div className="flex items-center justify-between gap-2">
        <Assignee t={t} />
        <WriteButton t={t} onWrite={onWrite} />
      </div>
    </li>
  );
}
