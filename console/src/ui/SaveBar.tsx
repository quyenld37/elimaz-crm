// Thanh lưu dính đáy màn cho form dài (Task 569, HV24, mockup mục 8). Ctrl/⌘ S lưu: luôn chặn hộp "Lưu trang" của
// trình duyệt, nhưng chỉ chạy `onSave` khi có thay đổi, không đang lưu và không bị khóa lý do.
import { useEffect, useRef } from "react";
import { Button } from "./Button";

export interface SaveBarProps {
  dirty: boolean;
  dirtyCount?: number;
  saving?: boolean;
  savedAt?: Date;
  onSave: () => void;
  onDiscard?: () => void;
  saveLabel?: string;
  savingLabel?: string;
  /** Lưu đang bị khóa vì sao (vd. "2 ô cần sửa"): hiện cạnh nút, Ctrl/⌘ S cũng không lưu. */
  blockedReason?: string;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function SaveBar({
  dirty,
  dirtyCount,
  saving = false,
  savedAt,
  onSave,
  onDiscard,
  saveLabel = "Lưu",
  savingLabel = "Đang lưu…",
  blockedReason,
}: SaveBarProps) {
  const canSave = dirty && !saving && blockedReason === undefined;
  const live = useRef({ canSave, onSave });
  useEffect(() => {
    live.current = { canSave, onSave };
  });
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key.toLowerCase() !== "s" || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      e.preventDefault();
      if (live.current.canSave) live.current.onSave();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  let note: string;
  if (saving) note = savingLabel;
  else if (dirty) note = dirtyCount !== undefined ? `${String(dirtyCount)} thay đổi chưa lưu` : "Có thay đổi chưa lưu";
  else
    note =
      savedAt !== undefined ? `Đã lưu lúc ${pad(savedAt.getHours())}:${pad(savedAt.getMinutes())}` : "Chưa có thay đổi";
  return (
    <div className="ui-sb" role="region" aria-label="Lưu thay đổi">
      <span className={dirty && !saving ? "ui-sb-note ui-sb-dirty" : "ui-sb-note"} aria-live="polite">
        {note}
      </span>
      {dirty && onDiscard !== undefined && (
        <Button disabled={saving} onClick={onDiscard}>
          Bỏ thay đổi
        </Button>
      )}
      <Button
        variant="primary"
        loading={saving}
        loadingLabel={savingLabel}
        disabled={!dirty}
        disabledReason={dirty ? blockedReason : undefined}
        onClick={onSave}
      >
        {saveLabel}
      </Button>
    </div>
  );
}
