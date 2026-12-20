// Thẻ "Đã xóa" (HV23) của các danh sách có xóa mềm (Sản phẩm, Nhà cung cấp; Task 729 gom từ màn Sản phẩm): mục xóa trong
// 30 ngày, nút Khôi phục khi có quyền. Khôi phục gửi version đang xem (khóa chống trùng của useWriteAction); xong thì báo
// một dòng và gọi onRestored để bên gọi tải lại danh sách của mình.
import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import type { DeletedItem } from "../api";
import { errorMessage, listState } from "../app/errors";
import { useWriteAction } from "../app/idempotency";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Clamp, Code, DataTable, OneLine, formatDate, type Column } from "./khung";

/** "Xóa ngày 03/12, khôi phục được tới 02/01". */
export function deletedNote(d: DeletedItem): string {
  return `Xóa ngày ${formatDate(d.deletedAt)}, khôi phục được tới ${formatDate(d.restoreUntil)}`;
}

export interface DeletedItemsProps {
  query: UseQueryResult<DeletedItem[]>;
  /** Gửi khôi phục một mục (khóa chống trùng là key). */
  restore: (key: string, d: DeletedItem) => Promise<unknown>;
  onRestored: () => Promise<unknown>;
  canRestore: boolean;
  /** Đầu cột tên ("Mẫu", "Tên"). */
  nameHeader: string;
  /** Danh từ của bảng ("mẫu đã xóa"). */
  noun: string;
  emptyTitle: string;
  emptyText: string;
}

export function DeletedItems(p: DeletedItemsProps) {
  const restore = useWriteAction(p.restore);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const items = p.query.data ?? [];
  const run = async (d: DeletedItem) => {
    setBusyId(d.id);
    setNote(null);
    const r = await restore.run(d);
    setBusyId(null);
    if (r.ok) {
      setNote({ ok: true, text: `Đã khôi phục "${d.name}"` });
      await p.onRestored();
    } else setNote({ ok: false, text: errorMessage(r.error) });
  };
  const restoreButton = (d: DeletedItem, className?: string) => (
    <Button size="sm" variant="outline" className={className} disabled={busyId !== null} onClick={() => void run(d)}>
      {busyId === d.id ? "Đang khôi phục…" : "Khôi phục"}
    </Button>
  );
  const columns: Column<DeletedItem>[] = [
    {
      key: "ten",
      header: p.nameHeader,
      cell: (d) => (
        <div className="flex min-w-0 flex-col leading-tight">
          <Clamp text={d.name} className="font-medium whitespace-normal" />
          {d.code !== undefined && (
            <Code cut className="text-xs text-muted-foreground">
              {d.code}
            </Code>
          )}
        </div>
      ),
    },
    {
      key: "xoa",
      header: "Đã xóa",
      width: "w-72",
      cell: (d) => <Clamp text={deletedNote(d)} className="whitespace-normal text-muted-foreground" />,
    },
    ...(p.canRestore
      ? [
          {
            key: "kp",
            header: <span className="sr-only">Thao tác</span>,
            width: "w-32",
            align: "right" as const,
            cell: (d: DeletedItem) => restoreButton(d),
          },
        ]
      : []),
  ];
  return (
    <>
      {note !== null && (
        <Alert variant={note.ok ? "default" : "destructive"} role="status">
          <AlertDescription>{note.text}</AlertDescription>
        </Alert>
      )}
      <DataTable
        columns={columns}
        rows={items}
        rowId={(d) => d.id}
        noun={p.noun}
        state={listState(p.query)}
        onRetry={() => void p.query.refetch()}
        empty={{ title: p.emptyTitle, text: p.emptyText }}
        card={(d) => (
          <div className="flex min-w-0 flex-col gap-1 rounded-lg border bg-card p-3 text-sm">
            <Clamp text={d.name} className="font-medium" />
            <OneLine text={deletedNote(d)} className="text-xs text-muted-foreground" />
            {p.canRestore && restoreButton(d, "self-start")}
          </div>
        )}
        pager={{
          page: 0,
          pageSize: 100,
          total: items.length,
          hasNext: false,
          onPage: () => undefined,
          onPageSize: () => undefined,
        }}
      />
    </>
  );
}
