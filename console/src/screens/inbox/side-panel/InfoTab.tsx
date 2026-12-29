// Tab Thông tin (plan docs/plan/hop-chat.md, việc 3): Khách, Đơn chưa xác nhận, Người phụ trách, Nhãn, Nhắc việc, Đơn gần
// đây. Mỗi hội thoại dựng lại tab này (key ở SidePanel); mọi lệnh ghi mang sẵn mã khách, mã hội thoại lúc bấm.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { AlarmClock, BellRing, Check, Plus, X } from "lucide-react";
import { toast } from "sonner";
import {
  completeReminder,
  getMe,
  listMyReminders,
  type ConversationCustomerCard,
  type ConversationDetail,
} from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { shortTime } from "../../../app/time";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  ErrorBlock,
  LoadingLines,
  Money,
  StatusBadge,
  TagChip,
  failToast,
  formatCount,
  formatDate,
} from "../../../shared/khung";
import { canOnPage } from "../conversation/conversationRules";
import { detailQuery, idem } from "../conversation/messageWrites";
import { TagMenu, useTagToggle } from "../TagMenu";
import { NEXT_OPEN } from "../../khach/cham-soc/nextApi";
import { WaitForm } from "../../khach/cham-soc/WaitForm";
import { AssignPopover } from "./AssignPopover";
import { myReminders, orderChip } from "./infoRules";
import { cardQuery, remindersKey } from "./keys";
import { ReminderDialog } from "./ReminderDialog";
import { Block, CustomerSection } from "./CustomerSection";

