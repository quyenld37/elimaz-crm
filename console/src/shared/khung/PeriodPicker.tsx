// Ô chọn khoảng ngày của báo cáo: các kỳ bấm nhanh và khoảng tự chọn. Màn giữ kỳ trên địa chỉ (period.ts).
import { useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DateField, dayText } from "./DateField";
import { periodError, presetPeriod, type Period, type PeriodPreset } from "./period";

const QUICK: readonly { preset: PeriodPreset; label: string }[] = [
  { preset: "today", label: "Hôm nay" },
  { preset: "yesterday", label: "Hôm qua" },
  { preset: "7d", label: "7 ngày" },
  { preset: "14d", label: "14 ngày" },
  { preset: "30d", label: "30 ngày" },
  { preset: "month", label: "Tháng này" },
];

const DAY_TEXT = { from: "Từ ngày", to: "Đến ngày" } as const;

/** Một ngày hay một khoảng: "27/11/2026" hoặc "21/11/2026 – 27/11/2026". */
const rangeText = (from: string, to: string) => (from === to ? dayText(from) : `${dayText(from)} – ${dayText(to)}`);

export function PeriodPicker({
  period,
  today,
  onPick,
  onClear,
}: {
  period: Period;
  /** vnToday(new Date()) */
  today: string;
  onPick: (p: Period) => void;
  /** Về kỳ mặc định của màn. */
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ from: period.from, to: period.to });
  const problem = periodError(draft, today);
  const name = QUICK.find((q) => q.preset === period.preset)?.label;
  const range = rangeText(period.from, period.to);
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) setDraft({ from: period.from, to: period.to });
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" size="lg" className="max-w-full tabular-nums" aria-label="Khoảng ngày">
          <CalendarDays /> <span className="truncate">{name === undefined ? range : `${name}: ${range}`}</span>
          <ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-3 p-3">
        <div className="grid grid-cols-3 gap-2">
          {QUICK.map((q) => (
            <Button
              key={q.preset}
              variant={period.preset === q.preset ? "default" : "outline"}
              onClick={() => {
                onPick(presetPeriod(q.preset, today));
                setOpen(false);
              }}
            >
              {q.label}
            </Button>
          ))}
        </div>
        <form
          className="flex flex-col gap-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (problem !== null) return;
            onPick({ preset: "custom", ...draft });
            setOpen(false);
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            {(["from", "to"] as const).map((k) => (
              <div key={k} className="flex flex-col gap-1">
                <Label htmlFor={`ky-${k}`}>{DAY_TEXT[k]}</Label>
                <DateField
                  id={`ky-${k}`}
                  label={DAY_TEXT[k]}
                  max={today}
                  value={draft[k]}
                  onChange={(v) => {
                    setDraft({ ...draft, [k]: v });
                  }}
                />
              </div>
            ))}
          </div>
          {problem !== null && <p className="text-xs text-destructive">{problem}</p>}
          <div className="flex justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                onClear();
                setOpen(false);
              }}
            >
              Bỏ chọn
            </Button>
            <Button type="submit" variant="outline" disabled={problem !== null}>
              Xem khoảng này
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
