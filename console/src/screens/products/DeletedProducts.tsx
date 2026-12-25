// Tab Đã xóa của danh sách sản phẩm (plan việc 7): Ảnh, Mã, Tên, Ngày xóa, Khôi phục. DeletedItem chưa có ảnh bìa nên
// cột Ảnh là ô không ảnh.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { listDeletedProducts, restoreProduct, type DeletedItem } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { TOPICS, queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  ColumnMenu,
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Pager,
  Thumb,
  failToast,
  formatDateTime,
  isConflict,
  useColumns,
  type Columns,
} from "../../shared/khung";
import { DELETED_COLUMNS, DELETED_COLUMNS_KEY, TIGHT_HIDDEN, type DeletedColumnId } from "./deletedColumns";
import { restoreExpired } from "./productRules";
import { subscribeMedia } from "../../shared/media";

const TIGHT = "(width < 1100px)";
const onTight = subscribeMedia(TIGHT);
const isTight = () => window.matchMedia(TIGHT).matches;

/** Máy chủ trả cả danh sách, tối đa chừng này, không có `nextCursor`: màn tự chia trang. */
const DELETED_MAX = 200;

export function DeletedProducts({
  canManage,
  size,
  onSize,
}: {
  canManage: boolean;
  size: string;
  onSize: (v: string) => void;
}) {
  const qc = useQueryClient();
  const phone = useIsMobile();
  const tight = useSyncExternalStore(onTight, isTight);
  const columns = useColumns(
    DELETED_COLUMNS_KEY,
    canManage ? DELETED_COLUMNS : DELETED_COLUMNS.filter((c) => c.id !== "restore"),
    tight ? TIGHT_HIDDEN : [],
  );
  const list = useQuery({
    queryKey: queryKey(TOPICS.product, "deleted"),
    queryFn: () => unwrap(listDeletedProducts()),
  });
  const [at, setAt] = useState(0);
  const [saving, setSaving] = useState("");
  const restore = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(restoreProduct({ path: { id: b.id }, body: { version: b.version }, headers: { "Idempotency-Key": key } })),
  );
  const conflict = isConflict(restore.error);
  const reload = () => {
    restore.reset();
    return qc.invalidateQueries({ queryKey: [TOPICS.product] });
  };

  const run = async (row: DeletedItem) => {
    setSaving(row.id);
    const r = await restore.run({ id: row.id, version: row.version });
    setSaving("");
    if (r.ok) {
      toast.success(`Đã khôi phục ${row.code ?? row.name}`);
      void reload();
      return;
    }
    const code = r.error instanceof ApiError ? r.error.code : "";
    failToast(
      `Chưa khôi phục được ${row.code ?? row.name}`,
      code === "restore_expired"
        ? "Đã xóa quá 30 ngày, không khôi phục được"
        : code === "not_found"
          ? "Sản phẩm này không còn trong Đã xóa"
          : r.error,
    );
    if (code === "restore_expired" || code === "not_found") void reload();
  };

  const action = (row: DeletedItem) =>
    restoreExpired(row.restoreUntil) ? (
      <p className="text-xs text-destructive">Quá 30 ngày, không khôi phục được</p>
    ) : (
      <Button
        variant="outline"
        className="max-md:h-11"
        disabled={restore.pending || conflict}
        aria-label={`Khôi phục ${row.code ?? row.name}`}
        onClick={() => void run(row)}
      >
        {saving === row.id ? <Spinner /> : <RotateCcw />} Khôi phục
      </Button>
    );

  const cell = (id: DeletedColumnId, row: DeletedItem): ReactNode => {
    switch (id) {
      case "image":
        return <Thumb src={undefined} />;
      case "code":
        return <div className="break-all tabular-nums">{row.code}</div>;
      case "name":
        return (
          <>
            <p className="line-clamp-3 font-semibold">{row.name}</p>
            {columns.folded("code") && <p className="text-xs break-all text-foreground-mid tabular-nums">{row.code}</p>}
          </>
        );
      case "deletedAt":
        return <span className="tabular-nums">{formatDateTime(row.deletedAt)}</span>;
      case "restore":
        return action(row);
    }
  };

  if (list.data === undefined) {
    return list.isError ? (
      <ErrorBlock error={list.error} what="sản phẩm đã xóa" onRetry={() => void list.refetch()} />
    ) : (
      <div className="p-4">
        <LoadingLines n={8} />
      </div>
    );
  }
  const all = list.data;
  if (all.length === 0) {
    return <EmptyBlock icon={Trash2} title="Chưa xóa sản phẩm nào" text="Sản phẩm đã xóa nằm ở đây trong 30 ngày." />;
  }
  const n = Number(size);
  // Khôi phục hết trang cuối thì lùi về trang còn dòng.
  const page = Math.min(at, Math.ceil(all.length / n) - 1);
  const rows = all.slice(page * n, (page + 1) * n);

  return (
    <>
      {conflict && (
        <Alert variant="destructive" className="m-3 w-auto shrink-0">
          <AlertTitle>Người khác vừa sửa sản phẩm này</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            Chưa khôi phục. Tải lại để xem bản mới rồi bấm lại.
            <Button variant="outline" onClick={() => void reload()}>
              Tải lại
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b px-3 py-2">
        <p className="mr-auto text-small text-foreground-mid">
          Khôi phục được trong 30 ngày kể từ ngày xóa.
          {all.length >= DELETED_MAX && ` Chỉ hiện ${String(DELETED_MAX)} sản phẩm xóa gần nhất.`}
        </p>
        {!phone && <ColumnMenu c={columns} />}
      </div>
      <div className="min-h-0 flex-1 md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible">
        {phone ? (
          <ul className="divide-y">
            {rows.map((row) => (
              <li key={row.id} className="flex gap-3 p-3">
                <Thumb src={undefined} className="size-14" />
                <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                  <p className="line-clamp-2 font-semibold">{row.name}</p>
                  <p className="text-xs break-all text-foreground-mid tabular-nums">{row.code}</p>
                  <p className="text-xs text-foreground-mid tabular-nums">Xóa {formatDateTime(row.deletedAt)}</p>
                  {canManage && action(row)}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <DeletedTable rows={rows} columns={columns} measure={columns.measure} cell={cell} />
        )}
      </div>
      <Pager
        from={page * n + 1}
        to={page * n + rows.length}
        total={all.length}
        size={size}
        onSize={onSize}
        onPrev={
          page === 0
            ? undefined
            : () => {
                setAt(page - 1);
              }
        }
        onNext={
          (page + 1) * n >= all.length
            ? undefined
            : () => {
                setAt(page + 1);
              }
        }
      />
    </>
  );
}

function DeletedTable({
  rows,
  columns: c,
  measure,
  cell,
}: {
  rows: readonly DeletedItem[];
  columns: Columns<DeletedColumnId>;
  measure: Columns<DeletedColumnId>["measure"];
  cell: (id: DeletedColumnId, row: DeletedItem) => ReactNode;
}) {
  return (
    <div ref={measure}>
      <Table className="table-fixed border-separate border-spacing-0" style={{ minWidth: c.total }}>
        <TableHeader className="sticky top-0 z-10 bg-muted">
          <TableRow className="bg-inherit hover:bg-inherit">
            {c.shown.map((col) => (
              <TableHead
                key={col.id}
                style={{ ...col.style, width: col.width }}
                className={cn("border-b text-small font-semibold text-foreground-mid", col.className)}
              >
                {col.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} className="border-0 bg-card">
              {c.shown.map((col) => (
                <TableCell
                  key={col.id}
                  style={col.style}
                  className={cn("border-b py-2 align-middle whitespace-normal", col.className)}
                >
                  {cell(col.id, row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
