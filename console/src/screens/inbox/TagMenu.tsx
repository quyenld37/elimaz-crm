// Menu gắn, gỡ nhãn của một hội thoại: nút Nhãn ở ô soạn và nút Thêm ở tab Thông tin dùng chung.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { toast } from "sonner";
import { listConversationTags, type ConversationDetail, type ConversationTag } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TagChip, failToast } from "../../shared/khung";
import { refreshConversation } from "./conversation/messageWrites";
import { useTagWrite } from "./tagWrite";

export function useTagToggle(detail: ConversationDetail) {
  const qc = useQueryClient();
  const id = detail.conversation.id;
  const write = useTagWrite(id);
  const toggle = async (t: ConversationTag, on: boolean) => {
    const r = await write.run({ tagId: t.id, on });
    if (r.ok) toast.success(on ? `Đã gắn nhãn ${t.name}` : `Đã gỡ nhãn ${t.name}`);
    else failToast(on ? "Chưa gắn được nhãn" : "Chưa gỡ được nhãn", r.error);
    refreshConversation(qc, id);
  };
  return { toggle, pending: write.pending };
}

export function TagMenu({
  detail,
  tags: { toggle, pending },
  trigger,
}: {
  detail: ConversationDetail;
  tags: ReturnType<typeof useTagToggle>;
  trigger: (busy: boolean) => ReactElement;
}) {
  const all = useQuery({ queryKey: queryKey("conversation.tags"), queryFn: () => unwrap(listConversationTags()) });
  const own = new Set(detail.conversation.tags.map((t) => t.id));
  const list = [...(all.data?.items ?? [])].sort((a, b) => a.sort - b.sort);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger(pending || all.isPending)}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-72 w-64">
        {list.length === 0 && (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">
            {all.isError ? "Chưa tải được nhãn" : "Shop chưa có nhãn nào"}
          </p>
        )}
        {list.map((t) => (
          <DropdownMenuCheckboxItem
            key={t.id}
            className="py-1.5 max-md:py-2.5"
            disabled={pending}
            checked={own.has(t.id)}
            // Gắn nhiều nhãn một lần: chọn xong menu vẫn mở.
            onSelect={(e) => {
              e.preventDefault();
            }}
            onCheckedChange={(on) => void toggle(t, on)}
          >
            <TagChip name={t.name} color={t.color} />
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
