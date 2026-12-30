// Màn Bán lẻ: ô tìm sản phẩm (gõ tên, mã, hoặc máy quét gõ mã rồi Enter) và bảng món của hóa đơn.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Lock, Minus, Plus, ScanBarcode, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { cn } from "cn";
import { searchVariants, type VariantSearchHit } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import {
  EmptyBlock,
  Money,
  MoneyInput,
  Suggest,
  Thumb,
  failToast,
  formatCount,
  useDebounced,
} from "../../shared/khung";
import type { BillLine } from "./bills";
import { lineErrorText, type DiscountKind, type LineMoney } from "./posMoney";

/** Id của các ô có phím tắt (F3, F4, F6, F8). */
export const FOCUS = { search: "quay-tim", phone: "quay-sdt", discount: "quay-chiet-khau", cash: "quay-tien-mat" };

const fold = (s: string) => s.trim().toLowerCase();
/** Món khớp đúng mã SKU hoặc mã vạch (máy quét). */
const exact = (hits: readonly VariantSearchHit[], code: string) =>
  hits.find((h) => fold(h.sku) === fold(code) || (h.barcode !== "" && fold(h.barcode) === fold(code)));

const searchKey = (q: string, warehouse: string | undefined) =>
  queryKey("catalog.changed", "variant-search", q, 20, warehouse ?? "");
const searchFn = (q: string, warehouse: string | undefined) => () =>
  unwrap(searchVariants({ query: { q, limit: 20, ...(warehouse === undefined ? {} : { warehouseId: warehouse }) } }));

export function ProductSearch({
  warehouse,
  disabled,
  onPick,
}: {
  warehouse: string | undefined;
  disabled: boolean;
  onPick: (v: VariantSearchHit) => void;
}) {
  const [text, setText] = useState("");
  const typed = text.trim();
  const q = useDebounced(typed);
  const current = typed !== "" && q === typed;
  const hits = useQuery({ queryKey: searchKey(q, warehouse), enabled: q !== "", queryFn: searchFn(q, warehouse) });
  const pick = (v: VariantSearchHit) => {
    setText("");
    if (!v.sellable) {
      failToast("Chưa thêm được món", `${v.sku} đang không bán.`);
      return;
    }
    onPick(v);
  };
  // Máy quét gõ xong mã là bấm Enter ngay, trước khi danh sách gợi ý kịp về: tự tìm đúng mã đó.
  const scan = async (code: string) => {
    try {
      const found = await searchFn(code, warehouse)();
      const hit = exact(found, code) ?? (found.length === 1 ? found[0] : undefined);
      if (hit !== undefined) pick(hit);
      else if (found.length === 0) toast.warning(`Không có sản phẩm nào khớp "${code}".`);
    } catch (e) {
      failToast("Chưa tìm được sản phẩm", e);
    }
  };
  return (
    <div
      className="min-w-0"
      onKeyDownCapture={(e) => {
        if (e.key !== "Enter" || typed === "") return;
        const hit = current && hits.data !== undefined ? exact(hits.data, typed) : undefined;
        if (hit !== undefined) {
          e.preventDefault();
          e.stopPropagation();
          pick(hit);
        } else if (!current || hits.isFetching) {
          e.preventDefault();
          e.stopPropagation();
          void scan(typed);
        }
      }}
    >
      <Suggest
        id={FOCUS.search}
        aria-label="Tìm sản phẩm (F3)"
        placeholder="(F3) Tìm sản phẩm: tên, mã, hoặc quét mã vạch"
        look="search"
        disabled={disabled}
        value={text}
        onValue={setText}
        items={!current || hits.isError ? undefined : hits.data}
        loading={typed !== "" && (!current || hits.isFetching)}
        empty={hits.isError ? "Chưa tìm được sản phẩm. Thử lại sau." : `Không có sản phẩm nào khớp "${q}".`}
        itemKey={(v) => v.variantId}
        disabledItem={(v) => !v.sellable}
        render={(v) => (
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2">
                {[v.productName, v.color, v.size].filter((x) => x !== "").join(" - ")}
              </span>
              <span className="block text-xs text-muted-foreground tabular-nums">
                {v.sku}
                {!v.sellable && " · đang không bán"}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <Money value={v.price} className="text-sm font-semibold" />
              {v.available !== undefined && (
                <span
                  className={cn(
                    "block text-xs tabular-nums",
                    v.available > 0 ? "text-muted-foreground" : "text-destructive",
                  )}
                >
                  {v.available > 0 ? `Tồn ${formatCount(v.available)}` : "Hết hàng"}
                </span>
              )}
            </span>
          </span>
        )}
        onPick={pick}
      />
    </div>
  );
}

