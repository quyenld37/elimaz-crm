// Màn Hộp chat /inbox và /inbox/:conversationId (Task 725, mẫu src/mau1812/ChatScreen.tsx: danh sách cuộc chat trái
// 320px, tin nhắn giữa, thông tin khách phải 288px; chức năng từ màn cũ 41cddb47 InboxPage):
// - Cột trái: ô nền tảng, ô tìm + phễu lọc + lọc nhanh, danh sách cuộn ảo, "Tải thêm 50"; bật "Khách chưa trả lời" (thanh
//   trên) thì cột trái là danh sách nhắc lại. Mất kết nối realtime: băng "Tải lại ngay".
// - Bộ lọc trên URL, nhớ trên máy; mở /inbox không tham số lọc → bộ lọc lần trước (HV06).
// - Từ xl: ba cột. md–xl: hai cột, thông tin khách là Sheet mở bằng nút ⓘ ở đầu hội thoại. Điện thoại: danh sách → hội
//   thoại toàn màn, nút ‹ về danh sách giữ bộ lọc (HV02).
import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { getMe, listChannelAccounts, listConversationTags, listStaff, type ConversationSummary } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { hasPermission } from "../../app/nav";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "cn";
import { EmptyBlock, ErrorBlock, LoadingLines, Num } from "../../shared/khung";
import { useRealtimeState } from "../../shell/realtimeState";
import { ConversationList } from "./ConversationList";
import { Filters } from "./Filters";
import { DEFAULT_HOURS, FollowUps, followUpsQuery, InboxTopBar } from "./FollowUps";
import {
  DEFAULT_FILTERS,
  hasFilterParams,
  isDefault,
  readFilters,
  writeFilters,
  type InboxFilters,
} from "./inboxRules";
import { PlatformSelect } from "./PlatformSelect";
import { pagesOf, platformOf, readDefaultPlatform, writeDefaultPlatform, type PlatformChoice } from "./platform";
import { beep, readSavedFilters, readSound, saveFilters, writeSound } from "./prefs";
import { useConversationCounts } from "./useConversationCounts";
import { useConversationList } from "./useConversationList";

const ConversationView = lazy(() => import("./conversation/ConversationView"));
const SidePanel = lazy(() => import("./side-panel/SidePanel"));

/** Chủ đề realtime của tài khoản kênh (máy chủ: channel.TopicStatus). */
export const CHANNEL_TOPIC = "channel.status";

function emptyText(f: InboxFilters): string {
  if (f.unread) return "Không còn tin chưa đọc. Bỏ lọc để xem cả hội thoại đã đọc.";
  if (f.q.trim() !== "") return `Không có hội thoại nào của khách khớp "${f.q.trim()}".`;
  if (!isDefault(f)) return "Không có hội thoại nào khớp bộ lọc.";
  return "Chưa có tin nhắn hay comment nào. Tin mới sẽ tự hiện ở đây.";
}

/** Bộ lọc trên URL; URL không có tham số lọc mà máy có bộ lọc đã lưu → dùng bộ lọc đã lưu và ghi lên URL. */
function useInboxFilters() {
  const [sp, setSp] = useSearchParams();
  const saved = hasFilterParams(sp) ? "" : readSavedFilters();
  const restoring = saved !== "";
  const filters = readFilters(restoring ? new URLSearchParams(saved) : sp);
  const text = writeFilters(filters).toString();
  useEffect(() => {
    if (restoring) setSp(new URLSearchParams(saved), { replace: true });
    else saveFilters(text);
  }, [restoring, saved, setSp, text]);
  const setFilters = (f: InboxFilters) => {
    const next = writeFilters(f);
    saveFilters(next.toString());
    setSp(next, { replace: true });
  };
  return { filters, setFilters, search: text === "" ? "" : `?${text}` };
}

