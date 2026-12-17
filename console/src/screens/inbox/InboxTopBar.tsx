// Phần của Hộp chat trên thanh trên của khung (Task 621, C1 và C8): chip "Khách chưa trả lời" có số (bấm bật/tắt danh sách
// nhắc lại) và biểu tượng chuông âm báo tin mới (tắt mặc định). Dựng vào ô `#top-slot` của khung bằng portal; không có ô
// (test không dựng khung) thì vẽ ngay trong trang.
import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn, Count, ShadButton, Tip, ToggleChip } from "../../ui";

export interface InboxTopBarProps {
  sound: boolean;
  onSound: (on: boolean) => void;
  followUp: boolean;
  /** Số khách chưa trả lời; chưa biết thì không ghi số. */
  followUpCount: number | undefined;
  onFollowUp: () => void;
}

function Bell({ on }: { on: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z" />
      <path d="M10 21h4" />
      {!on && <path d="M4 4l16 16" />}
    </svg>
  );
}

export function InboxTopBar({ sound, onSound, followUp, followUpCount, onFollowUp }: InboxTopBarProps) {
  // Ô của khung chỉ có sau khi khung vẽ xong: đọc lại ngay sau lần vẽ đầu (không chờ effect, không nhấp nháy).
  const slot = useSyncExternalStore(
    () => () => undefined,
    () => document.getElementById("top-slot"),
    () => null,
  );
  const bar: ReactNode = (
    <>
      <ToggleChip
        className={cn(followUp ? "chip chip-on top-chip" : "chip chip-soft top-chip")}
        pressed={followUp}
        onClick={onFollowUp}
      >
        <span className="top-chip-l">
          <span className="top-chip-k">Khách</span> chưa trả lời
        </span>
        {followUpCount !== undefined && (
          <>
            {" "}
            <Count n={followUpCount} />
          </>
        )}
      </ToggleChip>
      <Tip text={sound ? "Âm báo tin mới: đang bật" : "Âm báo tin mới: đang tắt"}>
        <ShadButton
          variant="outline"
          size="icon"
          type="button"
          className="ibtn top-bell size-tap rounded-r border-rule bg-paper"
          aria-label="Âm báo tin mới"
          aria-pressed={sound}

          onClick={() => {
            onSound(!sound);
          }}
        >
          <Bell on={sound} />
        </ShadButton>
      </Tip>
    </>
  );
  return slot === null ? <div className="inbox-bar">{bar}</div> : createPortal(bar, slot);
}
