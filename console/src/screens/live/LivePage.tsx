// Màn Live (kế hoạch M4 Task 177; mockup docs/mockups/m4/live.html, HV40–HV48). Phiên hôm nay (listLiveSessions),
// comment realtime của phiên đang chọn (useLiveComments, danh sách ảo), khung chốt khi bấm một comment. Chỉ vẽ số máy
// chủ có (tệp task 177 Quyết định 4): nhận được, trên Facebook (phiên đã kết thúc), nguồn đọc comment.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import {
  getMe,
  listChannelAccounts,
  listLiveSessions,
  listPendingDrafts,
  type LiveComment,
  type LiveSession,
} from "../../api";
import { unwrap } from "../../app/errors";
import { hasPermission } from "../../app/nav";
import { queryKey } from "../../app/queryClient";
import {
  Button,
  Count,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  PageHeader,
  Stack,
  StatusChip,
  Card,
} from "../../ui";
import { ClaimPanel, PENDING_KEY } from "./ClaimPanel";
import { LiveCommentList } from "./LiveCommentList";
import { elapsedText, hourMinute, nextUnhandled, recentCount, sessionTitle, startOfTodayVN } from "./liveRules";
import { AddSessionDialog, SESSIONS_KEY, SessionPicker, sessionWhen } from "./SessionPicker";
import { useLiveComments, type LiveFilters } from "./useLiveComments";
import "../don/don.css";
import "../len-don/len-don.css";
import "./live.css";

/** Phiên hôm nay (since = đầu ngày giờ Việt Nam), đang live trước rồi mới bắt đầu trước. */
export function useTodaySessions() {
  const [since] = useState(() => startOfTodayVN(Date.now()));
  return useQuery({
    queryKey: queryKey(SESSIONS_KEY, since),
    queryFn: () => unwrap(listLiveSessions({ query: { since } })),
    select: (d) =>
      [...d.items].sort(
        (a, b) =>
          Number(b.status === "live") - Number(a.status === "live") ||
          Date.parse(b.startedAt) - Date.parse(a.startedAt),
      ),
  });
}

/** Giờ máy, đổi mỗi everyMs (số "đã live N phút"). */
export function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
    }, everyMs);
    return () => {
      clearInterval(t);
    };
  }, [everyMs]);
  return now;
}

/** Phiên đang chọn: mã trên URL, không có thì phiên mặc định (đang live, mới nhất); số đơn nháp thiếu địa chỉ của phiên. */
export function useSelectedSession() {
  const { sessionId } = useParams();
  const sessions = useTodaySessions();
  const list = sessions.data ?? [];
  const s = sessionId === undefined ? list[0] : list.find((x) => x.id === sessionId);
  const drafts = useQuery({
    queryKey: queryKey(PENDING_KEY, s?.id),
    queryFn: () => unwrap(listPendingDrafts({ path: { id: s?.id ?? "" } })),
    enabled: s !== undefined,
  });
  return { sessions, list, s, drafts };
}

/** Tên Page theo mã tài khoản kênh (listChannelAccounts). */
export function usePages() {
  const q = useQuery({ queryKey: queryKey("channel.accounts"), queryFn: () => unwrap(listChannelAccounts()) });
  const items = q.data?.items ?? [];
  return { items, name: (id: string) => items.find((p) => p.id === id)?.name ?? "Page" };
}

function SessionStats({ s, now, recent }: { s: LiveSession; now: number; recent?: number }) {
  if (s.status === "ended") {
    const meta = s.metaCommentCount;
    const missing = meta === undefined ? 0 : meta - s.receivedCount;
    return (
      <Card as="section" className="lv-card" aria-label="Số liệu phiên">
        <div className="lv-card-h">
          <h2 className="wrap-any">{sessionTitle(s)}</h2>
          <StatusChip tone="off">
            {s.endedAt === undefined ? "Đã kết thúc" : `Đã kết thúc ${hourMinute(s.endedAt)}`}
          </StatusChip>
        </div>
        <dl className="kv">
          <dt>Thời gian</dt>
          <dd>{sessionWhen(s)}</dd>
          <dt>Nhận được</dt>
          <dd className="num">{`${s.receivedCount.toLocaleString("vi-VN")} comment`}</dd>
          {meta !== undefined && (
            <>
              <dt>Trên Facebook</dt>
              <dd className="num">
                {`${meta.toLocaleString("vi-VN")} comment`}
                {missing === 0 && (
                  <>
                    {" · "}
                    <span className="ok-text">khớp</span>
                  </>
                )}
              </dd>
            </>
          )}
        </dl>
        {missing > 0 && (
          <Notice tone="err" title={`Thiếu ${missing.toLocaleString("vi-VN")} comment.`}>
            CRM đã đọc lại cả bài sau khi kết thúc nhưng vẫn lệch; quản lý đã được báo. Comment bị Facebook lọc spam có
            thể không đọc được.
          </Notice>
        )}
      </Card>
    );
  }
  return (
    <div className="lstats">
      <span>
        Bắt đầu <b>{hourMinute(s.startedAt)}</b> · đã live <b>{elapsedText(s.startedAt, now)}</b>
      </span>
      <span>
        Nhận được <b>{s.receivedCount.toLocaleString("vi-VN")}</b> comment
      </span>
      {recent !== undefined && (
        <span>
          <b>{recent.toLocaleString("vi-VN")}</b> comment trong 2 phút qua
        </span>
      )}
      <span>
        Nguồn: <b>{s.activeSource === "poll" ? "hỏi định kỳ" : "luồng trực tiếp"}</b>
      </span>
    </div>
  );
}

