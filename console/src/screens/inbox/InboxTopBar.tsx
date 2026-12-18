// Phần của Hộp chat trên thanh trên của khung (Task 621, C1 và C8): chip "Khách chưa trả lời" có số (bấm bật/tắt danh sách
// nhắc lại) và biểu tượng chuông âm báo tin mới (tắt mặc định). Dựng vào ô của vỏ bằng portal: `#top-slot` (thanh trên
// máy tính) hoặc `#top-slot-phone` (thanh trên điện thoại, dưới 768px như vỏ, Task 719); không có ô (test không dựng
// vỏ) thì vẽ ngay trong trang.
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

/** Mốc điện thoại của vỏ (shared/khung/app-shell.tsx: thanh trên điện thoại hiện dưới `md`, 768px). */
const PHONE = "(max-width: 767px)";

function subscribePhone(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const m = window.matchMedia(PHONE);
  m.addEventListener("change", onChange);
  return () => {
    m.removeEventListener("change", onChange);
  };
}

function findSlot(): HTMLElement | null {
  const phone = typeof window.matchMedia === "function" && window.matchMedia(PHONE).matches;
  return document.getElementById(phone ? "top-slot-phone" : "top-slot");
}

export function InboxTopBar({ sound, onSound, followUp, followUpCount, onFollowUp }: InboxTopBarProps) {
  // Ô của vỏ chỉ có sau khi vỏ vẽ xong: đọc lại ngay sau lần vẽ đầu (không chờ effect, không nhấp nháy); đổi ô khi
  // màn hình qua mốc điện thoại.
  const slot = useSyncExternalStore(subscribePhone, findSlot, () => null);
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
          className="ibtn top-bell size-tap rounded-lg border-rule bg-paper"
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
