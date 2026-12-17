// Màn Hộp chat /inbox và /inbox/:conversationId (kế hoạch M4 Task 34, số toàn cục 174; mockup
// docs/mockups/m4/inbox.html trạng thái A–C; hành vi HV02–HV08 cùng các dòng sửa HV03, HV04, HV06 của README).
// - Cột danh sách: băng một dòng (mất kết nối realtime có "Tải lại ngay", tài khoản kênh mất kết nối), một hàng "ô tìm +
//   Mọi Page ▾" kèm bộ lọc phụ trong menu (ux-0312 C-c), danh sách ảo cuộn riêng, "Tải thêm 50".
// - Task 621 (mockup ux-2911/hop-chat.html, C1–C9): không tiêu đề to và câu mô tả; chip "Khách chưa trả lời" và chuông âm
//   báo (tắt mặc định) ở thanh trên của khung (InboxTopBar); mỗi cột cuộn riêng, ô soạn dính đáy.
// - Bộ lọc nằm trên URL; mỗi lần đổi được nhớ trên máy; mở /inbox không tham số lọc → dùng bộ lọc lần trước.
// - Từ 1100 px: danh sách 330 | hội thoại | khung khách 300 (khi đang mở một hội thoại). 760–1099: hai cột, khung khách là
//   tấm trượt từ dưới mở bằng nút ⓘ ở đầu hội thoại. Dưới 760 (điện thoại): danh sách → hội thoại toàn màn, nút ‹ về
//   danh sách (C9, HV02).
// Hội thoại (Task 175) và khung bên phải (Task 176) nạp lười. "Khách chưa trả lời" (CH16, trạng thái D, Task 175)
// thay danh sách hội thoại khi bật.
import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { getMe, listChannelAccounts, listConversationTags, listStaff, type ConversationSummary } from "../../api";
import { unwrap } from "../../app/errors";
import { hasPermission } from "../../app/nav";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { useRealtimeState } from "../../shell/realtimeState";
import { CHANNELS_PATH, ChannelBanners } from "./ChannelBanners";
import { useConversationCounts } from "./useConversationCounts";
import { ConversationList } from "./ConversationList";
import { Filters } from "./Filters";
import { DEFAULT_HOURS, FollowUps, followUpsQuery } from "./FollowUps";
import { InboxTopBar } from "./InboxTopBar";
import {
  DEFAULT_FILTERS,
  hasFilterParams,
  isDefault,
  readFilters,
  writeFilters,
  type InboxFilters,
} from "./inboxRules";
import { beep, readSavedFilters, readSound, saveFilters, writeSound } from "./prefs";
import { pagesOf, readDefaultPlatform, writeDefaultPlatform, type PlatformChoice } from "./platform";
import { PlatformSelect } from "./PlatformSelect";
import { useConversationList } from "./useConversationList";
import "./inbox.css";
import { Button, EmptyState, ErrorState, LoadingState, Notice, ShadButton } from "../../ui";

const ConversationPane = lazy(() => import("./conversation/index"));
const SidePanel = lazy(() => import("./side-panel/index"));

/** Chủ đề realtime của tài khoản kênh (máy chủ: channel.TopicStatus). */
export const CHANNEL_TOPIC = "channel.status";

function emptyText(f: InboxFilters): string {
  if (f.unread) return "Không còn tin chưa đọc. Bỏ lọc để xem cả hội thoại đã đọc.";
  if (f.q.trim() !== "") return `Không có hội thoại nào của khách khớp "${f.q.trim()}".`;
  if (!isDefault(f)) return "Không có hội thoại nào khớp bộ lọc.";
  return "Chưa có tin nhắn hay comment nào. Tin mới sẽ tự hiện ở đây.";
}

