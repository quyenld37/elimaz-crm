// Xem một phiếu (plan docs/plan/kho-hang.md việc 4): popup lớn trên danh sách, điện thoại là ngăn kéo, mở bằng ?xem=<key>.
// Đầu và tổng đứng yên, chỉ các dòng cuộn.
import { useQuery } from "@tanstack/react-query";
import { Pencil, Trash2, X } from "lucide-react";
import { Link } from "react-router";
import { getStockMove, type StockMoveDetail, type StockMoveLine } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  EmptyBlock,
  ErrorBlock,
  FullDialog,
  LoadingLines,
  LockedMenu,
  Money,
  Thumb,
  formatCount,
  formatDateTime,
  thumbSrc,
  usePerms,
} from "../../shared/khung";
import { MOVE_SOURCE_TEXT } from "../../shared/moveLine";
import { Direction, OrderLink } from "../../shared/moveLineParts";
import { Units } from "./MoveTable";
import { moveActions } from "./moveActions";

const LATER = ["In phiếu", "Xuất dữ liệu", "Nhãn", "Ảnh", "Upload", "VAT", "Đơn vị tính", "Chiết khấu", "Ghi chú dòng"];

const Price = ({ value }: { value: number | undefined }) => (value === undefined ? "—" : <Money value={value} />);

const optionText = (l: StockMoveLine) => [l.color, l.size].filter((x) => x !== "").join(" - ");

