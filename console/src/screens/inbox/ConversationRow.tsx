// Một hội thoại, đúng hai dòng. Chỉ hai thứ nổi: chưa đọc (tên đậm, số nền xanh) và đang chọn (nền xanh nhạt).
import { memo, useSyncExternalStore } from "react";
import { Link } from "react-router";
import type { ChannelAccount, ConversationSummary } from "../../api";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "cn";
import { orderDrafts } from "./side-panel/orderDrafts";
import { channelBadge, channelName, initial, timeText, unreadText } from "./inboxRules";

export const ConversationRow = memo(function ConversationRow({
  row,
  page,
  now,
  selected,
  flash,
  to,
}: {
  row: ConversationSummary;
  page: ChannelAccount | undefined;
  now: number;
  selected: boolean;
  /** Vừa có tin mới: sáng nền một lát. */
  flash: boolean;
  to: string;
}) {
  const unread = row.unreadCount > 0;
  const failed = row.lastSendFailed === true;
  const drafting = useSyncExternalStore(orderDrafts.subscribe, () => orderDrafts.drafting(row.id));
  const prefix = row.lastDirection === "out" ? "Bạn: " : row.kind === "comment" ? "Bình luận: " : "";
  return (
    <li className="[contain-intrinsic-size:auto_64px] [content-visibility:auto]">
      <Link
        to={to}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "flex h-16 items-center gap-3 px-3 transition-colors duration-200",
          selected ? "bg-primary-soft" : flash ? "bg-muted" : "hover:bg-muted/60",
        )}
      >
        <span className="relative shrink-0">
          <Avatar size="lg">
            {row.customer.avatarUrl !== undefined && <AvatarImage src={row.customer.avatarUrl} alt="" />}
            <AvatarFallback className="font-semibold">{initial(row.customer.name)}</AvatarFallback>
          </Avatar>
          {page !== undefined && (
            <span
              role="img"
              aria-label={channelName(page)}
              className="absolute -right-1.5 -bottom-1 min-w-4 rounded-full border bg-background px-0.5 text-center text-xs leading-4 font-semibold text-foreground-mid"
            >
              {channelBadge(page)}
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className={cn("min-w-0 flex-1 truncate text-sm", unread && "font-semibold")}>
              {row.customer.name}
            </span>
            <span className="shrink-0 text-xs text-foreground-mid tabular-nums">
              {timeText(row.lastMessageAt, now)}
            </span>
          </span>
          <span className="flex items-center gap-2">
            {drafting && <span className="shrink-0 text-xs font-semibold text-primary-strong">Đang soạn đơn</span>}
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-sm",
                failed ? "text-destructive" : unread ? "text-foreground" : "text-foreground-mid",
              )}
            >
              {failed ? "Chưa gửi được" : `${prefix}${row.lastSnippet ?? ""}`}
            </span>
            {unread && (
              <span className="min-w-5 shrink-0 rounded-full bg-primary px-1.5 text-center text-xs leading-5 font-semibold text-primary-foreground tabular-nums">
                <span aria-hidden>{unreadText(row.unreadCount)}</span>
                <span className="sr-only">{row.unreadCount} tin chưa đọc</span>
              </span>
            )}
          </span>
        </span>
      </Link>
    </li>
  );
});
