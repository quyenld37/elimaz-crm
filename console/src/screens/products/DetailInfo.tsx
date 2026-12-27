// Tab Thông tin: khối thông tin và giá theo thứ tự của Nhanh, Nhãn, Kênh bán (khóa), bảng sản phẩm con.
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Lock, Plus } from "lucide-react";
import { getProductClassification, listTags } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ErrorBlock, LoadingLines, Money, Section, StatusBadge, Fact } from "../../shared/khung";
import { useAttributes } from "./attributeQuery";
import { isProtected } from "./attributeRules";
import { useCategories } from "./categoryQuery";
import { chosenAttributes, profits, rangeText } from "./detailRules";
import type { Product } from "../../api";
import type { VariantStock } from "../../shared/productRows";
import { Available, Count } from "./ProductTable";
import { fetchProductRow } from "./productRow";
import { STATUS_CHIP, categoryOptions } from "./productRules";
import { variantLabel } from "../../shared/moveLine";

const Locked = () => <Lock aria-label="Đang khóa" className="size-3.5 text-muted-foreground" />;

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Fact
      label={label}
      className="flex min-w-0 justify-between gap-3 border-b py-2"
      labelClassName="shrink-0 text-foreground-mid"
      valueClassName="min-w-0 text-right font-semibold break-words tabular-nums"
    >
      {children}
    </Fact>
  );
}

const STOCK_HEADS: readonly { key: keyof VariantStock; label: string }[] = [
  { key: "onHand", label: "Tồn" },
  { key: "inTransit", label: "Đang giao hàng" },
  { key: "onShelf", label: "Tồn trong kho" },
  { key: "held", label: "Tạm giữ" },
  { key: "available", label: "Có thể bán" },
];