/**
 * Bộ lọc của màn: URL. URL không có tham số lọc mà máy có bộ lọc đã lưu (HV06) → dùng bộ lọc đã lưu và ghi nó lên URL.
 * Mỗi lần người dùng đổi bộ lọc, lưu ngay (trước khi đổi URL) để "Bỏ lọc" không bị bộ lọc cũ lấy lại; mở bằng liên kết
 * có tham số lọc cũng được lưu.
 */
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
  // Cùng khóa với khung (src/shell/App.tsx) nên không gọi lại /api/v1/me.
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const grants = me.data?.grants ?? [];
  const meId = me.data?.userId ?? "";

  const [sound, setSound] = useState(readSound);
  const soundRef = useRef({ sound, meId });
  useEffect(() => {
    soundRef.current = { sound, meId };
  });
  // Một tiếng cho mỗi lần tải phần đổi có tin mới còn chưa đọc ở hội thoại của tôi hoặc chưa ai nhận.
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
  // Nền tảng (mockup ux-1612): mở Hộp chat là về nền tảng mặc định của máy; chọn nền tảng có đúng một Page thì lọc
  // theo Page đó ở máy chủ, nhiều Page thì lọc trong trang đã tải.
  // shortcut: lọc trong trang đã tải khi một nền tảng có nhiều Page (máy chủ chỉ lọc một pageId); thêm lọc theo danh
  // sách Page ở API khi shop nối từ hai Page cùng nền tảng.
  const [defaultPlatform, setDefaultPlatform] = useState<PlatformChoice>(readDefaultPlatform);
  const [platform, setPlatform] = useState<PlatformChoice>(defaultPlatform);
  const platformPages = pagesOf(accounts.data?.items ?? [], platform);
  const onePage =
    platform !== "all" && filters.page === "" && platformPages.length === 1 ? platformPages[0] : undefined;
  const list = useConversationList(onePage === undefined ? filters : { ...filters, page: onePage }, { onFresh });
  const inPlatform = new Set(platformPages);
  // Hội thoại của tài khoản không có trong danh sách kênh (chưa tải, đã gỡ) vẫn hiện: chỉ ẩn hội thoại của tài khoản đã
  // biết là thuộc nền tảng khác.
  const known = new Set((accounts.data?.items ?? []).map((a) => a.id));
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
  // Số trên chip "Khách chưa trả lời" (C8): cùng truy vấn với danh sách nhắc lại (giờ mặc định).
  const followUps = useQuery(followUpsQuery(filters.page, DEFAULT_HOURS));
  const accountList = accounts.data?.items ?? [];
  const zaloPages = new Set(accountList.filter((a) => a.channel === "zalo").map((a) => a.id));
  const others = (staff.data ?? []).filter((u) => u.id !== meId && u.status === "active");
  // Tấm khách trên màn hẹp (C9): mở bằng ⓘ, nhớ theo hội thoại nên đổi hội thoại là tự đóng.
  const [infoFor, setInfoFor] = useState<string | null>(null);

  const open = conversationId !== undefined;
  const infoOpen = open && infoFor === conversationId;
  const chatClass = ["chat", open ? "has-conv" : "is-2", infoOpen ? "info-open" : ""].filter((c) => c !== "").join(" ");
  const listFooter = (
    <div className="more">
      <span>{`Đang xem ${String(rows.length)} hội thoại`}</span>
      {list.hasNextPage && (
        <Button disabled={list.isFetchingNextPage} onClick={list.fetchNextPage}>
          Tải thêm 50
        </Button>
      )}
    </div>
  );
  return (
    <div className="inbox">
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
      <div className="inbox-notes">
        {realtime === "reconnecting" && (
          <Notice
            tone="warn"
            title="Mất kết nối, đang nối lại."
            action={{ label: "Tải lại ngay", onClick: list.reload }}
          />
        )}
        <ChannelBanners accounts={accountList} canManage={canManage} />
      </div>
      <div className={chatClass}>
        <div className="pane-list col">
          <div className="lh">
            <PlatformSelect
              accounts={accountList}
              counts={counts.data?.byPage}
              value={platform}
              defaultValue={defaultPlatform}
              onChange={(p) => {
                setPlatform(p);
                if (filters.page !== "") setFilters({ ...filters, page: "" });
              }}
              onMakeDefault={(p) => {
                writeDefaultPlatform(p);
                setDefaultPlatform(p);
              }}
            />
            <Filters
              value={filters}
              onChange={setFilters}
              tags={tags.data?.items ?? []}
              staff={others}
              unreadTotal={counts.data?.byPage.reduce((n, c) => n + c.unread, 0)}
              accounts={accountList.filter((a) => inPlatform.has(a.id))}
              counts={counts.data}
            />
          </div>
          {filters.followUp ? (
            <div className="rows">
              <FollowUps pageId={filters.page} search={search} now={now} grants={grants} />
            </div>
          ) : (
            <>
              {list.isError && (
                <div className="pane-b">
                  <ErrorState error={list.error} onRetry={list.reload} />
                </div>
              )}
              <LoadingState active={list.isPending} label="Đang tải hội thoại" kind="lines" rows={5} />
              {!list.isPending && !list.isError && rows.length === 0 && (
                <div className="pane-b">
                  {accounts.isSuccess && accountList.length === 0 ? (
                    <EmptyState
                      title="Chưa nối Page nào"
                      text={
                        canManage
                          ? "Nối page trên Pancake để tin nhắn và comment về đây."
                          : "Nhờ quản trị nối page trên Pancake để tin nhắn và comment về đây."
                      }
                      {...(canManage ? { action: { label: "Mở trang kênh", to: CHANNELS_PATH } } : {})}
                    />
                  ) : (
                    <EmptyState
                      title="Không có hội thoại nào"
                      text={emptyText(filters)}
                      {...(isDefault(filters)
                        ? {}
                        : {
                            action: {
                              label: "Bỏ lọc",
                              onClick: () => {
                                setFilters(DEFAULT_FILTERS);
                              },
                            },
                          })}
                    />
                  )}
                </div>
              )}
              {rows.length > 0 && (
                <ConversationList
                  rows={rows}
                  flash={list.flash}
                  {...(conversationId === undefined ? {} : { selectedId: conversationId })}
                  search={search}
                  now={now}
                  footer={listFooter}
                  zaloPages={zaloPages}
                />
              )}
            </>
          )}
        </div>
        <div className="pane-conv col" id="hoi-thoai">
          {open ? (
            <Suspense fallback={<p className="pane-b muted">Đang mở hội thoại…</p>}>
              <ConversationPane
                conversationId={conversationId}
                backTo={`/inbox${search}`}
                onInfo={() => {
                  setInfoFor(conversationId);
                }}
              />
            </Suspense>
          ) : (
            <div className="pane-b">
              <p className="muted">Chọn một hội thoại ở danh sách để xem tin và trả lời.</p>
            </div>
          )}
        </div>
        {open && (
          <>
            <ShadButton
              variant="ghost"
              type="button"
              className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent info-scrim"
              aria-label="Đóng thông tin khách"
              tabIndex={infoOpen ? 0 : -1}
              onClick={() => {
                setInfoFor(null);
              }}
            />
            <div className="pane-side col" id="khach">
              <div className="sheet-h">
                <span className="grab" aria-hidden="true" />
                <Button
                  variant="text"
                  onClick={() => {
                    setInfoFor(null);
                  }}
                >
                  Đóng
                </Button>
              </div>
              <Suspense fallback={null}>
                <SidePanel conversationId={conversationId} />
              </Suspense>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
