// Tab XNK: từng lần nhập, xuất của sản phẩm trong 12 tháng gần nhất, cột như tab Sản phẩm xuất nhập kho. Chỉ dựng khi có
// quyền xem kho. Màn phiếu chưa có nên mã phiếu, mã đơn chưa bấm được.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import {
  DAY_MS,
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  LockedItems,
  Money,
  Pager,
  SIZES,
  formatCount,
  formatDateTime,
  pageNav,
} from "../../shared/khung";
import { listStockMoveLines, type Product } from "../../api";
import { unwrap } from "../../app/errors";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { TOPICS, queryKey } from "../../app/queryClient";
import { MOVE_SOURCE_TEXT, signedQuantity, variantLabel, type MoveLine } from "../../shared/moveLine";
import { subscribeMedia } from "../../shared/media";
import { VariantSelect } from "./VariantSelect";

/** Mười cột cần màn rộng; hẹp hơn thì mỗi lần nhập, xuất là một thẻ. */
const CARDS = "(width < 1100px)";
const onCards = subscribeMedia(CARDS);
const isCards = () => window.matchMedia(CARDS).matches;

const LATER = ["Lô", "Đơn vị tính", "Giá vốn", "Chiết khấu", "Số hóa đơn VAT"];

function Quantity({ line }: { line: MoveLine }) {
  const n = signedQuantity(line);
  return (
    <span className={cn("font-semibold tabular-nums", n < 0 ? "text-destructive" : "text-st-green-fg")}>
      {n > 0 ? "+" : "−"}
      {formatCount(Math.abs(n))}
    </span>
  );
}

const Price = ({ value }: { value: number | undefined }) => (value === undefined ? "—" : <Money value={value} />);

const kindText = (l: MoveLine) => `${l.direction === "in" ? "Nhập" : "Xuất"} · ${MOVE_SOURCE_TEXT[l.source]}`;

function Code({ line }: { line: MoveLine }) {
  return (
    <>
      <div className="font-semibold tabular-nums">{line.code}</div>
      {line.orderCode !== undefined && <div className="text-xs tabular-nums">Đơn {line.orderCode}</div>}
      <div className="text-xs text-foreground-mid tabular-nums">{formatDateTime(line.at)}</div>
    </>
  );
}

export function DetailMoves({
  product,
  variantId,
  onVariant,
}: {
  product: Product;
  variantId: string;
  onVariant: (id: string) => void;
}) {
  const cards = useSyncExternalStore(onCards, isCards);
  const known = product.variants.some((v) => v.id === variantId) ? variantId : "";
  const [size, setSize] = useState("50");
  const [at, setAt] = useState<{ key: string; cursors: string[] }>({ key: "", cursors: [] });
  const key = `${known}|${size}`;
  const cursors = at.key === key ? at.cursors : [];
  const cursor = cursors.at(-1);
  // Mốc cố định trong lúc tab mở, để sang trang không đổi khoảng ngày.
  const [from] = useState(() => new Date(Date.now() - 365 * DAY_MS).toISOString());
  const moves = useQuery({
    queryKey: queryKey(TOPICS.balance, "product-moves", product.id, known, size, cursor),
    placeholderData: keepPreviousData,
    queryFn: () =>
      unwrap(
        listStockMoveLines({
          query: {
            productId: product.id,
            from,
            limit: Number(size),
            ...(known === "" ? {} : { variantId: known }),
            ...(cursor === undefined ? {} : { cursor }),
          },
        }),
      ),
  });
  const rows = moves.data?.items ?? [];
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <VariantSelect variants={product.variants} value={known} onChange={onVariant} />
        <span className="text-small text-foreground-mid">12 tháng gần nhất</span>
      </div>
      {moves.data === undefined ? (
        moves.isError ? (
          <ErrorBlock error={moves.error} what="lịch sử xuất nhập" onRetry={() => void moves.refetch()} />
        ) : (
          <LoadingLines n={6} />
        )
      ) : rows.length === 0 ? (
        <EmptyBlock title="Chưa có lần nhập, xuất nào" />
      ) : (
        <Card className={cn("gap-0 overflow-hidden py-0", moves.isPlaceholderData && "opacity-50")}>
          {cards ? (
            <ul className="divide-y">
              {rows.map((l) => (
                <li key={l.id} className="flex items-start justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <Code line={l} />
                    <div className="text-xs">
                      {kindText(l)} · {l.warehouseName}
                    </div>
                    <div className="text-xs break-words text-foreground-mid">
                      {variantLabel(l)} · {l.sku}
                    </div>
                    {[l.createdByName, l.customerName, l.note].some((x) => x !== undefined && x !== "") && (
                      <div className="text-xs break-words text-foreground-mid">
                        {[l.createdByName, l.customerName, l.note].filter(Boolean).join(" · ")}
                      </div>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <Quantity line={l} />
                    <div>
                      <Price value={l.total} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Table>
              <TableHeader className="bg-muted">
                <TableRow>
                  <TableHead className="pl-4">ID, ngày</TableHead>
                  <TableHead>Kho</TableHead>
                  <TableHead>Mã</TableHead>
                  <TableHead>Sản phẩm</TableHead>
                  <TableHead className="text-right">SL</TableHead>
                  <TableHead className="text-right">Giá</TableHead>
                  <TableHead className="text-right">Tổng tiền</TableHead>
                  <TableHead>Ghi chú</TableHead>
                  <TableHead>Người tạo</TableHead>
                  <TableHead className="pr-4">Khách</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="pl-4">
                      <Code line={l} />
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {l.warehouseName}
                      <div className="text-xs text-foreground-mid">{kindText(l)}</div>
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">{l.sku}</TableCell>
                    <TableCell className="min-w-40 whitespace-normal">
                      <div className="line-clamp-3">
                        {l.productName} · {variantLabel(l)}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <Quantity line={l} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Price value={l.unitPrice} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Price value={l.total} />
                    </TableCell>
                    <TableCell className="min-w-32 whitespace-normal">{l.note}</TableCell>
                    <TableCell className="whitespace-normal">{l.createdByName ?? "—"}</TableCell>
                    <TableCell className="pr-4 whitespace-normal">{l.customerName ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <Pager
            from={cursors.length * Number(size) + 1}
            to={cursors.length * Number(size) + rows.length}
            total={moves.isPlaceholderData ? undefined : moves.data.total}
            size={SIZES.find((s) => s === size) ?? "50"}
            onSize={setSize}
            {...pageNav(cursors, moves.isPlaceholderData ? undefined : moves.data.nextCursor, (next) => {
              setAt({ key, cursors: next });
            })}
          />
        </Card>
      )}
      <LockedItems items={LATER} />
    </>
  );
}