export function DetailInfo({
  product,
  canStock,
  canCost,
  onAddVariant,
}: {
  product: Product;
  canStock: boolean;
  canCost: boolean;
  /** Không có quyền sửa: không truyền. */
  onAddVariant?: () => void;
}) {
  const phone = useIsMobile();
  const classification = useQuery({
    queryKey: queryKey(TOPICS.product, "classification", product.id),
    queryFn: () => unwrap(getProductClassification({ path: { id: product.id } })),
  });
  const categories = useCategories();
  const attributes = useAttributes();
  const tags = useQuery({ queryKey: queryKey(TOPICS.product, "tags"), queryFn: () => unwrap(listTags()) });
  // Giá vốn và số tồn không nằm trong getProduct.
  const row = useQuery({
    queryKey: queryKey(TOPICS.balance, "product-row", product.id, product.code),
    queryFn: () => fetchProductRow(product),
  });

  const failed = [classification, categories, tags, attributes].find((q) => q.isError);
  if (failed !== undefined) {
    return <ErrorBlock error={failed.error} what="thông tin sản phẩm" onRetry={() => void failed.refetch()} />;
  }
  if (
    classification.data === undefined ||
    categories.data === undefined ||
    tags.data === undefined ||
    attributes.data === undefined
  ) {
    return <LoadingLines n={8} />;
  }

  const { categoryId, tagIds, attributeValueIds } = classification.data;
  // Màu, size đã nằm ở bảng sản phẩm con.
  const chosen = chosenAttributes(
    attributes.data.filter((a) => !isProtected(a.code)),
    attributeValueIds,
  );
  const category = categoryOptions(categories.data).find((c) => c.id === categoryId)?.label;
  const myTags = tags.data.filter((t) => tagIds.includes(t.id));
  const m = product.measureCm;
  const measure =
    m === undefined
      ? "—"
      : `${[m.length, m.width, m.height].map((x) => (x === undefined ? "—" : String(x).replace(".", ","))).join(" × ")} cm`;
  const stockOfVariant = new Map(row.data?.variants.map((v) => [v.id, v.stock]));
  // Đang tải, lỗi: không vẽ thành "—" như chưa có giá.
  const fromRow = (text: () => string) =>
    row.data === undefined ? row.isError ? "Chưa tải được" : <Skeleton className="inline-block h-4 w-16" /> : text();
  const status = STATUS_CHIP[product.status];

  return (
    <>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Section title="Thông tin">
          <div className="grid gap-x-8 md:grid-cols-2">
            <dl>
              <Info label="Trạng thái">
                <StatusBadge hue={status.hue}>{status.label}</StatusBadge>
              </Info>
              <Info label="Tên">{product.name}</Info>
              <Info label="Mã">{product.code}</Info>
              <Info label="Mã vạch">
                <Locked />
              </Info>
              <Info label="Danh mục">{category ?? "—"}</Info>
              {chosen.map((a) => (
                <Info key={a.id} label={a.name}>
                  {a.text}
                </Info>
              ))}
              {["Thương hiệu", "Loại", "Nhà cung cấp", "Người tạo", "Đơn vị tính", "Ngày tạo"].map((t) => (
                <Info key={t} label={t}>
                  <Locked />
                </Info>
              ))}
              <Info label="Khối lượng">
                {rangeText(
                  product.variants.map((v) => v.weightGrams),
                  " g",
                )}
              </Info>
              <Info label="Kích thước">{measure}</Info>
            </dl>
            <dl>
              {canCost && (
                <>
                  <Info label="Giá nhập">
                    {rangeText(
                      product.variants.map((v) => v.costPrice),
                      "đ",
                    )}
                  </Info>
                  <Info label="Giá vốn">
                    {fromRow(() =>
                      rangeText(
                        (row.data?.variants ?? []).map((v) => v.avgCost),
                        "đ",
                      ),
                    )}
                  </Info>
                </>
              )}
              <Info label="Giá bán">
                {rangeText(
                  product.variants.map((v) => v.price),
                  "đ",
                )}
                {canCost && (
                  <div className="text-xs font-normal text-foreground-mid">
                    Lãi {fromRow(() => rangeText(profits(row.data?.variants ?? []), "%"))}
                  </div>
                )}
              </Info>
              <Info label="Giá sỉ">
                <Locked />
              </Info>
            </dl>
          </div>
        </Section>
        <div className="flex min-w-0 flex-col gap-4">
          <Section title="Nhãn" className="flex flex-wrap gap-2">
            {myTags.length === 0 ? (
              <p className="text-foreground-mid">Chưa gắn nhãn</p>
            ) : (
              myTags.map((t) => (
                <StatusBadge key={t.id} hue="gray">
                  {t.name}
                </StatusBadge>
              ))
            )}
          </Section>
          <Section title="Kênh bán" aside={<Locked />}>
            <p className="text-foreground-mid">Bảng kênh bán và số lượng sẽ làm sau.</p>
          </Section>
        </div>
      </div>

      <Section
        title={`Sản phẩm con (${String(product.variants.length)})`}
        aside={
          onAddVariant !== undefined && (
            <Button variant="outline" size="sm" className="max-md:h-9" onClick={onAddVariant}>
              <Plus /> Thêm sản phẩm con
            </Button>
          )
        }
        className="px-0 py-0"
      >
        {canStock && row.isError && row.data === undefined && (
          <ErrorBlock error={row.error} what="số tồn" onRetry={() => void row.refetch()} />
        )}
        {phone ? (
          <ul className="divide-y">
            {product.variants.map((v) => {
              const stock = stockOfVariant.get(v.id);
              return (
                <li key={v.id} className="flex items-start justify-between gap-3 px-4 py-2">
                  <div className="min-w-0">
                    <div className="font-semibold">{variantLabel(v)}</div>
                    <div className="text-xs wrap-anywhere text-foreground-mid tabular-nums">{v.sku}</div>
                    <div className="text-xs wrap-anywhere text-foreground-mid tabular-nums">{v.barcode}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Money value={v.price} />
                    {stock !== undefined && (
                      <>
                        <div className="flex items-center justify-end gap-2 text-xs text-foreground-mid">
                          Có thể bán <Available value={stock.available} />
                        </div>
                        <div className="text-xs text-foreground-mid tabular-nums">
                          Tồn {stock.onHand} · Giao {stock.inTransit}
                        </div>
                        <div className="text-xs text-foreground-mid tabular-nums">
                          Trong kho {stock.onShelf} · Giữ {stock.held}
                        </div>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <Table>
            <TableHeader className="bg-muted">
              <TableRow>
                <TableHead className="pl-4">Mã vạch</TableHead>
                <TableHead>Mã</TableHead>
                <TableHead>Tên</TableHead>
                <TableHead className="text-right">Giá bán</TableHead>
                {canStock &&
                  STOCK_HEADS.map((h) => (
                    <TableHead key={h.key} className="text-right whitespace-normal">
                      {h.label}
                    </TableHead>
                  ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {product.variants.map((v) => {
                const stock = stockOfVariant.get(v.id);
                return (
                  <TableRow key={v.id}>
                    <TableCell className="pl-4 text-xs tabular-nums">{v.barcode}</TableCell>
                    <TableCell className="text-xs tabular-nums">{v.sku}</TableCell>
                    <TableCell className="whitespace-normal">
                      {variantLabel(v)}
                      {v.status === "discontinued" && <div className="text-xs text-foreground-mid">Ngừng bán</div>}
                    </TableCell>
                    <TableCell className="text-right">
                      <Money value={v.price} />
                    </TableCell>
                    {canStock &&
                      STOCK_HEADS.map((h) => (
                        <TableCell key={h.key} className="text-right">
                          {stock === undefined ? (
                            row.isPending ? (
                              <Skeleton className="ml-auto h-4 w-8" />
                            ) : (
                              "—"
                            )
                          ) : h.key === "available" ? (
                            <Available value={stock.available} />
                          ) : (
                            <Count n={stock[h.key]} />
                          )}
                        </TableCell>
                      ))}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Section>
    </>
  );
}