export function InfoTab({ conversationId }: { conversationId: string }) {
  const detail = useQuery(detailQuery(conversationId));
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const card = useQuery(cardQuery(conversationId));
  const [sp, setSp] = useSearchParams();

  const d = detail.data;
  const grants = me.data?.grants;
  if (d === undefined || grants === undefined) {
    if (detail.isError)
      return <ErrorBlock error={detail.error} what="thông tin khách" onRetry={() => void detail.refetch()} />;
    return <Waiting />;
  }
  const can = (p: string) => canOnPage(grants, p, d.page.id);
  const canCustomer = can("customer.read");
  const canOrder = can("order.read");
  const openOrder = canOrder
    ? (id: string) => {
        const next = new URLSearchParams(sp);
        next.set("don", id);
        next.delete("tab");
        setSp(next, { replace: true });
      }
    : undefined;
  const c = card.data;
  // Thiếu order.read thì ẩn cả hai khối đơn: máy chủ trả danh sách rỗng, vẽ ra sẽ thành "Khách chưa có đơn nào".
  const unconfirmed = canOrder ? (c?.unconfirmedOrders ?? []) : [];
  const failed = c === undefined && card.isError;

  return (
    <div className="divide-y">
      {c === undefined ? (
        <Block title="Khách">
          {failed ? (
            <ErrorBlock error={card.error} what="thông tin khách" onRetry={() => void card.refetch()} />
          ) : (
            <LoadingLines n={6} />
          )}
        </Block>
      ) : (
        <CustomerSection card={c} detail={d} can={can} />
      )}
      {unconfirmed.length > 0 && (
        <Block title="Đơn chưa xác nhận">
          <ul className="flex flex-col gap-2">
            {unconfirmed.map((o) => {
              const chip = orderChip(o);
              return (
                <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold tabular-nums">{o.code}</span>
                    <StatusBadge hue={chip.hue}>{chip.text}</StatusBadge>
                  </span>
                  <Money value={o.grandTotal} className="text-sm font-semibold" />
                  {openOrder !== undefined && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="max-md:h-11"
                      aria-label={`Mở đơn ${o.code}`}
                      onClick={() => {
                        openOrder(o.id);
                      }}
                    >
                      Mở đơn
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </Block>
      )}
      <Block title="Người phụ trách">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-auto min-w-0 truncate text-sm font-semibold">
            {d.conversation.assignee?.name ?? "Chưa ai nhận"}
          </span>
          {can("conversation.assign") && <AssignPopover detail={d} />}
        </div>
      </Block>
      <TagSection detail={d} canReply={can("conversation.reply")} />
      <ReminderSection
        conversationId={conversationId}
        customerName={d.conversation.customer.name}
        canReply={can("conversation.reply")}
      />
      {NEXT_OPEN && c !== undefined && canCustomer && can("customer.care.work") && (
        <WaitSection customer={{ id: c.customer.rootId, name: d.conversation.customer.name }} />
      )}
      {canOrder && !failed && (
        <Block title="Đơn gần đây">
          {c === undefined ? <LoadingLines /> : <RecentOrders card={c} canCustomer={canCustomer} onOpen={openOrder} />}
        </Block>
      )}
    </div>
  );
}

/** Khách hỏi món đang hết: ghi lại để hàng về thì có việc báo khách. */
function WaitSection({ customer }: { customer: { id: string; name: string } }) {
  const [open, setOpen] = useState(false);
  return (
    <Block
      title="Chờ hàng về"
      aside={
        <Button
          variant="outline"
          size="sm"
          className="max-md:h-11"
          onClick={() => {
            setOpen(true);
          }}
        >
          <BellRing /> Báo khi có hàng
        </Button>
      }
    >
      <p className="text-small text-foreground-mid">Khách hỏi món đang hết thì ghi lại ở đây.</p>
      {open && (
        <WaitForm
          customer={customer}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </Block>
  );
}

function Waiting() {
  return (
    <div role="status" aria-label="Đang tải thông tin khách" className="flex flex-col gap-6 p-4">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-3">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      ))}
    </div>
  );
}

function TagSection({ detail, canReply }: { detail: ConversationDetail; canReply: boolean }) {
  const tags = useTagToggle(detail);
  const own = detail.conversation.tags;
  return (
    <Block title="Nhãn">
      <div className="flex flex-wrap items-center gap-1.5">
        {own.map((t) =>
          canReply ? (
            <Button
              key={t.id}
              variant="ghost"
              className="h-auto max-w-full rounded-full p-0 max-md:h-11"
              aria-label={`Gỡ nhãn ${t.name}`}
              disabled={tags.pending}
              onClick={() => void tags.toggle(t, false)}
            >
              <TagChip name={t.name} color={t.color}>
                <X aria-hidden />
              </TagChip>
            </Button>
          ) : (
            <TagChip key={t.id} name={t.name} color={t.color} />
          ),
        )}
        {own.length === 0 && <span className="text-xs text-muted-foreground">Chưa gắn nhãn</span>}
        {canReply && (
          <TagMenu
            detail={detail}
            tags={tags}
            trigger={(busy) => (
              <Button variant="outline" size="xs" className="rounded-full px-2.5 max-md:h-11" disabled={busy}>
                {busy ? <Spinner /> : <Plus />} Thêm
              </Button>
            )}
          />
        )}
      </div>
    </Block>
  );
}

function ReminderSection({
  conversationId,
  customerName,
  canReply,
}: {
  conversationId: string;
  customerName: string;
  canReply: boolean;
}) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: remindersKey(conversationId),
    queryFn: async () => {
      const [pending, fired] = await Promise.all([
        unwrap(listMyReminders({ query: { status: "pending" } })),
        unwrap(listMyReminders({ query: { status: "fired" } })),
      ]);
      return myReminders(pending.items, fired.items, conversationId);
    },
    meta: { realtimeEntity: conversationId },
  });
  const done = useWriteAction((key, b: { id: string }) =>
    unwrap(completeReminder({ path: { id: b.id }, headers: idem(key) })),
  );
  const finish = async (id: string) => {
    const r = await done.run({ id });
    if (r.ok) toast.success("Đã xong nhắc việc");
    else failToast("Chưa đánh dấu xong được", r.error);
    await qc.invalidateQueries({ queryKey: remindersKey(conversationId) });
  };
  return (
    <Block
      title="Nhắc việc"
      aside={
        canReply && (
          <Button
            variant="outline"
            size="sm"
            className="max-md:h-11"
            onClick={() => {
              setAdding(true);
            }}
          >
            <AlarmClock /> Thêm nhắc
          </Button>
        )
      }
    >
      {list.data === undefined ? (
        list.isError ? (
          <ErrorBlock error={list.error} what="nhắc việc" onRetry={() => void list.refetch()} />
        ) : (
          <LoadingLines n={2} />
        )
      ) : list.data.length === 0 ? (
        <p className="text-xs text-muted-foreground">Bạn chưa có nhắc việc nào ở hội thoại này.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {list.data.map((r) => (
            <li key={r.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1">
                <span className="block text-sm break-words">{r.note ?? "Nhắc việc"}</span>
                <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                  {shortTime(r.remindAt)}
                  {r.status === "fired" && <StatusBadge hue="amber">Đã tới giờ</StatusBadge>}
                </span>
              </span>
              {canReply && (
                <Button
                  variant="outline"
                  size="sm"
                  className="max-md:h-11"
                  disabled={done.pending}
                  onClick={() => void finish(r.id)}
                >
                  <Check /> Xong
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <ReminderDialog
          conversationId={conversationId}
          customerName={customerName}
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
    </Block>
  );
}

function RecentOrders({
  card,
  canCustomer,
  onOpen,
}: {
  card: ConversationCustomerCard;
  canCustomer: boolean;
  onOpen: ((id: string) => void) | undefined;
}) {
  const orders = card.recentOrders;
  const total = card.customer.orderCount;
  return (
    <>
      {orders.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {card.unconfirmedOrders.length > 0 ? "Không có đơn nào khác." : "Khách chưa có đơn nào."}
        </p>
      ) : (
        <ul className="divide-y">
          {orders.map((o) => {
            const chip = orderChip(o);
            const row = (
              <>
                <span className="flex flex-col items-start">
                  <span className="text-sm font-semibold tabular-nums">{o.code}</span>
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    {formatDate(o.createdAt)}
                  </span>
                </span>
                <span className="ml-auto flex min-w-0 flex-col items-end gap-0.5">
                  <Money value={o.grandTotal} className="text-sm font-semibold" />
                  <StatusBadge hue={chip.hue}>{chip.text}</StatusBadge>
                </span>
              </>
            );
            return (
              <li key={o.id}>
                {onOpen === undefined ? (
                  <div className="flex items-center gap-3 py-2">{row}</div>
                ) : (
                  <Button
                    variant="ghost"
                    className="h-auto w-full justify-start gap-3 px-1 py-2"
                    aria-label={`Mở đơn ${o.code}`}
                    onClick={() => {
                      onOpen(o.id);
                    }}
                  >
                    {row}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canCustomer && total > orders.length && orders.length > 0 && (
        <Button asChild variant="link" className="h-auto self-start px-0 text-primary-strong max-md:h-11">
          <Link to={`/khach?khach=${card.customer.rootId}&the=mua`}>Xem cả {formatCount(total)} đơn</Link>
        </Button>
      )}
    </>
  );
}
