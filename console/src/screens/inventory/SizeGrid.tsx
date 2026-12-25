// Lưới màu × size của một mẫu: gõ số lượng một lượt. Mở ra điền sẵn số đang có trên phiếu.
import { LayoutGrid } from "lucide-react";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Popup, PopupBody, PopupFooter, formatCount } from "../../shared/khung";
import type { ProductRowApi } from "../../shared/productRows";
import { costText } from "./docProducts";
import { formatUnits, type EditLine } from "./documentRules";

export function SizeGrid({
  product,
  lines,
  showStock,
  sellable,
  anyStatus = false,
  onTyping,
  onClose,
  onDone,
}: {
  product: ProductRowApi;
  lines: readonly EditLine[];
  /** Đã chọn kho: số tồn trên sản phẩm là của kho đó. */
  showStock: boolean;
  /** Phiếu xuất: hiện số có thể bán thay số tồn. */
  sellable: boolean;
  /** Kiểm kho đếm cả màu, size Ngừng bán. */
  anyStatus?: boolean;
  /** Đang gõ dở trong lưới: rời màn thì phải hỏi. */
  onTyping: () => void;
  onClose: () => void;
  onDone: (entries: EditLine[]) => void;
}) {
  const [qty, setQty] = useState<Readonly<Record<string, string>>>(() =>
    Object.fromEntries(lines.map((l) => [l.variantId, l.qty])),
  );
  const colors = [...new Set(product.variants.map((v) => v.color))];
  const sizes = [...new Set(product.variants.map((v) => v.size))];
  const done = () => {
    onDone(
      product.variants
        .filter((v) => anyStatus || v.status !== "discontinued")
        .map((v) => ({ variantId: v.id, qty: qty[v.id] ?? "", cost: costText(v) })),
    );
  };
  return (
    <Popup
      icon={LayoutGrid}
      size="lg"
      title={product.name}
      text={`${product.code} · gõ số lượng từng màu, size`}
      onClose={onClose}
    >
      <PopupBody>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 bg-background">Màu</TableHead>
              {sizes.map((s) => (
                <TableHead key={s} className="min-w-16 text-center">
                  {s === "" ? "SL" : s}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {colors.map((color) => (
              <TableRow key={color}>
                <TableHead className="sticky left-0 max-w-32 bg-background pr-2 text-left align-top font-medium">
                  <span className="line-clamp-2 pt-2">{color === "" ? product.code : color}</span>
                </TableHead>
                {sizes.map((size) => {
                  const v = product.variants.find((x) => x.color === color && x.size === size);
                  if (v === undefined) return <TableCell key={size} />;
                  const off = !anyStatus && v.status === "discontinued";
                  return (
                    <TableCell key={size} className="px-1 align-top">
                      <Input
                        aria-label={[color, size].filter((x) => x !== "").join(" ")}
                        inputMode="numeric"
                        placeholder="0"
                        className="h-9 min-w-16 text-center tabular-nums max-md:h-11"
                        disabled={off}
                        value={qty[v.id] ?? ""}
                        onChange={(e) => {
                          const next = e.target.value.replace(/\D/gu, "");
                          onTyping();
                          setQty((q) => ({ ...q, [v.id]: next }));
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") done();
                        }}
                      />
                      <div className="pt-0.5 text-center text-xs text-foreground-mid tabular-nums">
                        {off
                          ? "Ngừng bán"
                          : !showStock || v.stock === undefined
                            ? ""
                            : sellable
                              ? `Bán được ${formatUnits(v.stock.available)}`
                              : `Tồn ${formatCount(v.stock.onHand)}`}
                      </div>
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </PopupBody>
      <PopupFooter confirm="Xong" onCancel={onClose} onConfirm={done} />
    </Popup>
  );
}
