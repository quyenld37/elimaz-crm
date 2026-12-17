// Các khối của khung làm việc trên danh sách đơn (Task 684; mockup docs/mockups/ux-1212 a-xac-nhan, c-dong-goi):
// món của đơn (hiện 3, "Xem thêm"), giao tới, thanh toán, và bước "In nhãn và đóng gói" của vận đơn chờ thu gom
// (in nhãn, đã đóng gói, hủy vận đơn khi gửi nhầm). Máy chủ vẫn kiểm từng lệnh; nút hiện theo quyền.
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import {
  cancelShipment,
  createLabelBatch,
  setPackingStatus,
  type LabelBatchCreated,
  type Order,
  type OrderItem,
  type OrderListItem,
  type Shipment,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { Button, Notice, WorkActions, confirm, formatMoney, Tip } from "../../ui";
import { displayPhone } from "../len-don/orderRules";
import { canAt } from "../inventory/stocktakeRules";
import { addressLine } from "../shipping/AddressChangeDialog";
import { carrierName } from "../shipping/QuoteTable";
import { shipmentKey, useGrants } from "../shipping/useShipment";
import { LabelBatchDialog } from "../warehouse/LabelBatchDialog";
import { ORDER_TOPIC, reloadOrder, usePerms } from "./orderData";

/** Số món hiện trước khi bấm "Xem thêm" (mockup a-xac-nhan). */
const SHOWN = 3;

/** Một khối có tiêu đề (và nút Sửa) của khung làm việc. */
export function WorkSection({
  title,
  onEdit,
  now = false,
  children,
}: {
  title: string;
  onEdit?: (() => void) | undefined;
  /** Khối của bước đang làm (viền đậm). */
  now?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={now ? "o-work-sec o-work-now" : "o-work-sec"} aria-label={title}>
      <h3>
        {title}
        {onEdit !== undefined && (
          <Button size="sm" variant="text" onClick={onEdit}>
            Sửa
          </Button>
        )}
      </h3>
      {children}
    </section>
  );
}

export function Items({
  items,
  title,
  onEdit,
  all = false,
}: {
  items: readonly OrderItem[];
  title: string;
  onEdit?: (() => void) | undefined;
  /** Hiện hết (danh sách nhặt hàng). */
  all?: boolean;
}) {
  const [more, setMore] = useState(all);
  const count = items.reduce((n, i) => n + i.qty, 0);
  const shown = more ? items : items.slice(0, SHOWN);
  const rest = items.length - shown.length;
  return (
    <WorkSection title={`${title} · ${String(count)} món`} onEdit={onEdit}>
      <ul className="o-lines">
        {shown.map((it) => (
          <li key={it.id} className="o-wline">
            <span className="o-wline-nm">
              <Tip text={it.name}>
                <span>{it.name}</span>
              </Tip>
              <span className="small muted">{`${it.sku} · SL ${String(it.qty)}`}</span>
            </span>
            <span className="num">{formatMoney(it.netAmount)}</span>
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <Button
          size="sm"
          variant="text"
          onClick={() => {
            setMore(true);
          }}
        >
          {`Xem thêm ${String(rest)} món`}
        </Button>
      )}
    </WorkSection>
  );
}

export function ShipTo({ o, onEdit }: { o: Order; onEdit?: (() => void) | undefined }) {
  const a = o.shipAddress;
  return (
    <WorkSection title="Giao tới" onEdit={onEdit}>
      {a === undefined ? (
        <p className="small muted">Chưa có địa chỉ giao.</p>
      ) : (
        <>
          <p>
            <b>{a.name}</b> · <span className="num">{displayPhone(a.phone)}</span>
          </p>
          <p className="small">{addressLine(o)}</p>
        </>
      )}
      {o.carrierNote !== undefined && o.carrierNote !== "" && <p className="small muted">{o.carrierNote}</p>}
    </WorkSection>
  );
}

export function Payment({ o }: { o: Order }) {
  const ship = o.shippingFee;
  const paid = o.prepaidTotal ?? 0;
  return (
    <WorkSection title="Thanh toán">
      <dl className="o-sum">
        <dt>Tiền hàng</dt>
        <dd className="num">{formatMoney(o.grandTotal - ship)}</dd>
        {ship > 0 && (
          <>
            <dt>Phí giao khách trả</dt>
            <dd className="num">{formatMoney(ship)}</dd>
          </>
        )}
        {paid > 0 && (
          <>
            <dt>Đã cọc</dt>
            <dd className="num">{formatMoney(paid)}</dd>
          </>
        )}
        <dt className="o-sum-total">Thu khách (COD)</dt>
        <dd className="o-sum-total num">{formatMoney(o.codAmount)}</dd>
      </dl>
    </WorkSection>
  );
}

const PACK_DENIED = "Đơn không còn chờ thu gom hoặc ngoài kho bạn được giao.";

/** Bước "In nhãn và đóng gói" của vận đơn s đang chờ thu gom (mockup c-dong-goi). */
export function PackStep({
  o,
  s,
  row,
  locked,
  onDone,
}: {
  o: Order;
  s: Shipment;
  /** Dòng của danh sách (giờ in nhãn); không có thì coi như chưa biết. */
  row: OrderListItem | undefined;
  locked: boolean;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const { can } = usePerms();
  const { grants } = useGrants();
  const canPrint = can("fulfillment.print");
  const canPack = can("fulfillment.pack");
  const canCancel = canAt(grants, "fulfillment.cancel", o.warehouseId ?? "");
  const [printed, setPrinted] = useState<LabelBatchCreated | null>(null);
  const [packNote, setPackNote] = useState<string | null>(null);
  const print = useWriteAction((key, ids: string[]) =>
    unwrap(createLabelBatch({ body: { shipmentIds: ids }, headers: { "Idempotency-Key": key } })),
  );
  const pack = useWriteAction((key, id: string) =>
    unwrap(setPackingStatus({ body: { orderIds: [id], to: "packed" }, headers: { "Idempotency-Key": key } })),
  );
  const cancel = useWriteAction((key, id: string) =>
    unwrap(
      cancelShipment({
        path: { id },
        body: { reason: "Gửi nhầm, hủy để gửi lại" },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const busy = print.pending || pack.pending || cancel.pending;
  const carrier = carrierName(s.carrierKey, s.accountName ?? s.carrierKey);
  const tracking = s.trackingCode ?? s.code;
  const at = row?.shipment?.labelPrintedAt;
  const packed = o.packingStatus === "packed";
  const labelled = at !== undefined;

  const runPack = async () => {
    setPackNote(null);
    const r = await pack.run(o.id);
    if (!r.ok) return;
    const res = r.data.items.find((x) => x.orderId === o.id)?.result;
    reloadOrder(qc, o.id);
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
    if (res === "not_allowed") {
      setPackNote(PACK_DENIED);
      return;
    }
    onDone();
  };
  const runCancel = async () => {
    const ok = await confirm({
      title: `Hủy vận đơn ${tracking}?`,
      body: `Được khi ${carrier} chưa lấy hàng. ${carrier} xác nhận hủy thì khung về bước gửi, thông tin đơn giữ nguyên.`,
      confirmLabel: "Hủy vận đơn",
      cancelLabel: "Thôi",
      tone: "warn",
    });
    if (!ok) return;
    const r = await cancel.run(s.id);
    if (!r.ok) return;
    qc.setQueryData(shipmentKey(s.id), r.data);
    void qc.invalidateQueries({ queryKey: shipmentKey(s.id) });
    reloadOrder(qc, o.id);
  };

  const notes = [...(canPrint ? [] : ["Cần quyền in phiếu"]), ...(canPack || packed ? [] : ["Cần quyền đóng gói"])];
  return (
    <>
      <WorkSection title="In nhãn và đóng gói" now>
        <dl className="o-chk o-chk-2">
          <dt>{`Mã vận đơn ${carrier}`}</dt>
          <dd className="num">{tracking}</dd>
          <dt>Phí</dt>
          <dd className="num">{formatMoney(s.feeActual ?? s.fee ?? 0)}</dd>
          <dt>Nhãn</dt>
          <dd>{at === undefined ? "Chưa in" : `Đã in ${shortTime(at)}`}</dd>
          {packed && (
            <>
              <dt>Đóng gói</dt>
              <dd>Đã đóng gói</dd>
            </>
          )}
        </dl>
        {canCancel && (
          <p className="small">
            Gửi nhầm?{" "}
            <Button size="sm" variant="text" disabled={busy || locked} onClick={() => void runCancel()}>
              Hủy vận đơn
            </Button>{" "}
            <span className="muted">{`— được khi ${carrier} chưa lấy hàng; thông tin đơn giữ nguyên để gửi lại.`}</span>
          </p>
        )}
        {cancel.message !== null && <Notice tone="err">{cancel.message}</Notice>}
        {print.message !== null && <Notice tone="err">{print.message}</Notice>}
        {pack.message !== null && <Notice tone="err">{pack.message}</Notice>}
        {packNote !== null && <Notice tone="warn">{packNote}</Notice>}
      </WorkSection>
      <Items items={o.items} title="Sản phẩm cần nhặt" all />
      <ShipTo o={o} />
      <WorkActions locked={locked || busy} notes={notes}>
        {/* Nhãn đã in: việc kế là đóng gói, nên "Đã đóng gói" thành nút chính, in lại là nút phụ (chủ shop 12/12). */}
        {canPack && !packed && labelled && (
          <Button variant="primary" loading={pack.pending} onClick={() => void runPack()}>
            Đã đóng gói
          </Button>
        )}
        {canPrint && (
          <Button
            variant={labelled ? "secondary" : "primary"}
            loading={print.pending}
            onClick={() =>
              void print.run([s.id]).then((r) => {
                if (r.ok) setPrinted(r.data);
              })
            }
          >
            {labelled ? "In lại nhãn" : "In nhãn"}
          </Button>
        )}
        {canPack && !packed && !labelled && (
          <Button loading={pack.pending} onClick={() => void runPack()}>
            Đã đóng gói
          </Button>
        )}
      </WorkActions>
      {printed !== null && (
        <LabelBatchDialog
          created={printed}
          rows={row === undefined ? [] : [row]}
          canReadAccounts={can("fulfillment.carrier_accounts.read")}
          onClose={() => {
            setPrinted(null);
            print.reset();
            void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
          }}
        />
      )}
    </>
  );
}
