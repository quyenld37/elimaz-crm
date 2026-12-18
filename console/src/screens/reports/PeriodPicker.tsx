// Chọn kỳ báo cáo (Task 239, M6-16; mockup tong-quan.html: .period, trạng thái A, C). Năm lựa chọn; Tùy chọn mở hai ô
// ngày và nút Xem; quá 366 ngày hay ngày tương lai khóa nút Xem và nói rõ lý do (luật ở period.ts).
import { useState } from "react";
import { Button, CTL, DateInput, inpBox, Segmented } from "../../ui";
import { periodError, presetPeriod, type Period, type PeriodPreset } from "./period";

const OPTIONS: readonly { preset: PeriodPreset; label: string }[] = [
  { preset: "today", label: "Hôm nay" },
  { preset: "yesterday", label: "Hôm qua" },
  { preset: "7d", label: "7 ngày" },
  { preset: "14d", label: "14 ngày" },
  { preset: "30d", label: "30 ngày" },
  { preset: "month", label: "Tháng này" },
  { preset: "custom", label: "Tùy chọn" },
];

export interface PeriodPickerProps {
  value: Period;
  /** Hôm nay theo giờ Việt Nam (YYYY-MM-DD). */
  today: string;
  onChange: (p: Period) => void;
  /** Đang tải: khóa mọi nút. */
  disabled?: boolean;
  /** Có nút 14 ngày, 30 ngày (Task 701, chỉ Báo cáo bán chạy). */
  longer?: boolean;
}

const LONGER: ReadonlySet<PeriodPreset> = new Set(["14d", "30d"]);

export function PeriodPicker({ value, today, onChange, disabled = false, longer = false }: PeriodPickerProps) {
  const options = OPTIONS.filter((o) => longer || !LONGER.has(o.preset) || o.preset === value.preset);
  const [editing, setEditing] = useState(value.preset === "custom");
  const [draft, setDraft] = useState({ from: value.from, to: value.to });
  const error = periodError(draft, today);
  const customOn = editing || value.preset === "custom";

  const pick = (preset: PeriodPreset) => {
    if (preset === "custom") {
      setEditing(true);
      return;
    }
    setEditing(false);
    onChange(presetPeriod(preset, today));
  };

  return (
    <div className="stack-sm">
      <Segmented
        label="Chọn kỳ"
        value={customOn ? "custom" : value.preset}
        options={options.map((o) => ({ value: o.preset, label: o.label, disabled }))}
        onChange={(v) => {
          const o = options.find((x) => x.preset === v);
          if (o !== undefined) pick(o.preset);
        }}
      />
      {customOn && (
        <div className="period">
          <div className="dates">
            <span className={inpBox({ error: error !== null, disabled })}>
              <DateInput
                className={CTL}
                aria-label="Từ ngày"
                value={draft.from}
                max={today}
                disabled={disabled}
                onChange={(v) => {
                  setDraft({ ...draft, from: v });
                }}
              />
            </span>
            <span className="muted">→</span>
            <span className={inpBox({ error: error !== null, disabled })}>
              <DateInput
                className={CTL}
                aria-label="Đến ngày"
                value={draft.to}
                max={today}
                disabled={disabled}
                onChange={(v) => {
                  setDraft({ ...draft, to: v });
                }}
              />
            </span>
            <Button
              variant="primary"
              disabled={disabled || error !== null}
              onClick={() => {
                onChange({ preset: "custom", from: draft.from, to: draft.to });
              }}
            >
              Xem
            </Button>
          </div>
          {error !== null && <p className="field-err">{error}</p>}
        </div>
      )}
    </div>
  );
}
