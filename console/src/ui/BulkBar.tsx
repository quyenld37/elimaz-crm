// Thanh thao tác hàng loạt (Task 569, mockup mục 4): hiện khi có dòng được chọn, nói số đã chọn, các việc chạy cho cả
// nhóm, Bỏ chọn. Nút khóa phải nói lý do (Button.disabledReason).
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
}

export function BulkBar({ count, noun, actions, onClear, busy = false }: BulkBarProps) {
  if (count <= 0) return null;
  return (
    <section className="ui-bulk" aria-label="Thao tác hàng loạt">
      <b aria-live="polite">{`${String(count)} ${noun} đã chọn`}</b>
      {actions.map((a) => (
        <Button
          key={a.label}
          size="sm"
          variant={a.variant ?? "secondary"}
          disabled={busy}
          disabledReason={a.disabledReason}
          onClick={a.onClick}
        >
          {a.label}
        </Button>
      ))}
      <span className="ui-bulk-clear">
        <Button size="sm" variant="text" disabled={busy} onClick={onClear}>
          Bỏ chọn
        </Button>
      </span>
    </section>
  );
}