function CommentsPane({
  s,
  now,
  canCreate,
  canUpdate,
  canReadStock,
}: {
  s: LiveSession;
  now: number;
  canCreate: boolean;
  canUpdate: boolean;
  canReadStock: boolean;
}) {
  const [filters, setFilters] = useState<LiveFilters>({ phoneOnly: false, unhandledOnly: false });
  const [selected, setSelected] = useState<LiveComment | null>(null);
  const live = useLiveComments(s.id, filters);
  const current = selected === null ? null : (live.items.find((c) => c.messageId === selected.messageId) ?? selected);
  return (
    <>
      {s.status === "live" && s.activeSource === "poll" && (
        <Notice tone="warn" title="Comment đang lấy bằng cách hỏi định kỳ.">
          Luồng trực tiếp của Facebook đang lỗi nên comment có thể chậm vài giây. CRM tự thử lại luồng trực tiếp.
        </Notice>
      )}
      {s.status === "live" && <SessionStats s={s} now={now} recent={recentCount(live.items, now, 120_000)} />}
      <div className="live">
        <LiveCommentList
          items={live.items}
          status={live.status}
          filters={filters}
          onFilters={setFilters}
          total={s.receivedCount}
          selectedId={current?.messageId ?? null}
          onSelect={setSelected}
        />
        {current === null ? (
          <aside className="pane-side" aria-label="Khung chốt">
            <EmptyState
              title="Bấm một comment để chốt"
              text="Tạo đơn nháp, giữ hàng và nhắn riêng xin địa chỉ trong một lần bấm."
            />
          </aside>
        ) : (
          <ClaimPanel
            key={current.messageId}
            comment={current}
            pageId={s.pageId}
            canCreate={canCreate}
            canUpdate={canUpdate}
            canReadStock={canReadStock}
            nextComment={nextUnhandled(live.items, current.messageId)}
            onOpenNext={setSelected}
            onClaimed={(id, r) => {
              live.patch(id, (c) => ({ ...c, claim: r.claim }));
            }}
            onClose={() => {
              setSelected(null);
            }}
          />
        )}
      </div>
    </>
  );
}

export function LivePage() {
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const grants = me.data?.grants ?? [];
  const { sessions, list, s, drafts: pendingQ } = useSelectedSession();
  const pages = usePages();
  const now = useNow(60_000);
  const canStart = hasPermission(grants, "live.operate");
  const pending = pendingQ.data?.items.length;
  const [addingFirst, setAddingFirst] = useState(false);

  const navigate = useNavigate();
  const pickSession = (id: string) => {
    void navigate(`/live/${id}`);
  };
  return (
    <div className="live-page">
      <Stack gap="lg">
        <PageHeader
          title="Live"
          actions={
            s === undefined ? undefined : (
              <Button to={`/live/${s.id}/thieu-dia-chi`}>
                Đã chốt, thiếu địa chỉ
                {pending !== undefined && pending > 0 && <Count n={pending} alert />}
              </Button>
            )
          }
        />
        <Stack gap="md">
          <SessionPicker
            sessions={list}
            selectedId={s?.id ?? null}
            pageName={pages.name}
            pages={pages.items}
            canStart={canStart}
            onPick={pickSession}
          />
          {sessions.isError && (
            <ErrorState
              title="Chưa tải được phiên live"
              message="Thử lại sau ít giây."
              onRetry={() => void sessions.refetch()}
            />
          )}
          <LoadingState active={sessions.isPending} label="Đang tải phiên live" kind="lines" />
          {sessions.isSuccess && list.length === 0 && (
            <EmptyState
              title="Chưa có phiên live hôm nay"
              text="Khi Page bắt đầu live, CRM tự nhận trong vòng 30 giây và mở luồng comment. Không cần bấm gì."
              action={
                canStart
                  ? {
                      label: "Thêm phiên bằng link video",
                      onClick: () => {
                        setAddingFirst(true);
                      },
                    }
                  : undefined
              }
            />
          )}
          {sessions.isSuccess && list.length > 0 && s === undefined && (
            <Notice tone="info">
              Không thấy phiên này trong các phiên hôm nay. Chọn một phiên ở ô phiên phía trên.
            </Notice>
          )}
          {addingFirst && (
            <AddSessionDialog
              pages={pages.items}
              onClose={() => {
                setAddingFirst(false);
              }}
            />
          )}
          {s !== undefined && (
            <>
              {s.status === "ended" && <SessionStats s={s} now={now} />}
              <CommentsPane
                key={s.id}
                s={s}
                now={now}
                canCreate={hasPermission(grants, "order.create")}
                canUpdate={hasPermission(grants, "order.update")}
                canReadStock={hasPermission(grants, "inventory.read")}
              />
            </>
          )}
        </Stack>
      </Stack>
    </div>
  );
}
