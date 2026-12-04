// Thanh thao tác hàng loạt (Task 569, mockup mục 4): hiện khi có dòng được chọn, nói số đã chọn, các việc chạy cho cả
// nhóm, Bỏ chọn. Nút khóa phải nói lý do (Button.disabledReason).
// Điện thoại < 760 px (Task 646, mockup Giao hàng G9, Đơn D5): thanh cố định ở đáy màn (trên tab bar), chỉ `phoneMain`
// nút đầu hiện thẳng; các việc còn lại và Bỏ chọn vào ⋯. Khoảng đệm cùng cao để thanh không che dòng cuối.
import { ActionMenu } from "./ActionMenu";
import { Button } from "./Button";

export interface BulkAction {
  label: string;
  onClick: () => void;
  disabledReason?: string;
  variant?: "secondary" | "danger-line";
}

export interface BulkBarProps {
  count: number;
  /** Loại đang chọn: "mẫu", "đơn"… */
  noun: string;
  actions: readonly BulkAction[];
  onClear: () => void;
  /** Đang chạy một thao tác: khóa mọi nút. */
  busy?: boolean;
  /** Số nút đầu hiện thẳng trên điện thoại (mặc định 2); còn lại vào ⋯. */
  phoneMain?: number;
}

export function BulkBar({ count, noun, actions, onClear, busy = false, phoneMain = 2 }: BulkBarProps) {
  if (count <= 0) return null;
  const rest = actions.slice(Math.max(0, phoneMain));
  return (
    <>
      <section className="ui-bulk" aria-label="Thao tác hàng loạt">
        <b aria-live="polite">{`${String(count)} ${noun} đã chọn`}</b>
        {actions.map((a, i) => (
          <span key={a.label} className={i < phoneMain ? "ui-bulk-main" : "ui-bulk-wide"}>
            <Button
              size="sm"
              variant={a.variant ?? "secondary"}
              disabled={busy}
              disabledReason={a.disabledReason}
              onClick={a.onClick}
            >
              {a.label}
            </Button>
          </span>
        ))}
        <span className="ui-bulk-clear ui-bulk-wide">
          <Button size="sm" variant="text" disabled={busy} onClick={onClear}>
            Bỏ chọn
          </Button>
        </span>
        <span className="ui-bulk-more">
          <ActionMenu
            label={`Thao tác khác cho ${String(count)} ${noun}`}
            disabled={busy}
            items={[
              ...rest.map((a) => ({
                label: a.label,
                onSelect: a.onClick,
                disabledReason: a.disabledReason,
                danger: a.variant === "danger-line",
              })),
              { label: "Bỏ chọn", onSelect: onClear },
            ]}
          />
        </span>
      </section>
      <div className="ui-bulk-pad" aria-hidden="true" />
    </>
  );
}
