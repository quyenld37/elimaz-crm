// Khung chi tiết bên phải của danh sách đơn (Task 564, HV15): xem nhanh một đơn mà không rời danh sách; làm việc đầy
// đủ ở trang chi tiết qua nút "Mở trang đầy đủ".
import { Button, InfoList, Money, Notice, PageState, StatusChip } from "../../ui";
import { displayPhone } from "../len-don/orderRules";
import { rowChip } from "./labels";
import { useOrder } from "./orderData";

export function OrderQuickView({ id }: { id: string }) {
  const q = useOrder(id);
  return (
    <PageState query={q} label="Đang tải đơn" what="tải đơn">
      {(o) => {
        const chip = rowChip({
          label: o.label ?? "new",
          ...(o.cancelReason === undefined ? {} : { cancelReason: o.cancelReason }),
          ...(o.careBy === undefined ? {} : { careBy: o.careBy }),
        });
        const a = o.shipAddress;
        const where =
          a === undefined
            ? ""
            : [a.line, a.wardName, a.provinceName].filter((x) => x !== undefined && x !== "").join(", ");
        return (
          <div className="stack-sm">
            <p>
              <StatusChip tone={chip.tone}>{chip.text}</StatusChip>
            </p>
            {o.pendingReason === "discount_approval" && (
              <Notice tone="warn">Giảm tay vượt mức của shop, cần Chủ hoặc Quản lý duyệt.</Notice>
            )}
            <InfoList
              items={[
                { label: "Khách", value: o.customer?.fullName ?? "" },
                { label: "Giao tới", value: a === undefined ? "" : `${a.name} · ${displayPhone(a.phone)} · ${where}` },
                { label: "Phụ trách", value: o.careBy?.name ?? "Chưa giao ai" },
                { label: "Thu khách (COD)", value: <Money amount={o.codAmount} /> },
                { label: "Tổng", value: <Money amount={o.grandTotal} /> },
              ]}
            />
            <ul className="stack-sm" aria-label="Sản phẩm của đơn">
              {o.items.map((it) => (
                <li key={it.id} className="small">
                  <span className="muted">{it.sku}</span> {it.name} × {it.qty}
                </li>
              ))}
            </ul>
            <Button to={`/don/${o.id}`} variant="primary">
              Mở trang đầy đủ
            </Button>
          </div>
        );
      }}
    </PageState>
  );
}
