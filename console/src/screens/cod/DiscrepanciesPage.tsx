// Lệch đối soát /cod/discrepancies (kế hoạch M3 Task 137; mockup docs/mockups/m3/doi-soat-cod.html trạng thái E; HV32;
// TI05). Máy chủ (cash.ListDiscrepancies) gom dòng lệch tiền còn mở, trùng, ngoài hệ thống của bảng kê đã chốt, phần
// thiếu còn mở, hãng chuyển tiền rồi báo hoàn. Không có nút "bỏ qua": chỉ đóng khi có bảng kê bù hoặc điều chỉnh COD
// (khối Tiền của đơn, quyền cash.adjust).
import { Link } from "react-router";
import { listCodDiscrepancies, type CodDiscrepancy } from "../../api";
import { unwrap } from "../../app/errors";
import { Button, PageHeader, Stack } from "../../ui";
import { discrepanciesKey, usePerms } from "./codData";
import { carrierLine, discrepancyKind, formatMoney, signedMoney } from "./codRules";
import { PagedTable, usePaged } from "./Paged";
import "./cod.css";

const rowKey = (d: CodDiscrepancy, i: number) =>
  `${d.kind}-${d.statementId ?? ""}-${String(d.lineNo ?? i)}-${d.shipmentId ?? ""}`;

export function DiscrepanciesPage() {
  const perms = usePerms();
  const canAdjust = perms.can("cash.adjust");
  const paged = usePaged(discrepanciesKey(), (query) => unwrap(listCodDiscrepancies({ query })));
  // DataTable cần khóa từng dòng; dòng thiếu mã dòng lấy số thứ tự trong danh sách đã tải.
  const keys = new Map(paged.rows.map((d, i) => [d, rowKey(d, i)] as const));
  return (
    <div className="cod">
      <Stack gap="lg">
        <PageHeader
          title="Lệch đối soát"
          crumbs={[{ label: "Tiền COD" }, { label: "Lệch đối soát" }]}
          meta="Dòng lệch tiền, phần thiếu còn mở, hãng chuyển tiền rồi báo hoàn."
        />
        <Stack gap="sm">
          <PagedTable<CodDiscrepancy>
            paged={paged}
            caption="Lệch đối soát"
            rowKey={(d) => keys.get(d) ?? rowKey(d, 0)}
            emptyTitle="Không có lệch đối soát"
            emptyText="Dòng bảng kê lệch tiền, trùng, ngoài hệ thống sau khi chốt sẽ vào đây."
            noun="mục mới nhất"
            columns={[
              {
                key: "order",
                header: "Đơn · mã vận đơn",
                phone: "title",
                cell: (d) => (
                  <span className="cod-who">
                    {d.orderId === undefined ? (
                      <span className="num bold">{d.orderCode ?? d.trackingCode ?? "—"}</span>
                    ) : (
                      <Link className="cell-a num bold" to={`/don/${d.orderId}`}>
                        {d.orderCode ?? "Đơn"}
                      </Link>
                    )}
                    <span className="xs muted num">{carrierLine(d.carrierKey, d.trackingCode)}</span>
                  </span>
                ),
              },
              {
                key: "kind",
                header: "Loại",
                phone: "meta",
                cell: (d) => (
                  <span className="small">
                    {discrepancyKind(d)}
                    {d.kind === "statement_line" && d.statementId !== undefined && d.lineNo !== undefined && (
                      <>
                        {" · "}
                        <Link to={`/cod/statements/${d.statementId}`}>{`bảng kê dòng ${String(d.lineNo)}`}</Link>
                      </>
                    )}
                  </span>
                ),
              },
              {
                key: "expected",
                header: "CRM chờ",
                kind: "money",
                cell: (d) =>
                  d.expectedAmount === undefined ? (
                    <span className="muted">—</span>
                  ) : (
                    <span className="money">{formatMoney(d.expectedAmount)}</span>
                  ),
              },
              {
                key: "diff",
                header: "Lệch",
                kind: "money",
                phone: "value",
                cell: (d) =>
                  d.diff === undefined ? (
                    <span className="muted">—</span>
                  ) : (
                    // Thẻ điện thoại ghi rõ "Lệch" trước số tiền (cột laptop đã có tiêu đề).
                    <span>
                      <span className="cod-ph">Lệch </span>
                      <span className={d.diff < 0 ? "money err-text" : "money"}>{signedMoney(d.diff)}</span>
                    </span>
                  ),
              },
              {
                key: "act",
                header: <span className="sr-only">Thao tác</span>,
                align: "right",
                cell: (d) =>
                  canAdjust && d.orderId !== undefined && d.matchStatus !== "external" ? (
                    <Button size="sm" to={`/don/${d.orderId}`}>
                      Điều chỉnh
                    </Button>
                  ) : null,
              },
            ]}
          />
          <p className="hint">Không có nút "bỏ qua": lệch chỉ đóng khi có bảng kê bù hoặc điều chỉnh COD có lý do.</p>
        </Stack>
      </Stack>
    </div>
  );
}
