// Một dòng hội thoại (mockup hộp chat mới ux-1612, chủ shop chốt 16–17/12): ảnh chữ cái đầu 48 px, góc dưới phải là biểu
// tượng gốc của nền tảng; dòng 1 tên + giờ; dòng 2 tin cuối (đậm khi chưa đọc) + số chưa đọc; dòng 3 nhãn có chấm màu
// (tối đa 3, còn lại "+n"). "· mới" cho khách tiềm năng mới (CH08); comment ghi "Bình luận: …". Trạng thái chỉ hiện khi
// "Chờ khách" và không có số chưa đọc. Dòng đang mở: nền chàm nhạt, vạch chàm bên trái.
// Mọi chữ của khách là văn bản thuần (04 mục 13); ảnh đại diện Facebook (máy chủ ngoài) không nạp.
import { Link } from "react-router";
import type { ConversationSummary } from "../../api";
import { AvatarMark } from "../../ui";
import { cn } from "../../ui/cn";
import { PlatformMark } from "./PlatformMark";
import { TagDot } from "./TagDot";
import type { Platform } from "./platform";
import { STATUS_TEXT, initial, timeText, unreadText } from "./inboxRules";

/** Số nhãn hiện trên dòng; còn lại gộp "+n". */
const MAX_TAGS = 3;

export interface ConversationRowProps {
  row: ConversationSummary;
  index: number;
  /** Chuỗi tham số bộ lọc (kể cả "?") gắn vào liên kết, để quay lại danh sách giữ bộ lọc. */
  search: string;
  selected: boolean;
  fresh: boolean;
  now: number;
  /** Nền tảng của tài khoản kênh chứa hội thoại. */
  platform: Platform;
  measure: (el: HTMLAnchorElement | null) => void;
}

/** Dòng tin cuối (Task 651): "Chưa gửi được · …" khi tin cuối của shop gửi lỗi; "Bạn: …" khi tin cuối do shop gửi; còn lại chỉ đoạn tin. */
function lastLine(row: ConversationSummary) {
  const text = row.lastSnippet ?? "";
  if (row.lastDirection !== "out") return row.kind === "comment" && text !== "" ? `Bình luận: ${text}` : text;
  if (row.lastSendFailed === true) {
    return (
      <>
        <span className="cv-fail text-danger-text">Chưa gửi được</span>
        {text !== "" && ` · ${text}`}
      </>
    );
  }
  return text === "" ? "" : `Bạn: ${text}`;
}

export function ConversationRow({ row, index, search, selected, fresh, now, platform, measure }: ConversationRowProps) {
  const unread = row.unreadCount > 0;
  const tags = row.tags.slice(0, MAX_TAGS);
  const more = row.tags.length - tags.length;
  return (
    <Link
      ref={measure}
      data-index={index}
      className={cn(
        "cv grid grid-cols-[48px_minmax(0,1fr)] gap-x-3 border-b border-l-3 border-b-rule border-l-transparent px-3 py-3 text-ink no-underline hover:bg-surface",
        "aria-[current=true]:border-l-primary aria-[current=true]:bg-primary-soft",
        fresh && "is-new bg-soft",
        unread && "is-unread",
      )}
      to={`/inbox/${row.id}${search}`}
      aria-current={selected ? "true" : undefined}
    >
      <AvatarMark className="relative size-12 rounded-full bg-surface text-sm font-semibold text-label" hidden={false}>
        <span aria-hidden="true">{initial(row.customer.name)}</span>
        <PlatformMark platform={platform} size="sm" className="absolute -right-0.5 -bottom-0.5 ring-2 ring-paper" />
      </AvatarMark>
      <span className="grid min-w-0 gap-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="cv-n min-w-0 flex-1 truncate font-bold">
            {row.customer.name}
            {row.newLead === true && <span className="text-xs font-semibold text-success">{" · mới"}</span>}
          </span>
          <span className="cv-t shrink-0 text-xs text-muted-foreground">{timeText(row.lastMessageAt, now)}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={cn("cv-s min-w-0 flex-1 truncate text-sm", unread ? "font-semibold text-ink" : "text-label")}
          >
            {lastLine(row)}
          </span>
          {unread ? (
            <span
              className="unr grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-xs font-semibold text-paper"
              aria-label={`${String(row.unreadCount)} chưa đọc`}
            >
              {unreadText(row.unreadCount)}
            </span>
          ) : row.status === "pending" ? (
            <span className="cv-wait shrink-0 text-xs text-warn-text">{STATUS_TEXT.pending}</span>
          ) : null}
        </span>
        {tags.length > 0 && (
          <span className="flex min-w-0 gap-1 overflow-hidden">
            {tags.map((t) => (
              <TagDot key={t.id} color={t.color}>
                {t.name}
              </TagDot>
            ))}
            {more > 0 && (
              <span className="shrink-0 self-center text-xs text-muted-foreground">{`+${String(more)}`}</span>
            )}
          </span>
        )}
      </span>
    </Link>
  );
}
