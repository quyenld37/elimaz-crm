// Tab Tồn kho: mỗi kho một dòng, của cả sản phẩm hay một màu, size. Chỉ dựng khi có quyền xem kho.
import { useQuery } from "@tanstack/react-query";
import { listWarehouses } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyBlock, ErrorBlock, LoadingLines, LockedItems } from "../../shared/khung";
import { stockByWarehouse, type WarehouseRows } from "./detailRules";
import type { Product } from "../../api";
import type { VariantStock } from "../../shared/productRows";
import { Available, Count } from "./ProductTable";
import { fetchProductRow } from "./productRow";
import { VariantSelect } from "./VariantSelect";

const COLUMNS: readonly { key: keyof VariantStock; label: string }[] = [
  { key: "onHand", label: "Tồn" },
  { key: "damaged", label: "Lỗi" },
  { key: "inTransit", label: "Đang giao hàng" },
  { key: "onShelf", label: "Tồn trong kho" },
  { key: "held", label: "Tạm giữ" },
  { key: "available", label: "Có thể bán" },
];
const LATER = [
  "Đang xuất chuyển kho",
  "Chờ nhập chuyển kho",
  "Tạm giữ linh kiện",
  "Bảo hành",
  "Chờ nhập hàng",
  "Đặt trước",
  "Tìm đơn hàng đang chuyển, tạm giữ",
];

function Value({ stock, k }: { stock: VariantStock; k: keyof VariantStock }) {
  return k === "available" ? <Available value={stock.available} /> : <Count n={stock[k]} />;
}

export function DetailStock({
  product,
  variantId,
  onVariant,
}: {
  product: Product;
  variantId: string;
  onVariant: (id: string) => void;
}) {
  const phone = useIsMobile();
  const stock = useQuery({
    queryKey: queryKey(TOPICS.balance, "product-stock", product.id, product.code),
    queryFn: async (): Promise<WarehouseRows[]> => {
      const warehouses = await unwrap(listWarehouses());
      const all = await Promise.all(
        warehouses.map(async (w) => ({
          id: w.id,
          name: w.name,
          status: w.status,
          variants: (await fetchProductRow(product, w.id))?.variants ?? [],
        })),
      );
      // Kho đã ngừng chỉ hiện khi còn hàng.
      return all.filter((w) => w.status === "active" || w.variants.some((v) => (v.stock?.onHand ?? 0) !== 0));
    },
  });
  if (stock.data === undefined) {
    return stock.isError ? (
      <ErrorBlock error={stock.error} what="tồn kho" onRetry={() => void stock.refetch()} />
    ) : (
      <LoadingLines n={4} />
    );
  }
  const known = product.variants.some((v) => v.id === variantId) ? variantId : "";
  const { lines, total } = stockByWarehouse(stock.data, known);
  const rows = lines.length > 1 ? [...lines, { id: "total", name: "Tổng", stock: total }] : lines;
  return (
    <>
      <VariantSelect variants={product.variants} value={known} onChange={onVariant} />
      {rows.length === 0 ? (
        <EmptyBlock title="Chưa có kho nào" />
      ) : phone ? (
        rows.map((w) => (
          <Card key={w.id} className="gap-1 p-4">
            <h3 className="text-base font-semibold">{w.name}</h3>
            {COLUMNS.map((c) => (
              <div key={c.key} className="flex items-center justify-between gap-3">
                <span className="text-foreground-mid">{c.label}</span>
                <span className="text-right">
                  <Value stock={w.stock} k={c.key} />
                </span>
              </div>
            ))}
          </Card>
        ))
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader className="bg-muted">
              <TableRow>
                <TableHead className="pl-4">Kho</TableHead>
                {COLUMNS.map((c) => (
                  <TableHead key={c.key} className="text-right last:pr-4">
                    {c.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((w) => (
                <TableRow key={w.id} className={w.id === "total" ? "font-semibold" : undefined}>
                  <TableCell className="pl-4">{w.name}</TableCell>
                  {COLUMNS.map((c) => (
                    <TableCell key={c.key} className="text-right last:pr-4">
                      <Value stock={w.stock} k={c.key} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <LockedItems items={LATER} />
    </>
  );
}
