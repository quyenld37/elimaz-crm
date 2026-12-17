// Bộ lọc của Báo cáo đơn trên điện thoại (<760px; ux-0312 điểm 5, chủ shop duyệt): một hàng chip tóm tắt bộ lọc đang áp
// (cuộn ngang) và nút "Bộ lọc" mở phần còn lại (kỳ, tính theo, nhóm theo, lọc thêm). Máy tính để bàn giữ nguyên các ô
// trải ra như cũ, nên component chỉ gọi `children` một lần ở cả hai chế độ.
import { useState, type ReactNode } from "react";
import { Button, useIsPhone } from "../../ui";

export { useIsPhone };

export function PhoneFilters({
  chips,
  count,
  children,
}: {
  /** Tóm tắt bộ lọc đang áp, mỗi phần tử một chip. */
  chips: readonly string[];
  /** Số bộ lọc thêm đang áp (hiện cạnh nút). */
  count: number;
  children: ReactNode;
}) {
  const phone = useIsPhone();
  const [open, setOpen] = useState(false);
  if (!phone) return <>{children}</>;
  return (
    <div className="rp-pf">
      <div className="rp-pf-row">
        <ul className="rp-pf-chips" aria-label="Bộ lọc đang áp">
          {chips.map((c) => (
            <li
              key={c}
              className="ui-chip ui-chip-soft inline-flex min-h-6 items-center rounded-full bg-surface px-2.5 text-xs font-medium whitespace-nowrap text-ink"
            >
              {c}
            </li>
          ))}
        </ul>
        <Button
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          {count > 0 ? `Bộ lọc · ${String(count)}` : "Bộ lọc"}
        </Button>
      </div>
      {open && <div className="rp-pf-body stack">{children}</div>}
    </div>
  );
}
