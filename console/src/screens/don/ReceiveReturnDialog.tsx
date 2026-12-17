// Nhận hàng trả/hoàn theo món (mockup docs/mockups/m3/kho.html trạng thái D, E; HV26, chủ shop OK 21/11; thay hộp một
// tình trạng cả dòng của M2): mỗi dòng ba ô Tốt / Hỏng / Thiếu; "Nhận vào kho" khóa tới khi tổng mỗi dòng bằng số trên
// phiếu, kèm câu "Còn thiếu n món chưa phân loại". Hai cách hiện: hộp thoại (chi tiết đơn, ReturnsCard) và thẻ trên
// trang Nhận hàng hoàn của kho (ReceiveReturnCard). Chỉ người có order.return.receive thấy (máy chủ vẫn chặn).
import { MinusIcon, PlusIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { OrderItem, ReceiveReturnRequest, Return } from "../../api";
import { formatMoney } from "../products/productRules";
import { Button, Dialog, IconButton, Input, Notice, Stack, StatusChip } from "../../ui";
import {
  EMPTY_SPLIT,
  QTY_KEYS,
  parseQty,
  QTY_TEXT,
  checkReceive,
  fromCarrier,
  receiveEffects,
  receiveLines,
  type QtyKey,
  type Split,
} from "./receiveRules";

export interface ReceiveReturnProps {
  ret: Return;
  items: readonly OrderItem[];
  pending: boolean;
  error: string | null;
  onReceive: (lines: ReceiveReturnRequest["lines"]) => void;
}

/** Trạng thái ba số của các dòng và phần thân (các dòng, câu báo, câu "nhận xong thì…"). */
function useReceiveForm({ ret, items }: Pick<ReceiveReturnProps, "ret" | "items">) {
  const [splits, setSplits] = useState<ReadonlyMap<string, Split>>(new Map());
  const item = (id: string) => items.find((i) => i.id === id);
  // Dòng thiếu mã thì hiện tên; thiếu cả hai thì "Mã chưa có tên" (không để dòng trống hay mục rỗng trong câu báo).
  const skuOf = (id: string) => {
    const it = item(id);
    const sku = it?.sku.trim() ?? "";
    return sku !== "" ? sku : (it?.name.trim() ?? "") !== "" ? (it?.name ?? "") : "Mã chưa có tên";
  };
  const check = checkReceive(ret, splits, skuOf);
  // Chỉ báo "còn thiếu / chưa khớp" sau khi nhân viên đã chạm vào số (mở ra chưa báo lỗi).
  const [touched, setTouched] = useState(false);
  const set = (id: string, k: QtyKey, v: string) => {
    setTouched(true);
    setSplits((m) => new Map(m).set(id, { ...(m.get(id) ?? EMPTY_SPLIT), [k]: v }));
  };
  // G10: nút − / + đổi một đơn vị (không xuống dưới 0); "Tất cả tốt" điền Tốt = số trên phiếu, Hỏng và Thiếu = 0.
  const step = (id: string, k: QtyKey, d: number) => {
    set(id, k, String(Math.max(0, (parseQty((splits.get(id) ?? EMPTY_SPLIT)[k]) ?? 0) + d)));
  };
  const allGood = () => {
    setTouched(true);
    setSplits(
      new Map(ret.items.map((it) => [it.orderItemId, { sellable: String(it.qty), damaged: "0", missing: "0" }])),
    );
  };
  const sent = fromCarrier(ret) ? "Gửi đi" : "Khách trả";
  const body = (
    <Stack gap="sm">
      <Button size="sm" onClick={allGood}>
        Tất cả tốt
      </Button>
      {ret.items.map((it) => {
        const sp = splits.get(it.orderItemId) ?? EMPTY_SPLIT;
        const sku = skuOf(it.orderItemId);
        return (
          <div key={it.id} className={touched && check.badLines.has(it.orderItemId) ? "rline is-err" : "rline"}>
            <div className="sp">
              <span className="code">{sku}</span>
              {sku !== item(it.orderItemId)?.name && (
                <span className="nm clamp2">{item(it.orderItemId)?.name ?? ""}</span>
              )}
              <span className="xs">{`${sent} ${String(it.qty)}`}</span>
            </div>
            <div className="q3">
              {QTY_KEYS.map((k) => (
                <div key={k} className="field">
                  <span>{QTY_TEXT[k]}</span>
                  <span className="q3-step">
                    <IconButton
                      size="sm"
                      label={`Giảm ${QTY_TEXT[k]} ${sku}`}
                      icon={<MinusIcon />}
                      onClick={() => {
                        step(it.orderItemId, k, -1);
                      }}
                    />
                    <Input
                      className="input"
                      inputMode="numeric"
                      aria-label={`${QTY_TEXT[k]} ${sku}`}
                      placeholder="0"
                      value={sp[k]}
                      onChange={(e) => {
                        set(it.orderItemId, k, e.target.value);
                      }}
                    />
                    <IconButton
                      size="sm"
                      label={`Tăng ${QTY_TEXT[k]} ${sku}`}
                      icon={<PlusIcon />}
                      onClick={() => {
                        step(it.orderItemId, k, 1);
                      }}
                    />
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
      {touched && check.message !== null ? (
        <p className="field-err">{check.message}</p>
      ) : (
        <ul className="fx small" aria-label="Nhận xong">
          {receiveEffects(ret, check.totals).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
    </Stack>
  );
  return { body, ok: check.ok, lines: () => receiveLines(ret, splits) };
}

export interface ReceiveReturnDialogProps extends ReceiveReturnProps {
  onClose: () => void;
}

export function ReceiveReturnDialog({ ret, items, pending, error, onClose, onReceive }: ReceiveReturnDialogProps) {
  const form = useReceiveForm({ ret, items });
  return (
    <Dialog
      open
      busy={pending}
      title={`Nhận hàng trả · ${ret.code}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="text" onClick={onClose}>
            Đóng
          </Button>
          <Button
            variant="primary"
            loading={pending}
            disabled={!form.ok}
            onClick={() => {
              onReceive(form.lines());
            }}
          >
            Nhận vào kho
          </Button>
        </>
      }
    >
      {!fromCarrier(ret) && (
        <p className="small muted">
          Khách trả · hoàn dự kiến <span className="money">{formatMoney(ret.refundAmount)}</span>
        </p>
      )}
      {form.body}
      {!fromCarrier(ret) && (
        <p className="hint">
          Nhận xong thì tồn tăng và mở nghĩa vụ hoàn <span className="money">{formatMoney(ret.refundAmount)}</span> cho
          kế toán chi (món thiếu không hoàn).
        </p>
      )}
      {error !== null && <Notice tone="err">{error}</Notice>}
    </Dialog>
  );
}

export interface ReceiveReturnCardProps extends ReceiveReturnProps {
  /** Dòng phụ dưới tiêu đề (đơn, hãng, mã hãng, số món). */
  sub: ReactNode;
}

/** Thẻ nhận hàng hoàn của trang kho (trạng thái D). */
export function ReceiveReturnCard({ ret, items, pending, error, onReceive, sub }: ReceiveReturnCardProps) {
  const form = useReceiveForm({ ret, items });
  return (
    <section className="card" aria-label={`Nhận hàng hoàn · ${ret.code}`}>
      <div className="row-between">
        <h2>{`Nhận hàng hoàn · ${ret.code}`}</h2>
        <StatusChip tone="new">Chờ nhận</StatusChip>
      </div>
      <p className="small muted">{sub}</p>
      {form.body}
      {error !== null && <Notice tone="err">{error}</Notice>}
      <Button
        variant="primary"
        loading={pending}
        disabled={!form.ok}
        onClick={() => {
          onReceive(form.lines());
        }}
      >
        Nhận vào kho
      </Button>
    </section>
  );
}
