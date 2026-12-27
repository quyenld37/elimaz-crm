// Form Thêm đơn xếp một cột cho khung phải của Hộp chat (docs/plan/hop-chat.md, việc 4). Vẫn là OrderForm; đăng ký vào
// khung ở route.tsx.
import { useState } from "react";
import type { OrderFormProps } from "../../shared/khung";
import { OrderForm } from "./OrderForm";
import { PrintDialog } from "./PrintDialog";

export function OrderColumn({ initial, round, ...column }: OrderFormProps) {
  const [printing, setPrinting] = useState<string | null>(null);
  return (
    <>
      {/* Lưu xong là ngăn mới: form trống. Hội thoại vừa có hồ sơ khách: dựng lại theo khách đó, chữ đang gõ vẫn còn. */}
      <OrderForm
        key={`${String(round)}:${initial.customerId ?? ""}`}
        layout="column"
        initial={initial}
        column={column}
        onDirty={column.onDirty}
        onSaved={(o, print) => {
          column.onSaved(o);
          if (print) setPrinting(o.id);
        }}
      />
      {printing !== null && (
        <PrintDialog
          ids={[printing]}
          onClose={() => {
            setPrinting(null);
          }}
        />
      )}
    </>
  );
}
