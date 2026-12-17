// "Ai đang xem" ngay trong đầu hội thoại (gộp vào dòng phụ, ux-0312 C-e) (Task 175; mockup hoi-thoai.html trạng thái A, B; CH10; HV23). Đọc
// getPresence; báo hiệu conversation.presence của đúng hội thoại tải lại; thêm tự tải mỗi 15 giây vì máy chủ không báo
// khi một người hết hạn (30 giây không có nhịp tim). Không hiện chính mình.
import { Tip } from "../../../ui";
import { useQuery } from "@tanstack/react-query";
import { getPresence, type PresenceState } from "../../../api";
import { unwrap } from "../../../app/errors";
import type { RealtimeMeta } from "../../../app/queryClient";
import { presenceKey } from "./messageWrites";

const VERB: Readonly<Record<PresenceState, string>> = {
  viewing: "đang xem",
  typing: "đang trả lời…",
  drafting_order: "đang lên đơn",
};

const POLL_MS = 15_000;
/** Gộp vào dòng phụ của đầu hội thoại: chỉ người đầu, còn lại "+N" (đủ tên ở title). */
const SHOWN = 1;

export function PresenceBar({ conversationId, meId }: { conversationId: string; meId: string }) {
  const meta: RealtimeMeta = { realtimeEntity: conversationId };
  const q = useQuery({
    queryKey: presenceKey(conversationId),
    queryFn: () => unwrap(getPresence({ path: { id: conversationId } })),
    meta,
    refetchInterval: POLL_MS,
  });
  const others = (q.data?.items ?? []).filter((p) => p.userId !== meId);
  if (others.length === 0) return null;
  const rest = others.slice(SHOWN);
  const line = (p: (typeof others)[number]) => `${p.displayName} ${VERB[p.state]}`;
  return (
    <Tip text={others.map(line).join("\n")}>
      <span className="pres" role="status">
        {others.slice(0, SHOWN).map((p) => (
          <span key={p.userId} className="pres-i">
            {line(p)}
          </span>
        ))}
        {rest.length > 0 && (
          <Tip text={rest.map(line).join("\n")}>
            <span className="pres-more">{`+${String(rest.length)}`}</span>
          </Tip>
        )}
      </span>
    </Tip>
  );
}
