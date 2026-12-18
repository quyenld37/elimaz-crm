// Hộp thoại Trả/đổi (mockup docs/mockups/m2/don-chi-tiet.html trạng thái D; HV19). Chỉ đơn Thành công. Không cho chọn
// quá số còn trả được (trừ cả phiếu đang mở); tiền hoàn dự kiến tính như máy chủ (returnRules.refundFor), số máy chủ
// trả là số cuối. Quá số ngày đổi trả của shop chỉ cảnh báo (Q26). Tạo phiếu không đổi tồn; đổi hàng tạo đơn thay thế
// cùng khách, giao tới địa chỉ của đơn gốc, nên cần thêm quyền lên đơn ở kho của đơn gốc (Task 436, docs/quyen.md):
// không có order.create ở gán nào thì khóa "Đổi hàng"; có nhưng theo kho khác thì máy chủ trả 403, hộp thoại hiện lỗi.
// M3 Task 138 (mockup docs/mockups/m3/tra-doi.html trạng thái A, B; HV27, HV28): cột "Còn được trả" (tính cả phiếu đang
// mở, ghi mã phiếu đang mở), hộp "Tạo phiếu là đã duyệt"; đổi hàng hiện Món mới / Cấn trừ món trả / Phí ship đơn đổi /
// COD đơn mới (ước tính như cash refunds.creditAmount; số cuối do CRM ghi khi tạo đơn và khi kho nhận).
import { MinusIcon, PlusIcon } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  createReturn,
  type CreateReturnRequest,
  type Order,
  type Return,
  type TimelineItem,
  type VariantSearchHit,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { VariantPicker, optionText } from "../len-don/VariantPicker";
import { exchangeMoney } from "../payments/paymentRules";
import { formatMoney } from "../products/productRules";
import {
  Button,
  Checkbox,
  type DataColumn,
  DataTable,
  Dialog,
  Input,
  Money,
  Notice,
  Segmented,
  ShadButton,
  TextField,
} from "../../ui";
import { orderKey, timelineKey, useOrderSettings } from "./orderData";
import { daysSince, deliveredAt, returnableLines } from "./returnRules";

const MAX_QTY = 10000;

interface CreateBody {
  orderId: string;
  req: CreateReturnRequest;
}

interface Swap {
  variantId: string;
  sku: string;
  name: string;
  price: number;
  qty: number;
}

const parseQty = (s: string): number | null => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : null);

export interface ReturnDialogProps {
  order: Order;
  returns: readonly Return[];
  timeline: readonly TimelineItem[];
  canReadStock: boolean;
  /** Nhân viên có order.create ở ít nhất một gán (đơn thay thế của phiếu đổi là một lần lên đơn). */
  canExchange: boolean;
  onClose: () => void;
  /** Phiếu máy chủ vừa tạo. */
  onCreated: (r: Return) => void;
}

