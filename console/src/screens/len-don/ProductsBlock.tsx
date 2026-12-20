// Khối Sản phẩm của màn Lên đơn (bản thử src/khung1812/LenDon.tsx): tìm bằng searchVariants (barcode đúng, SKU, mã mẫu,
// tên không dấu); "Có thể bán" là số của kho mặc định (đầu listWarehouses) qua listBalances, chỉ khi có inventory.read.
// Biến thể ngừng bán hiện mờ, không chọn được. Máy tính: bảng; điện thoại: thẻ. Enter trong ô số chỉ sang ô kế tiếp.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Minus, Plus, Trash2 } from "lucide-react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listBalances, listWarehouses, searchVariants, type VariantSearchHit } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Clamp, Code, EmptyBlock, Money, Section, formatCount, formatMoney } from "../../shared/khung";
import type { LineTotals } from "./pricing";
import { SearchPick, useDebounced } from "../../shared/khung";
import { useState } from "react";

/** Số gợi ý tối đa. */
export const VARIANT_LIMIT = 8;
export const MAX_QTY = 10000;

/** "Đen · M" (bỏ phần rỗng). */
export const optionText = (h: Pick<VariantSearchHit, "color" | "size">) =>
  [h.color, h.size].filter(Boolean).join(" · ");

export interface LineDraft {
  variantId: string;
  sku: string;
  name: string;
  option: string;
  unitPrice: number;
  /** Có thể bán ở kho mặc định lúc chọn; null khi không đọc được. */
  available: number | null;
  qty: string;
  discount: string;
}

/**
 * Số có thể bán ở kho mặc định theo chữ tìm (một trang listBalances). map null khi không có quyền hay chưa tải;
 * complete: trang đã đủ, chỉ khi đó biến thể vắng mặt mới chắc là 0.
 */
function useAvailable(term: string, enabled: boolean): { map: Map<string, number> | null; complete: boolean } {
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    enabled,
    queryFn: () => unwrap(listWarehouses()),
  });
  const main = warehouses.data?.[0];
  const balances = useQuery({
    queryKey: queryKey(TOPICS.balance, "order-form", { warehouseId: main?.id, q: term }),
    enabled: enabled && main !== undefined && term !== "",
    queryFn: () => unwrap(listBalances({ query: { warehouseId: main?.id ?? "", q: term, limit: 100 } })),
  });
  if (!balances.isSuccess) return { map: null, complete: false };
  return {
    map: new Map(balances.data.items.map((b) => [b.variantId, b.available])),
    complete: balances.data.nextCursor === undefined,
  };
}

function VariantSearch({
  onPick,
  inputRef,
  canReadStock,
}: {
  onPick: (h: VariantSearchHit, available: number | null) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  canReadStock: boolean;
}) {
  const [text, setText] = useState("");
  const term = useDebounced(text.trim());
  const found = useQuery({
    queryKey: queryKey(TOPICS.product, "variant-search", term),
    enabled: term !== "",
    queryFn: () => unwrap(searchVariants({ query: { q: term, limit: VARIANT_LIMIT } })),
    placeholderData: keepPreviousData,
  });
  const { map, complete } = useAvailable(term, canReadStock);
  const hits = term !== "" && text.trim() !== "" ? (found.data ?? []).slice(0, VARIANT_LIMIT) : [];
  // Biến thể không có dòng số dư: 0 nếu trang số dư đã đủ; còn trang sau thì chưa biết (null), không báo hết hàng nhầm.
  const availableOf = (h: VariantSearchHit) => (map === null ? null : (map.get(h.variantId) ?? (complete ? 0 : null)));
  return (
    <SearchPick<VariantSearchHit>
      label="Thêm sản phẩm theo mã, tên hoặc barcode"
      placeholder="Mã, tên hoặc quét barcode (F3)"
      text={text}
      onText={setText}
      items={hits}
      itemKey={(h) => h.variantId}
      disabled={(h) => !h.sellable}
      inputRef={inputRef}
      status={
        text.trim() === ""
          ? null
          : found.isError
            ? "Chưa tìm được sản phẩm. Thử lại sau ít giây."
            : found.isSuccess && term === text.trim()
              ? "Không thấy sản phẩm nào."
              : "Đang tìm…"
      }
      render={(h) => {
        const n = availableOf(h);
        return (
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="min-w-0 wrap-anywhere">
              <b className="font-medium">{h.sku}</b> · {[h.productName, optionText(h)].filter(Boolean).join(" · ")}
            </span>
            {!h.sellable ? (
              <span className="text-xs text-destructive">ngừng bán</span>
            ) : n !== null && n <= 0 ? (
              <span className="text-xs text-destructive">hết hàng</span>
            ) : (
              <span className="text-xs text-muted-foreground tabular-nums">
                {n === null ? formatMoney(h.price) : `${formatMoney(h.price)} · có thể bán ${formatCount(n)}`}
              </span>
            )}
          </span>
        );
      }}
      onPick={(h) => {
        if (!h.sellable) return;
        onPick(h, availableOf(h));
        setText("");
      }}
    />
  );
}

