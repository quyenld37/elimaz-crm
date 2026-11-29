// Hộp có form (Task 568, HV24): form tối đa 5 ô mở trong hộp; dài hơn dùng trang riêng có thanh Lưu dính đáy.
import type { ReactNode } from "react";
import { Button } from "./Button";
import { Overlay } from "./Dialog";
import { ask } from "./dialogHost";

export interface FormDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Chạy khi bấm nút chính hoặc Enter. Bên gọi tự kiểm lỗi từng ô và tự đóng hộp khi lưu xong. */
  onSubmit: () => void;
  submitLabel: string;
  cancelLabel?: string;
  /** Nút chính dạng nguy hiểm (hủy, xóa) cho thao tác không hoàn tác. Mặc định "primary". */
  submitVariant?: "primary" | "danger";
  /** Câu lý do khi nút chính khóa (vd. "Nhập tên nhà cung cấp"). */
  submitDisabledReason?: string;
  busy?: boolean;
  /** Có chữ chưa lưu: ✕ và Hủy hỏi "Bỏ thay đổi chưa lưu?" trước khi đóng. */
  dirty?: boolean;
  /** Form tối đa 5 ô (HV24); dài hơn dùng trang riêng có thanh Lưu dính đáy. */
  children: ReactNode;
}

export function FormDialog({
  open,
  onClose,
  title,
  onSubmit,
  submitLabel,
  cancelLabel = "Hủy",
  submitVariant = "primary",
  submitDisabledReason,
  busy = false,
  dirty = false,
  children,
}: FormDialogProps) {
  async function tryClose() {
    if (busy) return;
    if (dirty) {
      const pick = await ask({
        title: "Bỏ thay đổi chưa lưu?",
        tone: "warn",
        actions: [
          { value: "stay", label: "Ở lại", variant: "secondary" },
          { value: "drop", label: "Bỏ thay đổi", variant: "danger-line" },
        ],
      });
      if (pick !== "drop") return;
    }
    onClose();
  }
  return (
    <Overlay
      open={open}
      onClose={onClose}
      onCloseClick={() => void tryClose()}
      title={title}
      busy={busy}
      dirty={dirty}
      onSubmit={onSubmit}
      kind="dialog"
      tone="plain"
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={() => void tryClose()}>
            {cancelLabel}
          </Button>
          <Button
            variant={submitVariant}
            type="submit"
            loading={busy}
            loadingLabel="Đang lưu…"
            disabledReason={submitDisabledReason}
          >
            {submitLabel}
          </Button>
        </>
      }
    >
      {children}
    </Overlay>
  );
}
