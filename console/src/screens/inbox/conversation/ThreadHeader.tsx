// Đầu khung chat: khách, nền tảng, trang, người phụ trách; Nhận xử lý và trạng thái; dòng "đang xem", "đang trả lời".
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ChevronDown, Eye, Hand, PencilLine } from "lucide-react";
import { toast } from "sonner";
import {
  claimConversation,
  getPresence,
  setConversationStatus,
  type ConversationDetail,
  type ConversationStatus,
  type PresenceState,
} from "../../../api";
import { ApiError, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { failToast, isConflict } from "../../../shared/khung";
import { PlatformIcon } from "../../../shared/PlatformIcon";
import { STATUS_TEXT } from "../inboxRules";
import { platformOf } from "../platform";
import { idem, presenceKey, putDetail, refreshConversation } from "./messageWrites";

const STATUSES: readonly ConversationStatus[] = ["open", "pending", "done", "spam"];

export function ThreadHeader({
  detail,
  channel,
  canReply,
  back,
  info,
}: {
  detail: ConversationDetail;
  channel: string;
  canReply: boolean;
  back: ReactNode;
  info: ReactNode;
}) {
  const c = detail.conversation;
  return (
    <header className="@container border-b bg-background px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {back}
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">{c.customer.name}</h2>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <PlatformIcon platform={platformOf(detail.page)} decorative className="size-4" />
              <span className="truncate">
                {channel} · {detail.page.name} · {c.assignee?.name ?? "Chưa ai nhận"}
              </span>
            </p>
          </div>
        </div>
        {canReply && <Actions detail={detail} />}
        {info}
      </div>
    </header>
  );
}

/** Tên người đang phụ trách trong lỗi 409 already_assigned. */
function holder(e: unknown): string | null {
  if (!(e instanceof ApiError) || e.code !== "already_assigned") return null;
  const a = e.details.assignee;
  return typeof a === "object" && a !== null && "name" in a && typeof a.name === "string" ? a.name : "Người khác";
}

function Actions({ detail }: { detail: ConversationDetail }) {
  const qc = useQueryClient();
  const c = detail.conversation;
  const claim = useWriteAction((key, b: { id: string }) =>
    unwrap(claimConversation({ path: { id: b.id }, headers: idem(key) })),
  );
  const status = useWriteAction((key, b: { id: string; status: ConversationStatus; expectedVersion: number }) =>
    unwrap(
      setConversationStatus({
        path: { id: b.id },
        body: { status: b.status, expectedVersion: b.expectedVersion },
        headers: idem(key),
      }),
    ),
  );
  const busy = claim.pending || status.pending;

  const doClaim = async () => {
    const r = await claim.run({ id: c.id });
    if (r.ok) {
      putDetail(qc, r.data);
      toast.success("Đã nhận hội thoại");
      return;
    }
    const name = holder(r.error);
    if (name === null) failToast("Chưa nhận được hội thoại", r.error);
    else toast.warning(`${name} vừa nhận hội thoại này`, { description: "Hội thoại giữ nguyên người phụ trách." });
    refreshConversation(qc, c.id);
  };
  const doStatus = async (to: ConversationStatus) => {
    const r = await status.run({ id: c.id, status: to, expectedVersion: c.version });
    if (r.ok) {
      putDetail(qc, r.data);
      toast.success(`Đã chuyển sang ${STATUS_TEXT[to]}`);
      return;
    }
    failToast("Chưa đổi được trạng thái", isConflict(r.error) ? "Hội thoại vừa có thay đổi, bấm lại" : r.error);
    refreshConversation(qc, c.id);
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="max-md:h-11" aria-label="Trạng thái hội thoại" disabled={busy}>
            {status.pending && <Spinner />} {STATUS_TEXT[c.status]} <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup
            value={c.status}
            onValueChange={(v) => {
              const to = STATUSES.find((s) => s === v);
              if (to !== undefined && to !== c.status) void doStatus(to);
            }}
          >
            {STATUSES.map((s) => (
              <DropdownMenuRadioItem key={s} value={s} className="py-1.5 max-md:py-2.5">
                {STATUS_TEXT[s]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Cột hẹp: các nút còn lại xuống hàng riêng, tên khách không bị bóp. */}
      <span aria-hidden className="basis-full @lg:hidden" />
      {c.assignee === undefined && (
        <Button variant="outline" className="max-md:h-11" disabled={busy} onClick={() => void doClaim()}>
          {claim.pending ? <Spinner /> : <Hand />} Nhận xử lý
        </Button>
      )}
    </>
  );
}

const DOING: Readonly<Record<PresenceState, string>> = {
  typing: "đang trả lời",
  drafting_order: "đang lên đơn",
  viewing: "đang xem",
};
/** Nhịp của người khác hết hạn sau 30 giây mà không có báo hiệu, nên phải tự hỏi lại. */
const PRESENCE_MS = 10_000;

/** Đồng nghiệp cùng mở hội thoại này. */
export function PresenceLine({ conversationId }: { conversationId: string }) {
  const people =
    useQuery({
      queryKey: presenceKey(conversationId),
      queryFn: () => unwrap(getPresence({ path: { id: conversationId } })),
      meta: { realtimeEntity: conversationId },
      refetchInterval: PRESENCE_MS,
      staleTime: 0,
    }).data?.items ?? [];
  if (people.length === 0) return null;
  const typing = people.some((p) => p.state === "typing");
  return (
    <p
      role="status"
      className={cn(
        "flex items-center gap-2 border-b px-3 py-1.5 text-xs font-semibold",
        typing ? "border-st-amber-line bg-st-amber-bg text-st-amber-fg" : "bg-muted text-foreground-mid",
      )}
    >
      {typing ? <PencilLine aria-hidden className="size-4" /> : <Eye aria-hidden className="size-4" />}
      <span className="min-w-0 truncate">{people.map((p) => `${p.displayName} ${DOING[p.state]}`).join(", ")}</span>
    </p>
  );
}
