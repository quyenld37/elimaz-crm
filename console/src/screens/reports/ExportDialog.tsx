// Khung chung của hai hộp xuất (Task 241, M6-18): "Xuất danh sách sản phẩm" và "Xuất danh sách khách". Hộp có nút Hủy /
// Xuất; xuất xong hiện "Đang tạo tệp, xem ở Tệp xuất" kèm "Mở Tệp xuất" và nút Đóng; lỗi của lần gửi hiện dưới ô.
import { useState, type ReactNode } from "react";
import { Button, Dialog } from "../../ui";
import { EXPORTS_PATH } from "./ExportButton";
import { RunNotice } from "./RunNotice";

export interface ExportDialogProps {
  title: string;
  /** Đang gửi hay dữ liệu chưa hợp lệ: khóa nút Xuất. */
  disabled: boolean;
  /** Lỗi của lần gửi cuối (câu tiếng Việt). */
  error: string | null;
  /** Đã gửi xong (máy nhận yêu cầu). */
  done: boolean;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}

export function ExportDialog({ title, disabled, error, done, onSubmit, onClose, children }: ExportDialogProps) {
  return (
    <Dialog
      open
      title={title}
      closeButton
      onClose={onClose}
      footer={
        <>
          {!done && (
            <Button onClick={onClose}>Hủy</Button>
          )}
          {done ? (
            <Button variant="primary" onClick={onClose}>
              Đóng
            </Button>
          ) : (
            <Button variant="primary" disabled={disabled} onClick={onSubmit}>
              Xuất
            </Button>
          )}
        </>
      }
    >
      {done ? (
        <RunNotice
          text="Đang tạo tệp, xem ở Tệp xuất"
          action={
            <Button size="sm" to={EXPORTS_PATH}>
              Mở Tệp xuất
            </Button>
          }
        />
      ) : (
        <div className="stack">
          {children}
          {error !== null && (
            <p className="field-err" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** Nút mở hộp: giữ trạng thái mở/đóng; `dialog(close)` dựng hộp. */
export function ExportLauncher({ label, dialog }: { label: string; dialog: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        {label}
      </Button>
      {open && dialog(close)}
    </>
  );
}