export function InboxPage() {
  const { conversationId } = useParams();
  const { filters, setFilters, search } = useInboxFilters();
  const realtime = useRealtimeState();
  const now = useNow();
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const grants = me.data?.grants ?? [];
  const meId = me.data?.userId ?? "";

  const [sound, setSound] = useState(readSound);
  const soundRef = useRef({ sound, meId });
  useEffect(() => {
    soundRef.current = { sound, meId };
  });
  // Một tiếng cho mỗi lần tải phần đổi có tin mới chưa đọc ở hội thoại của tôi hoặc chưa ai nhận.
  const onFresh = (rows: readonly ConversationSummary[]) => {
    const s = soundRef.current;
    const mine = (r: ConversationSummary) => r.assignee === undefined || r.assignee.id === s.meId;
    if (s.sound && rows.some((r) => r.unreadCount > 0 && mine(r))) beep();
  };
  const counts = useConversationCounts();
  const accounts = useQuery({
    queryKey: queryKey(CHANNEL_TOPIC, "accounts"),
    queryFn: () => unwrap(listChannelAccounts()),
  });
  const accountList = accounts.data?.items ?? [];
  // Nền tảng: một Page thì lọc ở máy chủ, nhiều Page thì lọc trong trang đã tải (máy chủ chỉ lọc một pageId).
  const [defaultPlatform, setDefaultPlatform] = useState<PlatformChoice>(readDefaultPlatform);
  const [platform, setPlatform] = useState<PlatformChoice>(defaultPlatform);
  const platformPages = pagesOf(accountList, platform);
  const onePage =
    platform !== "all" && filters.page === "" && platformPages.length === 1 ? platformPages[0] : undefined;
  const list = useConversationList(onePage === undefined ? filters : { ...filters, page: onePage }, { onFresh });
  const inPlatform = new Set(platformPages);
  const known = new Set(accountList.map((a) => a.id));
  const rows =
    platform === "all" ? list.rows : list.rows.filter((r) => !known.has(r.pageId) || inPlatform.has(r.pageId));
  const tags = useQuery({
    queryKey: queryKey("conversation.tags", "list"),
    queryFn: () => unwrap(listConversationTags()),
  });
  const canManage = hasPermission(grants, "channel.manage");
  const canStaff = hasPermission(grants, "identity.users.manage");
  const staff = useQuery({
    queryKey: queryKey("identity.staff"),
    enabled: canStaff,
    queryFn: () => unwrap(listStaff()),
  });
  const followUps = useQuery(followUpsQuery(filters.page, DEFAULT_HOURS));
  const pagePlatform = new Map(accountList.map((a) => [a.id, platformOf(a)] as const));
  const others = (staff.data ?? []).filter((u) => u.id !== meId && u.status === "active");
  const [infoFor, setInfoFor] = useState<string | null>(null);
  const open = conversationId !== undefined;

  const footer = (
    <div className="flex items-center justify-between gap-2 p-3 text-xs text-muted-foreground">
      <span>
        Đang xem <Num value={rows.length} /> hội thoại
      </span>
      {list.hasNextPage && (
        <Button size="sm" variant="outline" disabled={list.isFetchingNextPage} onClick={list.fetchNextPage}>
          Tải thêm 50
        </Button>
      )}
    </div>
  );
  const listBody = filters.followUp ? (
    <FollowUps pageId={filters.page} search={search} now={now} grants={grants} />
  ) : list.isError ? (
    <div className="p-3">
      <ErrorBlock
        what="hội thoại"
        requestId={list.error instanceof ApiError ? list.error.requestId : undefined}
        onRetry={list.reload}
      />
    </div>
  ) : list.isPending ? (
    <LoadingLines rows={6} className="p-3" />
  ) : rows.length === 0 ? (
    <div className="p-3">
      {accounts.isSuccess && accountList.length === 0 ? (
        <EmptyBlock
          title="Chưa nối Page nào"
          text={
            canManage
              ? "Nối page trên Pancake để tin nhắn và comment về đây."
              : "Nhờ quản trị nối page trên Pancake để tin nhắn và comment về đây."
          }
          action={
            canManage ? (
              <Button asChild variant="outline">
                <Link to="/settings/channels">Mở trang kênh</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <EmptyBlock
          title="Không có hội thoại nào"
          text={emptyText(filters)}
          action={
            isDefault(filters) ? undefined : (
              <Button
                variant="outline"
                onClick={() => {
                  setFilters(DEFAULT_FILTERS);
                }}
              >
                Bỏ lọc
              </Button>
            )
          }
        />
      )}
    </div>
  ) : (
    <ConversationList
      rows={rows}
      flash={list.flash}
      {...(conversationId === undefined ? {} : { selectedId: conversationId })}
      search={search}
      now={now}
      footer={footer}
      pagePlatform={pagePlatform}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col md:h-full">
      <InboxTopBar
        sound={sound}
        onSound={(on) => {
          writeSound(on);
          setSound(on);
        }}
        followUp={filters.followUp}
        followUpCount={followUps.data?.items.length}
        onFollowUp={() => {
          setFilters({ ...filters, followUp: !filters.followUp });
        }}
      />
      {realtime === "reconnecting" && (
        <Alert className="m-2 w-auto">
          <AlertTitle className="flex items-center justify-between gap-2">
            Mất kết nối, đang nối lại.
            <Button size="sm" variant="outline" onClick={list.reload}>
              Tải lại ngay
            </Button>
          </AlertTitle>
        </Alert>
      )}
      <div className="flex min-h-0 flex-1">
        <section
          aria-label="Danh sách hội thoại"
          className={cn(
            "flex min-h-0 w-full shrink-0 flex-col border-r bg-background md:w-80",
            open && "max-md:hidden",
          )}
        >
          <div className="flex flex-col gap-2 border-b p-3">
            <PlatformSelect
              accounts={accountList}
              counts={counts.data?.byPage}
              value={platform}
              defaultValue={defaultPlatform}
              canManage={canManage}
              onChange={(p) => {
                setPlatform(p);
                if (filters.page !== "") setFilters({ ...filters, page: "" });
              }}
              onMakeDefault={(p) => {
                writeDefaultPlatform(p);
                setDefaultPlatform(p);
              }}
            />
            {!filters.followUp && (
              <Filters
                value={filters}
                onChange={setFilters}
                tags={tags.data?.items ?? []}
                staff={others}
                unreadTotal={counts.data?.byPage.reduce((n, c) => n + c.unread, 0)}
                accounts={accountList.filter((a) => inPlatform.has(a.id))}
                counts={counts.data}
              />
            )}
          </div>
          {listBody}
        </section>
        <section
          aria-label="Hội thoại"
          className={cn("min-h-0 min-w-0 flex-1 flex-col bg-page", open ? "flex" : "hidden md:flex")}
        >
          {open ? (
            <Suspense fallback={<LoadingLines rows={4} className="p-4" />}>
              <ConversationView
                key={conversationId}
                conversationId={conversationId}
                backTo={`/inbox${search}`}
                onInfo={() => {
                  setInfoFor(conversationId);
                }}
              />
            </Suspense>
          ) : (
            <p className="m-auto p-6 text-sm text-muted-foreground">
              Chọn một hội thoại ở danh sách để xem tin và trả lời.
            </p>
          )}
        </section>
        {open && (
          <aside
            aria-label="Thông tin khách"
            className="hidden w-72 shrink-0 flex-col overflow-y-auto border-l bg-background xl:flex"
          >
            <Suspense fallback={null}>
              <SidePanel conversationId={conversationId} />
            </Suspense>
          </aside>
        )}
      </div>
      {open && (
        <Sheet
          open={infoFor === conversationId}
          onOpenChange={(o) => {
            if (!o) setInfoFor(null);
          }}
        >
          <SheetContent side="right" className="w-80 gap-0 p-0 sm:max-w-80">
            <SheetHeader className="border-b">
              <SheetTitle>Thông tin khách</SheetTitle>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <Suspense fallback={null}>
                <SidePanel conversationId={conversationId} />
              </Suspense>
            </div>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
