// Một tin trong hội thoại (Task 175; mockup hoi-thoai.html trạng thái A–C; HV10–HV13, HV19–HV22, HV21 sửa). Nội dung,
// tên người gửi, tên tệp từ khách luôn là chữ React (04 mục 13: không dựng HTML từ nội dung). Loại tin:
// - lịch sử lấy từ Facebook trước khi kết nối CRM: nhạt, viền đứt, "trước khi kết nối CRM" (HV10);
// - tin hệ thống: dòng giữa; tin tự động: bong bóng viền, "Tin tự động" (HV11); tin gửi từ ứng dụng Meta: "Gửi từ ứng
//   dụng Meta (ngoài CRM)", không biết người gửi; tin nhân viên ghi tên;
// - ghi chú nội bộ: nền hồng viền đứt, "Chỉ nhân viên thấy", không bao giờ gửi cho khách (HV12);
// - comment: thao tác comment, "Đã ẩn trên Page", "Khách đã sửa" (lịch sử thu gọn), "Khách đã xóa" giữ nội dung cũ;
//   trả lời công khai của shop lồng dưới comment;
// - tin dài quá 8 dòng: gọn lại, "Xem hết (n ký tự)" (HV22).
import { useState, type ReactNode } from "react";
import type { ChannelFeatures, ChatMessage } from "../../../api";
import { shortTime } from "../../../app/time";
import { AttachmentView } from "./AttachmentView";
import { CommentActions } from "./CommentActions";
import { hiddenNote, isLong, thousands } from "./conversationRules";
import { RevisionsPopover } from "./RevisionsPopover";
import { SendStatus } from "./SendStatus";
import { Button } from "../../../ui";

const hhmm = (iso: string) => shortTime(iso).split(" ")[0] ?? "";
const dayMonth = (iso: string) => shortTime(iso).split(" ")[1] ?? "";

function Body({ text, extra }: { text: string; extra?: ReactNode }) {
  const [full, setFull] = useState(false);
  const long = isLong(text);
  return (
    <>
      <div className={long ? "bub bub-full" : "bub"}>
        {extra}
        {long && !full ? <span className="clamp8">{text}</span> : text}
      </div>
      {long && !full && (
        <Button
          variant="text"
          onClick={() => {
            setFull(true);
          }}
        >
          {`Xem hết (${thousands(text.length)} ký tự)`}
        </Button>
      )}
    </>
  );
}

/** Comment đang được trả lời ở ô soạn đáy (C4): công khai hay nhắn riêng. */
export interface ReplyTarget {
  m: ChatMessage;
  mode: "public" | "private";
}

export interface BubbleContext {
  conversationId: string;
  /** Bấm "Trả lời công khai" / "Nhắn riêng" dưới comment → ô soạn đáy nhận comment đó làm đích. */
  onReply: (target: ReplyTarget) => void;
  /** Đích đang chọn ở ô soạn (để làm sáng chữ thao tác của đúng comment). */
  target: ReplyTarget | null;
  canReply: boolean;
  readOnly: boolean;
  features: ChannelFeatures | undefined;
  /** Khóa kênh của tài khoản (facebook, zalo): chữ "gửi ngoài CRM" theo kênh (mockup zalo-0412 mục 7). */
  channel?: string;
  nowMs: number;
  onChanged: () => void;
}

/** Người gửi của tin ra: tự động, ngoài CRM (Zalo: nhân viên gửi từ OA Manager), hay tên nhân viên. */
export function outWho(m: ChatMessage, channel?: string): string {
  if (m.origin === "automation") return m.senderName === undefined ? "Tự động" : `Tự động · ${m.senderName}`;
  if (channel === "zalo" && m.origin === "page_external") return "Gửi từ OA Manager";
  if (channel === "zalo" && m.origin === "own_echo_unmatched") return "Gửi qua Zalo (ngoài CRM)";
  if (m.origin === "page_external" || m.origin === "own_echo_unmatched") return "Gửi từ ứng dụng Meta (ngoài CRM)";
  return m.senderName ?? m.sender?.name ?? "";
}

/** Tin shop gửi (trả lời comment lồng dưới comment, tin riêng, tin thường). */
function OutBody({ m, ctx }: { m: ChatMessage; ctx: BubbleContext }) {
  const ext = m.origin === "page_external" || m.origin === "own_echo_unmatched";
  return (
    <>
      {m.body !== undefined && m.body !== "" && (
        <Body
          text={m.body}
          {...(m.origin === "automation" ? { extra: <span className="bub-k">Tin tự động</span> } : {})}
        />
      )}
      <AttachmentView conversationId={ctx.conversationId} attachments={m.attachments} outgoing />
      {(m.quickReplies?.length ?? 0) > 0 && (
        <div className="lbs qr-out">
          {m.quickReplies?.map((q) => (
            <span key={q.payload} className="chip chip-line qr-chip" title={q.title}>
              {q.title}
            </span>
          ))}
        </div>
      )}
      {ext ? (
        <div className="meta">
          {hhmm(m.sentAt)}
          {/* Zalo: dòng trên đã ghi "Gửi từ OA Manager" (mockup zalo-0412 mục 7), không nói lại. */}
          {ctx.channel !== "zalo" && (
            <>
              {" · "}
              <span>không biết người gửi</span>
            </>
          )}
        </div>
      ) : (
        <SendStatus m={m} canReply={ctx.canReply} onChanged={ctx.onChanged} />
      )}
    </>
  );
}