/** Ô chiết khấu: gõ số, nút bên phải đổi giữa tiền (đ) và phần trăm (%). */
export function DiscountInput({
  id,
  label,
  value,
  kind,
  disabled,
  invalid,
  onChange,
}: {
  id?: string;
  label: string;
  value: string;
  kind: DiscountKind;
  disabled: boolean;
  invalid: boolean;
  onChange: (value: string, kind: DiscountKind) => void;
}) {
  return (
    <InputGroup className="h-9 max-md:h-11">
      <InputGroupInput
        id={id}
        aria-label={label}
        inputMode={kind === "money" ? "numeric" : "decimal"}
        placeholder={kind === "money" ? "VD: 20.000" : "VD: 10"}
        className="text-right tabular-nums"
        disabled={disabled}
        aria-invalid={invalid}
        value={value}
        onChange={(e) => {
          onChange(e.target.value, kind);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="xs"
          variant="outline"
          className="min-w-7 tabular-nums"
          disabled={disabled}
          aria-label={`${label}: đang tính theo ${kind === "money" ? "tiền" : "phần trăm"}, bấm để đổi`}
          onClick={() => {
            onChange("", kind === "money" ? "percent" : "money");
          }}
        >
          {kind === "money" ? "đ" : "%"}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  );
}

export interface LineView {
  line: BillLine;
  money: LineMoney;
  /** Đơn giá đang chạy (đã trừ chiến dịch). */
  running: number;
  /** Tên chiến dịch đang giảm giá món này. */
  campaign?: string | undefined;
  /** Dòng đang bán đúng giá chiến dịch: không giảm tay thêm được. */
  promo: boolean;
  available: number | undefined;
}

const COLS =
  "@[54rem]:grid-cols-[2.5rem_minmax(0,1fr)_8.5rem_7.5rem_3.5rem_9.5rem_7rem_2.25rem] grid-cols-[2.5rem_minmax(0,1fr)_2.25rem]";
const HEAD = "text-small font-semibold text-foreground-mid";
/** Nhãn của ô khi bảng thu thành thẻ (màn hẹp). */
const Tag = ({ children }: { children: string }) => (
  <span className="text-xs text-foreground-mid @[54rem]:hidden">{children}</span>
);

export function LinesTable({
  rows,
  canPrice,
  canDiscount,
  disabled,
  onChange,
  onRemove,
}: {
  rows: readonly LineView[];
  /** Được sửa tay giá bán (quyền như form đơn). */
  canPrice: boolean;
  canDiscount: boolean;
  disabled: boolean;
  onChange: (variantId: string, patch: Partial<BillLine>) => void;
  onRemove: (variantId: string) => void;
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-xl border bg-card">
        <EmptyBlock
          icon={ScanBarcode}
          title="Chưa có món nào"
          text="Quét mã vạch, hoặc bấm F3 rồi gõ tên, mã sản phẩm."
        />
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className={cn("hidden items-center gap-x-3 border-b bg-muted px-3 py-2 @[54rem]:grid", COLS)}>
        <span className={HEAD}>Ảnh</span>
        <span className={HEAD}>Sản phẩm</span>
        <span className={cn(HEAD, "flex items-center justify-end gap-1.5")}>
          Giá bán
          <span className="flex items-center gap-0.5 text-xs font-normal text-muted-foreground" aria-disabled="true">
            VAT <Lock aria-label="Đang khóa" className="size-3" />
          </span>
        </span>
        <span className={cn(HEAD, "text-center")}>Số lượng</span>
        <span className={cn(HEAD, "text-right")}>Số tồn</span>
        <span className={cn(HEAD, "text-right")}>Chiết khấu</span>
        <span className={cn(HEAD, "text-right")}>Thành tiền</span>
        <span className="sr-only">Xóa dòng</span>
      </div>
      <ul>
        {rows.map(({ line: l, money, running, campaign, promo, available }) => {
          const err = money.error;
          const stockBad = err === "out_of_stock" || err === "short_stock";
          const qty = /^\d+$/u.test(l.qty.trim()) ? Number(l.qty) : 0;
          const name = `${l.name} ${l.color} ${l.size}`.trim();
          return (
            <li
              key={l.variantId}
              className={cn(
                "grid items-center gap-x-3 gap-y-2 border-b px-3 py-2 last:border-b-0",
                COLS,
                err !== undefined && "bg-st-red-bg/40",
              )}
            >
              <Thumb src={l.thumb} />
              <div className="min-w-0">
                <div className="line-clamp-2 text-sm font-semibold">{l.name}</div>
                <div className="text-xs text-foreground-mid tabular-nums">
                  {[l.color, l.size, l.sku].filter((x) => x !== "").join(" · ")}
                </div>
              </div>
              <div className="@max-[54rem]:col-span-3 @max-[54rem]:row-start-2 @max-[54rem]:grid @max-[54rem]:grid-cols-2 @max-[54rem]:gap-2 @[54rem]:contents">
                <div className="flex flex-col gap-1">
                  <Tag>Giá bán</Tag>
                  {canPrice ? (
                    <MoneyInput
                      label={`Giá bán của ${name}`}
                      placeholder={formatCount(running)}
                      value={l.price}
                      disabled={disabled}
                      invalid={err === "price"}
                      onChange={(price) => {
                        onChange(l.variantId, { price });
                      }}
                    />
                  ) : (
                    <Money value={running} className="text-sm font-semibold @[54rem]:text-right" />
                  )}
                  {campaign !== undefined && l.price.trim() === "" && (
                    <span className="line-clamp-1 text-xs text-st-orange-fg @[54rem]:text-right">
                      {campaign === "" ? "Đang giảm giá" : campaign}, giá gốc {formatCount(l.listPrice)}
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <Tag>Số lượng</Tag>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className="max-md:size-11"
                      aria-label={`Giảm số lượng ${name}`}
                      disabled={disabled || qty <= 1}
                      onClick={() => {
                        onChange(l.variantId, { qty: String(qty - 1) });
                      }}
                    >
                      <Minus />
                    </Button>
                    <Input
                      aria-label={`Số lượng ${name}`}
                      inputMode="numeric"
                      placeholder="1"
                      autoComplete="off"
                      className="h-9 min-w-0 px-1 text-center tabular-nums max-md:h-11"
                      disabled={disabled}
                      aria-invalid={err === "qty" || stockBad}
                      value={l.qty}
                      onChange={(e) => {
                        onChange(l.variantId, { qty: e.target.value });
                      }}
                    />
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className="max-md:size-11"
                      aria-label={`Tăng số lượng ${name}`}
                      disabled={disabled}
                      onClick={() => {
                        onChange(l.variantId, { qty: String(qty + 1) });
                      }}
                    >
                      <Plus />
                    </Button>
                  </div>
                </div>
                <div className="flex flex-col gap-1 @[54rem]:text-right">
                  <Tag>Số tồn</Tag>
                  <span className={cn("text-sm tabular-nums", stockBad && "font-semibold text-destructive")}>
                    {available === undefined ? "Chưa rõ" : formatCount(available)}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <Tag>Chiết khấu</Tag>
                  <DiscountInput
                    label={`Chiết khấu của ${name}`}
                    value={canDiscount && !promo ? l.discount : ""}
                    kind={l.discountKind}
                    disabled={disabled || !canDiscount || promo}
                    invalid={err === "discount" || err === "discount_exceeds"}
                    onChange={(discount, discountKind) => {
                      onChange(l.variantId, { discount, discountKind });
                    }}
                  />
                  {canDiscount && promo && (
                    <span className="text-xs text-foreground-mid @[54rem]:text-right">Đã có giá giảm</span>
                  )}
                </div>
                <div className="flex flex-col gap-1 @max-[54rem]:col-span-2 @max-[54rem]:flex-row @max-[54rem]:items-center @max-[54rem]:justify-between @[54rem]:text-right">
                  <Tag>Thành tiền</Tag>
                  <span>
                    <Money value={money.total} className="text-sm font-semibold" />
                    {money.discount > 0 && (
                      <span className="block text-xs text-st-orange-fg tabular-nums">
                        −{formatCount(money.discount)}
                      </span>
                    )}
                  </span>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground max-md:size-11 @max-[54rem]:col-start-3 @max-[54rem]:row-start-1"
                aria-label={`Xóa dòng ${name}`}
                disabled={disabled}
                onClick={() => {
                  onRemove(l.variantId);
                }}
              >
                <Trash2 />
              </Button>
              {err !== undefined && (
                <p role="alert" className="col-span-full text-sm font-medium text-destructive">
                  {lineErrorText(err, available)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