export function ReturnDialog({
  order,
  returns,
  timeline,
  canReadStock,
  canExchange,
  onClose,
  onCreated,
}: ReturnDialogProps) {
  const qc = useQueryClient();
  const settings = useOrderSettings();
  const productRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<"customer_return" | "exchange">("customer_return");
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(new Map());
  const [reason, setReason] = useState("");
  const [swaps, setSwaps] = useState<Swap[]>([]);
  const write = useWriteAction((key, b: CreateBody) =>
    unwrap(createReturn({ path: { id: b.orderId }, body: b.req, headers: { "Idempotency-Key": key } })),
  );

  const lines = returnableLines(order.items, returns);
  const delivered = deliveredAt(timeline);
  const days = delivered === null ? null : daysSince(delivered, new Date());
  const limit = settings.data?.returnWarningDays;
  const late = days !== null && limit !== undefined && days > limit;

  const chosen = lines.flatMap((l) => {
    const t = picked.get(l.item.id);
    return t === undefined ? [] : [{ l, text: t, n: parseQty(t) }];
  });
  const bad = chosen.find((c) => c.n === null || c.n < 1 || c.n > c.l.remaining);
  const total = chosen.reduce(
    (s, c) => s + (c.n !== null && c.n >= 1 && c.n <= c.l.remaining ? c.l.refund(c.n) : 0),
    0,
  );
  const newTotal = swaps.reduce((n, sw) => n + sw.price * sw.qty, 0);
  const block =
    bad !== undefined
      ? `Dòng ${bad.l.item.sku} chỉ còn trả được ${String(bad.l.remaining)}`
      : chosen.length === 0
        ? "Chọn ít nhất một dòng"
        : kind === "exchange" && swaps.length === 0
          ? "Chọn hàng đổi cho khách"
          : null;

  const setQty = (itemId: string, text: string) => {
    setPicked((m) => new Map(m).set(itemId, text));
  };
  const toggle = (itemId: string, on: boolean) => {
    setPicked((m) => {
      const n = new Map(m);
      if (on) n.set(itemId, "1");
      else n.delete(itemId);
      return n;
    });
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
    if (block !== null || write.pending) return;
    const r = reason.trim();
    const req: CreateReturnRequest = {
      kind,
      lines: chosen.map((c) => ({ orderItemId: c.l.item.id, qty: c.n ?? 0 })),
      ...(r === "" ? {} : { reason: r }),
      ...(kind === "exchange"
        ? { replacement: { items: swaps.map((s) => ({ variantId: s.variantId, qty: s.qty })) } }
        : {}),
    };
    const res = await write.run({ orderId: order.id, req });
    if (!res.ok) return;
    void qc.invalidateQueries({ queryKey: orderKey(order.id) });
    void qc.invalidateQueries({ queryKey: timelineKey(order.id) });
    onCreated(res.data);
    onClose();
  };

  const pickedOf = (l: (typeof lines)[number]) => {
    const t = picked.get(l.item.id);
    const n = t === undefined ? null : parseQty(t);
    const ok = n !== null && n >= 1 && n <= l.remaining;
    return { t, n, ok, valid: ok ? n : 0 };
  };

  const columns: DataColumn<(typeof lines)[number]>[] = [
    {
      key: "sku",
      header: "Dòng",
      cell: (l) => {
        const t = picked.get(l.item.id);
        const none = l.remaining === 0;
        return (
          <Checkbox
            label={l.item.sku}
            disabled={none}
            checked={t !== undefined}
            onChange={(on) => {
              toggle(l.item.id, on);
            }}
          />
        );
      },
    },
    { key: "bought", header: "Đã mua", align: "right", cell: (l) => l.item.qty },
    { key: "returned", header: "Đã/đang trả", align: "right", cell: (l) => l.returned },
    {
      key: "remaining",
      header: "Còn được trả",
      align: "right",
      cell: (l) => (
        <>
          <span className="num">{l.remaining}</span>
          {l.remaining === 0 && l.openCodes.length > 0 && (
            <span className="xs muted wrap-any">{` Đang có phiếu ${l.openCodes.join(", ")}`}</span>
          )}
        </>
      ),
    },
    {
      key: "qty",
      header: "Trả lần này",
      cell: (l) => {
        const { t, n, ok } = pickedOf(l);
        if (l.remaining === 0) return <span className="muted">Đã trả hết</span>;
        if (t === undefined) return "—";
        return (
          <span className="stepper">
            <ShadButton
              variant="outline"
              size="icon"
              type="button"
              className="ibtn size-tap rounded-lg border-rule bg-paper"
              aria-label="Bớt 1"
              disabled={n === null || n <= 1}
              onClick={() => {
                setQty(l.item.id, String((n ?? 2) - 1));
              }}
            >
              <MinusIcon aria-hidden="true" />
            </ShadButton>
            <Input
              className={ok ? "input" : "input is-err"}
              inputMode="numeric"
              aria-label={`Số lượng trả ${l.item.sku}`}
              aria-invalid={!ok}
              value={t}
              onChange={(e) => {
                setQty(l.item.id, e.target.value);
              }}
            />
            <ShadButton
              variant="outline"
              size="icon"
              type="button"
              className="ibtn size-tap rounded-lg border-rule bg-paper"
              aria-label="Thêm 1"
              disabled={n === null || n >= l.remaining}
              onClick={() => {
                setQty(l.item.id, String((n ?? 0) + 1));
              }}
            >
              <PlusIcon aria-hidden="true" />
            </ShadButton>
          </span>
        );
      },
    },
    {
      key: "refund",
      header: "Hoàn dự kiến",
      align: "right",
      cell: (l) => {
        const { ok, valid } = pickedOf(l);
        return <Money amount={ok ? l.refund(valid) : 0} />;
      },
    },
  ];

  return (
    <Dialog
      open
      busy={write.pending}
      title={`Trả/đổi hàng · ${order.code}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Quay lại</Button>
          <Button
            variant="primary"
            loading={write.pending}
            disabled={block !== null}
            onClick={() => {
              void submit();
            }}
          >
            {kind === "exchange" ? "Tạo phiếu đổi" : "Tạo phiếu trả"}
          </Button>
        </>
      }
    >
      <Segmented
        label="Loại phiếu"
        value={kind}
        onChange={(v) => {
          if (v === "customer_return" || v === "exchange") setKind(v);
        }}
        options={[
          { value: "customer_return", label: "Khách trả hàng" },
          { value: "exchange", label: "Đổi hàng", disabled: !canExchange },
        ]}
      />
      {!canExchange && <p className="hint">Đổi hàng cần quyền lên đơn ở kho của đơn này.</p>}
      {late && (
        <Notice tone="warn">
          {`Đơn giao thành công ${String(days)} ngày trước, quá ${String(limit)} ngày đổi trả của shop. Vẫn tạo được phiếu.`}
        </Notice>
      )}
      <DataTable<(typeof lines)[number]> caption="Dòng trả" columns={columns} rows={lines} rowKey={(l) => l.item.id} />
      {bad !== undefined && <p className="field-err">{block}</p>}
      <p className="small">
        Hoàn dự kiến chia theo giá sau giảm của từng món; món cuối của dòng nhận phần lẻ (&quot;Đã/đang trả&quot; tính
        cả phiếu đang mở). Tổng: <span className="money">{formatMoney(total)}</span>.
      </p>
      {chosen.length > 0 && bad === undefined && (
        <Notice tone="info">
          {kind === "exchange"
            ? "Tạo phiếu là đã duyệt. Tồn chưa tăng: kho bấm nhận món trả thì tồn mới tăng; tiền món trả cấn trừ vào đơn mới."
            : `Tạo phiếu là đã duyệt. Tồn chưa tăng, chưa hoàn tiền: kho bấm nhận hàng thì tồn mới tăng và mở nghĩa vụ hoàn ${formatMoney(total)} cho kế toán chi.`}
        </Notice>
      )}
      {kind === "exchange" && (
        <div className="stack-sm">
          <p className="label">Hàng đổi cho khách</p>
          <VariantPicker onPick={addSwap} inputRef={productRef} canReadStock={canReadStock} />
          {swaps.length === 0 ? (
            <p className="reason">Chọn hàng đổi cho khách</p>
          ) : (
            <ul className="mini">
              {swaps.map((s) => (
                <li key={s.variantId}>
                  <span>{`${s.sku} × ${String(s.qty)}`}</span>
                  <Button
                    variant="text"
                    size="sm"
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
          {swaps.length > 0 && <ExchangeSum refund={total} total={newTotal} />}
          <p className="hint">Đơn đổi cùng khách, giao tới địa chỉ của đơn này, không dùng mã giảm giá.</p>
        </div>
      )}
      <TextField label="Lý do trả" maxLength={500} value={reason} onChange={setReason} />
      {write.message !== null && <Notice tone="err">{write.message}</Notice>}
    </Dialog>
  );
}

/** Tiền của đơn đổi: món mới, cấn trừ món trả, phí ship 0, COD đơn mới; câu cấn trừ hoặc phần dư thành nghĩa vụ hoàn. */
function ExchangeSum({ refund, total }: { refund: number; total: number }) {
  const m = exchangeMoney(refund, total);
  return (
    <section className="stack-sm" aria-label="Tiền đơn đổi">
      <div className="sum">
        <div className="sum-r" aria-label="Món mới">
          <span>Món mới</span>
          <span className="money">{formatMoney(total)}</span>
        </div>
        <div className="sum-r" aria-label="Cấn trừ món trả">
          <span>Cấn trừ món trả</span>
          <span className="money">{m.credit === 0 ? formatMoney(0) : `−${formatMoney(m.credit)}`}</span>
        </div>
        <div className="sum-r" aria-label="Phí ship đơn đổi">
          <span>Phí ship đơn đổi</span>
          <span className="money">{formatMoney(0)}</span>
        </div>
        <div className="sum-r is-total" aria-label="COD đơn mới">
          <span>COD đơn mới</span>
          <span className="money">{formatMoney(m.cod)}</span>
        </div>
      </div>
      <Notice tone="info">
        {m.surplus > 0
          ? `Dư ${formatMoney(m.surplus)} cho khách. Thành nghĩa vụ hoàn khi kho đã nhận món trả; kế toán chi hoặc Chủ miễn kèm lý do.`
          : `Cấn trừ ${formatMoney(m.credit)} — khách trả thêm ${formatMoney(m.cod)}. Tạo phiếu đổi và đơn mới; đơn gốc giữ nguyên.`}
      </Notice>
      <p className="hint">
        COD đơn mới không bao giờ âm. Số cuối do CRM ghi khi tạo đơn mới và tính lại khi kho nhận món trả; đơn mới chỉ
        gửi hãng sau khi có phiếu cấn trừ.
      </p>
    </section>
  );
}