export function MessageBubble({
  m,
  replies = [],
  ctx,
  cont = false,
  last = true,
}: {
  m: ChatMessage;
  /** Trả lời công khai của shop cho comment này (lồng dưới). */
  replies?: readonly ChatMessage[];
  ctx: BubbleContext;
  /** Liền với tin trước của cùng người (gom nhóm): ẩn tên người gửi, khoảng cách hẹp. */
  cont?: boolean;
  /** Tin cuối của nhóm: chỉ tin này ghi giờ. */
  last?: boolean;
}) {
  const grp = `${cont ? " cont" : ""}${last ? " last" : ""}`;
  if (m.kind === "system") return <p className="sys">{m.body ?? ""}</p>;

  if (m.origin === "history") {
    const who = m.direction === "in" ? "Khách" : "Page";
    return (
      <div className={`msg ${m.direction} hist${grp}`}>
        <span className="who">{`${who} · ${dayMonth(m.sentAt)} · trước khi kết nối CRM`}</span>
        {m.body !== undefined && <Body text={m.body} />}
        <AttachmentView
          conversationId={ctx.conversationId}
          attachments={m.attachments}
          outgoing={m.direction === "out"}
        />
      </div>
    );
  }

  if (m.kind === "note")
    return (
      <div className={`msg out note${grp}`}>
        <span className="who">{`${m.senderName ?? m.sender?.name ?? ""} · ghi chú`}</span>
        <Body text={m.body ?? ""} extra={<span className="bub-k">Ghi chú nội bộ · Chỉ nhân viên thấy</span>} />
        <div className="meta">{`${hhmm(m.sentAt)} · không gửi cho khách`}</div>
      </div>
    );

  if (m.direction === "out") {
    const cls =
      m.origin === "automation"
        ? " auto"
        : m.origin === "page_external" || m.origin === "own_echo_unmatched"
          ? " ext"
          : "";
    const who = m.kind === "private_reply" ? `Nhắn riêng · ${outWho(m, ctx.channel)}` : outWho(m, ctx.channel);
    return (
      <div className={`msg out${cls}${m.sendStatus === "discarded" ? " gone" : ""}${grp}`}>
        {who !== "" && <span className="who">{who}</span>}
        <OutBody m={m} ctx={ctx} />
      </div>
    );
  }

  const comment = m.kind === "comment";
  const name = m.senderName ?? "";
  return (
    <div className={`${m.removed ? "msg in gone" : "msg in"}${comment ? " cmt" : ""}${grp}`}>
      {comment && <span className="who">{name === "" ? "comment" : `${name} · comment`}</span>}
      {m.removed ? (
        <>
          <p className="gone-line">
            {`Khách đã xóa comment này · ${hhmm(m.sentAt)}`}
            {m.body !== undefined && m.body !== "" && (
              <span className="gone-old" aria-label="Nội dung trước khi xóa">
                {` · trước khi xóa: “${m.body}”`}
              </span>
            )}
          </p>
        </>
      ) : (
        <>
          {m.body !== undefined && m.body !== "" && <Body text={m.body} />}
          <AttachmentView conversationId={ctx.conversationId} attachments={m.attachments} outgoing={false} />
          <div className="meta">
            {hhmm(m.sentAt)}
            {m.isHidden && (
              <>
                {" · "}
                <span className="chip">Đã ẩn trên Page</span>
                <span>{`· ${hiddenNote(m.hiddenReason)}trên Facebook chỉ người comment và bạn bè họ thấy, CRM vẫn hiện đủ`}</span>
              </>
            )}
            {m.editedCount > 0 && (
              <>
                {" · "}
                <span className="chip chip-line">Khách đã sửa</span>
                <RevisionsPopover m={m} />
              </>
            )}
          </div>
          {comment && ctx.canReply && (
            <CommentActions
              conversationId={ctx.conversationId}
              m={m}
              features={ctx.features}
              readOnly={ctx.readOnly}
              nowMs={ctx.nowMs}
              onChanged={ctx.onChanged}
              onReply={ctx.onReply}
              target={ctx.target}
            />
          )}
        </>
      )}
      {replies.length > 0 && (
        <div className="reply-in">
          {replies.map((r) => (
            <div key={r.id} className="msg out reply last">
              <span className="who">{`Trả lời công khai · ${outWho(r, ctx.channel)}`}</span>
              <OutBody m={r} ctx={ctx} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
