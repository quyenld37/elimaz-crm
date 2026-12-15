// Hộp thoại và khung bên (Task 568, rà UI 29/11 bản 2, mockup bo-component mục 6; HV24, HV25). Một nền chung cho
// Dialog, FormDialog và Drawer: dưới 760px (CSS) mọi hộp thành tấm trượt từ đáy, nút to hết bề ngang.
// Esc và bấm nền chỉ đóng khi không `busy` (đang lưu) và không `dirty` (có chữ chưa lưu). Bẫy phím Tab trong hộp,
// trả focus về chỗ cũ khi đóng; hộp mở chồng lên nhau thì chỉ hộp trên cùng nhận Esc.
import { useEffect, useId, useRef, type SyntheticEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type DialogTone = "plain" | "info" | "warn" | "danger";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const TRASH = (
  <svg
    className="ui-trash"
    viewBox="0 0 16 16"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.6 9h6.8L12 4M6.5 6.5v4M9.5 6.5v4" />
  </svg>
);
// Hộp xóa dùng thùng rác (mockup bộ component mục 6), không dùng "!" như hộp cảnh báo.
const ICON: Record<DialogTone, ReactNode> = { plain: "", info: "?", warn: "!", danger: TRASH };

/** Chồng các lớp đang mở: chỉ lớp trên cùng nhận Esc và Tab. */
const stack: symbol[] = [];
/** Giá trị overflow của trang trước khi hộp đầu tiên mở (nhiều hộp chồng nhau chỉ khóa và trả một lần). */
let savedOverflow = "";

export interface OverlayProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Đang lưu: khóa mọi đường đóng bằng Esc, bấm nền, ✕. */
  busy?: boolean;
  /** Có chữ chưa lưu: Esc và bấm nền không đóng (✕ do bên gọi tự hỏi). */
  dirty?: boolean;
  /** Mô tả ngắn cho trình đọc màn hình (id của phần tử trong children). */
  describedBy?: string;
  role?: "dialog" | "alertdialog";
  /** Hiện nút ✕ ở đầu hộp (mặc định có, trừ hộp xác nhận). */
  closeButton?: boolean;
  onCloseClick?: () => void;
  onSubmit?: () => void;
  kind: "dialog" | "drawer";
  tone: DialogTone;
  /** Hộp rộng (tới 1080px) cho màn chi tiết có bảng, thay cho khung bên phải hẹp. */
  wide?: boolean;
}

export function Overlay({
  open,
  onClose,
  title,
  children,
  footer,
  busy = false,
  dirty = false,
  describedBy,
  role = "dialog",
  closeButton = true,
  onCloseClick,
  onSubmit,
  kind,
  tone,
  wide = false,
}: OverlayProps) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  const lockedRef = useRef(false);
  useEffect(() => {
    closeRef.current = onClose;
    lockedRef.current = busy || dirty;
  });

  useEffect(() => {
    if (!open) return;
    const me = Symbol("overlay");
    if (stack.length === 0) {
      savedOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    stack.push(me);
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const el = panel.current;
    const first = el?.querySelector<HTMLElement>("[data-autofocus]") ?? el?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? el)?.focus();
    function onKey(e: KeyboardEvent) {
      if (stack[stack.length - 1] !== me) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (!lockedRef.current) closeRef.current();
        return;
      }
      if (e.key !== "Tab" || el === null) return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const head = items[0];
      const tail = items[items.length - 1];
      if (head === undefined || tail === undefined) return;
      if (e.shiftKey && (document.activeElement === head || document.activeElement === el)) {
        e.preventDefault();
        tail.focus();
      } else if (!e.shiftKey && document.activeElement === tail) {
        e.preventDefault();
        head.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const at = stack.indexOf(me);
      if (at >= 0) stack.splice(at, 1);
      if (stack.length === 0) document.body.style.overflow = savedOverflow;
      if (before?.isConnected === true) before.focus();
    };
  }, [open]);

  if (!open) return null;
  const inner = (
    <>
      <div className="ui-dlg-h">
        {tone !== "plain" && (
          <span className={`ui-dlg-ic ui-dlg-ic-${tone}`} aria-hidden="true">
            {ICON[tone]}
          </span>
        )}
        <b id={titleId} className="ui-dlg-title">
          {title}
        </b>
        {closeButton && (
          <button
            type="button"
            className="ui-dlg-x"
            aria-label="Đóng"
            disabled={busy}
            onClick={onCloseClick ?? onClose}
          >
            ✕
          </button>
        )}
      </div>
      <div className={tone === "plain" ? "ui-dlg-b ui-dlg-b-full" : "ui-dlg-b"}>{children}</div>
      {footer !== undefined && <div className="ui-dlg-f">{footer}</div>}
    </>
  );
  function submit(e: SyntheticEvent) {
    e.preventDefault();
    onSubmit?.();
  }
  return createPortal(
    <div
      className={`ui-scrim ui-scrim-${kind}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !lockedRef.current) onClose();
      }}
    >
      <div
        ref={panel}
        className={`ui-panel ui-panel-${kind}${wide ? " ui-panel-wide" : ""}`}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        aria-busy={busy ? true : undefined}
        tabIndex={-1}
      >
        <div className="ui-grab" aria-hidden="true" />
        {onSubmit !== undefined ? (
          <form className="ui-panel-form" onSubmit={submit} noValidate>
            {inner}
          </form>
        ) : (
          inner
        )}
      </div>
    </div>,
    document.body,
  );
}

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Biểu tượng đầu hộp; "plain" không có biểu tượng (hộp có form). */
  tone?: DialogTone;
  children: ReactNode;
  /** Hàng nút cuối hộp: nút phụ trước, nút chính cuối (bên phải; trên điện thoại nút chính nằm trên). */
  footer?: ReactNode;
  busy?: boolean;
  dirty?: boolean;
  describedBy?: string;
  role?: "dialog" | "alertdialog";
  closeButton?: boolean;
  /** Hộp rộng cho màn chi tiết (bảng, nhiều cột). */
  wide?: boolean;
}

export function Dialog({ tone = "plain", closeButton, ...rest }: DialogProps) {
  return <Overlay {...rest} kind="dialog" tone={tone} closeButton={closeButton ?? tone === "plain"} />;
}

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  busy?: boolean;
  dirty?: boolean;
}

/** Khung bên phải: xem nhanh và làm việc theo danh sách mà không mất chỗ đang xem. Dưới 760px thành tấm trượt. */
export function Drawer(props: DrawerProps) {
  return <Overlay {...props} kind="drawer" tone="plain" />;
}
