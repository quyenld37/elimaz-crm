// Người phụ trách ở đầu khung chat (mockup hộp chat mới ux-1612; chủ shop 17/12 "ô chat có nút Nhận thì bỏ đi"): một
// viên "LP Lan Phương ▾" thay nút "Nhận xử lý" và mục Người phụ trách ở khung phải. Bấm mở Popover + Command của shadcn:
// - "Tôi nhận" (claimConversation) khi có conversation.reply trên Page và chưa phải của mình; người khác vừa nhận → 409
//   already_assigned, câu tiếng Việt dưới đầu khung.
// - Danh sách nhân viên (listAssignableUsers: đang làm, có quyền xem hội thoại ở Page) để giao, ô tìm bỏ dấu; "Bỏ nhận".
//   Cả hai chỉ khi có conversation.assign trên Page; gửi expectedVersion của chi tiết đã đọc.
// Không có quyền nào: viên chỉ để xem (không bấm được).
import { useQuery } from "@tanstack/react-query";
import { CheckIcon, ChevronDownIcon, UserMinusIcon, UserRoundCheckIcon } from "lucide-react";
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
import { AvatarMark, ShadButton } from "../../../ui";
import { foldVN } from "../../../ui/fieldFormat";
import { initial } from "../inboxRules";
import { CONVERSATION_TOPIC } from "../useConversationList";
import { canOnPage } from "./conversationRules";
import { idem } from "./messageWrites";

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
    <AvatarMark className="size-6 rounded-full bg-surface text-[10px] font-semibold text-label">
      {initial(name)}
    </AvatarMark>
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
  const pill = (
    <ShadButton
      variant="outline"
      className="h-9 w-full max-w-44 min-w-0 shrink gap-2 rounded-full border-rule bg-paper pr-2 pl-1 font-medium"
      aria-label={`Người phụ trách: ${c.assignee === undefined ? "chưa ai nhận" : c.assignee.name}`}
      disabled={pending || (!canAssign && !canClaim)}
    >
      {c.assignee === undefined ? (
        <span className="size-6 rounded-full border border-dashed border-edge" aria-hidden="true" />
      ) : (
        <Mark name={c.assignee.name} />
      )}
      <span className="truncate">{name}</span>
      {(canAssign || canClaim) && <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />}
    </ShadButton>
  );
  if (!canAssign && !canClaim) return pill;
  return (
    <div className="grid min-w-16 max-w-44 shrink justify-items-end">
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
                    <UserRoundCheckIcon aria-hidden="true" />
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
                      <p className="px-2 py-1.5 text-xs text-danger-text" role="alert">
                        {errorMessage(users.error)}
                      </p>
                    )}
                    {(users.data?.items ?? []).map((u) => (
                      <CommandItem
                        key={u.id}
                        value={`${u.id === meId ? `${u.name} (bạn)` : u.name} ${u.id}`}
                        onSelect={() => {
                          setOpen(false);
                          if (u.id !== c.assignee?.id) void assign.run(u.id).then(done);
                        }}
                      >
                        <Mark name={u.name} />
                        <span className="truncate">{u.id === meId ? `${u.name} (bạn)` : u.name}</span>
                        {u.id === c.assignee?.id && <CheckIcon aria-hidden="true" className="ml-auto" />}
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
                          <UserMinusIcon aria-hidden="true" />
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
        <p className="text-xs text-danger-text" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
