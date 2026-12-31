// "Khách chưa trả lời": khách mà tin cuối là của shop, im quá số giờ chọn và còn trong hạn gửi. Bấm Gửi là điền mẫu rồi
// đưa vào hàng chờ của đúng hội thoại đó, không đụng chữ đang soạn dở.
import { useQuery } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { Check, Clock, MessageCircleReply, SendHorizontal, TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import {
  getMe,
  listFollowUps,
  listReplyTemplates,
  type ChannelAccount,
  type FollowUpItem,
  type ReplyTemplate,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { VN_TIME_ZONE } from "../../app/time";
import { useNow } from "../../app/useNow";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { EmptyBlock, ErrorBlock, LoadingLines, LockedItems, PickField, failToast, usePerms } from "../../shared/khung";
import { PlatformIcon } from "../../shared/PlatformIcon";
import { canOnPage } from "./conversation/conversationRules";
import { drafts } from "./conversation/drafts";
import { useRenderTemplate } from "./conversation/messageWrites";
import { missingText, readableBody, usableImages } from "./conversation/templateRules";
import {
  DEFAULT_HOURS,
  FOLLOW_UP_LIMIT,
  HOURS,
  chosenTemplate,
  clock,
  keepSent,
  rowState,
  usableTemplates,
} from "./followUpRules";
import { initial } from "./inboxRules";
import { platformOf } from "./platform";

const HM = new Intl.DateTimeFormat("en-GB", {
  timeZone: VN_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Danh sách của trang đang chọn ("" : mọi trang). Đang mở thì tự tải lại mỗi phút, đang đóng chỉ để đếm thì 5 phút. */
export function useFollowUps(pageId: string, open: boolean) {
  const [hours, setHours] = useState<number>(DEFAULT_HOURS);
  const list = useQuery({
    queryKey: queryKey("conversation.followups", pageId, hours),
    queryFn: () =>
      unwrap(
        listFollowUps({
          query: { afterHours: hours, limit: FOLLOW_UP_LIMIT, ...(pageId === "" ? {} : { pageId }) },
        }),
      ),
    staleTime: 60_000,
    refetchInterval: open ? 60_000 : 5 * 60_000,
  });
  return { hours, setHours, list };
}
export type FollowUpsState = ReturnType<typeof useFollowUps>;

export function FollowUps({
  state: { hours, setHours, list },
  accounts,
  pageIds,
  search,
}: {
  state: FollowUpsState;
  accounts: readonly ChannelAccount[];
  /** Các trang đang xem. */
  pageIds: readonly string[];
  /** Bộ lọc trên địa chỉ, giữ khi mở hội thoại. */
  search: string;
}) {
  const now = useNow();
  const grants = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) }).data?.grants ?? [];
  const templates = useQuery({
    queryKey: queryKey("conversation.templates", "all"),
    queryFn: () => unwrap(listReplyTemplates()),
  });
  const [templateId, setTemplateId] = useState("");
  const usable = usableTemplates(templates.data?.items ?? [], pageIds);
  const template = chosenTemplate(usable, templateId);

  const fresh = list.data?.items;
  const [shown, setShown] = useState<readonly FollowUpItem[]>(fresh ?? []);
  const [seen, setSeen] = useState(fresh);
  if (fresh !== undefined && fresh !== seen) {
    setSeen(fresh);
    setShown(
      keepSent(
        shown,
        fresh,
        (id) => drafts.followedUpAt(id) !== undefined || drafts.outbox(id).some((o) => o.followUp === true),
      ),
    );
  }
  const rows = shown.filter((i) => pageIds.includes(i.pageId));
  const listed = new Set(fresh?.map((i) => i.conversationId));
  const pageById = new Map(accounts.map((a) => [a.id, a]));

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex flex-col gap-3 border-b bg-page p-3">
        <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2">
          <PickField
            label="Khách im từ"
            empty=""
            className="max-md:data-[size=default]:h-11"
            value={String(hours)}
            options={HOURS.map((h) => ({ id: String(h), name: `${String(h)} giờ` }))}
            disabled={false}
            onChange={(v) => {
              setHours(Number(v));
            }}
          />
          <PickField
            label="Mẫu nhắn lại"
            empty={templates.isPending ? "Đang tải mẫu" : "Chọn mẫu"}
            className="max-md:data-[size=default]:h-11"
            value={template?.id ?? ""}
            options={usable.map((t) => ({ id: t.id, name: `/${t.shortcut} · ${t.title}` }))}
            disabled={usable.length === 0}
            onChange={setTemplateId}
          />
        </div>
        <TemplateNote
          template={template}
          none={templates.data !== undefined && usable.length === 0}
          failed={templates.isError && templates.data === undefined}
          onRetry={() => void templates.refetch()}
        />
        <LockedItems items={["Gửi tất cả"]} />
      </div>
      {list.isPending ? (
        <div className="p-3">
          <LoadingLines n={6} />
        </div>
      ) : list.isError && fresh === undefined ? (
        <ErrorBlock error={list.error} what="khách chưa trả lời" onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyBlock
          icon={MessageCircleReply}
          title={
            fresh?.length === FOLLOW_UP_LIMIT ? "Chưa thấy khách ở nền tảng này" : "Không có khách nào chưa trả lời"
          }
          text={
            fresh?.length === FOLLOW_UP_LIMIT
              ? `${String(FOLLOW_UP_LIMIT)} khách sắp hết hạn nhất đều ở nền tảng khác. Chọn đúng một trang để xem riêng trang đó.`
              : `Khách im từ ${String(hours)} giờ sau tin của shop thì hiện ở đây.`
          }
        />
      ) : (
        <>
          <ul>
            {rows.map((item) => (
              <Row
                key={item.conversationId}
                item={item}
                page={pageById.get(item.pageId)}
                template={template}
                canReply={canOnPage(grants, "conversation.reply", item.pageId)}
                listedAt={listed.has(item.conversationId) ? list.dataUpdatedAt : undefined}
                now={now}
                to={`/inbox/${encodeURIComponent(item.conversationId)}${search === "" ? "" : `?${search}`}`}
              />
            ))}
          </ul>
          {fresh?.length === FOLLOW_UP_LIMIT && (
            <p className="p-3 text-center text-xs text-muted-foreground">
              Đang hiện {FOLLOW_UP_LIMIT} khách sắp hết hạn nhất.
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Câu xem trước của mẫu đang chọn, hoặc vì sao chưa chọn được. */
function TemplateNote({
  template,
  none,
  failed,
  onRetry,
}: {
  template: ReplyTemplate | undefined;
  none: boolean;
  failed: boolean;
  onRetry: () => void;
}) {
  const { can } = usePerms();
  if (failed)
    return (
      <p role="alert" className="flex items-center gap-2 text-small">
        Chưa tải được mẫu trả lời
        <Button variant="outline" size="sm" className="max-md:h-11" onClick={onRetry}>
          Thử lại
        </Button>
      </p>
    );
  if (none)
    return (
      <p className="text-small text-foreground-mid">
        Chưa có mẫu trả lời dùng chung.{" "}
        {can("conversation.settings") && (
          <Button asChild variant="link" className="h-auto p-0 text-primary-strong">
            <Link to="/settings/templates">Thêm mẫu</Link>
          </Button>
        )}
      </p>
    );
  if (template === undefined) return null;
  const { list, lost } = usableImages(template.images);
  return (
    <>
      <p className="text-small break-words text-foreground-mid">“{readableBody(template.body)}”</p>
      {list.length > 0 && (
        <div className="flex gap-1.5">
          {list.map((x, i) => (
            <img
              key={x.fileId}
              src={x.url}
              alt={`Ảnh ${String(i + 1)} của mẫu`}
              className="size-10 rounded-lg object-cover"
            />
          ))}
        </div>
      )}
      {lost > 0 && <p className="text-xs text-st-amber-fg">{lost} ảnh của mẫu đã mất, khách không nhận được ảnh đó.</p>}
    </>
  );
}

function Row({
  item,
  page,
  template,
  canReply,
  listedAt,
  now,
  to,
}: {
  item: FollowUpItem;
  page: ChannelAccount | undefined;
  template: ReplyTemplate | undefined;
  canReply: boolean;
  /** Lần đọc gần nhất còn thấy khách này; undefined: máy chủ không còn liệt kê. */
  listedAt: number | undefined;
  now: number;
  to: string;
}) {
  const id = item.conversationId;
  const outbox = useSyncExternalStore(drafts.subscribe, () => drafts.outbox(id));
  const sentAt = useSyncExternalStore(drafts.subscribe, () => drafts.followedUpAt(id));
  const render = useRenderTemplate();
  const state = rowState(outbox, sentAt, listedAt);
  const time = clock(item, now);
  const readOnly = page?.sendMode !== "enabled";

  const send = async () => {
    if (template === undefined) return;
    const r = await render.run({ templateId: template.id, conversationId: id });
    if (!r.ok) {
      const missing = r.error instanceof ApiError && r.error.code === "template_variable_missing";
      failToast(
        `Chưa gửi được cho ${item.customer.name}`,
        missing && r.error instanceof ApiError ? missingText(r.error.details.name) : r.error,
      );
      return;
    }
    drafts.queueFollowUp(id, r.data.text, usableImages(r.data.images).list, crypto.randomUUID());
  };

  return (
    <li className="flex items-center gap-3 border-b px-3 py-2.5">
      <Link to={to} className="flex min-w-0 flex-1 items-center gap-3">
        <span className="relative shrink-0">
          <Avatar size="lg">
            {item.customer.avatarUrl !== undefined && <AvatarImage src={item.customer.avatarUrl} alt="" />}
            <AvatarFallback className="font-semibold">{initial(item.customer.name)}</AvatarFallback>
          </Avatar>
          {page !== undefined && (
            <PlatformIcon platform={platformOf(page)} className="absolute -right-1 -bottom-1 ring-2 ring-background" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{item.customer.name}</span>
          <span className="block truncate text-small text-foreground-mid">
            Bạn: {item.lastStaffSnippet ?? "[Tệp đính kèm]"}
          </span>
          {state.kind !== "sent" && (
            <span
              className={cn(
                "flex items-center gap-1 text-xs",
                time.urgent ? "font-semibold text-st-red-fg" : "text-muted-foreground",
              )}
            >
              <Clock aria-hidden className="size-3 shrink-0" /> {time.text}
            </span>
          )}
        </span>
      </Link>
      {state.kind === "sent" ? (
        <span role="status" className="flex shrink-0 items-center gap-1 text-xs font-semibold text-st-green-fg">
          <Check aria-hidden className="size-3.5" /> Đã gửi {HM.format(state.at)}
        </span>
      ) : state.kind === "stuck" ? (
        <Button asChild size="sm" variant="outline" className="text-destructive max-md:h-11">
          <Link to={to}>
            <TriangleAlert /> Chưa gửi được
          </Link>
        </Button>
      ) : readOnly ? (
        <LockedItems items={["Gửi"]} />
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="max-md:h-11"
          aria-label={`Gửi cho ${item.customer.name}`}
          disabled={!canReply || template === undefined || time.expired || state.kind === "sending" || render.pending}
          onClick={() => void send()}
        >
          {state.kind === "sending" || render.pending ? <Spinner /> : <SendHorizontal />} Gửi
        </Button>
      )}
    </li>
  );
}
