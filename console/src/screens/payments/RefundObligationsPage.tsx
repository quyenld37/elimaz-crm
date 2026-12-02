// Nghĩa vụ hoàn /refund-obligations (kế hoạch M3 Task 138, TI09, TD10; mockup docs/mockups/m3/tien-tren-don.html trạng
// thái B; HV34): ba mục Chưa xong / Đã chi đủ / Đã miễn (listRefundObligations theo status), cột Đơn / Nguồn / Phải
// hoàn / Đã chi / Trạng thái. Nghĩa vụ mở "Chưa chi — chưa tính là đã hoàn"; "Ghi phiếu chi" cần cash.refunds.record,
// "Miễn hoàn" cần cash.refunds.waive (người khác thấy nút mờ kèm lý do). Máy chủ không báo hiệu thay đổi nghĩa vụ:
// danh sách đọc lại sau mỗi lần ghi ở màn này.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { listRefundObligations, type RefundObligation } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { PagedTable, usePaged } from "../cod/Paged";
import { usePerms } from "../don/orderData";
import { formatMoney } from "../products/productRules";
import { Act } from "../shipping/CreateStateBanner";
import { PayRefundDialog, WaiveRefundDialog } from "./RefundDialogs";
import { SOURCE_TEXT, obligationState } from "./paymentRules";
import "../cod/cod.css";
import { Button, PageHeader, StatusChip, Tabs, type Tone } from "../../ui";

type Status = RefundObligation["status"];
const TABS: readonly [Status, string][] = [
  ["open", "Chưa xong"],
  ["paid", "Đã chi đủ"],
  ["waived", "Đã miễn"],
];

/** Chủ đề cục bộ của danh sách nghĩa vụ (không có báo hiệu realtime). */
export const OBLIGATION_TOPIC = "cash.refund_obligations";
const listKey = (status: Status) => queryKey(OBLIGATION_TOPIC, "list", status);

const toneOf = (o: RefundObligation): Tone =>
  o.status === "paid" ? "success" : o.status === "waived" ? "off" : "current";

export function RefundObligationsPage() {
  const qc = useQueryClient();
  const { can, loaded } = usePerms();
  const [status, setStatus] = useState<Status>("open");
  const [open, setOpen] = useState<{ kind: "pay" | "waive"; ob: RefundObligation } | null>(null);
  const paged = usePaged(listKey(status), (q) => unwrap(listRefundObligations({ query: { status, ...q } })));
  const canPay = can("cash.refunds.record");
  const canWaive = can("cash.refunds.waive");
  const done = () => {
    setOpen(null);
    void qc.invalidateQueries({ queryKey: [OBLIGATION_TOPIC] });
  };
  return (
    <div className="cod">
      <PageHeader title="Nghĩa vụ hoàn" crumbs={[{ label: "Tiền COD" }, { label: "Nghĩa vụ hoàn" }]} />
      <p className="sub">
        Tiền shop còn phải trả lại khách: hủy đơn đã cọc, khách trả hàng, đổi hàng dư tiền, giao một phần. Chi một phần
        được; nghĩa vụ chỉ đóng khi chi đủ hoặc được miễn kèm lý do.
      </p>
      <Tabs
        label="Trạng thái nghĩa vụ"
        tabs={TABS.map(([key, label]) => ({ key, label }))}
        value={status}
        onChange={(k) => {
          const next = TABS.find(([key]) => key === k);
          if (next !== undefined) setStatus(next[0]);
        }}
      />
      <PagedTable<RefundObligation>
        paged={paged}
        caption="Nghĩa vụ hoàn"
        rowKey={(o) => o.id}
        emptyTitle="Không có nghĩa vụ hoàn nào ở mục này."
        emptyText="Hủy đơn đã thu tiền, kho nhận hàng khách trả, đổi hàng dư tiền sẽ mở nghĩa vụ ở đây."
        noun="nghĩa vụ"
        columns={[
          {
            key: "order",
            header: "Đơn",
            cell: (o) => (
              <Link className="cell-a num bold" to={`/don/${o.orderId}`}>
                {o.orderCode ?? "Đơn"}
              </Link>
            ),
          },
          { key: "source", header: "Nguồn", cell: (o) => SOURCE_TEXT[o.source] },
          {
            key: "amount",
            header: "Phải hoàn",
            align: "right",
            cell: (o) => <span className="money">{formatMoney(o.amount)}</span>,
          },
          {
            key: "paid",
            header: "Đã chi",
            align: "right",
            cell: (o) => <span className="money">{formatMoney(o.paidAmount)}</span>,
          },
          {
            key: "state",
            header: "Trạng thái",
            cell: (o) => {
              const st = obligationState(o);
              return (
                <>
                  <StatusChip tone={toneOf(o)}>{st.chip}</StatusChip>
                  {o.status !== "paid" && <span className="xs muted wrap-any">{` ${st.note}`}</span>}
                </>
              );
            },
          },
          {
            key: "act",
            header: <span className="sr">Thao tác</span>,
            cell: (o) =>
              o.status === "open" ? (
                <div className="row">
                  {canPay && (
                    <Button
                      onClick={() => {
                        setOpen({ kind: "pay", ob: o });
                      }}
                    >
                      Ghi phiếu chi
                    </Button>
                  )}
                  <Act reason={loaded && !canWaive ? "Chỉ Chủ được miễn hoàn" : null}>
                    <Button
                      variant="text"
                      disabled={!canWaive}
                      onClick={() => {
                        setOpen({ kind: "waive", ob: o });
                      }}
                    >
                      Miễn hoàn
                    </Button>
                  </Act>
                </div>
              ) : null,
          },
        ]}
      />
      <p className="hint">
        Nghĩa vụ chỉ đóng khi đã chi đủ hoặc được miễn kèm lý do; chi một phần thì nghĩa vụ vẫn mở.
      </p>
      {open?.kind === "pay" && (
        <PayRefundDialog
          ob={open.ob}
          onClose={() => {
            setOpen(null);
          }}
          onDone={done}
        />
      )}
      {open?.kind === "waive" && (
        <WaiveRefundDialog
          ob={open.ob}
          onClose={() => {
            setOpen(null);
          }}
          onDone={done}
        />
      )}
    </div>
  );
}
