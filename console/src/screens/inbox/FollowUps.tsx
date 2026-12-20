// "Khách chưa trả lời" (Task 725; chức năng từ màn cũ 41cddb47 FollowUps, InboxTopBar): chip có số và chuông âm báo trên
// thanh trên của vỏ (#top-slot / #top-slot-phone, portal); bật chip thì cột trái thay bằng danh sách khách im quá số giờ
// chọn, gửi mẫu nhắc lại một chạm (renderReplyTemplate → sendMessage, mỗi bước một khóa). Máy chủ (listFollowUps) chỉ trả
// hội thoại shop nói sau cùng, cửa sổ 24 giờ còn ít nhất 5 phút; khách "không liên hệ", đã chặn Page không có.
import { useQuery } from "@tanstack/react-query";
import { Bell, BellOff } from "lucide-react";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { listFollowUps, listReplyTemplates, type FollowUpItem, type Grant, type ReplyTemplate } from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { subscribeMedia } from "../../shared/media";
import { EmptyBlock, ErrorBlock, LoadingLines, OneLine } from "../../shared/khung";
import { canOnPage } from "./conversation/conversationRules";
import { sendErrorText, useRenderTemplate, useSendMessage } from "./conversation/messageWrites";
import { Initials } from "./parts";
import { CONVERSATION_TOPIC } from "./useConversationList";

const HOURS = [1, 3, 6, 12] as const;
export const DEFAULT_HOURS = 3;

/** Dùng chung cho danh sách và số trên chip (cùng khóa, một lần tải); tối đa 100 dòng để chip không đếm thiếu. */
export function followUpsQuery(pageId: string, hours: number) {
  return {
    queryKey: queryKey(CONVERSATION_TOPIC, "follow-ups", pageId, hours),
    queryFn: () =>
      unwrap(listFollowUps({ query: { afterHours: hours, limit: 100, ...(pageId === "" ? {} : { pageId }) } })),
  };
}

const PHONE = "(max-width: 767px)";
const subscribePhone = subscribeMedia(PHONE);
function findSlot(): HTMLElement | null {
  const phone = typeof window.matchMedia === "function" && window.matchMedia(PHONE).matches;
  return document.getElementById(phone ? "top-slot-phone" : "top-slot");
}

/** Chip "Khách chưa trả lời" và chuông, dựng vào ô của vỏ; test không dựng vỏ thì vẽ ngay trong trang. */
export function InboxTopBar(p: {
  sound: boolean;
  onSound: (on: boolean) => void;
  followUp: boolean;
  followUpCount: number | undefined;
  onFollowUp: () => void;
}) {
  const slot = useSyncExternalStore(subscribePhone, findSlot, () => null);
  const bar: ReactNode = (
    <>
      <Toggle
        variant="outline"
        size="sm"
        pressed={p.followUp}
        onPressedChange={p.onFollowUp}
        className="shrink-0 data-[state=on]:border-primary data-[state=on]:bg-primary-soft"
      >
        <span className="max-lg:sr-only">Khách</span> chưa trả lời
        {p.followUpCount !== undefined && <span className="tabular-nums">{p.followUpCount}</span>}
      </Toggle>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Toggle
              variant="outline"
              size="sm"
              aria-label="Âm báo tin mới"
              pressed={p.sound}
              onPressedChange={p.onSound}
            >
              {p.sound ? <Bell /> : <BellOff />}
            </Toggle>
          </TooltipTrigger>
          <TooltipContent>{p.sound ? "Âm báo tin mới: đang bật" : "Âm báo tin mới: đang tắt"}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </>
  );
  return slot === null ? <div className="flex justify-end gap-2 px-3 pt-2">{bar}</div> : createPortal(bar, slot);
}

/** "5 giờ", "40 phút" kể từ mốc (làm tròn xuống). */
function since(iso: string, nowMs: number): string {
  const min = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 60_000));
  return min >= 60 ? `${String(Math.floor(min / 60))} giờ` : `${String(min)} phút`;
}

/** "Còn 19 giờ để nhắn" tới khi cửa sổ 24 giờ đóng. */
function left(iso: string, nowMs: number): string {
  const min = Math.max(0, Math.floor((Date.parse(iso) - nowMs) / 60_000));
  return min >= 60 ? `Còn ${String(Math.floor(min / 60))} giờ để nhắn` : `Còn ${String(min)} phút để nhắn`;
}

const usable = (t: ReplyTemplate, pageId: string) => t.pageId === undefined || t.pageId === pageId;

