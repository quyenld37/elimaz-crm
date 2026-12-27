// Popup thêm, sửa của Danh mục và Thuộc tính: bản đang gõ, hỏi lại khi còn chữ chưa lưu, người khác vừa sửa, ô Thứ tự.
import { useState, type ReactNode, type Ref } from "react";
import { Save, type LucideIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Popup, PopupBody, PopupFooter, useLeaveBlock, useLeaveGuard } from "../../shared/khung";
import { TextField } from "./formFields";

/** `screen`: tên màn trong câu hỏi lại; `init`: bản lúc mở form. */
export function useDraftForm<D extends object, P>(screen: string, init: () => D) {
  const [draft, setDraft] = useState(init);
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<P | null>(null);
  const leave = useLeaveGuard(screen);
  useLeaveBlock(leave);
  /** Người dùng gõ: còn chữ chưa lưu, bỏ lỗi cũ. */
  const set = (patch: Partial<D>) => {
    leave.setDirty(true);
    setProblem(null);
    setDraft((d) => ({ ...d, ...patch }));
  };
  return { draft, setDraft, tried, setTried, problem, setProblem, leave, set };
}

export function EditPopup({
  icon,
  title,
  text,
  busy,
  leave,
  onClose,
  onSave,
  children,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  busy: boolean;
  leave: ReturnType<typeof useLeaveGuard>;
  onClose: () => void;
  onSave: () => void;
  children: ReactNode;
}) {
  const close = () => {
    if (!busy) leave.guard(onClose);
  };
  return (
    <>
      <Popup icon={icon} title={title} text={text} size="md" busy={busy} onClose={close}>
        <PopupBody>{children}</PopupBody>
        <PopupFooter confirm="Lưu" icon={Save} busy={busy} onCancel={close} onConfirm={onSave} />
      </Popup>
      {leave.ask}
    </>
  );
}

/** `what`: thứ đang sửa, ví dụ "danh mục". */
export function ConflictAlert({
  what,
  onReload,
  ref,
}: {
  what: string;
  onReload: () => void;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <Alert ref={ref} variant="destructive">
      <AlertTitle>Người khác vừa sửa {what} này</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        Chưa đè lên bản của họ. Tải lại để xem bản mới rồi sửa tiếp; chữ đang gõ sẽ mất.
        <Button type="button" variant="outline" onClick={onReload}>
          Tải lại
        </Button>
      </AlertDescription>
    </Alert>
  );
}

export function PositionField(p: { value: string; error: string | undefined; onValue: (v: string) => void }) {
  return <TextField label="Thứ tự" inputMode="numeric" placeholder="VD: 1 (số nhỏ đứng trước)" maxLength={9} {...p} />;
}
