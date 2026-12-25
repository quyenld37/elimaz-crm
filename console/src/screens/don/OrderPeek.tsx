// Chi tiết đơn mở tại chỗ trên màn khác (Tổng quan), đủ thao tác như ở danh sách đơn. Đơn và tab nằm trên địa chỉ
// (?don=…&tab=…). Đăng ký vào khung ở route.tsx.
import { useState } from "react";
import { useSearchParams } from "react-router";
import type { OrderListItem } from "../../api";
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
  const [sp, setSp] = useSearchParams();
  const open = sp.get("don");
  const tab = DETAIL_TABS.find((t) => t === sp.get("tab")) ?? "tin";
  const show = (don: string, next: DetailTab = "tin") => {
    setSp(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (don === "") p.delete("don");
        else p.set("don", don);
        if (next === "tin") p.delete("tab");
        else p.set("tab", next);
        return p;
      },
      { replace: true },
    );
  };
  const [printing, setPrinting] = useState<readonly string[] | null>(null);
  // Đơn đang copy: nội dung đầu của form Thêm đơn.
  const [copying, setCopying] = useState<FormDraft | null>(null);
  const jobs = useOrderJobs(
    show,
    (draft) => {
      setCopying(draft);
      show("");
    },
    (id) => {
      if (open === id) show("");
    },
  );
  return (
    <>
      {open !== null && (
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
            if (print) setPrinting([o.id]);
            else show(o.id);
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
