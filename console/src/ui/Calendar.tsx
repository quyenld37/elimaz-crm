// Lịch chọn ngày của ô ngày (thay lịch gốc của trình duyệt, chủ shop 12/12) = Calendar của shadcn/ui (react-day-picker,
// Task 704). Tuần bắt đầu thứ Hai, chữ tiếng Việt, ngày ngoài min/max khóa, thêm hàng Xóa / Hôm nay của CRM. Phím do
// react-day-picker lo: mũi tên đổi ngày, PageUp/PageDown đổi tháng, Enter chọn. Giá trị "YYYY-MM-DD".
import { vi } from "react-day-picker/locale";
import { Button } from "@/components/ui/button";
import { Calendar as ShadCalendar } from "@/components/ui/calendar";

/** Tên thứ theo mockup (T2…CN); getDay(): 0 là Chủ nhật. */
const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (d: Date) => `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** "YYYY-MM-DD" → ngày theo giờ máy (lịch chỉ dùng phần ngày). */
const toDate = (iso: string) => {
  const [y = 0, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const dmy = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String(d.getFullYear())}`;

/** Ngày hôm nay theo giờ Việt Nam, "YYYY-MM-DD". */
export function todayIso(now: Date = new Date()): string {
  const vn = new Date(now.getTime() + 7 * 3_600_000);
  return `${String(vn.getUTCFullYear())}-${pad(vn.getUTCMonth() + 1)}-${pad(vn.getUTCDate())}`;
}

export interface CalendarProps {
  value: string;
  min?: string | undefined;
  max?: string | undefined;
  onPick: (day: string) => void;
}

export function Calendar({ value, min, max, onPick }: CalendarProps) {
  const today = todayIso();
  const selected = value !== "" ? toDate(value) : undefined;
  const hasMin = min !== undefined && min !== "";
  const hasMax = max !== undefined && max !== "";
  const outOfRange = (hasMin && today < min) || (hasMax && today > max);
  return (
    <div className="ui-cal grid gap-1 font-body text-ink">
      <ShadCalendar
        mode="single"
        // Bấm lại ngày đang chọn vẫn là chọn ngày đó (không bỏ chọn); làm trống dùng nút Xóa.
        required
        locale={vi}
        weekStartsOn={1}
        autoFocus
        selected={selected}
        defaultMonth={selected ?? toDate(today)}
        disabled={[...(hasMin ? [{ before: toDate(min) }] : []), ...(hasMax ? [{ after: toDate(max) }] : [])]}
        // Lịch gốc đánh dấu hôm nay theo giờ máy; CRM theo giờ Việt Nam.
        today={toDate(today)}
        labels={{
          labelDayButton: (d) => dmy(d),
          labelPrevious: () => "Tháng trước",
          labelNext: () => "Tháng sau",
        }}
        formatters={{
          formatCaption: (d) => `Tháng ${String(d.getMonth() + 1)}, ${String(d.getFullYear())}`,
          formatWeekdayName: (d) => WEEKDAYS[d.getDay()] ?? "",
        }}
        onSelect={(d) => {
          onPick(toIso(d));
        }}
        className="p-0 [--cell-size:--spacing(8.5)] max-md:[--cell-size:--spacing(11)]"
      />
      <div className="ui-cal-f flex justify-between border-t border-rule pt-2">
        <Button
          variant="link"
          size="sm"
          className="px-1.5 text-primary-deep"
          onClick={() => {
            onPick("");
          }}
        >
          Xóa
        </Button>
        <Button
          variant="link"
          size="sm"
          className="px-1.5 text-primary-deep"
          disabled={outOfRange}
          onClick={() => {
            onPick(today);
          }}
        >
          Hôm nay
        </Button>
      </div>
    </div>
  );
}