export function MoveDetail({
  moveKey,
  onClose,
  onEdit,
  onDelete,
}: {
  moveKey: string;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { can } = usePerms();
  const move = useQuery({
    queryKey: queryKey(TOPICS.balance, "move", moveKey),
    queryFn: () => unwrap(getStockMove({ path: { key: moveKey } })),
  });
  const data = move.data;
  const actions = data === undefined ? [] : moveActions(data, { post: can("inventory.documents.post") });
  return (
    <FullDialog title="Chi tiết phiếu" text="Sản phẩm, số lượng và giá của một phiếu kho" onClose={onClose}>
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-card px-4 py-3 md:px-6">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold break-all tabular-nums">
            {data === undefined ? "Chi tiết phiếu" : `Phiếu ${data.code}`}
          </h2>
          {data !== undefined && (
            <>
              <div className="flex flex-wrap items-center gap-x-2">
                <Direction row={data} />
                <span>{MOVE_SOURCE_TEXT[data.source]}</span>
                <span>· {data.warehouseName}</span>
              </div>
              <div className="text-xs text-foreground-mid tabular-nums">
                Người tạo: {data.createdByName ?? "—"} · {formatDateTime(data.at)}
              </div>
              <OrderLink row={data} canOrder={can("order.read")} />
              {data.stocktakeId !== undefined && can("inventory.stocktake") && (
                <Link
                  to={`/kho/kiem-kho/${encodeURIComponent(data.stocktakeId)}`}
                  className="block text-xs text-primary-strong hover:underline"
                >
                  Mở phiếu kiểm
                </Link>
              )}
            </>
          )}
        </div>
        <Button variant="ghost" size="icon-lg" aria-label="Đóng" className="self-start md:order-last" onClick={onClose}>
          <X />
        </Button>
        {data !== undefined && (
          <div className="flex flex-wrap items-center gap-1.5 max-md:w-full max-md:justify-end">
            {actions.includes("edit") && (
              <Button variant="outline" size="sm" className="max-md:h-9" onClick={onEdit}>
                <Pencil /> Sửa phiếu
              </Button>
            )}
            {actions.includes("delete") && (
              <Button variant="outline" size="sm" className="text-destructive max-md:h-9" onClick={onDelete}>
                <Trash2 /> Xóa phiếu
              </Button>
            )}
            <LockedMenu items={LATER} />
          </div>
        )}
      </header>
      {data !== undefined ? (
        <Body move={data} canProduct={can("catalog.read")} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 md:px-6">
          {move.error instanceof ApiError && move.error.status === 404 ? (
            <EmptyBlock
              title="Không tìm thấy phiếu"
              text="Phiếu đã bị xóa hoặc đường link sai."
              action={
                <Button variant="outline" onClick={onClose}>
                  Về danh sách
                </Button>
              }
            />
          ) : move.isError ? (
            <ErrorBlock error={move.error} what="phiếu này" onRetry={() => void move.refetch()} />
          ) : (
            <LoadingLines n={8} />
          )}
        </div>
      )}
    </FullDialog>
  );
}

function Body({ move, canProduct }: { move: StockMoveDetail; canProduct: boolean }) {
  const phone = useIsMobile();
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto bg-card [&_[data-slot=table-container]]:overflow-visible">
        {phone ? (
          <ol className="divide-y">
            {move.lines.map((l, i) => (
              <li key={l.variantId} className="flex gap-3 p-3">
                <span className="w-5 shrink-0 text-xs text-foreground-mid tabular-nums">{i + 1}</span>
                <Thumb src={thumbSrc(l.image)} className="size-12" />
                <div className="min-w-0 flex-1">
                  <ProductName line={l} link={canProduct} />
                  <div className="text-xs [overflow-wrap:anywhere] text-foreground-mid">
                    {[optionText(l), l.sku].filter((x) => x !== "").join(" · ")}
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="tabular-nums">
                      {formatCount(l.quantity)} × <Price value={l.unitPrice} />
                    </span>
                    <span className="font-semibold">
                      <Price value={l.total} />
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <Table className="table-fixed border-separate border-spacing-0">
            <TableHeader className="sticky top-0 z-10 bg-muted">
              <TableRow className="bg-inherit hover:bg-inherit [&>th]:border-b [&>th]:text-small [&>th]:font-semibold [&>th]:text-foreground-mid">
                <TableHead className="w-12 pl-6">#</TableHead>
                <TableHead className="w-16">Ảnh</TableHead>
                <TableHead>Sản phẩm</TableHead>
                <TableHead className="w-36">Mã</TableHead>
                <TableHead className="w-16 text-right">SL</TableHead>
                <TableHead className="w-28 text-right">Giá</TableHead>
                <TableHead className="w-36 pr-6 text-right">Tổng</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {move.lines.map((l, i) => (
                <TableRow key={l.variantId} className="[&>td]:border-b [&>td]:whitespace-normal">
                  <TableCell className="pl-6 text-foreground-mid tabular-nums">{i + 1}</TableCell>
                  <TableCell>
                    <Thumb src={thumbSrc(l.image)} />
                  </TableCell>
                  <TableCell>
                    <ProductName line={l} link={canProduct} />
                    <div className="text-xs text-foreground-mid">{optionText(l)}</div>
                  </TableCell>
                  <TableCell className="text-xs [overflow-wrap:anywhere] tabular-nums">{l.sku}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{formatCount(l.quantity)}</TableCell>
                  <TableCell className="text-right">
                    <Price value={l.unitPrice} />
                  </TableCell>
                  <TableCell className="pr-6 text-right">
                    <Price value={l.total} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      <footer className="flex shrink-0 flex-col gap-2 border-t bg-card px-4 py-3 md:flex-row md:items-start md:gap-6 md:px-6">
        <div className="min-w-0 flex-1">
          <div className="text-small font-semibold text-foreground-mid">Ghi chú</div>
          <div className="max-h-16 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] md:max-h-24">
            {move.note === "" ? "—" : move.note}
          </div>
        </div>
        <dl className="flex shrink-0 flex-col gap-1 md:w-64">
          <div className="flex justify-between gap-3">
            <dt>Tổng số lượng</dt>
            <dd>
              <Units row={move} />
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt>Tổng tiền</dt>
            <dd className="text-base font-semibold">
              <Price value={move.total} />
            </dd>
          </div>
        </dl>
      </footer>
    </>
  );
}

function ProductName({ line, link }: { line: StockMoveLine; link: boolean }) {
  if (!link) return <div className="line-clamp-2 font-semibold">{line.productName}</div>;
  return (
    <Link
      to={`/san-pham?xem=${encodeURIComponent(line.productId)}`}
      className="line-clamp-2 font-semibold text-primary-strong hover:underline"
    >
      {line.productName}
    </Link>
  );
}
