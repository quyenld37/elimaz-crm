// Phần đếm Tốt / Hỏng / Thiếu khi nhận hàng trả (Task 722 hộp nhận ở chi tiết đơn; Task 729 dùng lại ở màn Nhận hàng hoàn
// của kho): nút "Tất cả tốt", mỗi dòng ba ô có − / +, câu "Nhận xong" kể việc sẽ xảy ra. Luật kiểm ở receiveRules.
import { Minus, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { OrderItem, ReceiveReturnRequest, Return } from "../../api";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { cn } from "cn";
import { Code, OneLine } from "../../shared/khung";
import {
  EMPTY_SPLIT,
  QTY_KEYS,
  QTY_TEXT,
  checkReceive,
  fromCarrier,
  parseQty,
  receiveEffects,
  receiveLines,
  type QtyKey,
  type Split,
} from "./receiveRules";

export interface ReceiveSplit {
  /** Nút Tất cả tốt, các dòng, câu Nhận xong. */
  body: ReactNode;
  /** Câu lỗi sau khi người dùng đã nhập (null khi chưa nhập hoặc hợp lệ). */
  problem: string | null;
  /** Đủ và đúng: bấm nhận được. */
  ok: boolean;
  /** Bấm nhận: hợp lệ thì trả các dòng gửi máy chủ, không thì hiện lỗi và trả null. */
  submit: () => ReceiveReturnRequest["lines"] | null;
}

export function useReceiveSplit(ret: Return, items: readonly OrderItem[]): ReceiveSplit {
  const [splits, setSplits] = useState<ReadonlyMap<string, Split>>(new Map());
  const [touched, setTouched] = useState(false);
  const item = (id: string) => items.find((i) => i.id === id);
  // Dòng thiếu mã thì hiện tên; thiếu cả hai thì "Mã chưa có tên".
  const skuOf = (id: string) => {
    const it = item(id);
    const sku = it?.sku.trim() ?? "";
    return sku !== "" ? sku : (it?.name.trim() ?? "") !== "" ? (it?.name ?? "") : "Mã chưa có tên";
  };
  const check = checkReceive(ret, splits, skuOf);
  const set = (id: string, k: QtyKey, v: string) => {
    setTouched(true);
    setSplits((m) => new Map(m).set(id, { ...(m.get(id) ?? EMPTY_SPLIT), [k]: v }));
  };
  const step = (id: string, k: QtyKey, d: number) => {
    set(id, k, String(Math.max(0, (parseQty((splits.get(id) ?? EMPTY_SPLIT)[k]) ?? 0) + d)));
  };
  const sent = fromCarrier(ret) ? "Gửi đi" : "Khách trả";
  const body = (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="self-start"
        onClick={() => {
          setTouched(true);
          setSplits(
            new Map(ret.items.map((it) => [it.orderItemId, { sellable: String(it.qty), damaged: "0", missing: "0" }])),
          );
        }}
      >
        Tất cả tốt
      </Button>
      <ul className="flex flex-col divide-y">
        {ret.items.map((it) => {
          const sp = splits.get(it.orderItemId) ?? EMPTY_SPLIT;
          const sku = skuOf(it.orderItemId);
          const name = item(it.orderItemId)?.name ?? "";
          return (
            <li
              key={it.id}
              className={cn(
                "flex min-w-0 flex-col gap-2 py-2.5",
                touched && check.badLines.has(it.orderItemId) && "text-destructive",
              )}
            >
              <div className="flex min-w-0 items-baseline gap-2">
                <Code cut className="font-medium">
                  {sku}
                </Code>
                {sku !== name && <OneLine text={name} className="text-sm text-muted-foreground" />}
                <span className="ml-auto shrink-0 text-xs">
                  {sent} {it.qty}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {QTY_KEYS.map((k) => (
                  <Field key={k} className="gap-1">
                    <FieldLabel className="text-xs">{QTY_TEXT[k]}</FieldLabel>
                    <InputGroup>
                      <InputGroupAddon>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Giảm ${QTY_TEXT[k]} ${sku}`}
                          onClick={() => {
                            step(it.orderItemId, k, -1);
                          }}
                        >
                          <Minus />
                        </Button>
                      </InputGroupAddon>
                      <InputGroupInput
                        inputMode="numeric"
                        className="text-center"
                        aria-label={`${QTY_TEXT[k]} ${sku}`}
                        placeholder="0"
                        value={sp[k]}
                        onChange={(e) => {
                          set(it.orderItemId, k, e.target.value);
                        }}
                      />
                      <InputGroupAddon align="inline-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Tăng ${QTY_TEXT[k]} ${sku}`}
                          onClick={() => {
                            step(it.orderItemId, k, 1);
                          }}
                        >
                          <Plus />
                        </Button>
                      </InputGroupAddon>
                    </InputGroup>
                  </Field>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {!(touched && check.message !== null) && (
        <ul aria-label="Nhận xong" className="list-disc pl-5 text-xs text-muted-foreground">
          {receiveEffects(ret, check.totals).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
    </>
  );
  return {
    body,
    problem: touched ? check.message : null,
    ok: check.ok,
    submit: () => {
      setTouched(true);
      return check.ok ? receiveLines(ret, splits) : null;
    },
  };
}
