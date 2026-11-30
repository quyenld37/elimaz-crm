// Nút duy nhất của CRM (Task 562, mockup bộ component mục 1). Mỗi màn tối đa một nút "primary". Nút khóa phải nói lý do
// (`disabledReason`), không chỉ chuyển xám; nút đang chạy giữ nguyên bề rộng và không bấm lại được.
import { useId, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Link } from "react-router";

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

function classes(variant: ButtonVariant, size: "md" | "sm", loading: boolean): string {
  return ["ui-btn", `ui-btn-${variant}`, size === "sm" ? "ui-btn-sm" : "", loading ? "ui-btn-loading" : ""]
    .filter((c) => c !== "")
    .join(" ");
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
  ...rest
}: ButtonProps) {
  const whyId = useId();
  const blocked = disabled || loading || disabledReason !== undefined;
  const body = (
    <>
      {loading && <span className="ui-spin" aria-hidden="true" />}
      <span className={loading ? "ui-btn-label ui-btn-label-hidden" : "ui-btn-label"}>{children}</span>
      {loading && loadingLabel !== undefined && <span className="sr-only">{loadingLabel}</span>}
    </>
  );
  if (to !== undefined && !blocked) {
    return (
      <Link className={classes(variant, size, false)} to={to} aria-label={rest["aria-label"]}>
        {body}
      </Link>
    );
  }
  if (href !== undefined && !blocked) {
    return (
      <a
        className={classes(variant, size, false)}
        href={href}
        target={target}
        rel={target === "_blank" ? "noreferrer noopener" : undefined}
        download={download}
        aria-label={rest["aria-label"]}
      >
        {body}
      </a>
    );
  }
  const button = (
    <button
      {...rest}
      type={type}
      className={classes(variant, size, loading)}
      disabled={blocked}
      aria-busy={loading ? true : undefined}
      aria-describedby={disabledReason !== undefined ? whyId : rest["aria-describedby"]}
    >
      {body}
    </button>
  );
  if (disabledReason === undefined) return button;
  return (
    <span className="ui-btn-wrap">
      {button}
      <span className="ui-btn-why xs" id={whyId}>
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
      <span className="ui-icon" aria-hidden="true">
        {icon}
      </span>
    </Button>
  );
}
