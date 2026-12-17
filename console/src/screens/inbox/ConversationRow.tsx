// Một dòng hội thoại, đúng HAI dòng chữ (mockup ux-0312 hop-chat-so-sanh C-d): dòng 1 tên + giờ; dòng 2 tin cuối + số chưa
// đọc (nền nâu, không đỏ). Ảnh chữ cái đầu kèm dấu nhỏ loại tin (tin nhắn / comment); "· mới" cho khách tiềm năng mới
// (CH08); comment ghi "Bình luận: …". Trạng thái chỉ hiện khi "Chờ khách" (chữ vàng) và không có số chưa đọc.
// Mọi chữ của khách là văn bản thuần (04 mục 13); ảnh đại diện Facebook (máy chủ ngoài) không nạp.
import { AvatarMark, Tip } from "../../ui";
import { Link } from "react-router";
import type { ConversationSummary } from "../../api";
import { STATUS_TEXT } from "./inboxRules";
import { initial, timeText, unreadText } from "./inboxRules";

export interface ConversationRowProps {
  row: ConversationSummary;
  index: number;
  /** Chuỗi tham số bộ lọc (kể cả "?") gắn vào liên kết, để quay lại danh sách giữ bộ lọc. */
  search: string;
  selected: boolean;
  fresh: boolean;
  now: number;
  /** Hội thoại của OA Zalo: huy hiệu chữ "Z" thay dấu loại tin (mockup zalo-0412 mục 5). */
  zalo?: boolean;
  measure: (el: HTMLAnchorElement | null) => void;
}

function KindMark({ kind }: { kind: ConversationSummary["kind"] }) {
  const label = kind === "comment" ? "Comment" : "Tin nhắn";
  return (
    <Tip text={label}>
      <span className="bd" role="img" aria-label={label}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {kind === "comment" ? (
            <path d="M4 5h16v11H9l-5 4z" />
          ) : (
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
          )}
        </svg>
      </span>
    </Tip>
  );
}

/** Dòng tin cuối (Task 651): "Chưa gửi được · …" khi tin cuối của shop gửi lỗi; "Bạn: …" khi tin cuối do shop gửi; còn lại chỉ đoạn tin. */
function lastLine(row: ConversationSummary) {
  const text = row.lastSnippet ?? "";
  if (row.lastDirection !== "out") return row.kind === "comment" && text !== "" ? `Bình luận: ${text}` : text;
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

/** Huy hiệu kênh Zalo (chữ "Z", cùng chỗ dấu loại tin). */
function ZaloMark() {
  return (
    <Tip text={"Zalo"}>
      <span className="bd bd-z" role="img" aria-label="Zalo">
        Z
      </span>
    </Tip>
  );
}

export function ConversationRow({ row, index, search, selected, fresh, now, zalo, measure }: ConversationRowProps) {
  const cls = ["cv", fresh ? "is-new" : "", row.unreadCount > 0 ? "is-unread" : ""].filter((c) => c !== "").join(" ");
  return (
    <Link
      ref={measure}
      data-index={index}
      className={cls}
      to={`/inbox/${row.id}${search}`}
      aria-current={selected ? "true" : undefined}
    >
      <AvatarMark className="av" hidden={false}>
        <span aria-hidden="true">{initial(row.customer.name)}</span>
        {zalo === true ? <ZaloMark /> : <KindMark kind={row.kind} />}
      </AvatarMark>
      <span className="cv-body">
        <span className="cv-n ellip">
          {row.customer.name}
          {row.newLead === true && <span className="new xs">{" · mới"}</span>}
        </span>
        <span className="cv-s ellip">{lastLine(row)}</span>
      </span>
      <span className="cv-t">{timeText(row.lastMessageAt, now)}</span>
      {row.unreadCount > 0 ? (
        <span className="unr" aria-label={`${String(row.unreadCount)} chưa đọc`}>
          {unreadText(row.unreadCount)}
        </span>
      ) : row.status === "pending" ? (
        <span className="cv-wait">{STATUS_TEXT.pending}</span>
      ) : null}
    </Link>
  );
}
