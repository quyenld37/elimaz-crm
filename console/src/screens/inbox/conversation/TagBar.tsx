// Thanh nhãn nhanh dưới khung chat (mockup ux-1612, như Pancake): mọi nhãn của shop thành một hàng, nhãn đang gắn được
// tô; bấm để gắn hay gỡ (addConversationTag, removeConversationTag; máy chủ kiểm conversation.reply trên Page). Người
// chỉ xem không thấy thanh này (nhãn đang gắn vẫn hiện ở tab Thông tin). Thanh chỉ có MAX_QUICK_TAGS nhãn đầu theo thứ
// tự của shop; nhãn còn lại gắn ở tab Thông tin (shop nhiều nhãn: thanh không dài vô tận).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listConversationTags, type ConversationTag } from "../../../api";
import { unwrap } from "../../../app/errors";
import { useTagWrite } from "../tagWrite";
import { queryKey } from "../../../app/queryClient";
import { tagClass } from "../inboxRules";
import { detailKey } from "./messageWrites";
import { ShadButton, cn } from "../../../ui";

export interface TagBarProps {
  conversationId: string;
  tags: readonly ConversationTag[];
}

/** Số nhãn tối đa trên thanh nhanh. */
export const MAX_QUICK_TAGS = 10;

export function TagBar({ conversationId, tags }: TagBarProps) {
  const qc = useQueryClient();
  const all = useQuery({
    queryKey: queryKey("conversation.tags", "list"),
    queryFn: () => unwrap(listConversationTags()),
  });
  const write = useTagWrite(conversationId);
  const sorted = [...(all.data?.items ?? [])].sort((a, b) => a.sort - b.sort);
  if (sorted.length === 0) return null;
  const items = sorted.slice(0, MAX_QUICK_TAGS);
  const more = sorted.length - items.length;
  const has = new Set(tags.map((t) => t.id));
  return (
    <div className="tagbar" role="group" aria-label="Gắn nhãn nhanh">
      {items.map((t) => {
        const on = has.has(t.id);
        return (
          <ShadButton
            variant="ghost"
            key={t.id}
            type="button"
            className={cn(
              "inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent",
              on ? `${tagClass(t.color)} tagbar-on` : `${tagClass(t.color)} tagbar-off`,
            )}
            aria-pressed={on}
            disabled={write.pending}
            onClick={() => {
              void write.run({ tagId: t.id, on: !on }).then((r) => {
                if (r.ok) void qc.invalidateQueries({ queryKey: detailKey(conversationId) });
              });
            }}
          >
            {t.name}
          </ShadButton>
        );
      })}
      {more > 0 && <span className="small muted tagbar-more">{`+${String(more)} nhãn ở tab Thông tin`}</span>}
      {write.message !== null && (
        <span className="err-text small" role="alert">
          {write.message}
        </span>
      )}
    </div>
  );
}
