// Tab Tạo đơn (plan docs/plan/hop-chat.md, việc 4): form Thêm đơn của màn Đơn hàng, một cột, điền sẵn khách của hội thoại.
// Mọi thứ của đơn nằm ở orderDrafts theo mã hội thoại; tab này được dựng lại mỗi lần đổi hội thoại.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { CircleCheck, Tag, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { getConversationOrderContext, getMe, listConversationTags, type ConversationDetail } from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  PERM,
  Popup,
  PopupFooter,
  failToast,
  orderSlots,
  usePerms,
} from "../../../shared/khung";
import { customerPhone } from "../../../shared/newOrder";
import { canOnPage } from "../conversation/conversationRules";
import { detailQuery, refreshConversation } from "../conversation/messageWrites";
import { useTagWrite } from "../tagWrite";
import { AddressFromMessage } from "./AddressFromMessage";
import { cardQuery, orderContextKey } from "./keys";
import { orderDrafts, type SavedOrder } from "./orderDrafts";

const TAG_ORDERED = "Đã lên đơn";

export function OrderTab({ conversationId }: { conversationId: string }) {
  const { can, userId } = usePerms();
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const [dropping, setDropping] = useState(false);
  const work = useSyncExternalStore(orderDrafts.subscribe, () => orderDrafts.get(conversationId));
  const detail = useQuery(detailQuery(conversationId));
  const context = useQuery({
    queryKey: orderContextKey(conversationId),
    queryFn: () => unwrap(getConversationOrderContext({ path: { id: conversationId } })),
    meta: { realtimeEntity: conversationId },
  });
  // SĐT của khách cho người không xem được hồ sơ khách; lỗi thì ô SĐT để trống.
  const card = useQuery(cardQuery(conversationId));

  // Vừa bấm tab Tạo đơn trên máy tính: gõ tìm sản phẩm được ngay. Chỉ khi con trỏ còn ở nút tab, để không giật khỏi ô
  // đang gõ tin; điện thoại thì không, vì bàn phím ảo che mất form.
  const root = useRef<HTMLDivElement>(null);
  const ready = context.isSuccess && detail.isSuccess && !card.isPending;
  useEffect(() => {
    if (!ready || document.activeElement?.getAttribute("role") !== "tab") return;
    if (window.matchMedia("(max-width: 767px), (pointer: coarse)").matches) return;
    root.current?.querySelector<HTMLElement>("#don-san-pham")?.focus();
  }, [ready]);

  const c = context.data;
  const d = detail.data;
  if (c === undefined || d === undefined || card.isPending) {
    const bad = [context, detail].find((q) => q.isError);
    if (bad !== undefined)
      return <ErrorBlock error={bad.error} what="form tạo đơn" onRetry={() => void bad.refetch()} />;
    return (
      <div className="p-4">
        <LoadingLines n={9} />
      </div>
    );
  }
  const Form = orderSlots()?.Form;
  // Câu trả lời của hội thoại khác thì không bao giờ được lên đơn.
  if (Form === undefined || c.conversationId !== conversationId)
    return <EmptyBlock icon={TriangleAlert} title="Chưa mở được form tạo đơn" text="Tải lại trang rồi thử lại." />;
  // Đơn đang mở to phủ cả màn và có cùng các ô: tạm tháo form này, chữ đang gõ vẫn còn trong ngăn.
  if (sp.has("don")) return null;

  const { box } = work;
  const openOrder = can(PERM.orderRead)
    ? (id: string) => {
        const next = new URLSearchParams(window.location.search);
        next.set("don", id);
        next.delete("tab");
        void navigate({ pathname: `/inbox/${encodeURIComponent(conversationId)}`, search: next.toString() });
      }
    : undefined;

  return (
    <div ref={root} className="flex h-full min-h-0 flex-col">
      {work.saved !== undefined && (
        <SavedBar key={work.saved.id} saved={work.saved} detail={d} onOpen={openOrder} busy={work.saving} />
      )}
      {work.dirty && (
        <div className="flex shrink-0 items-center gap-2 border-b px-4 py-1">
          <span className="mr-auto text-xs font-semibold text-primary-strong">
            {work.saving ? "Đang lưu đơn" : "Đang soạn đơn"}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="max-md:h-11"
            disabled={work.saving}
            onClick={() => {
              setDropping(true);
            }}
          >
            Bỏ đơn
          </Button>
        </div>
      )}
      {c.customerId === undefined && (
        <p
          role="status"
          className="shrink-0 border-b border-st-amber-line bg-st-amber-bg px-4 py-2 text-xs text-st-amber-fg"
        >
          Hội thoại chưa có hồ sơ khách: đơn vẫn lưu được nhưng không gắn với hội thoại này.
        </p>
      )}
      <Form
        initial={{
          conversationId,
          customerId: c.customerId,
          name: d.conversation.customer.name,
          phone: c.customerId === undefined ? "" : customerPhone(card.data?.customer.phones ?? []),
          trafficSourceId: c.trafficSourceId ?? "",
          careBy: userId,
        }}
        round={work.round}
        box={box}
        saving={work.saving}
        failed={work.failed}
        onStart={() => orderDrafts.start(conversationId)}
        onEnd={(failed) => {
          orderDrafts.end(conversationId, box, failed);
        }}
        onDirty={(dirty) => {
          orderDrafts.setDirty(conversationId, dirty);
        }}
        onSaved={(o) => {
          orderDrafts.saved(conversationId, box, o);
        }}
        onOpenOrder={openOrder}
        addressTool={(p) => <AddressFromMessage {...p} conversationId={conversationId} customerId={c.customerId} />}
      />
      {dropping && (
        <Popup
          icon={TriangleAlert}
          tone="warning"
          title="Bỏ đơn đang soạn?"
          text={
            work.failed === null
              ? "Mọi ô vừa nhập của khách này sẽ mất"
              : "Mọi ô vừa nhập sẽ mất. Lần lưu vừa rồi bị lỗi, xem lại đơn gần đây của khách trước khi lên đơn mới"
          }
          onClose={() => {
            setDropping(false);
          }}
        >
          <PopupFooter
            cancel="Soạn tiếp"
            confirm="Bỏ đơn"
            danger
            onCancel={() => {
              setDropping(false);
            }}
            onConfirm={() => {
              setDropping(false);
              orderDrafts.drop(conversationId);
            }}
          />
        </Popup>
      )}
    </div>
  );
}

