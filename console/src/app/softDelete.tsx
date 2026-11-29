// Xóa mềm 30 ngày dùng chung (Task 572, HV23, backend Task 570): hộp xác nhận → xóa → toast "Hoàn tác" (khôi phục bằng
// version vừa trả), và bảng "Đã xóa" có ngày hết hạn khôi phục. Màn Sản phẩm và Nhà cung cấp cùng dùng, mỗi màn chỉ khai
// lệnh gọi máy chủ và câu chữ. Ghi qua useWriteAction (khóa chống trùng, retry_later).
import type { QueryObserverResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { DeletedItem } from "../api";
import { DataTable, confirmDelete, toast, type DataColumn } from "../ui";
import { errorMessage } from "./errors";
import { useWriteAction } from "./idempotency";

/** "Xóa ngày 29/11, khôi phục được tới 29/12" của một mục trong Đã xóa (giờ Việt Nam). */
export function deletedNote(d: DeletedItem): string {
  const fmt = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }).format(
      new Date(iso),
    );
  return `Xóa ngày ${fmt(d.deletedAt)}, khôi phục được tới ${fmt(d.restoreUntil)}`;
}

export interface SoftDeleteOptions<T, R> {
  /**
   * Đọc những gì lệnh xóa cần (vd. version hiện tại) MỘT LẦN, sau khi người dùng xác nhận và trước khi ghi: lần gửi lại
   * cùng khóa chống trùng (lỗi mạng, retry_later) phải mang đúng nội dung cũ, nên không đọc trong `remove`.
   */
  prepare: (item: T) => Promise<R>;
  /** Gọi máy chủ xóa một mục; trả mục trong "Đã xóa" (version mới để hoàn tác). */
  remove: (key: string, ready: R) => Promise<DeletedItem>;
  /** Gọi máy chủ khôi phục theo version của mục trong "Đã xóa". */
  restore: (key: string, d: { id: string; version: number }) => Promise<unknown>;
  /** Tải lại các danh sách của màn sau mỗi lần ghi xong. */
  refresh: () => Promise<unknown>;
  ask: (item: T) => { title: string; body: ReactNode; confirmLabel: string };
  removedText: (item: T) => string;
  restoredText: (d: DeletedItem) => string;
}

export function useSoftDelete<T, R>(o: SoftDeleteOptions<T, R>) {
  const del = useWriteAction((key, ready: R) => o.remove(key, ready));
  const restore = useWriteAction((key, d: { id: string; version: number }) => o.restore(key, d));
  const undo = async (d: DeletedItem) => {
    const r = await restore.run({ id: d.id, version: d.version });
    if (r.ok) {
      toast(o.restoredText(d), { tone: "ok" });
      await o.refresh();
    } else toast(errorMessage(r.error), { tone: "err" });
  };
  const remove = async (item: T) => {
    const a = o.ask(item);
    if (!(await confirmDelete(a))) return;
    let ready: R;
    try {
      ready = await o.prepare(item);
    } catch (e) {
      toast(errorMessage(e), { tone: "err" });
      return;
    }
    const r = await del.run(ready);
    if (!r.ok) {
      toast(errorMessage(r.error), { tone: "err" });
      return;
    }
    await o.refresh();
    toast(o.removedText(item), {
      action: {
        label: "Hoàn tác",
        onClick: () => {
          void undo(r.data);
        },
      },
    });
  };
  return { remove, undo, pending: del.pending || restore.pending };
}

/** Bảng "Đã xóa": tên, ngày hết hạn khôi phục, menu ⋯ "Khôi phục" (chỉ khi `onRestore` có, tức người xem có quyền ghi). */
export function DeletedItemsTable(p: {
  caption: string;
  nameColumn: DataColumn<DeletedItem>;
  query: Pick<QueryObserverResult<DeletedItem[]>, "data" | "isPending" | "isError" | "error" | "refetch">;
  busy: boolean;
  emptyTitle: string;
  emptyText: string;
  label: (d: DeletedItem) => string;
  onRestore?: (d: DeletedItem) => void;
}) {
  const { onRestore, query } = p;
  return (
    <DataTable
      caption={p.caption}
      columns={[p.nameColumn, { key: "when", header: "Khi nào", cell: (d) => deletedNote(d) }]}
      rows={query.data}
      rowKey={(d) => d.id}
      rowActions={
        onRestore === undefined
          ? undefined
          : (d) => [
              {
                label: "Khôi phục",
                onSelect: () => {
                  onRestore(d);
                },
              },
            ]
      }
      actionsLabel={p.label}
      loading={query.isPending}
      refreshing={p.busy}
      error={query.isError ? query.error : undefined}
      onRetry={() => void query.refetch()}
      empty={{ title: p.emptyTitle, text: p.emptyText }}
    />
  );
}
