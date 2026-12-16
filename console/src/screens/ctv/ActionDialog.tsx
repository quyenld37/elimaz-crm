// Hộp một thao tác ghi của màn CTV: nút chính khóa kèm lý do, báo lỗi trong hộp, 409 version_conflict thành
// "Dữ liệu đã thay đổi, tải lại". Tự đóng khi xong và đọc lại dữ liệu CTV.
import { useState, type ReactNode } from "react";
import { errorMessage } from "../../app/errors";
import type { WriteResult } from "../../app/idempotency";
import { FormDialog, Notice, Stack, isVersionConflict, toast } from "../../ui";
import { Refusal, useReloadCtv } from "./ctvData";

export interface ActionDialogProps {
  title: string;
  submitLabel: string;
  danger?: boolean;
  /** Có chữ này thì nút chính khóa và hiện lý do. */
  reason?: string | undefined;
  /** Gửi lệnh ghi (qua useWriteAction.run). */
  run: () => Promise<WriteResult<unknown>>;
  /** Câu báo khi xong. */
  done: string;
  onClose: () => void;
  /** Chạy sau khi ghi xong (vd. nhận kết quả). */
  onDone?: () => void;
  children?: ReactNode;
}

export function ActionDialog({
  title,
  submitLabel,
  danger,
  reason,
  run,
  done,
  onClose,
  onDone,
  children,
}: ActionDialogProps) {
  const reload = useReloadCtv();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const submit = async () => {
    if (busy || reason !== undefined) return;
    setBusy(true);
    setError(null);
    let r: Awaited<ReturnType<typeof run>>;
    try {
      r = await run();
    } catch (e) {
      // Lỗi không phải lời từ chối (mạng rớt, 5xx): hiện lỗi, mở lại hộp, không kẹt "đang lưu".
      setError(e);
      return;
    } finally {
      setBusy(false);
    }
    if (r.ok) {
      toast(done);
      reload();
      onDone?.();
      onClose();
    } else setError(r.error);
  };
  return (
    <FormDialog
      open
      title={title}
      submitLabel={submitLabel}
      submitVariant={danger === true ? "danger" : "primary"}
      submitDisabledReason={reason}
      busy={busy}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <Stack gap="md">
        {children}
        {error !== null &&
          (isVersionConflict(error) ? (
            <Notice
              tone="warn"
              action={{
                label: "Tải lại",
                onClick: () => {
                  reload();
                  onClose();
                },
              }}
            >
              Dữ liệu đã thay đổi, tải lại
            </Notice>
          ) : (
            <Notice tone="err">{error instanceof Refusal ? error.message : errorMessage(error)}</Notice>
          ))}
      </Stack>
    </FormDialog>
  );
}

/** Lý do tối thiểu `min` ký tự: trả câu nhắc khi chưa đủ, undefined khi đủ. */
export const needText = (v: string, min: number, what: string): string | undefined =>
  v.trim().length >= min ? undefined : `${what} (ít nhất ${String(min)} ký tự)`;
