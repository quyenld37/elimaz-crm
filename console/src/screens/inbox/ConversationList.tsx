// Danh sách hội thoại ở cột trái của Hộp chat (Task 725, mẫu src/mau1812/ChatScreen.tsx ChatList; chức năng từ màn cũ
// 41cddb47 ConversationList, ConversationRow): cuộn ảo (TanStack Virtual) trong khung cuộn riêng, chỉ dựng dòng đang thấy
// cộng 8 dòng mỗi phía. Một dòng: ảnh chữ cái đầu + dấu nền tảng; tên + giờ; tin cuối (đậm khi chưa đọc) + số chưa đọc;
// nhãn (tối đa 3, còn lại "+n"). Dòng đang mở: nền primary nhạt, vạch trái. Dòng vừa có tin mới: nền nhạt 5 giây.
// Chữ của khách là văn bản thuần (04 mục 13).
import type { ReactNode } from "react";
import { Link } from "react-router";
import type { ConversationSummary } from "../../api";
import { Badge } from "@/components/ui/badge";
import { cn } from "cn";
import { MoreTag, OneLine } from "../../shared/khung";
import { STATUS_TEXT, timeText, unreadText } from "./inboxRules";
import { Initials, TagChip } from "./parts";
import type { Platform } from "./platform";

const MAX_TAGS = 3;

/** Dòng tin cuối: "Chưa gửi được · …" khi tin cuối của shop gửi lỗi; "Bạn: …" khi shop gửi; comment "Bình luận: …". */
function lastLine(row: ConversationSummary): ReactNode {
  const text = row.lastSnippet ?? "";
  if (row.lastDirection !== "out") return row.kind === "comment" && text !== "" ? `Bình luận: ${text}` : text;
  if (row.lastSendFailed === true)
    return (
      <>
        <span className="text-destructive">Chưa gửi được</span>
        {text !== "" && ` · ${text}`}
      </>
    );
  return text === "" ? "" : `Bạn: ${text}`;
}

function Row(p: {
  row: ConversationSummary;
  search: string;
  selected: boolean;
  fresh: boolean;
  now: number;
  platform: Platform;
}) {
  const r = p.row;
  const unread = r.unreadCount > 0;
  const tags = r.tags.slice(0, MAX_TAGS);
  return (
    <Link
      to={`/inbox/${r.id}${p.search}`}
      aria-current={p.selected ? "true" : undefined}
      className={cn(
        "flex gap-2.5 border-b border-l-2 border-l-transparent px-3 py-2.5 text-sm text-foreground no-underline hover:bg-muted/60",
        "aria-[current=true]:border-l-primary aria-[current=true]:bg-primary-soft",
        p.fresh && "bg-muted",
      )}
    >
      <Initials name={r.customer.name} platform={p.platform} className="size-9" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className={cn("flex min-w-0 flex-1 gap-1", unread ? "font-semibold" : "font-medium")}>
            <OneLine text={r.customer.name} />
            {r.newLead === true && <span className="shrink-0 text-xs font-semibold text-st-green-fg">· mới</span>}
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">{timeText(r.lastMessageAt, p.now)}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <span
            data-cat-chu
            className={cn(
              "min-w-0 flex-1 truncate text-xs",
              unread ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            {lastLine(r)}
          </span>
          {unread ? (
            <Badge className="h-4 min-w-4 px-1 text-2xs" aria-label={`${String(r.unreadCount)} chưa đọc`}>
              {unreadText(r.unreadCount)}
            </Badge>
          ) : r.status === "pending" ? (
            <span className="shrink-0 text-xs text-st-amber-fg">{STATUS_TEXT.pending}</span>
          ) : null}
        </span>
        {tags.length > 0 && (
          <span className="mt-0.5 flex min-w-0 items-center gap-1 overflow-hidden">
            {tags.map((t) => (
              <TagChip key={t.id} name={t.name} color={t.color} className="h-5" />
            ))}
            <MoreTag hidden={r.tags.slice(MAX_TAGS).map((t) => t.name)} />
          </span>
        )}
      </span>
    </Link>
  );
}

export interface ConversationListProps {
  rows: readonly ConversationSummary[];
  flash: ReadonlySet<string>;
  selectedId?: string;
  search: string;
  now: number;
  footer?: ReactNode;
  pagePlatform: ReadonlyMap<string, Platform>;
}

export function ConversationList({
  rows,
  flash,
  selectedId,
  search,
  now,
  footer,
  pagePlatform,
}: ConversationListProps) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div role="list" aria-label="Hội thoại">
        {rows.map((r) => (
          <div role="listitem" key={r.id}>
            <Row
              row={r}
              search={search}
              selected={r.id === selectedId}
              fresh={flash.has(r.id)}
              now={now}
              platform={pagePlatform.get(r.pageId) ?? "other"}
            />
          </div>
        ))}
      </div>
      {footer}
    </div>
  );
}
