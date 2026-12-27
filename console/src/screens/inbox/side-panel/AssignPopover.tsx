// Giao cho, Trả lại (conversation.assign). Người khác đổi người phụ trách trước thì báo tên, tải lại, không đè.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Undo2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { assignConversation, listAssignableUsers, type ConversationDetail } from "../../../api";
import { ApiError, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { ErrorBlock, LoadingLines, failToast, isConflict } from "../../../shared/khung";
import { detailKey, idem, putDetail, refreshConversation } from "../conversation/messageWrites";

export function AssignPopover({ detail }: { detail: ConversationDetail }) {
  const qc = useQueryClient();
  const c = detail.conversation;
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState("");
  const users = useQuery({
    queryKey: queryKey("conversation.assignable", detail.page.id),
    queryFn: () => unwrap(listAssignableUsers({ path: { id: detail.page.id } })),
    enabled: open,
  });
  const write = useWriteAction((key, b: { id: string; userId: string | null; expectedVersion: number }) =>
    unwrap(
      assignConversation({
        path: { id: b.id },
        body: { userId: b.userId, expectedVersion: b.expectedVersion },
        headers: idem(key),
      }),
    ),
  );

  const assign = async (userId: string | null) => {
    const r = await write.run({ id: c.id, userId, expectedVersion: c.version });
    if (r.ok) {
      putDetail(qc, r.data);
      setOpen(false);
      const name = r.data.conversation.assignee?.name;
      toast.success(name === undefined ? "Đã trả lại hội thoại" : `Đã giao cho ${name}`);
      return;
    }
    const clash = isConflict(r.error) || (r.error instanceof ApiError && r.error.code === "already_assigned");
    if (!clash) {
      failToast("Chưa giao được hội thoại", r.error);
      return;
    }
    setOpen(false);
    // Tải xong chi tiết mới rồi mới đọc người đang phụ trách; tải không được thì báo câu chung bên dưới.
    await qc.invalidateQueries({ queryKey: detailKey(c.id) });
    const fresh = qc.getQueryData<ConversationDetail>(detailKey(c.id));
    refreshConversation(qc, c.id);
    const now = fresh?.conversation.assignee;
    if (now !== undefined && now.id !== c.assignee?.id)
      toast.warning(`${now.name} vừa nhận hội thoại này`, { description: "Hội thoại giữ nguyên người phụ trách." });
    else failToast("Chưa giao được hội thoại", "Hội thoại vừa có thay đổi, bấm lại");
  };

  return (
    <>
      <Popover
        modal
        open={open}
        onOpenChange={(v) => {
          if (write.pending) return;
          setPicked(c.assignee?.id ?? "");
          setOpen(v);
        }}
      >
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="max-md:h-11" disabled={write.pending}>
            <UserPlus /> Giao cho…
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end">
          {users.data === undefined ? (
            users.isError ? (
              <ErrorBlock error={users.error} what="danh sách nhân viên" onRetry={() => void users.refetch()} />
            ) : (
              <LoadingLines />
            )
          ) : (
            <>
              <RadioGroup
                aria-label="Giao cho"
                value={picked}
                onValueChange={setPicked}
                disabled={write.pending}
                className="max-h-56 gap-0 overflow-y-auto"
              >
                {users.data.items.map((u) => (
                  <Label key={u.id} className="gap-2.5 rounded-md px-2 py-2 font-normal hover:bg-muted max-md:py-3">
                    <RadioGroupItem value={u.id} />
                    <span className="min-w-0 truncate">{u.name}</span>
                  </Label>
                ))}
              </RadioGroup>
              <Button
                className="max-md:h-11"
                disabled={write.pending || picked === "" || picked === c.assignee?.id}
                onClick={() => void assign(picked)}
              >
                {write.pending && <Spinner />} Lưu
              </Button>
            </>
          )}
        </PopoverContent>
      </Popover>
      {c.assignee !== undefined && (
        <Button
          variant="outline"
          size="sm"
          className="max-md:h-11"
          disabled={write.pending}
          onClick={() => void assign(null)}
        >
          <Undo2 /> Trả lại
        </Button>
      )}
    </>
  );
}