/** Dải sau khi lưu: mở đơn, và gợi ý gắn nhãn (không tự gắn, không tự tạo nhãn). */
function SavedBar({
  saved,
  detail,
  onOpen,
  busy,
}: {
  saved: SavedOrder;
  detail: ConversationDetail;
  onOpen: ((id: string) => void) | undefined;
  busy: boolean;
}) {
  const qc = useQueryClient();
  const id = detail.conversation.id;
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const canTag = canOnPage(me.data?.grants ?? [], "conversation.reply", detail.page.id);
  const tags = useQuery({
    queryKey: queryKey("conversation.tags"),
    queryFn: () => unwrap(listConversationTags()),
    enabled: canTag,
  });
  const write = useTagWrite(id);
  const same = (name: string) => name.normalize("NFC").trim().toLowerCase() === TAG_ORDERED.toLowerCase();
  const tag = tags.data?.items.find((t) => same(t.name));
  const tagged = detail.conversation.tags.some((t) => same(t.name));
  const attach = async (tagId: string) => {
    const r = await write.run({ tagId, on: true });
    if (r.ok) toast.success(`Đã gắn nhãn ${TAG_ORDERED}`);
    else failToast("Chưa gắn được nhãn", r.error);
    refreshConversation(qc, id);
  };
  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-st-green-line bg-st-green-bg py-2 pr-2 pl-4 text-st-green-fg"
    >
      <CircleCheck aria-hidden className="size-4 shrink-0" />
      <span className="mr-auto text-sm font-semibold">
        Đã lưu đơn{" "}
        {onOpen === undefined ? (
          saved.code
        ) : (
          <Button
            variant="link"
            className="h-auto p-0 font-semibold text-st-green-fg underline tabular-nums max-md:h-11"
            aria-label={`Mở đơn ${saved.code}`}
            onClick={() => {
              onOpen(saved.id);
            }}
          >
            {saved.code}
          </Button>
        )}
      </span>
      {canTag && tagged && <span className="text-xs">Đã có nhãn {TAG_ORDERED}</span>}
      {canTag && !tagged && tag !== undefined && (
        <Button
          variant="outline"
          size="sm"
          className="max-md:h-11"
          disabled={write.pending}
          onClick={() => void attach(tag.id)}
        >
          {write.pending ? <Spinner /> : <Tag />} Gắn nhãn “{TAG_ORDERED}”
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        className="max-md:size-11"
        aria-label="Đóng dòng báo đã lưu đơn"
        disabled={busy}
        onClick={() => {
          orderDrafts.dismiss(id);
        }}
      >
        <X />
      </Button>
      {canTag && !tagged && tags.isSuccess && tag === undefined && (
        <p className="w-full text-xs">
          Shop chưa có nhãn “{TAG_ORDERED}” nên chưa gắn được. Thêm nhãn ở Cài đặt, Hộp chat.
        </p>
      )}
      {canTag && !tagged && tags.isError && <p className="w-full text-xs">Chưa tải được danh sách nhãn.</p>}
    </div>
  );
}
