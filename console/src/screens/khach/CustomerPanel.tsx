// Hồ sơ khách ở khung phải của màn Khách (?mo=id). Mẫu src/mau1812/CustomerScreen.tsx hướng C (ProfileBody): đầu hồ sơ,
// bốn ô số, thẻ Đơn hàng · Hoạt động · Ghi chú · Góp ý; cột phải Liên hệ, Địa chỉ, gợi ý trùng, các lần gộp. Nút ghi hiện
// theo quyền (customer.write, customer.merge, order.create); máy chủ vẫn là nơi chặn. Hồ sơ hiện đủ SĐT (danh sách che).
import { cn } from "cn";
import { useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  addCustomerIdentity,
  addCustomerNote,
  addCustomerTag,
  deleteCustomer,
  removeCustomerIdentity,
  removeCustomerTag,
  restoreCustomer,
  undoCustomerMerge,
  updateCustomer,
  type AddCustomerIdentityRequest,
  type Customer,
  type CustomerIdentityKind,
  type MergeCandidate,
  type OrderStatus,
  type TimelineItem,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { useNow } from "../../app/useNow";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Clamp,
  Code,
  ConfirmDialog,
  ConfirmPopover,
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  FormDialog,
  LoadingLines,
  LongText,
  Money,
  Num,
  OneLine,
  ORDER_HUE,
  Section,
  StatusBadge,
  formatDate,
  formatDateTime,
} from "../../shared/khung";
import { STATUS_TEXT } from "../don/labels";
import { STATE_TEXT, STATE_TONE, TOPIC_TEXT } from "../feedback/feedbackRules";
import {
  headers,
  reloadCustomers,
  useCustomer,
  useCustomerFeedback,
  useCustomerOrders,
  useMergeCandidates,
  usePerms,
  useTags,
  useTimeline,
} from "./customerData";
import {
  daysLeft,
  isReturnsRisk,
  mergeEntries,
  percentText,
  TAG_SOURCE_TEXT,
  tagTone,
  undoState,
} from "./customerRules";
import { MergePane } from "./MergePane";

const MAX_NOTE = 4000;
const isStatus = (v: string): v is OrderStatus => Object.hasOwn(STATUS_TEXT, v);
const KEEP_DAYS_MS = 30 * 86_400_000;

const KIND_TEXT: Readonly<Record<CustomerIdentityKind, string>> = {
  phone: "SĐT",
  email: "Email",
  zalo_uid: "Zalo",
  fb_psid: "Facebook",
  web_account: "Tài khoản web",
};
const ADD_KINDS: readonly AddCustomerIdentityRequest["kind"][] = ["phone", "email", "zalo_uid"];
const isAddKind = (v: string): v is AddCustomerIdentityRequest["kind"] => ADD_KINDS.some((k) => k === v);

/** Ghi một lệnh rồi đọc lại mọi dữ liệu khách; lỗi trả về để khối tự hiện. */
type Write =
  | { kind: "identity"; id: string; body: AddCustomerIdentityRequest }
  | { kind: "unidentity"; id: string; identityId: string }
  | { kind: "tag"; id: string; tagId: string }
  | { kind: "untag"; id: string; tagId: string }
  | { kind: "note"; id: string; body: string }
  | { kind: "update"; id: string; version: number; fullName: string; birthday: string }
  | { kind: "delete" | "restore"; id: string; version: number }
  | { kind: "undo"; mergeId: string };

