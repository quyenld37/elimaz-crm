// Khối Phiếu trả của khung chi tiết đơn và hộp Tạo phiếu trả/đổi (Task 719 phần 2; logic chuyển từ ReturnsCard,
// ReceiveReturnDialog, ReturnDialog cũ; HV19, HV26–HV28). Mẫu đã chốt không vẽ khối này: theo kiểu Section của mẫu.
// - Nút theo trạng thái phiếu và quyền: Chờ nhận hàng → "Nhận hàng trả" (order.return.receive), "Hủy phiếu"
//   (order.return; không có với phiếu hãng hoàn, giao một phần); Đã nhập kho → "Đóng phiếu" (order.return). Mọi thao
//   tác gửi version của phiếu qua useWriteAction.
// - Nhận hàng theo món: ba ô Tốt / Hỏng / Thiếu mỗi dòng; "Nhận vào kho" khóa tới khi tổng mỗi dòng bằng số trên phiếu.
// - Tạo phiếu (đơn Thành công): không chọn quá số còn trả được (trừ cả phiếu đang mở); tiền hoàn dự kiến như máy chủ;
//   quá số ngày đổi trả chỉ cảnh báo. Đổi hàng tạo đơn thay thế nên cần order.create (máy chủ kiểm theo kho).
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import {
  cancelReturn,
  closeReturn,
  createReturn,
  getReturn,
  receiveReturn,
  searchVariants,
  type CreateReturnRequest,
  type Order,
  type ReceiveReturnRequest,
  type Return,
  type ReturnStatus,
  type VariantSearchHit,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "cn";
import {
  Code,
  ConfirmDialog,
  FormDialog,
  LoadingLines,
  Money,
  OneLine,
  Section,
  StatusBadge,
  formatMoney,
  type Hue,
} from "../../shared/khung";
import { exchangeMoney } from "../payments/paymentRules";
import { RETURN_KIND_TEXT, RETURN_STATUS_TEXT } from "./labels";
import { ORDER_TOPIC, entityMeta, orderKey, timelineKey, useOrderSettings, useTimeline } from "./orderData";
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
import { daysSince, deliveredAt, returnCancellable, returnableLines } from "./returnRules";

const MAX_QTY = 10000;
const STATUS_HUE: Readonly<Record<ReturnStatus, Hue>> = {
  requested: "amber",
  received: "violet",
  restocked: "blue",
  closed: "green",
  cancelled: "gray",
};

/** Mọi phiếu trả của đơn; items null khi còn phiếu chưa đọc xong; error là lỗi đọc đầu tiên (nếu có). */
export function useReturns(o: Order): { items: readonly Return[] | null; error: unknown } {
  return useQueries({
    queries: (o.returns ?? []).map((r) => ({
      queryKey: queryKey(ORDER_TOPIC, "return", r.id),
      meta: entityMeta(o.id),
      queryFn: () => unwrap(getReturn({ path: { returnId: r.id } })),
    })),
    combine: (rs) => {
      const error = rs.find((r) => r.isError)?.error ?? null;
      const out: Return[] = [];
      for (const r of rs) {
        if (r.data === undefined) return { items: null, error };
        out.push(r.data);
      }
      return { items: out, error };
    },
  });
}

type ReturnAct =
  | { kind: "receive"; returnId: string; req: ReceiveReturnRequest }
  | { kind: "close" | "cancel"; returnId: string; version: number };

function sendReturnAct(key: string, a: ReturnAct): Promise<Return> {
  const headers = { "Idempotency-Key": key };
  const path = { returnId: a.returnId };
  switch (a.kind) {
    case "receive":
      return unwrap(receiveReturn({ path, body: a.req, headers }));
    case "close":
      return unwrap(closeReturn({ path, body: { version: a.version }, headers }));
    case "cancel":
      return unwrap(cancelReturn({ path, body: { version: a.version }, headers }));
  }
}

export function ReturnsBlock({
  o,
  returns,
  error,
  can,
}: {
  o: Order;
  returns: readonly Return[] | null;
  error: unknown;
  can: (p: string) => boolean;
}) {
  const qc = useQueryClient();
  const [receiving, setReceiving] = useState<Return | null>(null);
  const [cancelling, setCancelling] = useState<Return | null>(null);
  const write = useWriteAction(sendReturnAct);
  const run = async (a: ReturnAct) => {
    const r = await write.run(a);
    if (!r.ok) return;
    qc.setQueryData(queryKey(ORDER_TOPIC, "return", r.data.id), r.data);
    void qc.invalidateQueries({ queryKey: orderKey(o.id) });
    void qc.invalidateQueries({ queryKey: timelineKey(o.id) });
    setReceiving(null);
    setCancelling(null);
  };
  if ((o.returns ?? []).length === 0) return null;
  const qty = (r: Return) => r.items.reduce((s, i) => s + i.qty, 0);
  return (
    <Section title="Phiếu trả">
      <div className="flex min-w-0 flex-col gap-3 text-sm">
        {returns === null && error !== null ? (
          <p className="text-destructive">{errorMessage(error)}</p>
        ) : returns === null ? (
          <LoadingLines />
        ) : (
          <ul aria-label="Phiếu trả" className="flex flex-col divide-y">
            {returns.map((r) => (
              <li key={r.id} className="flex min-w-0 flex-col gap-2 py-2.5 first:pt-0 last:pb-0">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Code cut className="font-medium">
                    {r.code}
                  </Code>
                  <span className="text-muted-foreground">
                    {RETURN_KIND_TEXT[r.kind]} · {qty(r)} món
                  </span>
                  {r.replacementOrderId !== undefined && (
                    <a className="text-primary underline" href={`/don?mo=${r.replacementOrderId}&nhom=all`}>
                      đơn đổi
                    </a>
                  )}
                  <span className="ml-auto">
                    <StatusBadge hue={STATUS_HUE[r.status]}>{RETURN_STATUS_TEXT[r.status]}</StatusBadge>
                  </span>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">
                    Hoàn dự kiến <Money value={r.refundAmount} className="text-foreground" />
                  </span>
                  <span className="ml-auto flex flex-wrap gap-2">
                    {r.status === "requested" && returnCancellable(r) && can("order.return") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={write.pending}
                        onClick={() => {
                          write.reset();
                          setCancelling(r);
                        }}
                      >
                        Hủy phiếu
                      </Button>
                    )}
                    {r.status === "requested" && can("order.return.receive") && (
                      <Button
                        size="sm"
                        onClick={() => {
                          write.reset();
                          setReceiving(r);
                        }}
                      >
                        Nhận hàng trả
                      </Button>
                    )}
                    {r.status === "restocked" && can("order.return") && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={write.pending}
                        onClick={() => void run({ kind: "close", returnId: r.id, version: r.version })}
                      >
                        Đóng phiếu
                      </Button>
                    )}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {receiving === null && cancelling === null && write.message !== null && (
          <p className="text-destructive">{write.message}</p>
        )}
        <p className="text-xs text-muted-foreground">Tạo phiếu không đổi tồn; tồn chỉ tăng khi kho bấm nhận.</p>
      </div>
      {receiving !== null && (
        <ReceiveDialog
          ret={receiving}
          o={o}
          pending={write.pending}
          error={write.message}
          onClose={() => {
            setReceiving(null);
          }}
          onReceive={(lines) =>
            void run({ kind: "receive", returnId: receiving.id, req: { version: receiving.version, lines } })
          }
        />
      )}
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(x) => {
          if (!x) setCancelling(null);
        }}
        title={`Hủy phiếu ${cancelling?.code ?? ""}?`}
        text="Phiếu chưa nhận hàng nên tồn và tiền không đổi. Muốn trả lại thì tạo phiếu mới."
        confirmLabel="Hủy phiếu"
        cancelLabel="Không hủy"
        danger
        busy={write.pending}
        error={write.message ?? undefined}
        onConfirm={() => {
          if (cancelling !== null) void run({ kind: "cancel", returnId: cancelling.id, version: cancelling.version });
        }}
      />
    </Section>
  );
}

function ReceiveDialog({
  ret,
  o,
  pending,
  error,
  onClose,
  onReceive,
}: {
  ret: Return;
  o: Order;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onReceive: (lines: ReceiveReturnRequest["lines"]) => void;
}) {
  const [splits, setSplits] = useState<ReadonlyMap<string, Split>>(new Map());
  const [touched, setTouched] = useState(false);
  const item = (id: string) => o.items.find((i) => i.id === id);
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
  return (
    <FormDialog
      open
      onOpenChange={(x) => {
        if (!x) onClose();
      }}
      title={`Nhận hàng trả · ${ret.code}`}
      description={
        fromCarrier(ret)
          ? undefined
          : `Khách trả · hoàn dự kiến ${formatMoney(ret.refundAmount)}. Nhận xong thì tồn tăng và mở nghĩa vụ hoàn cho kế toán chi (món thiếu không hoàn).`
      }
      submitLabel="Nhận vào kho"
      busy={pending}
      error={(touched ? check.message : null) ?? error ?? undefined}
      onSubmit={() => {
        setTouched(true);
        if (check.ok) onReceive(receiveLines(ret, splits));
      }}
    >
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
    </FormDialog>
  );
}

interface Swap {
  variantId: string;
  sku: string;
  name: string;
  price: number;
  qty: number;
}

const qtyOf = (s: string): number | null => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : null);
const optionText = (h: VariantSearchHit) => [h.color, h.size].filter((x) => x !== "").join(" / ");

/** Ô tìm hàng đổi: gõ từ 2 ký tự thì tìm biến thể, bấm một dòng để thêm. */
function SwapSearch({ onPick }: { onPick: (h: VariantSearchHit) => void }) {
  const [q, setQ] = useState("");
  const term = q.trim();
  const hits = useQuery({
    queryKey: queryKey("catalog.variants", "search", term),
    enabled: term.length >= 2,
    queryFn: () => unwrap(searchVariants({ query: { q: term, limit: 8 } })),
  });
  return (
    <div className="flex flex-col gap-1">
      <Input
        aria-label="Tìm hàng đổi"
        placeholder="Mã, tên sản phẩm, mã vạch"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
        }}
      />
      {term.length >= 2 && (
        <ul aria-label="Kết quả tìm hàng đổi" className="flex max-h-48 flex-col overflow-y-auto rounded-md border">
          {hits.isPending ? (
            <li className="p-2 text-xs text-muted-foreground">Đang tìm…</li>
          ) : hits.isError ? (
            <li className="p-2 text-xs text-destructive">{errorMessage(hits.error)}</li>
          ) : hits.data.length === 0 ? (
            <li className="p-2 text-xs text-muted-foreground">Không có sản phẩm khớp.</li>
          ) : (
            hits.data.map((h) => (
              <li key={h.variantId}>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto w-full justify-start gap-2 rounded-none px-2 py-1.5 text-left font-normal"
                  disabled={!h.sellable}
                  onClick={() => {
                    onPick(h);
                    setQ("");
                  }}
                >
                  <Code cut className="max-w-32">
                    {h.sku}
                  </Code>
                  <OneLine text={`${h.productName} ${optionText(h)}`.trim()} className="flex-1" />
                  {h.sellable ? <Money value={h.price} /> : <span className="text-xs">Ngừng bán</span>}
                </Button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

export function CreateReturnDialog({
  o,
  returns,
  canExchange,
  onClose,
}: {
  o: Order;
  returns: readonly Return[];
  /** Nhân viên có order.create (đơn thay thế của phiếu đổi là một lần lên đơn; máy chủ kiểm theo kho). */
  canExchange: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const settings = useOrderSettings();
  const timeline = useTimeline(o.id);
  const [kind, setKind] = useState<"customer_return" | "exchange">("customer_return");
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(new Map());
  const [reason, setReason] = useState("");
  const [swaps, setSwaps] = useState<Swap[]>([]);
  const [tried, setTried] = useState(false);
  const write = useWriteAction((key, b: { orderId: string; req: CreateReturnRequest }) =>
    unwrap(createReturn({ path: { id: b.orderId }, body: b.req, headers: { "Idempotency-Key": key } })),
  );
  const lines = returnableLines(o.items, returns);
  const delivered = deliveredAt(timeline.data?.items ?? []);
  const days = delivered === null ? null : daysSince(delivered, new Date());
  const limit = settings.data?.returnWarningDays;
  const late = days !== null && limit !== undefined && days > limit;
  const chosen = lines.flatMap((l) => {
    const t = picked.get(l.item.id);
    return t === undefined ? [] : [{ l, n: qtyOf(t) }];
  });
  const okQty = (l: (typeof lines)[number], n: number | null): n is number => n !== null && n >= 1 && n <= l.remaining;
  const bad = chosen.find((c) => !okQty(c.l, c.n));
  const total = chosen.reduce((s, c) => s + (okQty(c.l, c.n) ? c.l.refund(c.n) : 0), 0);
  const newTotal = swaps.reduce((n, sw) => n + sw.price * sw.qty, 0);
  const block =
    bad !== undefined
      ? `Dòng ${bad.l.item.sku} chỉ còn trả được ${String(bad.l.remaining)}`
      : chosen.length === 0
        ? "Chọn ít nhất một dòng"
        : kind === "exchange" && swaps.length === 0
          ? "Chọn hàng đổi cho khách"
          : null;
  const setQty = (id: string, t: string) => {
    setPicked((m) => new Map(m).set(id, t));
  };
  const addSwap = (h: VariantSearchHit) => {
    setSwaps((ss) =>
      ss.some((s) => s.variantId === h.variantId)
        ? ss.map((s) => (s.variantId === h.variantId ? { ...s, qty: Math.min(MAX_QTY, s.qty + 1) } : s))
        : [
            ...ss,
            {
              variantId: h.variantId,
              sku: h.sku,
              name: `${h.productName} ${optionText(h)}`.trim(),
              price: h.price,
              qty: 1,
            },
          ],
    );
  };
  const submit = async () => {
    setTried(true);
    if (block !== null || write.pending) return;
    const r = reason.trim();
    const res = await write.run({
      orderId: o.id,
      req: {
        kind,
        lines: chosen.map((c) => ({ orderItemId: c.l.item.id, qty: c.n ?? 0 })),
        ...(r === "" ? {} : { reason: r }),
        ...(kind === "exchange"
          ? { replacement: { items: swaps.map((s) => ({ variantId: s.variantId, qty: s.qty })) } }
          : {}),
      },
    });
    if (!res.ok) return;
    void qc.invalidateQueries({ queryKey: orderKey(o.id) });
    void qc.invalidateQueries({ queryKey: timelineKey(o.id) });
    onClose();
  };
  const m = exchangeMoney(total, newTotal);
  return (
    <FormDialog
      open
      onOpenChange={(x) => {
        if (!x) onClose();
      }}
      title={`Trả/đổi hàng · ${o.code}`}
      submitLabel={kind === "exchange" ? "Tạo phiếu đổi" : "Tạo phiếu trả"}
      busy={write.pending}
      dirty={picked.size > 0 || reason !== "" || swaps.length > 0}
      error={(tried || bad !== undefined ? block : null) ?? write.message ?? undefined}
      className="sm:max-w-2xl"
      onSubmit={() => void submit()}
    >
      <Field>
        <FieldLabel>Loại phiếu</FieldLabel>
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Loại phiếu"
          value={kind}
          onValueChange={(v) => {
            if (v === "customer_return" || v === "exchange") setKind(v);
          }}
        >
          <ToggleGroupItem value="customer_return">Khách trả hàng</ToggleGroupItem>
          <ToggleGroupItem value="exchange" disabled={!canExchange}>
            Đổi hàng
          </ToggleGroupItem>
        </ToggleGroup>
        {!canExchange && <p className="text-xs text-muted-foreground">Đổi hàng cần quyền lên đơn ở kho của đơn này.</p>}
      </Field>
      {late && (
        <Alert className="border-st-amber-line bg-st-amber-bg text-st-amber-fg">
          <AlertDescription className="text-st-amber-fg">
            Đơn giao thành công {days} ngày trước, quá {limit} ngày đổi trả của shop. Vẫn tạo được phiếu.
          </AlertDescription>
        </Alert>
      )}
      <ul aria-label="Dòng trả" className="flex flex-col divide-y text-sm">
        {lines.map((l) => {
          const t = picked.get(l.item.id);
          const n = t === undefined ? null : qtyOf(t);
          const none = l.remaining === 0;
          return (
            <li key={l.item.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 py-2">
              <Checkbox
                id={`tra-${l.item.id}`}
                disabled={none}
                checked={t !== undefined}
                onCheckedChange={(on) => {
                  setPicked((mp) => {
                    const x = new Map(mp);
                    if (on === true) x.set(l.item.id, "1");
                    else x.delete(l.item.id);
                    return x;
                  });
                }}
              />
              <label htmlFor={`tra-${l.item.id}`} className="flex min-w-0 flex-1 flex-col">
                <OneLine text={l.item.name} />
                <span className="text-xs text-muted-foreground">
                  {l.item.sku} · đã mua {l.item.qty} · đã/đang trả {l.returned} · còn trả được {l.remaining}
                  {none && l.openCodes.length > 0 && ` · đang có phiếu ${l.openCodes.join(", ")}`}
                </span>
              </label>
              {t !== undefined && (
                <InputGroup className="w-32">
                  <InputGroupAddon>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Bớt 1"
                      disabled={n === null || n <= 1}
                      onClick={() => {
                        setQty(l.item.id, String((n ?? 2) - 1));
                      }}
                    >
                      <Minus />
                    </Button>
                  </InputGroupAddon>
                  <InputGroupInput
                    inputMode="numeric"
                    className="text-center"
                    aria-label={`Số lượng trả ${l.item.sku}`}
                    aria-invalid={!okQty(l, n)}
                    value={t}
                    onChange={(e) => {
                      setQty(l.item.id, e.target.value);
                    }}
                  />
                  <InputGroupAddon align="inline-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Thêm 1"
                      disabled={n === null || n >= l.remaining}
                      onClick={() => {
                        setQty(l.item.id, String((n ?? 0) + 1));
                      }}
                    >
                      <Plus />
                    </Button>
                  </InputGroupAddon>
                </InputGroup>
              )}
              <Money value={okQty(l, n) ? l.refund(n) : 0} className="w-24 text-right" />
            </li>
          );
        })}
      </ul>
      <p className="text-sm">
        Hoàn dự kiến chia theo giá sau giảm của từng món; món cuối của dòng nhận phần lẻ. Tổng:{" "}
        <Money value={total} className="font-semibold" />.
      </p>
      {chosen.length > 0 && bad === undefined && (
        <p className="rounded-md bg-muted/60 p-2 text-sm">
          {kind === "exchange"
            ? "Tạo phiếu là đã duyệt. Tồn chưa tăng: kho bấm nhận món trả thì tồn mới tăng; tiền món trả cấn trừ vào đơn mới."
            : `Tạo phiếu là đã duyệt. Tồn chưa tăng, chưa hoàn tiền: kho bấm nhận hàng thì tồn mới tăng và mở nghĩa vụ hoàn ${formatMoney(total)} cho kế toán chi.`}
        </p>
      )}
      {kind === "exchange" && (
        <Field>
          <FieldLabel>Hàng đổi cho khách</FieldLabel>
          <SwapSearch onPick={addSwap} />
          {swaps.length > 0 && (
            <ul className="flex flex-col divide-y text-sm">
              {swaps.map((s) => (
                <li key={s.variantId} className="flex min-w-0 items-center gap-2 py-1.5">
                  <Code cut className="max-w-32">
                    {s.sku}
                  </Code>
                  <OneLine text={s.name} className="flex-1" />
                  <span className="shrink-0">× {s.qty}</span>
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="px-0"
                    onClick={() => {
                      setSwaps((ss) => ss.filter((x) => x.variantId !== s.variantId));
                    }}
                  >
                    Bỏ
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {swaps.length > 0 && (
            <dl aria-label="Tiền đơn đổi" className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Món mới</dt>
              <dd className="text-right">
                <Money value={newTotal} />
              </dd>
              <dt className="text-muted-foreground">Cấn trừ món trả</dt>
              <dd className="text-right">
                <Money value={-m.credit} />
              </dd>
              <dt className="text-muted-foreground">Phí ship đơn đổi</dt>
              <dd className="text-right">
                <Money value={0} />
              </dd>
              <dt className="font-semibold">COD đơn mới</dt>
              <dd className="text-right font-semibold">
                <Money value={m.cod} />
              </dd>
            </dl>
          )}
          {swaps.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {m.surplus > 0
                ? `Dư ${formatMoney(m.surplus)} cho khách: thành nghĩa vụ hoàn khi kho đã nhận món trả. `
                : `Cấn trừ ${formatMoney(m.credit)}, khách trả thêm ${formatMoney(m.cod)}. `}
              Đơn đổi cùng khách, giao tới địa chỉ của đơn này, không dùng mã giảm giá; chỉ gửi hãng sau khi có phiếu
              cấn trừ.
            </p>
          )}
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="tra-ly-do">Lý do trả</FieldLabel>
        <Textarea
          id="tra-ly-do"
          maxLength={500}
          rows={2}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
          }}
        />
      </Field>
    </FormDialog>
  );
}
