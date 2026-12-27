// Popup soạn bản nháp của Cài đặt CTV: báo lỗi từ lần bấm Lưu nháp đầu tiên, hỏi lại khi đóng mà còn chữ chưa lưu.
import { useState, type ComponentProps, type ReactNode } from "react";
import { Popup, PopupBody, PopupError, PopupFooter, useLeaveBlock, useLeaveGuard } from "../../../shared/khung";

export function useDraftForm<D extends object, E extends object>({
  name,
  first,
  validate,
  onEdit,
  onClose,
}: {
  /** Tên thứ đang soạn, trong câu hỏi lúc đóng. */
  name: string;
  first: () => D;
  validate: (draft: D) => E;
  /** Gọi trước mỗi lần sửa ô (xóa lỗi của lần gửi trước). */
  onEdit: () => void;
  onClose: () => void;
}) {
  const [start] = useState(first);
  const [draft, setDraft] = useState(start);
  const [tried, setTried] = useState(false);
  const leave = useLeaveGuard(name);
  leave.setDirty(JSON.stringify(draft) !== JSON.stringify(start));
  useLeaveBlock(leave);
  const errors = validate(draft);
  const none: Partial<E> = {};
  return {
    draft,
    /** Lỗi hiện dưới ô: chưa bấm lưu lần nào thì chưa có. */
    shown: tried ? errors : none,
    set: (patch: Partial<D>) => {
      onEdit();
      setDraft((d) => ({ ...d, ...patch }));
    },
    close: () => {
      leave.guard(onClose);
    },
    /** `send` trả true khi đã ghi xong; còn lỗi ở ô thì không gửi. */
    save: async (send: () => Promise<boolean>) => {
      setTried(true);
      if (Object.keys(errors).length > 0) return;
      if (await send()) {
        leave.setDirty(false);
        onClose();
      }
    },
    ask: leave.ask,
  };
}

export function DraftPopup({
  form,
  busy,
  error,
  onSave,
  children,
  ...head
}: {
  form: { close: () => void; ask: ReactNode };
  busy: boolean;
  error: string | null;
  onSave: () => void;
  children: ReactNode;
} & Pick<ComponentProps<typeof Popup>, "icon" | "size" | "title" | "text">) {
  return (
    <>
      <Popup {...head} busy={busy} onClose={form.close}>
        <PopupBody className="gap-3">
          {children}
          {error !== null && <PopupError>{error}</PopupError>}
        </PopupBody>
        <PopupFooter confirm="Lưu nháp" busy={busy} onCancel={form.close} onConfirm={onSave} />
      </Popup>
      {form.ask}
    </>
  );
}
