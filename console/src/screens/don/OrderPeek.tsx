// Chi tiết đơn mở tại chỗ trên màn khác (Tổng quan), đủ thao tác như ở danh sách đơn. Đơn và tab nằm trên địa chỉ
// (?don=…&tab=…). Đăng ký vào khung ở route.tsx.
import { useState } from "react";
import type { OrderListItem } from "../../api";
import { usePeekLink } from "../../shared/khung";
import type { FormDraft } from "./formRules";
import { OrderStatusBadge } from "./orderBits";
import { OrderDetail } from "./OrderDetail";
import { NewOrder } from "./OrderForm";
import { PrintDialog } from "./PrintDialog";
import { DETAIL_TABS, useOrderJobs, type DetailTab } from "./useOrderJobs";

export function OrderListBadge({ o }: { o: OrderListItem }) {
  return <OrderStatusBadge o={{ ...o, backAtShop: o.shipment?.status === "returned" }} />;
}

export function OrderPeek({ ids }: { ids: readonly string[] }) {
  const [sp, set] = usePeekLink();
  const open = sp.get("don");
  const tab = DETAIL_TABS.find((t) => t === sp.get("tab")) ?? "tin";
  const show = (don: string, next: DetailTab = "tin") => {
    set({ don, tab: next === "tin" ? "" : next });
  };
  const [printing, setPrinting] = useState<readonly string[] | null>(null);
  // Đơn đang copy: nội dung đầu của form Thêm đơn.
  const [copying, setCopying] = useState<FormDraft | null>(null);
  // Back khi form copy đang mở: đơn rời đường link thì form đi theo.
  if (copying !== null && open === null) setCopying(null);
  const jobs = useOrderJobs(
    show,
    (draft) => {
      setCopying(draft);
    },
    (id) => {
      if (open === id) show("");
    },
  );
  return (
    <>
      {/* Form copy đứng thay chi tiết đơn; đóng form thì chi tiết hiện lại. */}
      {open !== null && copying === null && (
        <OrderDetail
          id={open}
          tab={tab}
          ids={ids}
          jobs={jobs}
          onTab={(t) => {
            show(open, t);
          }}
          onGo={show}
          onClose={() => {
            show("");
          }}
          onPrint={setPrinting}
        />
      )}
      {copying !== null && (
        <NewOrder
          key={copying.fromCode}
          customerId={undefined}
          draft={copying}
          onClose={() => {
            setCopying(null);
          }}
          onSaved={(o, print) => {
            setCopying(null);
            if (print) {
              setPrinting([o.id]);
              show("");
            } else show(o.id);
          }}
        />
      )}
      {jobs.dialogs}
      {printing !== null && (
        <PrintDialog
          ids={printing}
          onClose={() => {
            setPrinting(null);
          }}
        />
      )}
    </>
  );
}
