// Tab XNK: từng lần nhập, xuất của sản phẩm trong 12 tháng gần nhất, cột như tab Sản phẩm xuất nhập kho. Chỉ dựng khi có
// quyền xem kho. Bấm ID mở phiếu ở màn Kho; phiếu do đơn sinh ra có link mở đơn.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import {
  DAY_MS,
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  LockedItems,
  Pager,
  SIZES,
  formatDateTime,
  pageNav,
  useCursors,
  usePerms,
  useTableFit,
} from "../../shared/khung";
import { listStockMoveLines, type Product } from "../../api";
import { unwrap } from "../../app/errors";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { TOPICS, queryKey } from "../../app/queryClient";
import { MOVE_SOURCE_TEXT, listPrice, moveNote, variantLabel, type MoveLine } from "../../shared/moveLine";
import { Direction, LinePrice, LineQuantity, MoveLineCard, OrderLink, lineIdClass } from "../../shared/moveLineParts";
import { VariantSelect } from "./VariantSelect";

const LATER = ["Lô", "Đơn vị tính", "Giá vốn", "Chiết khấu", "Số hóa đơn VAT"];

/** Màn Kho, tab Sản phẩm xuất nhập kho lọc sẵn đúng sản phẩm này, phiếu mở trên đó. */
const docHref = (productId: string, variantId: string, moveKey: string) =>
  `/kho/phieu?${new URLSearchParams({
    tab: "san-pham",
    product: productId,
    ...(variantId === "" ? {} : { variant: variantId }),
    xem: moveKey,
  }).toString()}`;

const DocLink = ({ line, href }: { line: MoveLine; href: string | undefined }) =>
  href === undefined ? (
    <span className="font-semibold tabular-nums">{line.code}</span>
  ) : (
    <Link to={href} className={lineIdClass}>
      {line.code}
    </Link>
  );

export function DetailMoves({
  product,
  variantId,
  onVariant,
}: {
  product: Product;
  variantId: string;
  onVariant: (id: string) => void;
}) {
  // Mười cột cần màn rộng; hẹp hơn thì mỗi lần nhập, xuất là một thẻ.
  const { tight: cards } = useTableFit();
  const { can } = usePerms();
  const canOrder = can("order.read");
  // Mở phiếu ở màn Kho cần cả danh sách phiếu (route) lẫn chi tiết phiếu.
  const canDoc = can("inventory.documents.read") && can("inventory.documents.detail");
  const known = product.variants.some((v) => v.id === variantId) ? variantId : "";
  const [size, setSize] = useState("50");
  const { cursors, cursor, page, goTo } = useCursors([known, size]);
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
            ...page,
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
                <MoveLineCard
                  key={l.id}
                  line={l}
                  canOrder={canOrder}
                  id={<DocLink line={l} href={canDoc ? docHref(product.id, known, l.moveKey) : undefined} />}
                />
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
                      <DocLink line={l} href={canDoc ? docHref(product.id, known, l.moveKey) : undefined} />
                      <OrderLink row={l} canOrder={canOrder} />
                      <div className="text-xs text-foreground-mid tabular-nums">{formatDateTime(l.at)}</div>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {l.warehouseName}
                      <div className="text-xs">
                        <Direction row={l} />
                      </div>
                      <div className="text-xs text-foreground-mid">{MOVE_SOURCE_TEXT[l.source]}</div>
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">{l.sku}</TableCell>
                    <TableCell className="min-w-40 whitespace-normal">
                      <div className="line-clamp-3">
                        {l.productName} · {variantLabel(l)}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <LineQuantity line={l} />
                    </TableCell>
                    <TableCell className="text-right">
                      <LinePrice value={listPrice(l)} />
                    </TableCell>
                    <TableCell className="text-right">
                      <LinePrice value={l.total} />
                      {l.discount !== undefined && l.discount > 0 && (
                        <div className="text-xs text-foreground-mid">
                          Giảm <LinePrice value={l.discount} />
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="min-w-32 whitespace-normal">{moveNote(l)}</TableCell>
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
            {...pageNav(cursors, moves.isPlaceholderData ? undefined : moves.data.nextCursor, goTo)}
          />
        </Card>
      )}
      <LockedItems items={LATER} />
    </>
  );
}
