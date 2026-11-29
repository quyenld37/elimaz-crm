// Thẻ (Task 569, mockup mục 8): đổi nhóm xem trong cùng một trang ("Đang dùng 24", "Đã ngừng 3"). Bàn phím: ← → đổi
// thẻ (bỏ thẻ khóa, vòng tròn), Home/End về đầu/cuối; chỉ thẻ đang chọn nằm trong thứ tự Tab.
import { useId } from "react";
import { Count } from "./Display";

export interface TabItem {
  key: string;
  label: string;
  count?: number;
  disabled?: boolean;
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
    <div className="ui-tabs" role="tablist" aria-label={label}>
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
