// Nút duy nhất của CRM (Task 562, mockup bộ component mục 1). Mỗi màn tối đa một nút "primary". Nút khóa phải nói lý do
// (`disabledReason`), không chỉ chuyển xám; nút đang chạy giữ nguyên bề rộng và không bấm lại được.
import { cn } from "./cn";
import { useId, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { Button as ShadButton, buttonVariants as shadcnButton } from "@/components/ui/button";
import { Spinner as ShadSpinner } from "@/components/ui/spinner";
import { Link } from "react-router";
import { Tip } from "./Tip";

export type ButtonVariant = "primary" | "secondary" | "danger" | "danger-line" | "text";

interface CommonProps {
  variant?: ButtonVariant;
  /** md: cao 40 (44 trên điện thoại); sm: cao 32. */
  size?: "md" | "sm";
  /** Đang chạy: khóa, hiện vòng quay, giữ bề rộng. `loadingLabel` là câu cho trình đọc màn hình, vd. "Đang lưu…". */
  loading?: boolean;
  loadingLabel?: string;
  /** Nút khóa vì sao; có chữ này thì nút khóa và câu hiện ngay cạnh. */
  disabledReason?: string;
  children: ReactNode;
}

export type ButtonProps = CommonProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className" | "style"> & {
    /** Có `to` thì là liên kết trong ứng dụng, trông như nút (onClick không áp dụng cho liên kết). */
    to?: string;
    /** Có `href` thì là liên kết ra ngoài (tel:, tệp, tab khác) trông như nút; `target="_blank"` tự thêm rel an toàn. */
    href?: string;
    target?: "_blank";
    download?: string;
  };

// Nút của CRM dựng trên Button của shadcn/ui (src/components/ui/button.tsx, Task 704). Tên biến thể cũ giữ nguyên cho
// màn; lớp `ui-btn*` là mốc cho test và CSS màn cũ, không mang kiểu. Mã gốc của shadcn không sửa: phần khác bản gốc
// theo apps/crm/DESIGN.md nằm ở đây (cao 40/44 thay 32, nút xóa nền đỏ đặc, nút viền đỏ, nút chữ chàm đậm gạch chân).
const VARIANT = {
  primary: "default",
  secondary: "outline",
  danger: "destructive",
  "danger-line": "outline",
  text: "link",
} as const;

const LOOK: Record<ButtonVariant, string> = {
  primary: "border-primary font-semibold hover:bg-primary-deep",
  secondary: "border-input",
  danger: "border-destructive bg-destructive text-destructive-foreground hover:bg-destructive hover:opacity-90",
  "danger-line": "border-destructive text-destructive hover:bg-danger-soft hover:text-destructive",
  text: "px-1.5 text-primary-deep underline underline-offset-3",
};

// Bản gốc: cao h-8/h-7, khóa thì bỏ bấm hẳn (pointer-events-none) nên con trỏ "cấm" không hiện; CRM giữ con trỏ đó.
const BASE =
  "relative max-w-full min-w-0 no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink focus-visible:ring-0 disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-45 active:not-aria-[haspopup]:translate-y-0";
const SIZE = {
  md: "h-auto min-h-field gap-1.5 px-4 text-sm",
  sm: "h-auto min-h-tap gap-1 px-2.75 text-small",
} as const;

/** Lớp CRM thêm trên Button của shadcn (không gồm lớp gốc của shadcn). */
function extraClass(variant: ButtonVariant, size: "md" | "sm", loading: boolean): string {
  return cn(
    "ui-btn",
    `ui-btn-${variant}`,
    size === "sm" && "ui-btn-sm",
    BASE,
    SIZE[size],
    LOOK[variant],
    loading && "ui-btn-loading disabled:cursor-progress",
  );
}

function buttonClass(variant: ButtonVariant, size: "md" | "sm", loading: boolean): string {
  return shadcnButton({
    variant: VARIANT[variant],
    size: size === "sm" ? "sm" : "default",
    className: extraClass(variant, size, loading),
  });
}

function shadSize(size: "md" | "sm"): "sm" | "default" {
  return size === "sm" ? "sm" : "default";
}

/** Lớp của nút theo biến thể, cho phần tử tự dựng trông như nút (nút mở menu). */
export function classesOf(variant: ButtonVariant, size: "md" | "sm" = "md"): string {
  return buttonClass(variant, size, false);
}

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  loadingLabel,
  disabledReason,
  disabled = false,
  to,
  href,
  target,
  download,
  children,
  type = "button",
  title,
  ...rest
}: ButtonProps) {
  const whyId = useId();
  const blocked = disabled || loading || disabledReason !== undefined;
  const body = (
    <>
      {loading && <Spinner className="absolute" />}
      <span className={cn("ui-btn-label min-w-0 truncate", loading && "ui-btn-label-hidden invisible")}>
        {children}
      </span>
      {loading && loadingLabel !== undefined && <span className="sr-only">{loadingLabel}</span>}
    </>
  );
  const asLink = (child: ReactElement) => (
    <Tip text={title}>
      <ShadButton asChild variant={VARIANT[variant]} size={shadSize(size)} className={extraClass(variant, size, false)}>
        {child}
      </ShadButton>
    </Tip>
  );
  if (to !== undefined && !blocked)
    return asLink(
      <Link to={to} aria-label={rest["aria-label"]}>
        {body}
      </Link>,
    );
  if (href !== undefined && !blocked)
    return asLink(
      <a
        href={href}
        target={target}
        rel={target === "_blank" ? "noreferrer noopener" : undefined}
        download={download}
        aria-label={rest["aria-label"]}
      >
        {body}
      </a>,
    );
  const button = (
    <ShadButton
      {...rest}
      type={type}
      variant={VARIANT[variant]}
      size={shadSize(size)}
      className={extraClass(variant, size, loading)}
      disabled={blocked}
      aria-busy={loading ? true : undefined}
      aria-describedby={disabledReason !== undefined ? whyId : rest["aria-describedby"]}
    >
      {body}
    </ShadButton>
  );
  if (disabledReason === undefined) return <Tip text={title}>{button}</Tip>;
  return (
    <span className="ui-btn-wrap inline-flex flex-col items-start gap-1">
      <Tip text={title}>{button}</Tip>
      <span className="ui-btn-why max-w-[28ch] text-xs text-muted-foreground" id={whyId}>
        {disabledReason}
      </span>
    </span>
  );
}

/** Nút chỉ có biểu tượng: bắt buộc có tên đọc được (`label`). */
export function IconButton({
  label,
  icon,
  ...rest
}: { label: string; icon: ReactNode } & Omit<ButtonProps, "children" | "aria-label">) {
  return (
    <Button {...rest} aria-label={label} title={label}>
      <span className="ui-icon inline-flex size-4" aria-hidden="true">
        {icon}
      </span>
    </Button>
  );
}

/** Vòng quay "đang chạy" (nút đang lưu, ô đang tải): Spinner của shadcn, ẩn với trình đọc màn hình (câu "Đang lưu…" do
 * `loadingLabel` của nút đọc). */
export function Spinner({ className }: { className?: string }) {
  return (
    <ShadSpinner
      role="presentation"
      aria-label={undefined}
      aria-hidden="true"
      className={cn("ui-spin size-3.5 flex-none motion-reduce:animate-none", className)}
    />
  );
}
