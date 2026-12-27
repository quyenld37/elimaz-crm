// Tab Đã xóa (plan docs/plan/khach-hang.md việc 11). Máy chủ trả một lần mọi khách xóa trong 30 ngày, mới xóa trước, tối
// đa 200 dòng, không có con trỏ: chia trang ngay trên màn. Xem và khôi phục cần quyền customer.delete.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { listDeletedCustomers, restoreCustomer, type DeletedItem } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Pager,
  SIZES,
  formatCount,
  formatDateTime,
  usePerms,
  PERM,
} from "../../shared/khung";
import { failToast } from "./customerWrites";
import { PhoneTaken, ownerOf } from "./PhoneTaken";

/** Máy chủ cắt danh sách ở số này. */
const CAP = 200;

/** Danh sách Đã xóa: tab đếm và thân tab dùng chung một lần đọc. */
export const useDeletedCustomers = (enabled = true) =>
  useQuery({
    enabled,
    queryKey: queryKey("customer.changed", "deleted"),
    queryFn: () => unwrap(listDeletedCustomers()),
  });

export const deletedCountText = (n: number) => (n >= CAP ? `${formatCount(CAP)}+` : formatCount(n));

export function DeletedCustomers({ onOpen }: { onOpen: (id: string) => void }) {
  const qc = useQueryClient();
  const { can } = usePerms();
  const phone = useIsMobile();
  const q = useDeletedCustomers();
  const [size, setSize] = useState<string>("50");
  const [page, setPage] = useState(0);
  const [taken, setTaken] = useState<{ code: string; ownerId: string } | null>(null);
  const write = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(restoreCustomer({ path: { id: b.id }, body: { version: b.version }, headers: { "Idempotency-Key": key } })),
  );
  const [restoring, setRestoring] = useState("");
  const restore = async (r: DeletedItem) => {
    setTaken(null);
    setRestoring(r.id);
    const done = await write.run({ id: r.id, version: r.version });
    // Quá hạn, người khác đã khôi phục…: đọc lại cho đúng.
    void qc.invalidateQueries({ queryKey: queryKey("customer.changed") });
    if (!done.ok) {
      const ownerId = ownerOf(done.error);
      if (ownerId !== null) setTaken({ code: r.code ?? "", ownerId });
      failToast(`Chưa khôi phục được khách ${r.code ?? ""}`, done.error);
      return;
    }
    toast.success(`Đã khôi phục khách ${done.data.code}`);
  };

  if (q.data === undefined) {
    return (
      <div className="min-h-0 flex-1">
        {q.isError ? (
          <ErrorBlock error={q.error} what="khách đã xóa" onRetry={() => void q.refetch()} />
        ) : (
          <div className="p-4">
            <LoadingLines />
          </div>
        )}
      </div>
    );
  }
  if (q.data.length === 0) {
    return (
      <div className="min-h-0 flex-1">
        <EmptyBlock icon={Trash2} title="Không có khách nào đã xóa" text="Khách xóa trong 30 ngày qua sẽ hiện ở đây." />
      </div>
    );
  }
  const per = Number(size);
  // Khôi phục xong có thể hết trang cuối: lùi về trang còn dòng.
  const at = Math.min(page, Math.ceil(q.data.length / per) - 1);
  const rows = q.data.slice(at * per, (at + 1) * per);
  const action = (r: DeletedItem) =>
    can(PERM.customerDelete) && (
      <Button
        variant="outline"
        className="max-md:h-11"
        disabled={write.pending}
        aria-label={`Khôi phục ${r.name}`}
        onClick={() => void restore(r)}
      >
        {write.pending && restoring === r.id ? <Spinner /> : <Undo2 />} Khôi phục
      </Button>
    );
  const name = (r: DeletedItem) =>
    !can(PERM.customerDetail) ? (
      <span className="block truncate font-semibold">{r.name}</span>
    ) : (
      <Button
        variant="link"
        className="h-auto max-w-full min-w-0 justify-start p-0 font-semibold text-foreground"
        onClick={() => {
          onOpen(r.id);
        }}
      >
        <span className="truncate">{r.name}</span>
      </Button>
    );
  const dates = (r: DeletedItem) => (
    <>
      <div>Xóa {formatDateTime(r.deletedAt)}</div>
      <div>Khôi phục đến {formatDateTime(r.restoreUntil)}</div>
    </>
  );
  const head = "text-small font-semibold text-foreground-mid";
  return (
    <>
      {taken !== null && (
        <div className="shrink-0 p-3">
          <PhoneTaken lead={`Chưa khôi phục được ${taken.code}.`} ownerId={taken.ownerId} onOpen={onOpen} />
        </div>
      )}
      {/* key theo trang: sang trang thì bảng về đầu. */}
      <div key={at} className="min-h-0 flex-1 md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible">
        {phone ? (
          <ul className="divide-y divide-input">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 p-3">
                <div className="min-w-0">
                  {name(r)}
                  <div className="text-xs text-foreground-mid tabular-nums">{r.code}</div>
                </div>
                <div className="flex items-end justify-between gap-3">
                  <div className="text-xs text-foreground-mid tabular-nums">{dates(r)}</div>
                  {action(r)}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Table className="table-fixed">
            <TableHeader className="sticky top-0 z-10 bg-muted">
              <TableRow className="hover:bg-transparent">
                <TableHead className={`${head} w-28 pl-4`}>ID</TableHead>
                <TableHead className={head}>Khách hàng</TableHead>
                <TableHead className={`${head} w-44 max-xl:hidden`}>Ngày xóa</TableHead>
                <TableHead className={`${head} w-44 max-xl:hidden`}>Khôi phục đến</TableHead>
                <TableHead className="w-36">
                  <span className="sr-only">Thao tác</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="pl-4 tabular-nums">{r.code}</TableCell>
                  <TableCell className="whitespace-normal">
                    {name(r)}
                    {/* Màn hẹp: hai ngày xuống dưới tên để tên không bị bóp. */}
                    <div className="text-xs text-foreground-mid tabular-nums xl:hidden">{dates(r)}</div>
                  </TableCell>
                  <TableCell className="tabular-nums max-xl:hidden">{formatDateTime(r.deletedAt)}</TableCell>
                  <TableCell className="tabular-nums max-xl:hidden">{formatDateTime(r.restoreUntil)}</TableCell>
                  <TableCell className="pr-4 text-right">{action(r)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      <Pager
        from={at * per + 1}
        to={at * per + rows.length}
        total={q.data.length}
        size={size}
        onSize={(v) => {
          setSize(SIZES.find((s) => s === v) ?? "50");
          setPage(0);
        }}
        onPrev={
          at === 0
            ? undefined
            : () => {
                setPage(at - 1);
              }
        }
        onNext={
          (at + 1) * per >= q.data.length
            ? undefined
            : () => {
                setPage(at + 1);
              }
        }
      />
    </>
  );
}