function send(key: string, w: Write): Promise<unknown> {
  const h = headers(key);
  switch (w.kind) {
    case "identity":
      return unwrap(addCustomerIdentity({ path: { id: w.id }, body: w.body, headers: h }));
    case "unidentity":
      return unwrap(removeCustomerIdentity({ path: { id: w.id, identityId: w.identityId }, headers: h }));
    case "tag":
      return unwrap(addCustomerTag({ path: { id: w.id, tagId: w.tagId }, headers: h }));
    case "untag":
      return unwrap(removeCustomerTag({ path: { id: w.id, tagId: w.tagId }, headers: h }));
    case "note":
      return unwrap(addCustomerNote({ path: { id: w.id }, body: { body: w.body }, headers: h }));
    case "update":
      return unwrap(
        updateCustomer({
          path: { id: w.id },
          body: {
            version: w.version,
            fullName: w.fullName,
            ...(w.birthday === "" ? { clearBirthday: true } : { birthday: w.birthday }),
          },
          headers: h,
        }),
      );
    case "delete":
      return unwrap(deleteCustomer({ path: { id: w.id }, body: { version: w.version }, headers: h }));
    case "restore":
      return unwrap(restoreCustomer({ path: { id: w.id }, body: { version: w.version }, headers: h }));
    case "undo":
      return unwrap(undoCustomerMerge({ path: { mergeId: w.mergeId }, headers: h }));
  }
}

export function CustomerPanel({
  id,
  onOpen,
  onDirty,
}: {
  id: string;
  /** Mở khách khác ở khung phải (sau khi gộp: hồ sơ giữ lại; null: đóng khung, vd. sau khi xóa). */
  onOpen: (id: string | null) => void;
  onDirty: (d: boolean) => void;
}) {
  const c = useCustomer(id);
  if (c.isPending) return <LoadingLines className="p-5" />;
  if (c.isError) {
    const e = c.error;
    if (e instanceof ApiError && e.status === 403) return <ForbiddenBlock what="hồ sơ khách" />;
    return (
      <ErrorBlock
        what={e instanceof ApiError && e.status === 404 ? "hồ sơ khách (khách không còn)" : "hồ sơ khách"}
        requestId={e instanceof ApiError ? e.requestId : undefined}
        onRetry={() => void c.refetch()}
      />
    );
  }
  return <Profile key={c.data.rootId} c={c.data} onOpen={onOpen} onDirty={onDirty} />;
}

