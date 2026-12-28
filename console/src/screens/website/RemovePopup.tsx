// Hỏi trước khi bỏ một dòng khỏi danh sách đang sửa (banner, bộ phối); bấm Lưu mới xóa thật.
import { Trash2 } from "lucide-react";
import { Popup, PopupFooter } from "../../shared/khung";
import type { ListDraft } from "./useListDraft";

export function RemovePopup<T extends { id: string }>({
  what,
  text,
  id,
  draft,
  onClose,
}: {
  /** "banner", "bộ phối". */
  what: string;
  text: string;
  id: string;
  draft: ListDraft<T>;
  onClose: () => void;
}) {
  return (
    <Popup
      icon={Trash2}
      tone="danger"
      title={`Xóa ${what} này?`}
      text={`${text} Bấm Lưu thì mới xóa thật.`}
      onClose={onClose}
    >
      <PopupFooter
        confirm={`Xóa ${what}`}
        danger
        onCancel={onClose}
        onConfirm={() => {
          draft.change((xs) => xs.filter((x) => x.id !== id));
          onClose();
        }}
      />
    </Popup>
  );
}
