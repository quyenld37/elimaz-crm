// Hộp thoại và khung bên (Task 568, rà UI 29/11 bản 2, mockup bo-component mục 6; HV24, HV25). Một nền chung cho
// Dialog, FormDialog và Drawer: dưới 760px (CSS) mọi hộp thành tấm trượt từ đáy, nút to hết bề ngang.
// Esc và bấm nền chỉ đóng khi không `busy` (đang lưu) và không `dirty` (có chữ chưa lưu). Bẫy phím Tab trong hộp,
// trả focus về chỗ cũ khi đóng; hộp mở chồng lên nhau thì chỉ hộp trên cùng nhận Esc.
import { Button as ShadButton } from "@/components/ui/button";
import { XIcon } from "lucide-react";
import { useId, useRef, type SyntheticEvent, type ReactNode } from "react";
import { Dialog as ShadDialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "./cn";
import { useIsPhone } from "./useIsPhone";

export type DialogTone = "plain" | "info" | "warn" | "danger";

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
  /** Không có thanh tiêu đề riêng: nội dung tự vẽ đầu (PageHeader + DialogCloseX); tiêu đề chỉ cho trình đọc màn hình. */
  headless?: boolean;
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
  headless = false,
}: OverlayProps) {
  const titleId = useId();
  const phone = useIsPhone();
  const locked = busy || dirty;
  // Đóng hộp thì focus về chỗ đang đứng lúc mở (màn không dùng DialogTrigger nên Radix không biết nút mở).
  const before = useRef<HTMLElement | null>(null);

  const Title = kind === "drawer" ? SheetTitle : DialogTitle;
  const header = headless ? (
    <Title id={titleId} className="sr-only">
      {title}
    </Title>
  ) : (
    <div className="ui-dlg-h flex items-center gap-3 border-b border-rule px-5 py-4">
      {tone !== "plain" && (
        <span
          className={cn(
            `ui-dlg-ic ui-dlg-ic-${tone}`,
            "flex size-8 flex-none items-center justify-center rounded-full bg-ink font-body text-md leading-none font-bold text-paper",
            tone === "danger" && "bg-buy",
          )}
          aria-hidden="true"
        >
          {ICON[tone]}
        </span>
      )}
      <Title
        id={titleId}
        className="ui-dlg-title min-w-0 flex-1 font-display text-xl leading-[1.3] font-bold wrap-anywhere text-title"
      >
        {title}
      </Title>
      {closeButton && (
        <ShadButton
          variant="outline"
          size="icon-sm"
          className="ui-dlg-x ml-auto flex-none rounded-lg border-rule text-label focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink focus-visible:ring-0 disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-100 disabled:text-muted-foreground"
          aria-label="Đóng"
          disabled={busy}
          onClick={onCloseClick ?? onClose}
        >
          <XIcon aria-hidden="true" />
        </ShadButton>
      )}
    </div>
  );
  const inner = (
    <>
      {header}
      <div
        className={cn(
          "ui-dlg-b grid min-h-0 gap-2.5 overflow-y-auto text-small text-label",
          tone === "plain" ? "ui-dlg-b-full px-4.5 py-3" : "pt-1 pr-4.5 pb-3.5 pl-4.5 md:pl-15.5",
          kind === "drawer" && "flex-1 px-4 py-3",
          headless && "block flex-1 overflow-x-hidden px-4 pt-4 pb-6 md:p-6",
        )}
      >
        {children}
      </div>
      {footer !== undefined && (
        <div
          className={cn(
            "ui-dlg-f flex flex-col-reverse flex-wrap items-center justify-end gap-2 bg-paper px-4 pt-2.5 pb-4 md:flex-row md:border-t md:border-rule md:px-5 md:py-3",
            "[&_.ui-btn]:min-w-24 max-md:[&_.ui-btn]:w-full max-md:[&_.ui-btn-wrap]:w-full md:[&_.ui-btn-wrap]:contents",
            "[&_.ui-btn-why]:-order-1 [&_.ui-btn-why]:mr-auto [&_.ui-btn-why]:max-w-none [&_.ui-btn-why]:text-small",
          )}
        >
          {footer}
        </div>
      )}
    </>
  );
  function submit(e: SyntheticEvent) {
    e.preventDefault();
    onSubmit?.();
  }
  const body = (
    <>
      {!headless && <div className="ui-grab mx-auto mt-2 h-1 w-9 rounded-xs bg-rule md:hidden" aria-hidden="true" />}
      {onSubmit !== undefined ? (
        <form className="ui-panel-form flex min-h-0 flex-col" onSubmit={submit} noValidate>
          {inner}
        </form>
      ) : (
        inner
      )}
    </>
  );
  // Dialog, Sheet của shadcn/ui (Task 704): Radix lo khóa cuộn trang, giữ focus trong hộp, Esc và bấm nền đóng (trừ khi
  // đang lưu hay còn thay đổi chưa lưu), xếp chồng hộp, trả focus về chỗ cũ. Ô `data-autofocus` được focus trước.
  const shared = {
    role,
    "aria-modal": true,
    "aria-describedby": describedBy,
    "aria-busy": busy ? true : undefined,
    // Bấm nền: Radix đóng hộp; đang lưu hay còn thay đổi chưa lưu thì chặn.
    onPointerDownOutside: (e: Event) => {
      if (locked) e.preventDefault();
    },
    onCloseAutoFocus: (e: Event) => {
      e.preventDefault();
      if (before.current?.isConnected === true) before.current.focus();
      before.current = null;
    },
    onOpenAutoFocus: (e: Event) => {
      // Lúc này focus chưa vào hộp: nhớ chỗ cũ để trả lại khi đóng.
      before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const box = e.currentTarget;
      const first = box instanceof HTMLElement ? box.querySelector<HTMLElement>("[data-autofocus]") : null;
      // Hộp chi tiết (headless) không có ô nhập đầu: focus vào hộp, không vào nút đầu tiên (vd. "Từ chối"),
      // để Enter lỡ tay không đổi bản ghi.
      const target = first ?? (headless && box instanceof HTMLElement ? box : null);
      if (target !== null) {
        e.preventDefault();
        target.focus();
      }
    },
  } as const;
  const onOpenChange = (next: boolean) => {
    if (!next && !locked) onClose();
  };
  const panel = cn(
    `ui-panel ui-panel-${kind}`,
    "flex max-h-[88dvh] flex-col gap-0 overflow-hidden rounded-t-card bg-paper p-0 pb-[env(safe-area-inset-bottom,0)] font-body text-sm text-ink shadow-pop ring-0 focus:outline-none",
  );
  if (kind === "drawer")
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          {...shared}
          side={phone ? "bottom" : "right"}
          showCloseButton={false}
          className={cn(panel, "md:max-h-none md:w-[min(360px,88%)] md:max-w-none md:rounded-l-box md:rounded-r-none")}
        >
          {body}
        </SheetContent>
      </Sheet>
    );
  return (
    <ShadDialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...shared}
        showCloseButton={false}
        className={cn(
          panel,
          "max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0",
          "md:max-h-[calc(100dvh-40px)] md:w-[calc(100%-40px)] md:max-w-110 md:rounded-box",
          wide && "ui-panel-wide md:max-w-270",
          headless &&
            "max-md:h-dvh max-md:max-h-none max-md:rounded-none md:top-10 md:max-h-[calc(100dvh-80px)] md:translate-y-0",
        )}
      >
        {body}
      </DialogContent>
    </ShadDialog>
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