function Profile({
  c,
  onOpen,
  onDirty,
}: {
  c: Customer;
  onOpen: (id: string | null) => void;
  onDirty: (d: boolean) => void;
}) {
  const qc = useQueryClient();
  const { can } = usePerms();
  const canWrite = can("customer.write") && c.deletedAt === undefined;
  const canMerge = can("customer.merge") && c.deletedAt === undefined;
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const [merging, setMerging] = useState<MergeCandidate | "search" | null>(null);
  const act = useWriteAction(send);

  const run = async (w: Write) => {
    const r = await act.run(w);
    if (r.ok || (r.error instanceof ApiError && r.error.code === "version_conflict")) reloadCustomers(qc);
    return r.ok;
  };

  if (merging !== null) {
    return (
      <MergePane
        a={c}
        candidate={merging === "search" ? undefined : merging}
        onCancel={() => {
          setMerging(null);
        }}
        onDone={(survivorId) => {
          setMerging(null);
          onOpen(survivorId);
        }}
      />
    );
  }

  const s = c.stats;
  const avg = s.orderCount > 0 ? Math.round(s.totalSpent / s.orderCount) : null;
  const risk = isReturnsRisk(s.returnRateBp);
  const restoreUntil = c.deletedAt === undefined ? null : new Date(Date.parse(c.deletedAt) + KEEP_DAYS_MS);

  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:p-5">
      <div className="flex min-w-0 flex-col gap-3 @2xl:flex-row @2xl:items-start">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-semibold wrap-anywhere">{c.fullName}</h2>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <Code cut>{c.code}</Code>
            <span>· Khách từ {formatDate(c.createdAt)}</span>
            {c.birthday !== undefined && <span>· Sinh nhật {formatDate(c.birthday)}</span>}
            <StatusBadge hue={c.lifecycle === "customer" ? "green" : "gray"}>
              {c.lifecycle === "customer" ? "Đã mua" : "Tiềm năng"}
            </StatusBadge>
          </div>
          <Tags c={c} canWrite={canWrite} run={run} busy={act.pending} />
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {can("order.create") && c.deletedAt === undefined && (
            <Button asChild className="h-ctl">
              <Link to={`/don?mo=moi&khach=${c.rootId}`}>
                <Plus />
                Tạo đơn
              </Link>
            </Button>
          )}
          {(canWrite || canMerge) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="size-ctl" aria-label="Thêm thao tác">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canWrite && (
                  <DropdownMenuItem
                    onSelect={() => {
                      setDialog("edit");
                    }}
                  >
                    Sửa hồ sơ
                  </DropdownMenuItem>
                )}
                {canMerge && (
                  <DropdownMenuItem
                    onSelect={() => {
                      setMerging("search");
                    }}
                  >
                    Gộp với khách khác…
                  </DropdownMenuItem>
                )}
                {canWrite && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => {
                        setDialog("delete");
                      }}
                    >
                      Xóa khách
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {restoreUntil !== null && (
        <Alert className="border-st-amber-line bg-st-amber-bg text-st-amber-fg">
          <AlertDescription className="flex flex-wrap items-center gap-2 text-st-amber-fg">
            <span className="min-w-0 flex-1">
              Khách đã xóa. Còn {daysLeft(restoreUntil.toISOString(), new Date())} ngày để khôi phục (tới{" "}
              {formatDate(restoreUntil)}).
            </span>
            {can("customer.write") && (
              <Button
                size="sm"
                variant="outline"
                disabled={act.pending}
                onClick={() => void run({ kind: "restore", id: c.rootId, version: c.version })}
              >
                Khôi phục
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {act.message !== null && dialog === null && (
        <Alert variant="destructive">
          <AlertDescription>{act.message}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-2 rounded-md border bg-background @2xl:grid-cols-4 @2xl:divide-x">
        <Stat
          label="Tổng chi"
          sub={s.lastOrderAt === undefined ? "Chưa mua" : `Mua gần nhất ${formatDate(s.lastOrderAt)}`}
        >
          <Money value={s.totalSpent} />
        </Stat>
        <Stat label="Số đơn" sub={`${String(s.deliveredCount)} thành công · ${String(s.returnedCount)} hoàn`}>
          <Num value={s.orderCount} />
        </Stat>
        <Stat label="Giá trị TB" sub="Tổng chi chia số đơn">
          {avg === null ? "—" : <Money value={avg} />}
        </Stat>
        <Stat label="Tỉ lệ hoàn" sub={risk ? "Hay hoàn (từ 20%)" : "Dưới 20%"} warn={risk}>
          {percentText(s.returnRateBp)}
        </Stat>
      </div>

      <div className="grid min-w-0 gap-4 @4xl:grid-cols-[1fr_300px]">
        <ProfileTabs c={c} canNote={canWrite} onDirty={onDirty} />
        <div className="flex min-w-0 flex-col gap-4">
          <Contacts c={c} canWrite={canWrite} run={run} busy={act.pending} />
          <Addresses c={c} />
          {canMerge && (
            <Duplicates
              id={c.rootId}
              onPick={(m) => {
                setMerging(m);
              }}
            />
          )}
          {c.memberIds.length > 1 && <Merges c={c} canUndo={can("customer.merge")} run={run} busy={act.pending} />}
        </div>
      </div>

      {dialog === "edit" && (
        <EditDialog
          c={c}
          busy={act.pending}
          error={act.message ?? undefined}
          onSave={async (fullName, birthday) => {
            if (await run({ kind: "update", id: c.rootId, version: c.version, fullName, birthday })) setDialog(null);
          }}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(o) => {
          if (!o) setDialog(null);
        }}
        title={`Xóa khách ${c.fullName}?`}
        text="Khách vào mục Đã xóa, giữ 30 ngày và khôi phục được trong thời gian đó. Đơn cũ vẫn giữ."
        confirmLabel="Xóa"
        danger
        busy={act.pending}
        error={act.message ?? undefined}
        onConfirm={() =>
          void (async () => {
            if (await run({ kind: "delete", id: c.rootId, version: c.version })) {
              setDialog(null);
              onOpen(null);
            }
          })()
        }
      />
    </div>
  );
}

function Stat({
  label,
  sub,
  warn = false,
  children,
}: {
  label: string;
  sub: string;
  warn?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 px-4 py-2.5 max-@2xl:odd:border-r max-@2xl:[&:nth-child(-n+2)]:border-b">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={cn("font-mono text-base font-medium tabular-nums", warn && "text-st-orange-fg")}>
        {children}
      </span>
      <OneLine text={sub} className="text-2xs text-muted-foreground" />
    </div>
  );
}

type Run = (w: Write) => Promise<boolean>;

function Tags({ c, canWrite, run, busy }: { c: Customer; canWrite: boolean; run: Run; busy: boolean }) {
  const tags = useTags();
  const [adding, setAdding] = useState(false);
  const mine = new Set(c.tags.map((t) => t.tag.id));
  const free = (tags.data?.items ?? []).filter((t) => !mine.has(t.id));
  if (c.tags.length === 0 && !canWrite) return null;
  return (
    <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
      {c.tags.map((t) => (
        <span key={t.tag.id} className="flex min-w-0 max-w-full items-center">
          <StatusBadge hue={tagTone(t.tag.color)} className="min-w-0 max-w-56 shrink">
            <OneLine text={t.tag.name} />
            <span className="sr-only">({TAG_SOURCE_TEXT[t.source]})</span>
          </StatusBadge>
          {t.source === "staff" && canWrite && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Gỡ nhãn ${t.tag.name}`}
              disabled={busy}
              onClick={() => void run({ kind: "untag", id: c.rootId, tagId: t.tag.id })}
            >
              <X />
            </Button>
          )}
        </span>
      ))}
      {canWrite &&
        (adding ? (
          <Select
            value=""
            onValueChange={(v) => {
              setAdding(false);
              void run({ kind: "tag", id: c.rootId, tagId: v });
            }}
          >
            <SelectTrigger size="sm" className="w-44" aria-label="Chọn nhãn">
              <SelectValue placeholder="Chọn nhãn" />
            </SelectTrigger>
            <SelectContent>
              {free.length === 0 && (
                <div className="px-2 py-1.5 text-sm text-muted-foreground">Không còn nhãn nào để gắn</div>
              )}
              {free.map((t) => (
                <SelectItem key={t.id} value={t.id} className="wrap-anywhere">
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-xs"
            onClick={() => {
              setAdding(true);
            }}
          >
            <Plus />
            Thêm nhãn
          </Button>
        ))}
    </div>
  );
}

function ProfileTabs({ c, canNote, onDirty }: { c: Customer; canNote: boolean; onDirty: (d: boolean) => void }) {
  const { can } = usePerms();
  const tl = useTimeline(c.rootId);
  const items = tl.data?.pages.flatMap((p) => p.items) ?? [];
  const notes = items.filter((i) => i.kind === "note");
  const canFeedback = can("customer.feedback.read");
  return (
    <Section title="Đơn và hoạt động" className="min-w-0">
      <Tabs defaultValue="don" className="min-w-0">
        <TabsList className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto">
          <TabsTrigger value="don" className="h-7 flex-none gap-1.5 px-2.5">
            Đơn hàng <Num value={c.stats.orderCount} className="text-xs text-muted-foreground" />
          </TabsTrigger>
          <TabsTrigger value="hd" className="h-7 flex-none px-2.5">
            Hoạt động
          </TabsTrigger>
          <TabsTrigger value="gc" className="h-7 flex-none gap-1.5 px-2.5">
            Ghi chú {tl.isSuccess && <Num value={notes.length} className="text-xs text-muted-foreground" />}
          </TabsTrigger>
          {canFeedback && (
            <TabsTrigger value="gy" className="h-7 flex-none px-2.5">
              Góp ý
            </TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="don" className="pt-3">
          <Orders c={c} />
        </TabsContent>
        <TabsContent value="hd" className="pt-3">
          <Timeline c={c} items={items} tl={tl} />
        </TabsContent>
        <TabsContent value="gc" className="flex flex-col gap-3 pt-3">
          {canNote && <NoteBox id={c.rootId} onDirty={onDirty} />}
          <Timeline c={c} items={notes} tl={tl} empty="Chưa có ghi chú." />
        </TabsContent>
        {canFeedback && (
          <TabsContent value="gy" className="pt-3">
            <Feedback c={c} />
          </TabsContent>
        )}
      </Tabs>
    </Section>
  );
}

function Orders({ c }: { c: Customer }) {
  const q = useCustomerOrders(c.rootId);
  if (q.isPending) return <LoadingLines rows={4} />;
  if (q.isError)
    return (
      <ErrorBlock
        what="đơn của khách"
        requestId={q.error instanceof ApiError ? q.error.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  if (q.data.items.length === 0) return <EmptyBlock title="Chưa có đơn nào" />;
  return (
    <div className="flex min-w-0 flex-col">
      <ul className="divide-y">
        {q.data.items.map((o) => (
          <li key={o.id}>
            <Link
              to={`/don?nhom=all&mo=${o.id}`}
              className="flex min-w-0 items-center gap-3 py-2.5 text-sm hover:bg-muted/50"
            >
              <Code cut className="w-32 shrink-0 text-primary">
                {o.code}
              </Code>
              <span className="min-w-0 flex-1 text-muted-foreground">
                <OneLine text={`${String(o.itemCount)} món · ${formatDate(o.createdAt)}`} />
              </span>
              <StatusBadge hue={ORDER_HUE[o.label]}>{STATUS_TEXT[o.status]}</StatusBadge>
              <Money value={o.grandTotal} className="w-28 shrink-0 text-right" />
            </Link>
          </li>
        ))}
      </ul>
      {c.stats.orderCount > q.data.items.length && (
        <p className="pt-2 text-xs text-muted-foreground">
          {q.data.items.length} đơn gần nhất trong <Num value={c.stats.orderCount} /> đơn
        </p>
      )}
    </div>
  );
}

function itemText(i: TimelineItem, c: Customer): ReactNode {
  const s = i.summary ?? {};
  switch (i.kind) {
    case "order_created": {
      const total = Number(s.grand_total);
      return (
        <>
          Đơn mới{" "}
          <Link className="text-primary" to={`/don?nhom=all&mo=${i.refId}`}>
            {s.code ?? ""}
          </Link>
          {Number.isSafeInteger(total) && (
            <>
              {" "}
              · <Money value={total} />
            </>
          )}
        </>
      );
    }
    case "order_status": {
      const to = s.to_status ?? "";
      return `Đơn ${s.code ?? ""} → ${isStatus(to) ? STATUS_TEXT[to] : to}`;
    }
    case "note":
      return "Ghi chú";
    case "merge":
      return s.survivor_id === c.rootId ? "Gộp một hồ sơ vào hồ sơ này" : "Gộp hồ sơ vào một khách khác";
    case "merge_undone":
      return "Hoàn tác một lần gộp";
    case "tag":
      return `Gắn nhãn "${s.name ?? ""}" (${s.source === "rule" ? "theo quy tắc" : "gắn tay"})`;
    case "conversation":
      return (
        <>
          Hội thoại{" "}
          <Link className="text-primary" to={`/inbox/${s.conversationId ?? i.refId}`}>
            Mở hội thoại
          </Link>
        </>
      );
    case "call":
      return "Cuộc gọi";
    default:
      return null;
  }
}

function Timeline({
  c,
  items,
  tl,
  empty = "Chưa có hoạt động.",
}: {
  c: Customer;
  items: readonly TimelineItem[];
  tl: ReturnType<typeof useTimeline>;
  empty?: string;
}) {
  if (tl.isPending) return <LoadingLines rows={4} />;
  if (tl.isError)
    return (
      <ErrorBlock
        what="hoạt động của khách"
        requestId={tl.error instanceof ApiError ? tl.error.requestId : undefined}
        onRetry={() => void tl.refetch()}
      />
    );
  const shown = items.filter((i) => itemText(i, c) !== null);
  if (shown.length === 0 && !tl.hasNextPage) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ol className="flex min-w-0 flex-col gap-3">
        {shown.map((i) => (
          <li key={`${i.kind}-${i.refId}-${i.at}`} className="flex min-w-0 gap-3 text-sm">
            <span
              className={cn(
                "mt-1.5 size-2 shrink-0 rounded-full",
                i.kind === "note" ? "bg-st-amber-fg" : i.kind.startsWith("merge") ? "bg-st-violet-fg" : "bg-st-blue-fg",
              )}
            />
            <div className="min-w-0 flex-1">
              <div className="wrap-anywhere">{itemText(i, c)}</div>
              {i.kind === "note" && i.note !== undefined && (
                <LongText text={i.note} className="mt-1 rounded-md bg-st-amber-bg/60 p-2" />
              )}
              <div className="text-xs text-muted-foreground">
                {formatDateTime(i.at)}
                {i.actor !== undefined && ` · ${i.actor.name}`}
              </div>
            </div>
          </li>
        ))}
      </ol>
      {tl.hasNextPage && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={tl.isFetchingNextPage}
          onClick={() => void tl.fetchNextPage()}
        >
          {tl.isFetchingNextPage ? "Đang tải…" : "Xem cũ hơn"}
        </Button>
      )}
    </div>
  );
}

function NoteBox({ id, onDirty }: { id: string; onDirty: (d: boolean) => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const act = useWriteAction(send);
  const save = async () => {
    const body = text.trim();
    if (body === "") return;
    const r = await act.run({ kind: "note", id, body });
    if (r.ok) {
      setText("");
      onDirty(false);
      reloadCustomers(qc);
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Textarea
        aria-label="Ghi chú mới"
        placeholder="Ghi chú về khách (chỉ nhân viên thấy). Ghi rồi không sửa, không xóa được."
        maxLength={MAX_NOTE}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onDirty(e.target.value.trim() !== "");
        }}
      />
      {act.message !== null && <p className="text-sm text-destructive">{act.message}</p>}
      <Button size="sm" className="self-end" disabled={text.trim() === "" || act.pending} onClick={() => void save()}>
        {act.pending ? "Đang lưu…" : "Thêm ghi chú"}
      </Button>
    </div>
  );
}

function Feedback({ c }: { c: Customer }) {
  const q = useCustomerFeedback(c.rootId, true);
  if (q.isPending) return <LoadingLines rows={3} />;
  if (q.isError) return <ErrorBlock what="góp ý của khách" onRetry={() => void q.refetch()} />;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {q.data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Khách chưa gửi góp ý nào.</p>
      ) : (
        <ul className="flex min-w-0 flex-col divide-y">
          {q.data.items.map((f) => (
            <li key={f.id} className="flex min-w-0 flex-col gap-1 py-2 text-sm">
              <div className="flex min-w-0 items-center gap-2">
                <span className="font-medium">{TOPIC_TEXT[f.topic]}</span>
                <span className="text-xs text-muted-foreground">{formatDateTime(f.createdAt)}</span>
                <StatusBadge hue={STATE_TONE[f.state]} className="ml-auto">
                  {STATE_TEXT[f.state]}
                </StatusBadge>
              </div>
              <Clamp text={f.body} className="text-muted-foreground" />
            </li>
          ))}
        </ul>
      )}
      <Button asChild variant="link" size="sm" className="self-start px-0">
        <Link to={`/khach/gop-y?khach=${c.rootId}`}>Xem ở màn Góp ý</Link>
      </Button>
    </div>
  );
}

function Contacts({ c, canWrite, run, busy }: { c: Customer; canWrite: boolean; run: Run; busy: boolean }) {
  const [kind, setKind] = useState<AddCustomerIdentityRequest["kind"]>("phone");
  const [value, setValue] = useState("");
  const add = async () => {
    const v = value.trim();
    if (v === "") return;
    if (
      await run({ kind: "identity", id: c.rootId, body: { kind, value: kind === "phone" ? v.replace(/\D/g, "") : v } })
    )
      setValue("");
  };
  return (
    <Section title="Liên hệ">
      <div className="flex min-w-0 flex-col gap-3">
        {c.identities.length === 0 && <p className="text-sm text-muted-foreground">Chưa có liên hệ.</p>}
        <dl className="flex min-w-0 flex-col gap-2 text-sm">
          {c.identities.map((i) => (
            <div key={i.id} className="flex min-w-0 items-center gap-2">
              <dt className="w-24 shrink-0 text-muted-foreground">{KIND_TEXT[i.kind]}</dt>
              <dd className="min-w-0 flex-1">
                {i.kind === "fb_psid" || i.kind === "web_account" ? (
                  <span className="text-muted-foreground">Đã liên kết</span>
                ) : (
                  <OneLine text={i.value} className={i.kind === "phone" ? "font-mono" : undefined} />
                )}
              </dd>
              {canWrite && i.kind !== "fb_psid" && (
                <ConfirmPopover
                  question={`Gỡ ${KIND_TEXT[i.kind]} này khỏi hồ sơ?`}
                  confirmLabel="Gỡ"
                  onConfirm={() => void run({ kind: "unidentity", id: c.rootId, identityId: i.id })}
                >
                  <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`Gỡ ${KIND_TEXT[i.kind]}`}>
                    <X />
                  </Button>
                </ConfirmPopover>
              )}
            </div>
          ))}
        </dl>
        {canWrite && (
          <div className="flex min-w-0 gap-2">
            <Select
              value={kind}
              onValueChange={(v) => {
                if (isAddKind(v)) setKind(v);
              }}
            >
              <SelectTrigger className="w-24 shrink-0" aria-label="Loại liên hệ">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ADD_KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {KIND_TEXT[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              aria-label="Liên hệ mới"
              className="min-w-0 flex-1"
              inputMode={kind === "phone" ? "tel" : undefined}
              maxLength={200}
              placeholder={kind === "phone" ? "0912 345 678" : kind === "email" ? "ten@vidu.vn" : "Mã Zalo"}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void add();
              }}
            />
            <Button variant="outline" disabled={value.trim() === "" || busy} onClick={() => void add()}>
              Thêm
            </Button>
          </div>
        )}
      </div>
    </Section>
  );
}

function Addresses({ c }: { c: Customer }) {
  return (
    <Section title={`Địa chỉ (${String(c.addresses.length)})`}>
      {c.addresses.length === 0 ? (
        <p className="text-sm text-muted-foreground">Chưa có địa chỉ. Địa chỉ được lưu khi lên đơn.</p>
      ) : (
        <ul className="flex min-w-0 flex-col gap-3 text-sm">
          {c.addresses.map((a) => (
            <li key={a.id} className="flex min-w-0 flex-col gap-0.5">
              <div className="flex min-w-0 items-center gap-2">
                <OneLine text={a.address.name} className="font-medium" />
                {a.isDefault && <StatusBadge hue="blue">Mặc định</StatusBadge>}
              </div>
              <span className="font-mono text-xs text-muted-foreground">{a.address.phone}</span>
              <Clamp
                text={[a.address.line, a.address.wardName, a.address.provinceName]
                  .filter((x) => x !== undefined && x !== "")
                  .join(", ")}
              />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Duplicates({ id, onPick }: { id: string; onPick: (m: MergeCandidate) => void }) {
  const q = useMergeCandidates(id, true);
  if (!q.isSuccess || q.data.items.length === 0) return null;
  return (
    <Section title="Có thể là cùng một khách">
      <ul className="flex min-w-0 flex-col gap-3 text-sm">
        {q.data.items.map((m) => (
          <li key={m.rootId} className="flex min-w-0 flex-col gap-1">
            <OneLine text={m.fullName} className="font-medium" />
            <span className="text-xs text-muted-foreground">
              {m.code} · trùng SĐT {m.matchedPhones.join(", ")} · {m.stats.orderCount} đơn
            </span>
            <Button
              size="sm"
              variant="outline"
              className="self-start"
              onClick={() => {
                onPick(m);
              }}
            >
              So sánh và gộp
            </Button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Merges({ c, canUndo, run, busy }: { c: Customer; canUndo: boolean; run: Run; busy: boolean }) {
  const tl = useTimeline(c.rootId);
  const entries = mergeEntries(tl.data?.pages.flatMap((p) => p.items) ?? []);
  const now = useNow();
  return (
    <Section
      title="Hồ sơ đã gộp"
      aside={<span className="text-xs text-muted-foreground">{c.memberIds.length} hồ sơ</span>}
    >
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nhóm gồm {c.memberIds.length} hồ sơ.</p>
      ) : (
        <ul className="flex min-w-0 flex-col gap-2 text-sm">
          {entries.map((e) => {
            const st = undoState(e, now);
            return (
              <li key={e.id} className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1">
                  <OneLine text={`Gộp lúc ${formatDateTime(e.at)}${e.actor === "" ? "" : ` · ${e.actor}`}`} />
                  {st !== "open" && (
                    <span className="text-xs text-muted-foreground">
                      {st === "undone" ? "Đã hoàn tác" : "Quá 30 ngày, không hoàn tác được"}
                    </span>
                  )}
                </span>
                {canUndo && st === "open" && (
                  <ConfirmPopover
                    question="Hoàn tác lần gộp này?"
                    text="Hai hồ sơ tách ra như trước khi gộp."
                    confirmLabel="Hoàn tác"
                    onConfirm={() => void run({ kind: "undo", mergeId: e.id })}
                  >
                    <Button size="sm" variant="outline" disabled={busy}>
                      Hoàn tác
                    </Button>
                  </ConfirmPopover>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function EditDialog({
  c,
  busy,
  error,
  onSave,
  onClose,
}: {
  c: Customer;
  busy: boolean;
  error: string | undefined;
  onSave: (fullName: string, birthday: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(c.fullName);
  const [birthday, setBirthday] = useState(c.birthday ?? "");
  const [tried, setTried] = useState(false);
  const dirty = name !== c.fullName || birthday !== (c.birthday ?? "");
  return (
    <FormDialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title="Sửa hồ sơ"
      submitLabel="Lưu"
      busy={busy}
      dirty={dirty}
      error={error}
      onSubmit={() => {
        setTried(true);
        if (name.trim() !== "") void onSave(name.trim(), birthday);
      }}
    >
      <Field>
        <FieldLabel htmlFor="kh-ten">Họ tên *</FieldLabel>
        <Input
          id="kh-ten"
          maxLength={200}
          value={name}
          aria-invalid={tried && name.trim() === ""}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        {tried && name.trim() === "" && <p className="text-sm text-destructive">Nhập họ tên</p>}
      </Field>
      <Field>
        <FieldLabel htmlFor="kh-sinh">Ngày sinh</FieldLabel>
        <Input
          id="kh-sinh"
          type="date"
          value={birthday}
          onChange={(e) => {
            setBirthday(e.target.value);
          }}
        />
      </Field>
    </FormDialog>
  );
}
