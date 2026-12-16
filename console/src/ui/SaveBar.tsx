// Thanh lưu dính đáy màn cho form dài (Task 569, HV24, mockup mục 8). Ctrl/⌘ S lưu: luôn chặn hộp "Lưu trang" của
// trình duyệt, nhưng chỉ chạy `onSave` khi có thay đổi, không đang lưu và không bị khóa lý do. `leaveGuard` (Task 634):
// rời trang khi còn thay đổi thì hỏi (useUnsavedGuard; cần router dạng dữ liệu nên chỉ bật khi màn yêu cầu).
import { cn } from "./cn";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "./Button";
import { useUnsavedGuard, type UnsavedGuardOptions } from "./useUnsavedGuard";

const SB =
  "ui-sb sticky bottom-[calc(56px+env(safe-area-inset-bottom,0px))] z-11 flex flex-wrap items-center gap-2.5 border-t border-rule bg-paper px-3.5 py-2.5 lg:bottom-0 [.ui-panel_&]:bottom-0 max-md:[&_.ui-btn]:min-h-11 max-md:[&_.ui-btn]:flex-auto";
const NOTE = "ui-sb-note mr-auto text-small font-medium text-label";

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
  /** Nút phụ cạnh Lưu (Task 603: "Xem trước giá", "Hủy"…): đặt trước nút Lưu, màn tự khóa theo `saving`. */
  extra?: ReactNode;
  /**
   * Hỏi "Bỏ N thay đổi chưa lưu?" khi rời trang lúc `dirty` (N lấy từ `dirtyCount`). `true` hoặc kèm `detail` liệt kê
   * thay đổi. Cần router dạng dữ liệu (createBrowserRouter), như useUnsavedGuard.
   */
  leaveGuard?: boolean | Pick<UnsavedGuardOptions, "detail">;
}

function LeaveGuard({ dirty, count, detail }: { dirty: boolean; count?: number; detail?: string }) {
  useUnsavedGuard(dirty, { count, detail });
  return null;
}

/**
 * Thanh việc dính đáy cho màn không có khái niệm "chưa lưu" (Task 603: Gộp khách, Hủy/Lưu nhãn): một dòng ghi chú
 * tùy chọn và các nút do màn đưa vào, cùng khung và cỡ nút phone với SaveBar.
 */
export function ActionBar({ note, children }: { note?: ReactNode; children: ReactNode }) {
  return (
    <div className={SB} role="region" aria-label="Thao tác">
      {note !== undefined && <span className={NOTE}>{note}</span>}
      {children}
    </div>
  );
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
  extra,
  leaveGuard,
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
    <div className={SB} role="region" aria-label="Lưu thay đổi">
      {leaveGuard !== undefined && leaveGuard !== false && (
        <LeaveGuard
          dirty={dirty}
          count={dirtyCount}
          detail={typeof leaveGuard === "object" ? leaveGuard.detail : undefined}
        />
      )}
      <span className={cn(NOTE, dirty && !saving && "ui-sb-dirty font-semibold text-buy")} aria-live="polite">
        {note}
      </span>
      {dirty && onDiscard !== undefined && (
        <Button disabled={saving} onClick={onDiscard}>
          Bỏ thay đổi
        </Button>
      )}
      {extra}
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
