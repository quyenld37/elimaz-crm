// Thẻ (Task 569, mockup mục 8): đổi nhóm xem trong cùng một trang ("Đang dùng 24", "Đã ngừng 3"). Bàn phím: ← → đổi
// thẻ (bỏ thẻ khóa, vòng tròn), Home/End về đầu/cuối; chỉ thẻ đang chọn nằm trong thứ tự Tab.
import { Tabs as ShadTabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "./cn";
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
  /** sm: hàng tab nhỏ trong một khối (khung soạn tin: chữ 12, cao 24, không vạch dưới cả hàng). */
  size?: "md" | "sm";
  /** Các tab chia đều bề ngang, chữ giữa (khung phải của Hộp chat, mockup ux-1612). */
  fill?: boolean;
}

const DOT: Record<string, string> = {
  success: "bg-success",
  attention: "bg-warn",
  new: "bg-primary",
  current: "bg-ink",
  danger: "bg-buy",
  off: "bg-edge",
};

export function Tabs({ label, tabs, value, onChange, size = "md", fill = false }: TabsProps) {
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
    // Tabs của shadcn/ui, kiểu "line" (Task 704), theo mockup ux-1612 (m-tabs): cách nhau 24, tab đang chọn chữ chàm vạch
    // chàm dưới, số đếm viên xám. Chỉ có hàng tab (nội dung do màn vẽ), nên không gắn aria-controls.
    <ShadTabs value={value} onValueChange={onChange} activationMode="manual" className="ui-tabs-root min-w-0 gap-0">
      <TabsList
        variant="line"
        ref={box}
        aria-label={label}
        className={cn(
          "ui-tabs h-auto w-full justify-start gap-6 overflow-x-auto rounded-none border-b border-rule p-0 [scrollbar-width:none] max-md:pr-6 max-md:mask-[linear-gradient(to_right,#000_calc(100%-32px),transparent)]",
          size === "sm" && "w-auto gap-3.5 border-b-0 max-md:pr-0 max-md:mask-none",
          fill && "gap-0 max-md:pr-0 max-md:mask-none",
        )}
      >
        {tabs.map((t) => {
          const on = t.key === value;
          return (
            <TabsTrigger
              key={t.key}
              value={t.key}
              id={`${base}-${t.key}`}
              aria-controls={undefined}
              tabIndex={on ? 0 : -1}
              disabled={t.disabled}
              onKeyDown={(e) => {
                onKey(e, t.key);
              }}
              className={cn(
                "ui-tab min-h-field flex-none rounded-none border-0 px-0.5 font-body text-sm font-normal text-label data-active:font-semibold data-active:text-primary",
                "group-data-horizontal/tabs:after:bottom-0 after:bg-primary",
                "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed",
                "[&_.ui-count]:bg-surface-strong [&_.ui-count]:text-xs",
                size === "sm" &&
                  "min-h-6 pb-1 text-xs font-medium data-active:font-medium data-active:text-title after:bg-ink",
                fill && "min-h-12 flex-1",
                on && "ui-tab-on",
              )}
            >
              {t.tone !== undefined && (
                <span
                  className={cn(`ui-dot ui-dot-${t.tone}`, "inline-block size-2 rounded-full", DOT[t.tone])}
                  aria-hidden="true"
                />
              )}
              {t.label}
              {t.count !== undefined && (
                <>
                  {" "}
                  <Count n={t.count} />
                </>
              )}
            </TabsTrigger>
          );
        })}
      </TabsList>
    </ShadTabs>
  );
}
