// Thao tác dưới mỗi comment của khách (Task 175; Task 621 C4, mockup ux-2911/hop-chat.html B; CH05, CH11; HV19, HV20):
// chữ nhỏ dưới comment "Trả lời công khai · Nhắn riêng · Ẩn trên Page / Hiện lại trên Page" (thay ba nút viền to và ô gõ
// mở ngay dưới từng comment). Bấm trả lời / nhắn riêng chỉ chọn comment làm đích: nội dung gõ ở ô soạn đáy
// (Composer, dòng "↳ Trả lời công khai cho comment …"). Nhắn riêng đã dùng / quá 7 ngày: chữ gạch kèm lý do. Thao tác nào
// kênh không hỗ trợ (features của tài khoản kênh) thì không vẽ. Page chỉ xem: chữ khóa kèm lý do (máy chủ từ chối mọi
// thao tác ra ngoài).
import { hideComment, unhideComment, type ChannelFeatures, type ChatMessage } from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { privateReplyLock } from "./conversationRules";
import type { ReplyTarget } from "./MessageBubble";
import { idem, sendErrorText } from "./messageWrites";
import { ShadButton, Tip } from "../../../ui";

const LOCK_TEXT = {
  used: "Đã nhắn riêng 1 tin cho comment này. Facebook chỉ cho một tin; khách trả lời thì nhắn tiếp ở hộp thư.",
  expired: "Quá 7 ngày từ lúc comment: Facebook không cho nhắn riêng nữa.",
} as const;
const LOCK_SHORT = { used: "đã nhắn riêng", expired: "quá 7 ngày" } as const;

export interface CommentActionsProps {
  conversationId: string;
  m: ChatMessage;
  features: ChannelFeatures | undefined;
  /** Page chỉ xem: mọi thao tác ra Facebook khóa. */
  readOnly: boolean;
  nowMs: number;
  onChanged: () => void;
  onReply: (target: ReplyTarget) => void;
  /** Đích đang chọn ở ô soạn đáy. */
  target: ReplyTarget | null;
}

export function CommentActions({ m, features, readOnly, nowMs, onChanged, onReply, target }: CommentActionsProps) {
  const hide = useWriteAction((key, b: { id: string; hidden: boolean }) =>
    unwrap(
      b.hidden
        ? unhideComment({ path: { id: b.id }, headers: idem(key) })
        : hideComment({ path: { id: b.id }, headers: idem(key) }),
    ),
  );
  const lock = privateReplyLock(m, nowMs);
  const canPrivate = features?.privateReply ?? true;
  const canHide = features?.hideComment ?? true;
  const on = (mode: ReplyTarget["mode"]) => target?.m.id === m.id && target.mode === mode;

  return (
    <div className="cacts">
      <ShadButton
        variant="link"
        type="button"
        className="lnk h-auto min-h-tap px-2 text-ink"
        aria-pressed={on("public")}
        disabled={readOnly}
        onClick={() => {
          onReply({ m, mode: "public" });
        }}
      >
        Trả lời công khai
      </ShadButton>
      {canPrivate && (
        <span className="act">
          <ShadButton
            variant="link"
            type="button"
            className="lnk h-auto min-h-tap px-2 text-ink"
            aria-pressed={on("private")}
            disabled={readOnly || lock !== null}
            onClick={() => {
              onReply({ m, mode: "private" });
            }}
          >
            Nhắn riêng
          </ShadButton>
          {lock !== null && (
            <Tip text={LOCK_TEXT[lock]}>
              <span className="reason">
                {`(${LOCK_SHORT[lock]})`}
                <span className="sr-only">{` ${LOCK_TEXT[lock]}`}</span>
              </span>
            </Tip>
          )}
        </span>
      )}
      {canHide && (
        <ShadButton
          variant="link"
          type="button"
          className="lnk h-auto min-h-tap px-2 text-ink"
          disabled={readOnly || hide.pending}
          onClick={() =>
            void hide.run({ id: m.id, hidden: m.isHidden }).then((r) => {
              if (r.ok) onChanged();
            })
          }
        >
          {m.isHidden ? "Hiện lại trên Page" : "Ẩn trên Page"}
        </ShadButton>
      )}
      {readOnly && <span className="reason">Page chỉ xem: CRM không gửi gì ra Facebook.</span>}
      {hide.error !== null && (
        <span className="small err-text" role="alert">
          {sendErrorText(hide.error)}
        </span>
      )}
    </div>
  );
}