export function FollowUps({
  pageId,
  search,
  now,
  grants,
}: {
  pageId: string;
  search: string;
  now: number;
  grants: readonly Grant[];
}) {
  const [hours, setHours] = useState<number>(DEFAULT_HOURS);
  const [tplId, setTplId] = useState("");
  const [sent, setSent] = useState<ReadonlyMap<string, { shortcut: string; at: string }>>(new Map());
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const list = useQuery(followUpsQuery(pageId, hours));
  const templates = useQuery({
    queryKey: queryKey("conversation.templates", "follow-ups", pageId),
    queryFn: () => unwrap(listReplyTemplates({ query: pageId === "" ? {} : { pageId } })),
  });
  const render = useRenderTemplate();
  const send = useSendMessage();
  const tpls = templates.data?.items ?? [];
  const tpl = tpls.find((t) => t.id === tplId) ?? tpls[0];

  const sendTo = async (row: FollowUpItem, t: ReplyTemplate) => {
    const id = row.conversationId;
    setBusy(id);
    setErrors((m) => new Map([...m].filter(([k]) => k !== id)));
    const r = await render.run({ templateId: t.id, conversationId: id });
    const s = r.ok ? await send.run({ conversationId: id, req: { text: r.data.text } }) : r;
    setBusy(null);
    if (s.ok) setSent((m) => new Map(m).set(id, { shortcut: t.shortcut, at: s.data.sentAt }));
    else setErrors((m) => new Map(m).set(id, sendErrorText(s.error)));
  };
  const rows = list.data?.items ?? [];
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-2 border-b p-3">
        <div className="grid grid-cols-[6.5rem_1fr] gap-2">
          <Field>
            <FieldLabel htmlFor="nhac-gio">Im lặng quá</FieldLabel>
            <Select
              value={String(hours)}
              onValueChange={(h) => {
                setHours(Number(h));
              }}
            >
              <SelectTrigger id="nhac-gio" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {HOURS.map((h) => (
                  <SelectItem key={h} value={String(h)}>
                    {h} giờ
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {tpls.length > 0 && (
            <Field className="min-w-0">
              <FieldLabel htmlFor="nhac-mau">Mẫu nhắc lại</FieldLabel>
              <Select value={tpl?.id ?? ""} onValueChange={setTplId}>
                <SelectTrigger id="nhac-mau" className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {tpls.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      /{t.shortcut} — {t.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
        </div>
        {templates.isSuccess && tpls.length === 0 && (
          <p className="text-xs text-muted-foreground">
            Chưa có mẫu trả lời nào để nhắn lại. Quản lý tạo mẫu ở Cài đặt hộp chat.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Shop nói sau cùng, khách im lặng quá {hours} giờ. Không có ở đây: khách quá 24 giờ, khách "không liên hệ",
          khách đã chặn Page.
        </p>
      </div>
      {list.isPending && <LoadingLines rows={4} className="p-3" />}
      {list.isError && (
        <div className="p-3">
          <ErrorBlock
            what="khách chưa trả lời"
            requestId={list.error instanceof ApiError ? list.error.requestId : undefined}
            onRetry={() => void list.refetch()}
          />
        </div>
      )}
      {list.isSuccess && rows.length === 0 && (
        <div className="p-3">
          <EmptyBlock title="Không có khách nào đang chờ nhắn lại" />
        </div>
      )}
      {rows.length > 0 && (
        <ul aria-label="Khách chưa trả lời">
          {rows.map((r) => {
            const done = sent.get(r.conversationId);
            const err = errors.get(r.conversationId);
            const canSend = canOnPage(grants, "conversation.reply", r.pageId);
            return (
              <li key={r.conversationId} className="flex flex-col gap-2 border-b px-3 py-2.5">
                <Link to={`/inbox/${r.conversationId}${search}`} className="flex min-w-0 gap-2.5 text-sm no-underline">
                  <Initials name={r.customer.name} className="size-9" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex min-w-0 items-baseline gap-2">
                      <OneLine text={r.customer.name} className="flex-1 font-medium" />
                      <span className="shrink-0 text-xs text-muted-foreground">{since(r.lastStaffMessageAt, now)}</span>
                    </span>
                    {r.lastStaffSnippet !== undefined && (
                      <OneLine text={`Bạn: ${r.lastStaffSnippet}`} className="text-xs text-muted-foreground" />
                    )}
                    <span className="text-xs text-st-amber-fg">{left(r.windowEndsAt, now)}</span>
                  </span>
                </Link>
                <div className="flex flex-wrap items-center gap-2 pl-11.5">
                  {done !== undefined ? (
                    <Badge variant="outline" className="h-auto text-st-green-fg">
                      Đã gửi mẫu /{done.shortcut} lúc {shortTime(done.at).split(" ")[0] ?? ""}
                    </Badge>
                  ) : !canSend ? (
                    <span className="text-xs text-muted-foreground">Bạn chưa được cấp quyền trả lời ở Page này</span>
                  ) : tpl === undefined ? null : usable(tpl, r.pageId) ? (
                    <Button size="sm" disabled={busy !== null} onClick={() => void sendTo(r, tpl)}>
                      Gửi mẫu /{tpl.shortcut}
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">Mẫu /{tpl.shortcut} chỉ dùng cho Page khác</span>
                  )}
                  {err !== undefined && (
                    <span className="text-xs text-destructive" role="alert">
                      {err}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {templates.isError && <p className="p-3 text-xs text-destructive">{errorMessage(templates.error)}</p>}
    </div>
  );
}
