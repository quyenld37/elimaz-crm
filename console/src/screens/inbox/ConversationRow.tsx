// Một dòng hội thoại (mockup ux-2911/hop-chat.html, C-hộp chat Task 621): ảnh chữ cái đầu kèm dấu nhỏ loại tin (tin nhắn /
// comment), tên (cắt một dòng, "· mới" cho khách tiềm năng mới, CH08), đoạn tin cuối; comment thêm một dòng "Bài: …".
// Bên phải: giờ, số chưa đọc đỏ (99+), ảnh nhỏ người phụ trách hay chữ "Chưa nhận"; trạng thái khi khác "Đang mở".
// Mọi chữ của khách là văn bản thuần (04 mục 13); ảnh đại diện Facebook (máy chủ ngoài) không nạp.
import { Link } from "react-router";
import type { ConversationSummary } from "../../api";
import { STATUS_TEXT } from "./inboxRules";
import { initial, timeText, unreadText } from "./inboxRules";

export interface ConversationRowProps {
  row: ConversationSummary;
  index: number;
  meId: string;
  accountName: string;
  /** Chuỗi tham số bộ lọc (kể cả "?") gắn vào liên kết, để quay lại danh sách giữ bộ lọc. */
  search: string;
  selected: boolean;
  fresh: boolean;
  now: number;
  measure: (el: HTMLAnchorElement | null) => void;
}

function KindMark({ kind }: { kind: ConversationSummary["kind"] }) {
  const label = kind === "comment" ? "Comment" : "Tin nhắn";
  return (
    <span className="bd" role="img" aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {kind === "comment" ? (
          <path d="M4 5h16v11H9l-5 4z" />
        ) : (
          <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
        )}
      </svg>
    </span>
  );
}

/** Dòng tin cuối (Task 651): "Chưa gửi được · …" khi tin cuối của shop gửi lỗi; "Bạn: …" khi tin cuối do shop gửi; còn lại chỉ đoạn tin. */
function lastLine(row: ConversationSummary) {
  const text = row.lastSnippet ?? "";
  if (row.lastDirection !== "out") return text;
  if (row.lastSendFailed === true) {
    return (
      <>
        <span className="cv-fail">Chưa gửi được</span>
        {text !== "" && ` · ${text}`}
      </>
    );
  }
  return text === "" ? "" : `Bạn: ${text}`;
}

export function ConversationRow({
  row,
  index,
  meId,
  accountName,
  search,
  selected,
  fresh,
  now,
  measure,
}: ConversationRowProps) {
  const cls = ["cv", fresh ? "is-new" : "", row.unreadCount > 0 ? "is-unread" : ""].filter((c) => c !== "").join(" ");
  const mine = row.assignee?.id === meId;
  const postLine = row.post?.snippet === undefined ? `Bài trên ${accountName}` : `Bài: ${row.post.snippet}`;
  return (
    <Link
      ref={measure}
      data-index={index}
      className={cls}
      to={`/inbox/${row.id}${search}`}
      aria-current={selected ? "true" : undefined}
    >
      <span className="av">
        <span aria-hidden="true">{initial(row.customer.name)}</span>
        <KindMark kind={row.kind} />
      </span>
      <span className="cv-body">
        <span className="cv-n ellip">
          {row.customer.name}
          {row.newLead === true && <span className="new xs">{" · mới"}</span>}
        </span>
        <span className="cv-s ellip">{lastLine(row)}</span>
        {row.kind === "comment" && <span className="cv-s cv-post ellip">{postLine}</span>}
      </span>
      <span className="cv-r">
        <span className="cv-t">{timeText(row.lastMessageAt, now)}</span>
        {row.unreadCount > 0 ? (
          <span className="unr" aria-label={`${String(row.unreadCount)} chưa đọc`}>
            {unreadText(row.unreadCount)}
          </span>
        ) : row.assignee === undefined ? (
          <span className="xs muted">Chưa nhận</span>
        ) : (
          <span
            className="av sm"
            role="img"
            aria-label={mine ? "Của tôi" : `Phụ trách: ${row.assignee.name}`}
            title={row.assignee.name}
          >
            {initial(row.assignee.name)}
          </span>
        )}
        {row.status !== "open" && <span className="xs muted">{STATUS_TEXT[row.status]}</span>}
      </span>
    </Link>
  );
}
