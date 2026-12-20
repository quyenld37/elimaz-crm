// Khung phải của /inbox/:conversationId (Task 725, mẫu src/mau1812/ChatScreen.tsx CustomerPanel; chức năng từ màn cũ
// 41cddb47 SidePanel, OrderPanel, OpenDrafts, TagSuggestion, TagPicker, ReminderForm). Một cột cuộn: thẻ khách, nút
// "Lên đơn cho khách này" và đơn nháp đang mở, nhãn hội thoại, nhắc việc, đơn gần đây. Quyền hộp chat xét theo Page của
// hội thoại (canOnPage); quyền khách, đơn xét toàn shop như máy chủ. Đang tải, lỗi: không vẽ như khách rỗng.
// Lên đơn: form Lên đơn mới (len-don/NewOrder) trong tấm trượt rộng, gửi conversationId để máy chủ gắn đơn vào hội
// thoại, Page, người bán của Page; nguồn đơn tự điền từ getConversationOrderContext. Lưu xong gợi ý một chạm
// "Gắn nhãn Đã lên đơn". Khung lên đơn đang mở → nhịp tim "drafting_order" mỗi 20 giây. Đơn nháp: "Tiếp tục" mở đơn ở
// màn Đơn (?mo=<id>), nơi hoàn tất đơn nháp.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  addConversationTag,
  completeReminder,
  createReminder,
  getConversation,
  getConversationOrderContext,
  getCustomer,
  getMe,
  listConversationTags,
  listMyReminders,
  setPresence,
  type ChatOrderRef,
  type ConversationTag,
  type CreateReminderRequest,
  type Order,
  type OrderLabel,
} from "../../../api";
import { ApiError, errorMessage, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { hasPermission } from "../../../app/nav";
import { queryKey } from "../../../app/queryClient";
import { shortTime } from "../../../app/time";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  Code,
  ConfirmDialog,
  ErrorBlock,
  LoadingLines,
  Money,
  OneLine,
  ORDER_HUE,
  StatusBadge,
} from "../../../shared/khung";
import { STATUS_TEXT } from "../../don/labels";
import { CUSTOMER_TOPIC } from "../../len-don/CustomerBlock";
import { NewOrder } from "../../len-don/NewOrder";
import { shortDate } from "../../len-don/orderRules";
import { canOnPage } from "../conversation/conversationRules";
import { detailKey } from "../conversation/messageWrites";
import { tagHue } from "../inboxRules";
import { TagChip } from "../parts";
import { PLATFORM_LABEL, platformOf } from "../platform";
import { useTagWrite } from "../tagWrite";
import { CONVERSATION_TOPIC } from "../useConversationList";
import { CustomerCard, timeError } from "./CustomerCard";
import { localInputToIso } from "./labels";
import { canCreateOrder, cardKey, remindersKey, tagsKey, useCard } from "./sidePanelData";

/** Nhịp tim "đang lên đơn" (máy chủ giữ 30 giây). */
export const HEARTBEAT_MS = 20_000;
/** Tên nhãn gợi ý sau khi lên đơn (Q25). */
export const ORDERED_TAG = "Đã lên đơn";

const isLabel = (s: string): s is OrderLabel => Object.hasOwn(ORDER_HUE, s);
const STATUS_BY_KEY: ReadonlyMap<string, string> = new Map(Object.entries(STATUS_TEXT));

function OrderStatus({ status }: { status: string }) {
  return (
    <StatusBadge hue={isLabel(status) ? ORDER_HUE[status] : "gray"}>{STATUS_BY_KEY.get(status) ?? status}</StatusBadge>
  );
}