export interface DetailDialogProps {
  open: boolean;
  onClose: () => void;
  /** Tên bản ghi cho trình đọc màn hình; chữ thấy được do nội dung vẽ (PageHeader). */
  title: string;
  children: ReactNode;
  busy?: boolean;
}

/**
 * Chi tiết một bản ghi mở ngay trên danh sách (Task 714, DESIGN.md "Chi tiết mở bằng hộp thoại"): hộp rộng tới 1080px,
 * điện thoại tràn màn. Không có thanh tiêu đề riêng: đầu hộp là PageHeader của nội dung, nút đóng là `DialogCloseX`.
 */
export function DetailDialog(props: DetailDialogProps) {
  return <Overlay {...props} kind="dialog" tone="plain" wide headless />;
}

/** Nút ✕ của `DetailDialog` (qua `DetailHead`). Tên "Đóng hộp": màn chi tiết có thể có nút "Đóng" riêng (đóng CTV). */
export function DialogCloseX() {
  return (
    <DialogClose asChild>
      <ShadButton
        variant="outline"
        size="icon-sm"
        className="ui-dlg-x flex-none rounded-lg border-rule text-label focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink focus-visible:ring-0"
        aria-label="Đóng hộp"
      >
        <XIcon aria-hidden="true" />
      </ShadButton>
    </DialogClose>
  );
}

/**
 * Đầu của nội dung trong `DetailDialog`: PageHeader của màn (truyền làm children) và nút ✕ đứng riêng góc phải. Điện
 * thoại: hàng nút của PageHeader xuống dưới tên để tên đủ chỗ (chủ shop chốt 17/12, mockup ux-1712-chi-tiet).
 */
export function DetailHead({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 max-md:[&_.ui-ph-acts]:col-start-1 max-md:[&_.ui-ph-acts]:row-start-3 max-md:[&_.ui-ph-acts]:justify-start max-md:[&_.ui-ph-row]:grid-cols-1">
      <div className="min-w-0 flex-1">{children}</div>
      <DialogCloseX />
    </div>
  );
}
