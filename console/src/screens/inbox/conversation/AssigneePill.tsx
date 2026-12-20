// Người phụ trách ở đầu khung chat (chức năng từ màn cũ 41cddb47, chủ shop 17/12 "ô chat có nút Nhận thì bỏ đi"): một
// viên "LP Lan Phương ▾". Bấm mở Popover + Command:
// - "Tôi nhận" (claimConversation) khi có conversation.reply trên Page và chưa phải của mình; người khác vừa nhận → 409
//   already_assigned, câu tiếng Việt dưới viên.
// - Danh sách nhân viên (listAssignableUsers) để giao, ô tìm bỏ dấu; "Bỏ nhận". Cả hai chỉ khi có conversation.assign
//   trên Page; gửi expectedVersion của chi tiết đã đọc.
// Không có quyền nào: viên chỉ để xem.
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, UserMinus, UserRoundCheck } from "lucide-react";
import { useState } from "react";
import {
  assignConversation,
  claimConversation,
  listAssignableUsers,
  type ConversationDetail,
  type Grant,
} from "../../../api";
import { errorMessage, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { OneLine, foldVN } from "../../../shared/khung";
import { initial } from "../inboxRules";
import { CONVERSATION_TOPIC } from "../useConversationList";
import { canOnPage } from "./conversationRules";
import { idem } from "./messageWrites";

/** Tìm tên nhân viên không phân biệt dấu ("phuong" khớp "Phương"). */

export interface AssigneePillProps {
  detail: ConversationDetail;
  grants: readonly Grant[];
  meId: string;
  /** Có quyền trả lời trên Page (được tự nhận). */
  canReply: boolean;
  onChanged: () => void;
}

function Mark({ name }: { name: string }) {
  return (
    <Avatar className="size-6">
      <AvatarFallback className="text-2xs">{initial(name)}</AvatarFallback>
    </Avatar>
  );
}

export function AssigneePill({ detail, grants, meId, canReply, onChanged }: AssigneePillProps) {
  const c = detail.conversation;
  const pageId = detail.page.id;
  const canAssign = canOnPage(grants, "conversation.assign", pageId);
  const canClaim = canReply && c.assignee?.id !== meId;
  const [open, setOpen] = useState(false);
  const users = useQuery({
    queryKey: queryKey(CONVERSATION_TOPIC, "assignable-users", pageId),
    queryFn: () => unwrap(listAssignableUsers({ path: { id: pageId } })),
    enabled: open && canAssign,
  });
  const claim = useWriteAction((key) => unwrap(claimConversation({ path: { id: c.id }, headers: idem(key) })));
  const assign = useWriteAction((key, userId: string | null) =>
    unwrap(
      assignConversation({
        path: { id: c.id },
        body: { userId, expectedVersion: c.version },
        headers: idem(key),
      }),
    ),
  );
  const pending = claim.pending || assign.pending;
  const message = claim.message ?? assign.message;
  const done = (r: { ok: boolean }) => {
    if (r.ok) onChanged();
  };
  const name = c.assignee === undefined ? "Chưa ai nhận" : c.assignee.id === meId ? "Bạn" : c.assignee.name;
  const can = canAssign || canClaim;
  const pill = (
    <Button
      variant="outline"
      size="sm"
      className="max-w-44 min-w-0 shrink rounded-full pl-1"
      aria-label={`Người phụ trách: ${c.assignee === undefined ? "chưa ai nhận" : c.assignee.name}`}
      disabled={pending || !can}
    >
      {c.assignee === undefined ? (
        <span className="size-6 shrink-0 rounded-full border border-dashed" aria-hidden="true" />
      ) : (
        <Mark name={c.assignee.name} />
      )}
      <OneLine text={name} />
      {can && <ChevronDown aria-hidden="true" className="text-muted-foreground" />}
    </Button>
  );
  if (!can) return pill;
  const label = (u: { id: string; name: string }) => (u.id === meId ? `${u.name} (bạn)` : u.name);
  return (
    <div className="flex max-w-44 min-w-16 shrink flex-col items-end">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{pill}</PopoverTrigger>
        <PopoverContent align="end" className="w-72 p-0">
          <Command label="Giao hội thoại" filter={(v, q) => (foldVN(v).includes(foldVN(q.trim())) ? 1 : 0)}>
            {canAssign && <CommandInput placeholder="Tìm nhân viên" />}
            <CommandList>
              {canClaim && (
                <CommandGroup>
                  <CommandItem
                    onSelect={() => {
                      setOpen(false);
                      void claim.run(undefined).then(done);
                    }}
                  >
                    <UserRoundCheck aria-hidden="true" />
                    Tôi nhận
                  </CommandItem>
                </CommandGroup>
              )}
              {canAssign && (
                <>
                  <CommandSeparator />
                  <CommandGroup heading="Giao cho">
                    {users.isPending && <p className="px-2 py-1.5 text-xs text-muted-foreground">Đang tải…</p>}
                    {users.isError && (
                      <p className="px-2 py-1.5 text-xs text-destructive" role="alert">
                        {errorMessage(users.error)}
                      </p>
                    )}
                    {(users.data?.items ?? []).map((u) => (
                      <CommandItem
                        key={u.id}
                        value={`${label(u)} ${u.id}`}
                        onSelect={() => {
                          setOpen(false);
                          if (u.id !== c.assignee?.id) void assign.run(u.id).then(done);
                        }}
                      >
                        <Mark name={u.name} />
                        <OneLine text={label(u)} />
                        {u.id === c.assignee?.id && <Check aria-hidden="true" className="ml-auto" />}
                      </CommandItem>
                    ))}
                    {users.isSuccess && <CommandEmpty>Không có nhân viên nào khớp.</CommandEmpty>}
                  </CommandGroup>
                  {c.assignee !== undefined && (
                    <>
                      <CommandSeparator />
                      <CommandGroup>
                        <CommandItem
                          onSelect={() => {
                            setOpen(false);
                            void assign.run(null).then(done);
                          }}
                        >
                          <UserMinus aria-hidden="true" />
                          Bỏ nhận
                        </CommandItem>
                      </CommandGroup>
                    </>
                  )}
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {message !== null && (
        <p className="text-xs text-destructive" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
