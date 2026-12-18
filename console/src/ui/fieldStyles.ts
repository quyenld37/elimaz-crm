// Lớp Tailwind dùng chung của ô nhập, ô chọn, danh sách thả xuống (Task 704, thay mục "Ô nhập" của ui.css cũ; số đo
// theo DESIGN.md: ô cao h-field, viền edge, bo r, chữ 14). Tên `ui-*` đi kèm là mốc cho test và CSS màn cũ.
import { cn } from "./cn";

export const FLD = "ui-fld grid min-w-0 gap-1.25";
export const LBL = "ui-lbl font-body text-small leading-[1.3] font-medium text-label";
export const HINT = "ui-hint text-xs text-muted-foreground";
export const ERR = "ui-err text-xs font-medium text-buy";

/** Khung viền của ô (nhập, chọn, ngày): đỏ khi lỗi, xám khi khóa, nền xám khi chỉ đọc. */
export function inpBox(o: { error?: boolean; disabled?: boolean; readOnly?: boolean; extra?: string }): string {
  return cn(
    // Viền, nền, vòng focus như ô shadcn của theme mới (Task 719: mọi ô cùng một kiểu).
    "ui-inp relative flex min-h-field min-w-0 items-center gap-2 rounded-lg border border-input bg-background px-3 text-base text-ink",
    "focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50",
    o.error === true && "ui-inp-bad border-buy shadow-bad focus-within:border-buy focus-within:shadow-bad",
    o.disabled === true &&
      "ui-inp-off border-rule bg-surface text-muted-foreground has-disabled:bg-surface has-disabled:opacity-100",
    o.readOnly === true && "ui-inp-ro border-surface bg-surface",
    o.extra,
  );
}

/** Phần tử nhập thật nằm trong khung (input, textarea, nút mở của ô chọn). */
export const CTL =
  "ui-ctl h-full min-h-[calc(var(--field)-2px)] min-w-0 flex-1 truncate border-0 bg-transparent p-0 [font:inherit] text-inherit outline-0 placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-100";

export const PRE = "ui-pre border-r border-rule pr-2 text-small whitespace-nowrap text-muted-foreground";
export const AFF = "ui-aff text-small whitespace-nowrap text-muted-foreground";

/** Danh sách nổi (ô chọn, ô tìm chọn, menu): khung trắng bo 12, bóng, cuộn khi dài. */
export const POP =
  "ui-pop z-70 m-0 grid max-h-65 list-none gap-0.5 overflow-auto rounded-box border border-rule bg-paper p-1.5 shadow-pop";
export const OPT =
  "ui-opt flex min-h-tap cursor-pointer items-center justify-between gap-2 rounded-xs px-2.5 py-2 text-small outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:text-muted-foreground aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground";
export const OPT_ACTIVE = "ui-opt-act bg-surface";
export const OPT_META = "ui-opt-m text-xs text-muted-foreground";

// Select của shadcn theo DESIGN.md (mã gốc không sửa): ô cao 40/44 thay 32; danh sách tối đa 260px; mục cao 32, chữ 13,
// mục đang chọn đậm.
export const SEL_TRIGGER = "data-[size=default]:h-auto min-h-field px-3";
export const SEL_CONTENT = "max-h-[min(260px,var(--radix-select-content-available-height))]";
export const SEL_ITEM = "min-h-tap cursor-pointer rounded-xs py-2 pl-2.5 text-small data-[state=checked]:font-semibold";
