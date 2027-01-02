// Hỏi lại trước khi xóa một thuộc tính, giá trị hay thương hiệu. Đang dùng hay không được xóa thì chặn và nói lý do.
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Popup, PopupBody, PopupError, PopupFooter, failToast, isConflict } from "../../shared/khung";
import { reloadAttributes, type Versioned } from "./attributeQuery";
import { attributeErrorText } from "./attributeRules";

const refused = (e: unknown) =>
  e instanceof ApiError && ["attribute_in_use", "attribute_protected", "brand_in_use"].includes(e.code);

export function ConfirmDelete({
  title,
  text,
  confirm,
  warning,
  blocked,
  target,
  send,
  errorText = attributeErrorText,
  done,
  onClose,
}: {
  title: string;
  text: string;
  confirm: string;
  warning: string;
  /** Biết trước là không xóa được (đang dùng). */
  blocked: string | undefined;
  target: Versioned;
  send: (key: string, b: Versioned) => Promise<unknown>;
  errorText?: (error: unknown) => string;
  /** Câu báo khi xong. */
  done: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const remove = useWriteAction(send);
  const conflict = isConflict(remove.error);
  const why = blocked ?? (remove.error === null ? undefined : errorText(remove.error));
  const submit = async () => {
    const r = await remove.run(target);
    if (!r.ok) {
      failToast("Chưa xóa được", errorText(r.error));
      // Số đang dùng trên màn đã cũ, hoặc người khác vừa xóa.
      if (r.error instanceof ApiError && (refused(r.error) || r.error.code === "not_found")) void reloadAttributes(qc);
      return;
    }
    toast.success(done);
    await reloadAttributes(qc);
    onClose();
  };
  return (
    <Popup icon={Trash2} tone="danger" title={title} text={text} busy={remove.pending} onClose={onClose}>
      <PopupBody>
        {blocked === undefined && <p>{warning}</p>}
        {why !== undefined && <PopupError>{why}</PopupError>}
        {conflict && (
          <Button
            variant="outline"
            className="self-start"
            onClick={() => {
              void reloadAttributes(qc);
              onClose();
            }}
          >
            Tải lại
          </Button>
        )}
      </PopupBody>
      <PopupFooter
        confirm={confirm}
        icon={Trash2}
        danger
        busy={remove.pending}
        disabled={conflict || blocked !== undefined || refused(remove.error)}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}
