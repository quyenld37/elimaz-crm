// Thẻ phiếu trả của đơn (mockup docs/mockups/m2/don-chi-tiet.html trạng thái B). Nút theo trạng thái phiếu và quyền:
// Chờ nhận hàng → "Nhận hàng trả" (order.return.receive), "Hủy phiếu" (order.return; không có với phiếu hoàn của hãng và
// phiếu giao một phần: máy chủ từ chối, hàng chỉ về kho qua kho nhận — Task 442); Đã nhập kho → "Đóng phiếu"
// (order.return). Mọi thao tác gửi version của phiếu qua useWriteAction.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import {
  cancelReturn,
  closeReturn,
  receiveReturn,
  type Order,
  type ReceiveReturnRequest,
  type Return,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button, DataTable, Money, Notice, Stack, StatusChip, confirmDelete, statusTone } from "../../ui";
import { RETURN_KIND_TEXT, RETURN_STATUS_TEXT } from "./labels";
import { returnCancellable } from "./returnRules";
import { ORDER_TOPIC, orderKey, timelineKey } from "./orderData";
import { ReceiveReturnDialog } from "./ReceiveReturnDialog";
import { queryKey } from "../../app/queryClient";

type ReturnAct =
  | { kind: "receive"; returnId: string; req: ReceiveReturnRequest }
  | { kind: "close" | "cancel"; returnId: string; version: number };

function sendAct(key: string, a: ReturnAct): Promise<Return> {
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

export interface ReturnsCardProps {
  order: Order;
  /** null khi còn phiếu chưa đọc xong. */
  returns: readonly Return[] | null;
  /** Lỗi đọc phiếu trả (null: không lỗi). */
  error: unknown;
  can: (perm: string) => boolean;
}

export function ReturnsCard({ order, returns, error, can }: ReturnsCardProps) {
  const qc = useQueryClient();
  const [receiving, setReceiving] = useState<Return | null>(null);
  const write = useWriteAction(sendAct);

  const run = async (a: ReturnAct) => {
    const r = await write.run(a);
    if (!r.ok) return;
    qc.setQueryData(queryKey(ORDER_TOPIC, "return", r.data.id), r.data);
    void qc.invalidateQueries({ queryKey: orderKey(order.id) });
    void qc.invalidateQueries({ queryKey: timelineKey(order.id) });
    setReceiving(null);
  };

  const itemCount = (r: Return) => r.items.reduce((s, i) => s + i.qty, 0);
  return (
    <section className="card" aria-label="Phiếu trả">
      <h2>Phiếu trả</h2>
      <Stack gap="sm">
        {returns === null && error !== null ? (
          <Notice tone="err">{errorMessage(error)}</Notice>
        ) : returns === null ? (
          <p className="muted">Đang tải phiếu trả…</p>
        ) : returns.length === 0 ? (
          <p className="muted">Đơn chưa có phiếu trả.</p>
        ) : (
          <DataTable<Return>
            caption="Phiếu trả"
            columns={[
              { key: "code", header: "Phiếu", cell: (r) => <b className="num">{r.code}</b> },
              {
                key: "kind",
                header: "Loại",
                cell: (r) => (
                  <>
                    {`${RETURN_KIND_TEXT[r.kind]} · ${String(itemCount(r))} món`}
                    {r.replacementOrderId !== undefined && (
                      <>
                        {" → "}
                        <Link to={`/don/${r.replacementOrderId}`}>đơn đổi</Link>
                      </>
                    )}
                  </>
                ),
              },
              {
                key: "status",
                header: "Trạng thái",
                cell: (r) => (
                  <StatusChip tone={statusTone("orderReturn", r.status)}>{RETURN_STATUS_TEXT[r.status]}</StatusChip>
                ),
              },
              { key: "refund", header: "Hoàn dự kiến", align: "right", cell: (r) => <Money amount={r.refundAmount} /> },
              {
                key: "act",
                header: <span className="sr-only">Thao tác</span>,
                cell: (r) => (
                  <span className="row">
                    {r.status === "requested" && can("order.return.receive") && (
                      <Button
                        onClick={() => {
                          write.reset();
                          setReceiving(r);
                        }}
                      >
                        Nhận hàng trả
                      </Button>
                    )}
                    {r.status === "requested" && returnCancellable(r) && can("order.return") && (
                      <Button
                        variant="text"
                        disabled={write.pending}
                        onClick={() => {
                          // D11: hủy phiếu hỏi lại một lần (trước đây bấm là hủy ngay).
                          void confirmDelete({
                            title: `Hủy phiếu ${r.code}?`,
                            body: "Phiếu chưa nhận hàng nên tồn và tiền không đổi. Muốn trả lại thì tạo phiếu mới.",
                            confirmLabel: "Hủy phiếu",
                            cancelLabel: "Không hủy",
                          }).then((yes) => {
                            if (yes) void run({ kind: "cancel", returnId: r.id, version: r.version });
                          });
                        }}
                      >
                        Hủy phiếu
                      </Button>
                    )}
                    {r.status === "restocked" && can("order.return") && (
                      <Button
                        disabled={write.pending}
                        onClick={() => {
                          void run({ kind: "close", returnId: r.id, version: r.version });
                        }}
                      >
                        Đóng phiếu
                      </Button>
                    )}
                  </span>
                ),
              },
            ]}
            rows={returns}
            rowKey={(r) => r.id}
          />
        )}
        {receiving === null && write.message !== null && <Notice tone="err">{write.message}</Notice>}
        <p className="hint">Tạo phiếu không đổi tồn; tồn chỉ tăng khi kho bấm nhận.</p>
      </Stack>
      {receiving !== null && (
        <ReceiveReturnDialog
          ret={receiving}
          items={order.items}
          pending={write.pending}
          error={write.message}
          onClose={() => {
            setReceiving(null);
          }}
          onReceive={(lines) => {
            void run({ kind: "receive", returnId: receiving.id, req: { version: receiving.version, lines } });
          }}
        />
      )}
    </section>
  );
}
