// Màn Hộp chat /inbox và /inbox/:conversationId (kế hoạch M4 Task 34, số toàn cục 174; mockup
// docs/mockups/m4/inbox.html trạng thái A–C; hành vi HV02–HV08 cùng các dòng sửa HV03, HV04, HV06 của README).
// - Cột danh sách: băng (mất kết nối realtime có "Tải lại ngay", tài khoản kênh chỉ xem / mất kết nối), chọn tài khoản
//   kênh có số chưa đọc (một ô chọn, C2), bộ lọc, danh sách ảo cuộn riêng, "Tải thêm 50".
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
import { PageColumn } from "./PageColumn";
import { beep, readSavedFilters, readSound, saveFilters, writeSound } from "./prefs";
import { useConversationList } from "./useConversationList";
import "./inbox.css";
import { Button, EmptyState, ErrorState, LoadingState } from "../../ui";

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
  const list = useConversationList(filters, { onFresh });

  const counts = useConversationCounts();
  const accounts = useQuery({
    queryKey: queryKey(CHANNEL_TOPIC, "accounts"),
    queryFn: () => unwrap(listChannelAccounts()),
  });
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
  const nameOf = (id: string) => accountList.find((a) => a.id === id)?.name ?? "";
  const others = (staff.data ?? []).filter((u) => u.id !== meId && u.status === "active");
  // Tấm khách trên màn hẹp (C9): mở bằng ⓘ, nhớ theo hội thoại nên đổi hội thoại là tự đóng.
  const [infoFor, setInfoFor] = useState<string | null>(null);

  const open = conversationId !== undefined;
  const infoOpen = open && infoFor === conversationId;
  const chatClass = ["chat", open ? "has-conv" : "is-2", infoOpen ? "info-open" : ""].filter((c) => c !== "").join(" ");
  const listFooter = (
    <div className="more">
      <span>{`Đang xem ${String(list.rows.length)} hội thoại`}</span>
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
      {realtime === "reconnecting" && (
        <div className="bnr bnr-warn" role="status">
          <span className="grow">
            <b>Mất kết nối, đang nối lại.</b> Tin mới có thể chưa hiện. Trong lúc chờ, danh sách tự tải lại mỗi 20 giây.
          </span>
          <Button onClick={list.reload}>Tải lại ngay</Button>
        </div>
      )}
      <ChannelBanners accounts={accountList} canManage={canManage} />
      <div className={chatClass}>
        <div className="pane-list col">
          <div className="lh">
            {accountList.length > 0 && (
              <PageColumn
                accounts={accountList}
                counts={counts.data}
                value={filters.page}
                onChange={(page) => {
                  setFilters({ ...filters, page });
                }}
              />
            )}
            <Filters
              value={filters}
              onChange={setFilters}
              tags={tags.data?.items ?? []}
              staff={others}
              unreadTotal={counts.data?.byPage.reduce((n, c) => n + c.unread, 0)}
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
              {!list.isPending && !list.isError && list.rows.length === 0 && (
                <div className="pane-b">
                  {accounts.isSuccess && accountList.length === 0 ? (
                    <EmptyState
                      title="Chưa nối Page nào"
                      text={
                        canManage
                          ? "Nối Page Facebook để tin nhắn và comment về đây."
                          : "Nhờ quản trị nối Page Facebook để tin nhắn và comment về đây."
                      }
                      {...(canManage ? { action: { label: "Kết nối Page Facebook", to: CHANNELS_PATH } } : {})}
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
              {list.rows.length > 0 && (
                <ConversationList
                  rows={list.rows}
                  flash={list.flash}
                  {...(conversationId === undefined ? {} : { selectedId: conversationId })}
                  meId={meId}
                  accountName={nameOf}
                  search={search}
                  now={now}
                  footer={listFooter}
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
            <button
              type="button"
              className="info-scrim"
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
