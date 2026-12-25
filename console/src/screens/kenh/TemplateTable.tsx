// Tab Mẫu trả lời của Cài đặt hộp chat (plan docs/plan/hop-chat.md, việc 6): bảng, ô tìm, sửa, xóa.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { MessageSquareText, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteReplyTemplate, listChannelAccounts, listReplyTemplates, type ReplyTemplate } from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  EmptyBlock,
  INPUT,
  ListPending,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  failToast,
} from "../../shared/khung";

export const templatesKey = queryKey("conversation.templates");
export const useTemplates = () => useQuery({ queryKey: templatesKey, queryFn: () => unwrap(listReplyTemplates()) });
export const useChannels = () =>
  useQuery({ queryKey: queryKey("channel.accounts"), queryFn: () => unwrap(listChannelAccounts()) });

/** Máy chủ trả tối đa chừng này mẫu (templates.listLimit), không có trang sau. */
const LIST_MAX = 200;
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/giu, "d").toLowerCase();

export function TemplateTable({
  canEdit,
  onAdd,
  onEdit,
}: {
  canEdit: (t: ReplyTemplate) => boolean;
  /** Không có: không được thêm mẫu. */
  onAdd: (() => void) | undefined;
  onEdit: (t: ReplyTemplate) => void;
}) {
  const templates = useTemplates();
  const pages = useChannels().data?.items;
  const phone = useIsMobile();
  const [find, setFind] = useState("");
  const [deleting, setDeleting] = useState<ReplyTemplate>();
  const qc = useQueryClient();
  const all = templates.data?.items;
  if (all === undefined) return <ListPending list={templates} what="mẫu trả lời" />;

  const q = fold(find.trim());
  const rows = all.filter((t) => fold(`${t.shortcut} ${t.title} ${t.body}`).includes(q));
  const pageName = (t: ReplyTemplate) =>
    t.pageId === undefined ? "Mọi trang" : (pages?.find((p) => p.id === t.pageId)?.name ?? "Một trang");
  const actions = (t: ReplyTemplate) =>
    canEdit(t) && (
      <div className="flex shrink-0 justify-end gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          className="max-md:size-11"
          aria-label={`Sửa mẫu ${t.shortcut}`}
          onClick={() => {
            onEdit(t);
          }}
        >
          <Pencil />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="max-md:size-11"
          aria-label={`Xóa mẫu ${t.shortcut}`}
          onClick={() => {
            setDeleting(t);
          }}
        >
          <Trash2 />
        </Button>
      </div>
    );

  return (
    <Card className="gap-0 py-0">
      {all.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-b p-3">
          <Input
            aria-label="Tìm mẫu"
            placeholder="Tìm theo tên gọi tắt, tên mẫu, nội dung"
            className={`${INPUT} md:max-w-96`}
            value={find}
            onChange={(e) => {
              setFind(e.target.value);
            }}
          />
          <p className="text-small text-muted-foreground tabular-nums">
            {all.length >= LIST_MAX
              ? `Đang hiện ${String(LIST_MAX)} mẫu đầu, có thể còn nữa`
              : `${String(all.length)} mẫu`}
          </p>
        </div>
      )}
      {all.length === 0 ? (
        <EmptyBlock
          icon={MessageSquareText}
          title="Chưa có mẫu trả lời nào"
          text="Soạn sẵn câu hay trả lời, trong hộp chat gõ / để chèn."
          action={
            onAdd !== undefined && (
              <Button variant="outline" onClick={onAdd}>
                Thêm mẫu
              </Button>
            )
          }
        />
      ) : rows.length === 0 ? (
        <EmptyBlock title="Không có mẫu khớp" />
      ) : phone ? (
        <ul className="divide-y divide-input">
          {rows.map((t) => (
            <li key={t.id} className="flex flex-col gap-1 px-4 py-3">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-primary-strong">/{t.shortcut}</p>
                  <p className="truncate font-semibold">{t.title}</p>
                </div>
                {actions(t)}
              </div>
              <p className="line-clamp-3 break-words whitespace-pre-line">{t.body}</p>
              <p className="truncate text-xs text-foreground-mid">Áp cho: {pageName(t)}</p>
            </li>
          ))}
        </ul>
      ) : (
        <Table className="table-fixed">
          <TableHeader className="bg-muted">
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-40 pl-4">Tên gọi tắt</TableHead>
              <TableHead className="w-52">Tên mẫu</TableHead>
              <TableHead>Nội dung</TableHead>
              <TableHead className="w-44">Áp cho</TableHead>
              <TableHead className="w-24 pr-4">
                <span className="sr-only">Sửa, xóa</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((t) => (
              <TableRow key={t.id} className="border-input">
                <TableCell className="truncate pl-4 font-semibold text-primary-strong" title={`/${t.shortcut}`}>
                  /{t.shortcut}
                </TableCell>
                <TableCell className="truncate font-semibold" title={t.title}>
                  {t.title}
                </TableCell>
                <TableCell className="whitespace-normal">
                  <p className="line-clamp-2 break-words">{t.body}</p>
                </TableCell>
                <TableCell className="truncate" title={pageName(t)}>
                  {pageName(t)}
                </TableCell>
                <TableCell className="pr-4">{actions(t)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {deleting !== undefined && (
        <DeleteConfirm
          title="Xóa mẫu trả lời?"
          text={`/${deleting.shortcut} · ${deleting.title}`}
          warning="Xóa rồi thì không chèn được mẫu này nữa. Tin đã gửi vẫn giữ nguyên."
          confirm="Xóa mẫu"
          done="Đã xóa mẫu trả lời"
          target={deleting.id}
          send={(key, id) => unwrap(deleteReplyTemplate({ path: { id }, headers: { "Idempotency-Key": key } }))}
          reload={() => qc.invalidateQueries({ queryKey: templatesKey })}
          onClose={() => {
            setDeleting(undefined);
          }}
        />
      )}
    </Card>
  );
}

/** Hộp hỏi lại trước khi xóa mẫu hay nhãn. */
export function DeleteConfirm({
  title,
  text,
  warning,
  confirm,
  done,
  target,
  send,
  reload,
  onClose,
}: {
  title: string;
  text: string;
  warning: string;
  confirm: string;
  done: string;
  target: string;
  send: (key: string, id: string) => Promise<unknown>;
  reload: () => Promise<unknown>;
  onClose: () => void;
}) {
  const remove = useWriteAction(send);
  const submit = async () => {
    const r = await remove.run(target);
    if (!r.ok) {
      failToast("Chưa xóa được", r.error);
      // Người khác vừa xóa: danh sách trên màn đã cũ.
      if (r.error instanceof ApiError && r.error.code === "not_found") void reload();
      return;
    }
    toast.success(done);
    await reload();
    onClose();
  };
  return (
    <Popup icon={Trash2} tone="danger" title={title} text={text} busy={remove.pending} onClose={onClose}>
      <PopupBody>
        <p>{warning}</p>
        {remove.error !== null && <PopupError>{errorMessage(remove.error)}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm={confirm}
        icon={Trash2}
        danger
        busy={remove.pending}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}