export interface ProductsBlockProps {
  lines: LineDraft[];
  qtys: (number | null)[];
  discounts: (number | null)[];
  /** Thành tiền từng dòng (pricing.ts); undefined khi chưa tính được. */
  lineTotals: readonly LineTotals[] | undefined;
  itemCount: number;
  /** Dòng máy chủ báo không đủ hàng (out_of_stock) và câu báo. */
  errVariant: string | null;
  errText: string;
  onAdd: (h: VariantSearchHit, available: number | null) => void;
  onLine: (i: number, patch: Partial<LineDraft>) => void;
  onRemove: (i: number) => void;
  onNumberKey: (e: KeyboardEvent<HTMLInputElement>) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  canReadStock: boolean;
}

export function ProductsBlock(p: ProductsBlockProps) {
  const stockText = (l: LineDraft): ReactNode => {
    if (l.variantId === p.errVariant) return <span className="text-xs text-destructive">{p.errText}</span>;
    if (l.available === null) return null;
    return (
      <span className={l.available <= 2 ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
        Có thể bán: {formatCount(l.available)}
      </span>
    );
  };
  const qtyBox = (l: LineDraft, i: number, className: string) => {
    const q = p.qtys[i] ?? null;
    return (
      <div className={className}>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={`Bớt 1 ${l.sku}`}
          disabled={q === null || q <= 1}
          onClick={() => {
            p.onLine(i, { qty: String((q ?? 2) - 1) });
          }}
        >
          <Minus />
        </Button>
        <Input
          aria-label={`Số lượng ${l.sku}`}
          inputMode="numeric"
          autoComplete="off"
          className="h-8 w-16 text-right tabular-nums"
          aria-invalid={q === null}
          value={l.qty}
          onChange={(e) => {
            p.onLine(i, { qty: e.target.value });
          }}
          onKeyDown={p.onNumberKey}
        />
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={`Thêm 1 ${l.sku}`}
          disabled={q === null || q >= MAX_QTY}
          onClick={() => {
            p.onLine(i, { qty: String((q ?? 0) + 1) });
          }}
        >
          <Plus />
        </Button>
      </div>
    );
  };
  const discountBox = (l: LineDraft, i: number) => (
    <Input
      aria-label={`Giảm dòng ${l.sku} (đồng)`}
      inputMode="numeric"
      autoComplete="off"
      placeholder="Giảm dòng 0"
      className="h-8 text-right tabular-nums"
      aria-invalid={p.discounts[i] === null}
      value={l.discount}
      onChange={(e) => {
        p.onLine(i, { discount: e.target.value });
      }}
      onKeyDown={p.onNumberKey}
    />
  );
  const removeBtn = (l: LineDraft, i: number) => (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Bỏ dòng ${l.sku}`}
      onClick={() => {
        p.onRemove(i);
      }}
    >
      <Trash2 />
    </Button>
  );
  const total = (i: number) => {
    const lt = p.lineTotals?.[i];
    return lt === undefined ? <span>—</span> : <Money value={lt.base} className="font-medium" />;
  };
  const head = (l: LineDraft) => (
    <div className="flex min-w-0 flex-col gap-0.5">
      <Clamp text={l.name} />
      <span className="flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
        {/* cut: mã dài không dấu cách cắt "…" trong ô của nó, không lấn sang nút −/+ (do-vo 50519556627). */}
        <Code cut className="max-w-full">
          {l.sku}
        </Code>
        {l.option !== "" && <span className="min-w-0 wrap-anywhere">· {l.option}</span>}
      </span>
      {stockText(l)}
    </div>
  );

  return (
    <Section
      title="Sản phẩm"
      aside={
        <span className="text-sm text-muted-foreground tabular-nums">
          {p.lines.length === 0 ? "0 dòng" : `${formatCount(p.lines.length)} dòng · ${formatCount(p.itemCount)} món`}
        </span>
      }
    >
      {/* Bảng hay thẻ theo bề ngang của khối, không theo màn: ở 1280 cột danh sách và khối Tổng chiếm chỗ, bảng (4 cột
          số cố định ~464px) bóp tên sản phẩm còn vài px (do-vo 50520459978). Bảng từ 768px (@3xl). */}
      <div className="@container flex min-w-0 flex-col gap-3">
        <VariantSearch onPick={p.onAdd} inputRef={p.inputRef} canReadStock={p.canReadStock} />
        {p.lines.length === 0 ? (
          <EmptyBlock title="Chưa có sản phẩm" text="Gõ mã hoặc tên ở ô trên, hoặc quét barcode để thêm dòng." />
        ) : (
          <>
            <div className="hidden @3xl:block">
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Sản phẩm</TableHead>
                    <TableHead className="w-36 text-right">Số lượng</TableHead>
                    <TableHead className="w-32 text-right">Giảm dòng</TableHead>
                    <TableHead className="w-36 text-right">Thành tiền</TableHead>
                    <TableHead className="w-10">
                      <span className="sr-only">Bỏ dòng</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {p.lines.map((l, i) => (
                    <TableRow
                      key={l.variantId}
                      className={l.variantId === p.errVariant ? "bg-destructive/5 align-top" : "align-top"}
                    >
                      <TableCell className="whitespace-normal">{head(l)}</TableCell>
                      <TableCell>{qtyBox(l, i, "flex items-center justify-end gap-1")}</TableCell>
                      <TableCell>{discountBox(l, i)}</TableCell>
                      <TableCell className="pt-2.5 text-right">
                        <div className="flex flex-col items-end gap-0.5">
                          {total(i)}
                          <span className="text-xs text-muted-foreground">
                            Đơn giá <Money value={l.unitPrice} />
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>{removeBtn(l, i)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <ul className="flex flex-col divide-y @3xl:hidden">
              {p.lines.map((l, i) => (
                <li
                  key={l.variantId}
                  className={
                    l.variantId === p.errVariant
                      ? "flex min-w-0 gap-2 bg-destructive/5 py-3"
                      : "flex min-w-0 gap-2 py-3"
                  }
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    {head(l)}
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {qtyBox(l, i, "flex items-center gap-1")}
                      <span className="text-xs text-muted-foreground">
                        × <Money value={l.unitPrice} />
                      </span>
                    </div>
                    <div className="w-40">{discountBox(l, i)}</div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Thành tiền</span>
                      {total(i)}
                    </div>
                  </div>
                  {removeBtn(l, i)}
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="text-xs text-muted-foreground">
          Đơn giá lấy giá bán hiện hành, không sửa tay; muốn bớt thì giảm dòng. "Có thể bán" của kho mặc định, đỏ khi
          còn 1–2.
        </p>
      </div>
    </Section>
  );
}