function Block({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2 px-4 py-3">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Nhãn của hội thoại: gỡ "×", "+ Thêm" mở các nhãn chưa gắn. Người chỉ xem thấy nhãn, không có nút. */
function Tags({
  conversationId,
  tags,
  canEdit,
}: {
  conversationId: string;
  tags: readonly ConversationTag[];
  canEdit: boolean;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const all = useQuery({
    queryKey: tagsKey(),
    enabled: canEdit && open,
    queryFn: () => unwrap(listConversationTags()),
  });
  const write = useTagWrite(conversationId);
  const change = async (tagId: string, on: boolean) => {
    const r = await write.run({ tagId, on });
    if (!r.ok) return;
    setOpen(false);
    void qc.invalidateQueries({ queryKey: detailKey(conversationId) });
  };
  const has = new Set(tags.map((t) => t.id));
  const free = (all.data?.items ?? []).filter((t) => !has.has(t.id)).sort((a, b) => a.sort - b.sort);
  return (
    <Block
      title="Nhãn"
      action={
        canEdit && (
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={open}
            onClick={() => {
              setOpen(!open);
            }}
          >
            <Plus />
            Thêm
          </Button>
        )
      }
    >
      {tags.length === 0 ? (
        <p className="text-sm text-muted-foreground">Chưa gắn nhãn.</p>
      ) : (
        <div className="flex flex-wrap gap-1">
          {tags.map((t) => (
            <span key={t.id} className="flex min-w-0 items-center">
              <TagChip name={t.name} color={t.color} />
              {canEdit && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Gỡ nhãn ${t.name}`}
                  disabled={write.pending}
                  onClick={() => void change(t.id, false)}
                >
                  <X />
                </Button>
              )}
            </span>
          ))}
        </div>
      )}
      {open && (
        <>
          {all.isPending && <LoadingLines rows={1} />}
          {all.isError && (
            <p className="text-xs text-destructive" role="alert">
              {errorMessage(all.error)}
            </p>
          )}
          {all.isSuccess && free.length === 0 && (
            <p className="text-xs text-muted-foreground">Đã gắn mọi nhãn của shop.</p>
          )}
          {free.length > 0 && (
            <div role="group" aria-label="Chọn nhãn" className="flex flex-wrap gap-1 rounded-md border p-2">
              {free.map((t) => (
                <Button
                  key={t.id}
                  variant="outline"
                  size="xs"
                  className="max-w-40"
                  disabled={write.pending}
                  onClick={() => void change(t.id, true)}
                >
                  <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${DOT[tagHue(t.color)] ?? ""}`} />
                  <OneLine text={t.name} />
                </Button>
              ))}
            </div>
          )}
        </>
      )}
      {write.message !== null && (
        <p className="text-xs text-destructive" role="alert">
          {write.message}
        </p>
      )}
    </Block>
  );
}

const DOT: Readonly<Record<string, string>> = {
  gray: "bg-st-gray-fg",
  blue: "bg-st-blue-fg",
  amber: "bg-st-amber-fg",
  green: "bg-st-green-fg",
};

const MAX_REMINDER_NOTE = 500;

/** Nhắc việc của chính người xem trên hội thoại này (máy chủ không có danh sách theo hội thoại): "Xong", "+ Nhắc". */
function Reminders({ conversationId, canEdit }: { conversationId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const list = useQuery({
    queryKey: remindersKey(),
    queryFn: () => unwrap(listMyReminders()),
  });
  const mine = (list.data?.items ?? [])
    .filter((r) => r.conversationId === conversationId && (r.status === "pending" || r.status === "fired"))
    .sort((a, b) => Date.parse(a.remindAt) - Date.parse(b.remindAt));
  const reload = () => {
    void qc.invalidateQueries({ queryKey: remindersKey() });
  };
  const create = useWriteAction((key, body: CreateReminderRequest) =>
    unwrap(
      createReminder({
        path: { id: conversationId },
        body,
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const done = useWriteAction((key, rid: string) =>
    unwrap(
      completeReminder({
        path: { id: rid },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const save = async () => {
    const e = timeError(at, Date.now(), "Chọn giờ nhắc.");
    setErr(e);
    const iso = localInputToIso(at);
    if (e !== null || iso === null) return;
    const n = note.trim();
    const r = await create.run({
      remindAt: iso,
      ...(n === "" ? {} : { note: n }),
    });
    if (!r.ok) return;
    setOpen(false);
    setAt("");
    setNote("");
    reload();
  };
  return (
    <Block
      title="Nhắc việc"
      action={
        canEdit &&
        !open && (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              setOpen(true);
            }}
          >
            <Plus />
            Nhắc
          </Button>
        )
      }
    >
      {list.isPending && <LoadingLines rows={1} />}
      {list.isError && (
        <p className="text-xs text-destructive" role="alert">
          {errorMessage(list.error)}
        </p>
      )}
      {mine.map((r) => (
        <div key={r.id} className="flex items-start justify-between gap-2 text-sm">
          <span className="min-w-0 wrap-anywhere">
            {r.note === undefined || r.note === "" ? "Nhắc việc" : r.note} · <b>{shortTime(r.remindAt)}</b>
            {r.status === "fired" && <span className="text-st-amber-fg"> · đã tới giờ</span>}
          </span>
          {canEdit && (
            <Button
              variant="outline"
              size="xs"
              disabled={done.pending}
              onClick={() =>
                void done.run(r.id).then((x) => {
                  if (x.ok) reload();
                })
              }
            >
              Xong
            </Button>
          )}
        </div>
      ))}
      {list.isSuccess && mine.length === 0 && !open && (
        <p className="text-sm text-muted-foreground">Chưa có nhắc việc.</p>
      )}
      {done.message !== null && (
        <p className="text-xs text-destructive" role="alert">
          {done.message}
        </p>
      )}
      {canEdit && open && (
        <div className="flex flex-col gap-2 rounded-md border p-2.5">
          <Field data-invalid={err !== null}>
            <FieldLabel htmlFor={`nhac-${conversationId}`}>Nhắc lúc *</FieldLabel>
            <Input
              id={`nhac-${conversationId}`}
              type="datetime-local"
              value={at}
              aria-invalid={err !== null}
              onChange={(e) => {
                setAt(e.target.value);
                setErr(null);
              }}
            />
            {err !== null && <FieldError>{err}</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor={`viec-${conversationId}`}>Việc cần làm</FieldLabel>
            <Input
              id={`viec-${conversationId}`}
              placeholder="VD: Gọi lại báo hàng về"
              maxLength={MAX_REMINDER_NOTE}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
              }}
            />
          </Field>
          {create.message !== null && (
            <p className="text-xs text-destructive" role="alert">
              {create.message}
            </p>
          )}
          <div className="flex gap-2">
            <Button size="sm" disabled={create.pending} onClick={() => void save()}>
              Lưu nhắc
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setOpen(false);
                setErr(null);
              }}
            >
              Hủy
            </Button>
          </div>
        </div>
      )}
    </Block>
  );
}

/** Một đơn của khách (đơn gần đây, đơn nháp): mã, tiền, giờ, trạng thái. */
function OrderLine({ o, action }: { o: ChatOrderRef; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-md border p-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <Link to={`/don?mo=${o.id}`} className="min-w-0 font-medium text-primary">
          <Code cut>{o.code}</Code>
        </Link>
        <Money value={o.grandTotal} />
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="min-w-0">
          {o.draftExpiresAt === undefined ? shortDate(o.createdAt) : `giữ hàng tới ${shortTime(o.draftExpiresAt)}`}
        </span>
        {action ?? <OrderStatus status={o.status} />}
      </div>
    </div>
  );
}

/** Gửi nhịp tim drafting_order khi active (mỗi lần một khóa mới); lỗi bỏ qua (chỉ là tín hiệu). */
function useDraftingHeartbeat(conversationId: string, active: boolean) {
  const beat = useWriteAction((key, id: string) =>
    unwrap(
      setPresence({
        path: { id },
        body: { state: "drafting_order" },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const send = useRef((id: string) => beat.run(id));
  useEffect(() => {
    send.current = (id: string) => beat.run(id);
  });
  useEffect(() => {
    if (!active) return;
    void send.current(conversationId);
    const t = setInterval(() => {
      void send.current(conversationId);
    }, HEARTBEAT_MS);
    return () => {
      clearInterval(t);
    };
  }, [active, conversationId]);
}

/** Hộp "Đã lưu DH… · trạng thái" sau khi lên đơn, nút 'Gắn nhãn "Đã lên đơn"' (không tự gắn), "Bỏ qua". */
function TagSuggestion(p: { conversationId: string; order: Order; canTag: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const tags = useQuery({
    queryKey: tagsKey(),
    enabled: p.canTag,
    queryFn: () => unwrap(listConversationTags()),
  });
  const tag = (tags.data?.items ?? []).find((t) => t.name === ORDERED_TAG);
  const add = useWriteAction((key, tagId: string) =>
    unwrap(
      addConversationTag({
        path: { id: p.conversationId, tagId },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  return (
    <Alert>
      <AlertTitle>
        Đã lưu {p.order.code} · {STATUS_TEXT[p.order.status]} · <Money value={p.order.grandTotal} />
      </AlertTitle>
      <AlertDescription className="flex flex-col gap-2">
        <span>Đơn hiện trong &quot;Đơn gần đây&quot; của khách.</span>
        <span className="flex flex-wrap gap-2">
          {p.canTag && tag !== undefined && (
            <Button
              size="sm"
              variant="outline"
              disabled={add.pending}
              onClick={() =>
                void add.run(tag.id).then((r) => {
                  if (!r.ok) return;
                  void qc.invalidateQueries({
                    queryKey: detailKey(p.conversationId),
                  });
                  p.onClose();
                })
              }
            >
              Gắn nhãn &quot;{ORDERED_TAG}&quot;
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={p.onClose}>
            Bỏ qua
          </Button>
        </span>
        {add.message !== null && (
          <span className="text-destructive" role="alert">
            {add.message}
          </span>
        )}
      </AlertDescription>
    </Alert>
  );
}

/** Tấm trượt Lên đơn: đọc bối cảnh (nguồn đơn) rồi mở form mới với conversationId và khách của hội thoại. */
function OrderSheet(p: {
  open: boolean;
  conversationId: string;
  customer: { id: string; code: string; fullName: string };
  onClose: () => void;
  onCreated: (o: Order) => void;
}) {
  const navigate = useNavigate();
  const [dirty, setDirty] = useState(false);
  const [ask, setAsk] = useState(false);
  const ctx = useQuery({
    queryKey: queryKey(CONVERSATION_TOPIC, "order-context", p.conversationId),
    queryFn: () => unwrap(getConversationOrderContext({ path: { id: p.conversationId } })),
    enabled: p.open,
  });
  const close = () => {
    setDirty(false);
    p.onClose();
  };
  const src = ctx.data?.trafficSourceId;
  return (
    <>
      <Sheet
        open={p.open}
        onOpenChange={(o) => {
          if (o) return;
          if (dirty) setAsk(true);
          else close();
        }}
      >
        <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-3xl">
          <SheetHeader className="border-b">
            <SheetTitle>Lên đơn</SheetTitle>
            <SheetDescription>Đơn gắn vào hội thoại này, người bán của Page.</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {ctx.isPending && <LoadingLines rows={4} className="p-4" />}
            {ctx.isError && (
              <ErrorBlock
                what="khung lên đơn"
                {...(ctx.error instanceof ApiError ? { requestId: ctx.error.requestId } : {})}
                onRetry={() => void ctx.refetch()}
              />
            )}
            {ctx.isSuccess && (
              <NewOrder
                conversationId={ctx.data.conversationId}
                initialCustomer={p.customer}
                {...(src === undefined || src === null ? {} : { initialTrafficSourceId: src })}
                onDirty={setDirty}
                onCreated={p.onCreated}
                onOpenOrder={(id) => {
                  close();
                  void navigate(`/don?mo=${id}`);
                }}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={ask}
        onOpenChange={setAsk}
        title="Bỏ đơn đang soạn?"
        text="Phần đã gõ trong form Lên đơn sẽ mất."
        confirmLabel="Bỏ đơn"
        danger
        onConfirm={() => {
          setAsk(false);
          close();
        }}
      />
    </>
  );
}

export interface SidePanelProps {
  conversationId: string;
}

export default function SidePanel({ conversationId }: SidePanelProps) {
  const qc = useQueryClient();
  const me = useQuery({
    queryKey: queryKey("identity.me"),
    queryFn: () => unwrap(getMe()),
  });
  const detail = useQuery({
    queryKey: detailKey(conversationId),
    meta: { realtimeEntity: conversationId },
    queryFn: () => unwrap(getConversation({ path: { id: conversationId } })),
  });
  const card = useCard(conversationId);
  const grants = me.data?.grants ?? [];
  const canReadCustomer = hasPermission(grants, "customer.read");
  const customerId = card.data?.customer.id ?? "";
  const profile = useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "detail", customerId),
    enabled: canReadCustomer && customerId !== "",
    queryFn: () => unwrap(getCustomer({ path: { id: customerId } })),
  });
  const [ordering, setOrdering] = useState(false);
  const [saved, setSaved] = useState<Order | null>(null);
  useDraftingHeartbeat(conversationId, ordering);

  const failed = [me, detail, card].find((q) => q.isError);
  if (failed !== undefined)
    return (
      <ErrorBlock
        what="thông tin khách"
        {...(failed.error instanceof ApiError ? { requestId: failed.error.requestId } : {})}
        onRetry={() => {
          void me.refetch();
          void detail.refetch();
          void card.refetch();
        }}
      />
    );
  if (me.data === undefined || detail.data === undefined || card.data === undefined)
    return <LoadingLines rows={6} className="p-4" />;

  const d = detail.data;
  const c = card.data;
  const meId = me.data.userId;
  const canReply = canOnPage(grants, "conversation.reply", d.page.id);
  const canCreate = canCreateOrder(grants);
  const p = profile.data;
  const a = d.conversation.assignee;
  const more = c.customer.orderCount > c.recentOrders.length;

  return (
    <div className="flex flex-col">
      <CustomerCard
        card={c}
        profile={p}
        canWriteCustomer={hasPermission(grants, "customer.write")}
        canReply={canReply}
        conversationId={conversationId}
        newLead={d.conversation.newLead === true}
        platform={PLATFORM_LABEL[platformOf(d.page)]}
        assigneeName={a === undefined ? undefined : a.id === meId ? `${a.name} (bạn)` : a.name}
      />
      <div className="flex flex-col gap-2 px-4 pb-3">
        {canCreate ? (
          <Button
            onClick={() => {
              setSaved(null);
              setOrdering(true);
            }}
          >
            <Plus />
            Lên đơn cho khách này
          </Button>
        ) : (
          <Alert>
            <AlertTitle>Bạn chưa lên đơn được ở đây.</AlertTitle>
            <AlertDescription>
              Đơn phải giữ hàng ở một kho, nên cần quyền &quot;Tạo đơn&quot; ở kho đó (hoặc toàn shop); quyền gán theo
              Page không đủ. Vẫn trả lời, gắn nhãn, nhắc việc được.
            </AlertDescription>
          </Alert>
        )}
        {saved !== null && (
          <TagSuggestion
            conversationId={conversationId}
            order={saved}
            canTag={canReply}
            onClose={() => {
              setSaved(null);
            }}
          />
        )}
        {c.openDrafts.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground">Đơn nháp đang mở</span>
            {c.openDrafts.map((o) => (
              <OrderLine
                key={o.id}
                o={o}
                action={
                  <Button asChild variant="outline" size="xs" aria-label={`Hoàn tất ${o.code}`}>
                    <Link to={`/don?mo=${o.id}`}>Tiếp tục</Link>
                  </Button>
                }
              />
            ))}
          </div>
        )}
      </div>
      <Separator />
      <Tags conversationId={conversationId} tags={d.conversation.tags} canEdit={canReply} />
      <Separator />
      <Reminders conversationId={conversationId} canEdit={canReply} />
      <Separator />
      <Block
        title="Đơn gần đây"
        action={
          p !== undefined &&
          more && (
            <Button asChild variant="link" size="sm" className="h-auto p-0">
              <Link to={`/khach/${c.customer.rootId}`}>Xem cả {c.customer.orderCount} đơn</Link>
            </Button>
          )
        }
      >
        {c.recentOrders.length === 0 ? (
          <p className="text-sm text-muted-foreground">Chưa có đơn.</p>
        ) : (
          c.recentOrders.map((o) => <OrderLine key={o.id} o={o} />)
        )}
      </Block>
      {canCreate && (
        <OrderSheet
          open={ordering}
          conversationId={conversationId}
          customer={{
            id: c.customer.id,
            code: p?.code ?? "",
            fullName: c.customer.name,
          }}
          onClose={() => {
            setOrdering(false);
          }}
          onCreated={(o) => {
            setOrdering(false);
            setSaved(o);
            void qc.invalidateQueries({ queryKey: cardKey(conversationId) });
          }}
        />
      )}
    </div>
  );
}
