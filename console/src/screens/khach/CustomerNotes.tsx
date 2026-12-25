// Ghi chú về khách: chỉ viết thêm, không sửa, không xóa. Đọc từ dòng thời gian của khách (mục kind note).
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { addCustomerNote, getCustomerTimeline, type Customer } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ErrorBlock, LoadingLines, Section, failToast, formatDateTime, usePerms, PERM } from "../../shared/khung";

// Ghi chú đang gõ dở của từng khách, giữ trong bộ nhớ tab để đóng nhầm không mất.
const drafts = new Map<string, string>();
/** Form thêm khách chưa lưu được ghi chú: giữ chữ lại cho ô ghi chú của khách. */
export const keepNoteDraft = (id: string, text: string) => {
  drafts.set(id, text);
};

export function CustomerNotes({ c }: { c: Customer }) {
  const { can } = usePerms();
  const qc = useQueryClient();
  const [text, setText] = useState(() => drafts.get(c.id) ?? "");
  const key = queryKey("customer.changed", "timeline", c.id);
  const timeline = useInfiniteQuery({
    queryKey: key,
    meta: { realtimeEntity: c.id },
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      unwrap(
        getCustomerTimeline({
          path: { id: c.id },
          query: { limit: 100, ...(pageParam === "" ? {} : { cursor: pageParam }) },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
  const note = useWriteAction((idem, body: string) =>
    unwrap(addCustomerNote({ path: { id: c.id }, body: { body }, headers: { "Idempotency-Key": idem } })),
  );
  const write = (v: string) => {
    setText(v);
    if (v.trim() === "") drafts.delete(c.id);
    else drafts.set(c.id, v);
  };
  const add = async () => {
    const r = await note.run(text.trim());
    if (!r.ok) {
      failToast("Chưa thêm được ghi chú", r.error);
      return;
    }
    write("");
    toast.success("Đã thêm ghi chú");
    void qc.invalidateQueries({ queryKey: key });
  };
  const notes = timeline.data?.pages.flatMap((p) => p.items).filter((t) => t.kind === "note") ?? [];
  return (
    <Section title="Ghi chú" className="flex flex-col gap-4">
      {can(PERM.customerUpdate) && c.deletedAt === undefined && (
        <div className="flex flex-col gap-2">
          <Textarea
            aria-label="Thêm ghi chú"
            placeholder="VD: khách thích form rộng, giao giờ hành chính"
            rows={3}
            maxLength={4000}
            disabled={note.pending}
            value={text}
            onChange={(e) => {
              write(e.target.value);
            }}
          />
          {note.message !== null && (
            <p role="alert" className="text-destructive">
              {note.message}
            </p>
          )}
          <Button
            variant="secondary"
            className="self-end"
            disabled={note.pending || text.trim() === ""}
            onClick={() => void add()}
          >
            {note.pending && <Spinner />}
            Lưu ghi chú
          </Button>
        </div>
      )}
      {timeline.data === undefined && timeline.isError ? (
        <ErrorBlock error={timeline.error} what="ghi chú" onRetry={() => void timeline.refetch()} />
      ) : timeline.data === undefined ? (
        <LoadingLines />
      ) : (
        <>
          {notes.length === 0 && (
            <p className="text-muted-foreground">
              {timeline.hasNextPage ? "Chưa thấy ghi chú trong các hoạt động gần đây." : "Chưa có ghi chú."}
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {notes.map((n) => (
              <li key={n.refId} className="rounded-lg bg-muted px-3 py-2">
                <p className="break-words whitespace-pre-wrap">{n.note}</p>
                <p className="text-xs text-foreground-mid">
                  {n.actor?.name ?? "Hệ thống"} · {formatDateTime(n.at)}
                </p>
              </li>
            ))}
          </ul>
          {timeline.hasNextPage && (
            <Button
              variant="outline"
              disabled={timeline.isFetchingNextPage}
              onClick={() => void timeline.fetchNextPage()}
            >
              {timeline.isFetchingNextPage && <Spinner />}
              Xem ghi chú cũ hơn
            </Button>
          )}
        </>
      )}
    </Section>
  );
}
