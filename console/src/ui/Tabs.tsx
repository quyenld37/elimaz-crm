// Thẻ (Task 569, mockup mục 8): đổi nhóm xem trong cùng một trang ("Đang dùng 24", "Đã ngừng 3"). Bàn phím: ← → đổi
// thẻ (bỏ thẻ khóa, vòng tròn), Home/End về đầu/cuối; chỉ thẻ đang chọn nằm trong thứ tự Tab.
import { useEffect, useId, useRef } from "react";
import { Count } from "./Display";
import type { Tone } from "./statusTone";

export interface TabItem {
  key: string;
  label: string;
  count?: number;
  disabled?: boolean;
  /** Chấm màu trước chữ, cùng màu chip trạng thái của tab (ux-1612 chiến dịch). */
  tone?: Tone;
}

export interface TabsProps {
  /** Tên nhóm thẻ cho trình đọc màn hình. */
  label: string;
  tabs: readonly TabItem[];
  value: string;
  onChange: (key: string) => void;
}

export function Tabs({ label, tabs, value, onChange }: TabsProps) {
  const base = useId();
  const box = useRef<HTMLDivElement>(null);
  // Hàng tab cuộn ngang (điện thoại): đưa tab đang chọn vào khung, chỉ cuộn hàng tab, không cuộn trang (ux-0312).
  useEffect(() => {
    const el = box.current;
    const tab = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el === null || tab === null || tab === undefined) return;
    const left = tab.offsetLeft - el.offsetLeft;
    if (left < el.scrollLeft || left + tab.offsetWidth > el.scrollLeft + el.clientWidth) {
      el.scrollLeft = Math.max(0, left - 16);
    }
  }, [value]);
  const usable = tabs.filter((t) => t.disabled !== true);
  function onKey(e: React.KeyboardEvent, key: string) {
    const at = usable.findIndex((t) => t.key === key);
    let next: TabItem | undefined;
    if (e.key === "ArrowRight") next = usable[(at + 1) % usable.length];
    else if (e.key === "ArrowLeft") next = usable[(at - 1 + usable.length) % usable.length];
    else if (e.key === "Home") next = usable[0];
    else if (e.key === "End") next = usable[usable.length - 1];
    else return;
    e.preventDefault();
    if (next !== undefined) {
      onChange(next.key);
      document.getElementById(`${base}-${next.key}`)?.focus();
    }
  }
  return (
    <div className="ui-tabs" role="tablist" aria-label={label} ref={box}>
      {tabs.map((t) => {
        const on = t.key === value;
        return (
          <button
            key={t.key}
            id={`${base}-${t.key}`}
            type="button"
            role="tab"
            className={on ? "ui-tab ui-tab-on" : "ui-tab"}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            disabled={t.disabled}
            onClick={() => {
              onChange(t.key);
            }}
            onKeyDown={(e) => {
              onKey(e, t.key);
            }}
          >
            {t.tone !== undefined && <span className={`ui-dot ui-dot-${t.tone}`} aria-hidden="true" />}
            {t.label}
            {t.count !== undefined && (
              <>
                {" "}
                <Count n={t.count} />
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
