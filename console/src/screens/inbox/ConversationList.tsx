// Cột danh sách: ô nền tảng, ô tìm, bộ lọc, bốn nút lọc nhanh, các dòng báo lỗi và danh sách hội thoại.
// Tin mới: đang ở đầu danh sách thì dòng lên đầu; đang cuộn xuống thì danh sách đứng yên và hiện "n tin mới".
import { useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ArrowUp, MessageSquareOff, Search, Unplug } from "lucide-react";
import type { ChannelAccount } from "../../api";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyBlock, ErrorBlock, usePerms } from "../../shared/khung";
import { useRealtimeState } from "../../shell/realtimeState";
import { ConversationRow } from "./ConversationRow";
import { FilterChips, FilterButton } from "./FilterPanel";
import { FollowUps, useFollowUps } from "./FollowUps";
import { FOLLOW_UP_LIMIT } from "./followUpRules";
import type { InboxFilterState } from "./InboxScreen";
import {
  DEFAULT_FILTERS,
  heldRows,
  holdOrder,
  isDefault,
  listQuery,
  searchable,
  type Held,
  type InboxFilters,
} from "./inboxRules";
import { PagePick } from "./PagePick";
import { pagesOf, type PlatformChoice } from "./platform";
import { useConversationList } from "./useConversationList";

/** Cuộn quá mức này là đang đọc ở dưới. */
const TOP = 8;
/** Còn cách đáy chừng này thì tải trang sau. */
const NEAR_END = 320;

export interface ListProps {
  state: InboxFilterState;
  /** Nền tảng đang xem. */
  platform: PlatformChoice;
  /** undefined: chưa đọc xong danh sách page. */
  accounts: readonly ChannelAccount[] | undefined;
  selected: string | undefined;
}

export function ConversationList({ state, platform, accounts, selected }: ListProps) {
  const { filters, set } = state;
  const [quiet, setQuiet] = useState(false);
  const pageIds = filters.page === "" ? pagesOf(accounts ?? [], platform) : [filters.page];
  const followUps = useFollowUps(filters.page, quiet);
  const count = followUps.list.data?.items.filter((i) => pageIds.includes(i.pageId)).length;
  return (
    <>
      <div className="flex flex-col gap-2 border-b p-3">
        <PagePick state={state} platform={platform} accounts={accounts ?? []} />
        <div className="flex items-center gap-2">
          <SearchBox text={state.text} onText={state.setText} />
          <FilterButton filters={filters} platform={platform} accounts={accounts ?? []} onChange={set} />
        </div>
        <FilterChips filters={filters} accounts={accounts ?? []} onChange={set} />
        <QuickTabs filters={filters} onChange={set} />
        <Button
          size="sm"
          variant={quiet ? "default" : "outline"}
          className="self-start max-md:h-11"
          aria-pressed={quiet}
          onClick={() => {
            setQuiet(!quiet);
          }}
        >
          Khách chưa trả lời{" "}
          {count !== undefined && (
            <span className="tabular-nums">
              {count}
              {/* Máy chủ cắt ở mức này trên mọi trang: có thể còn nữa. */}
              {followUps.list.data?.items.length === FOLLOW_UP_LIMIT && "+"}
            </span>
          )}
        </Button>
      </div>
      {quiet ? (
        <FollowUps state={followUps} accounts={accounts ?? []} pageIds={pageIds} search={state.search} />
      ) : (
        <Rows state={state} platform={platform} accounts={accounts} selected={selected} />
      )}
    </>
  );
}

function SearchBox({ text, onText }: { text: string; onText: (v: string) => void }) {
  const short = text.trim() !== "" && !searchable(text);
  return (
    <div className="min-w-0 flex-1">
      <InputGroup className="h-9 max-md:h-11">
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          aria-label="Tìm hội thoại"
          placeholder="Tìm tên, 4 số SĐT"
          value={text}
          onChange={(e) => {
            onText(e.target.value);
          }}
        />
      </InputGroup>
      {short && <p className="pt-1 text-xs text-muted-foreground">Gõ từ 2 chữ hoặc 4 số.</p>}
    </div>
  );
}

const QUICK = [
  ["all", "Tất cả"],
  ["unread", "Chưa đọc"],
  ["me", "Của tôi"],
  ["none", "Chưa nhận"],
] as const;

function QuickTabs({ filters, onChange }: { filters: InboxFilters; onChange: (p: Partial<InboxFilters>) => void }) {
  const value = filters.unread
    ? "unread"
    : filters.assignee === "me" || filters.assignee === "none"
      ? filters.assignee
      : "all";
  return (
    <Tabs
      value={value}
      onValueChange={(v) => {
        onChange({ unread: v === "unread", assignee: v === "me" || v === "none" ? v : "" });
      }}
    >
      <TabsList className="w-full max-md:h-11!">
        {QUICK.map(([k, text]) => (
          <TabsTrigger key={k} value={k} className="px-1">
            {text}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

/** Một dòng báo trên đầu danh sách; tin đang có vẫn đọc được. */
function Notice({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 border-b border-st-amber-line bg-st-amber-bg px-3 py-1.5 text-xs font-semibold text-st-amber-fg"
    >
      <Unplug aria-hidden className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">{text}</span>
      {action}
    </div>
  );
}

function Rows({ state, platform, accounts, selected }: ListProps) {
  const filters: InboxFilters = { ...state.filters, platform };
  const list = useConversationList(filters);
  const realtime = useRealtimeState();
  const qc = useQueryClient();
  const perms = usePerms();
  const now = useNow();
  const box = useRef<HTMLDivElement>(null);
  const listKey = JSON.stringify(listQuery(filters));
  const [held, setHeld] = useState<{ key: string; snap: Held } | null>(null);
  const snap = held?.key === listKey ? held.snap : null;
  const view = snap === null ? { rows: list.rows, fresh: 0 } : heldRows(snap, list.rows);
  // Đổi bộ lọc là danh sách khác: về đầu.
  useLayoutEffect(() => {
    if (box.current !== null) box.current.scrollTop = 0;
  }, [listKey]);

  const toTop = () => {
    setHeld(null);
    if (box.current !== null) box.current.scrollTop = 0;
  };
  const onScroll = () => {
    const el = box.current;
    if (el === null) return;
    if (el.scrollTop < TOP) setHeld(null);
    else if (snap === null) setHeld({ key: listKey, snap: holdOrder(list.rows) });
    if (el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END && list.hasNextPage && !list.isFetchingNextPage) {
      list.fetchNextPage();
    }
  };

  const reload = () => {
    list.reload();
    void qc.invalidateQueries({ queryKey: ["channel.accounts"] });
  };
  const pageById = new Map((accounts ?? []).map((a) => [a.id, a]));
  // Đang xem gộp nhiều trang thì mỗi dòng ghi khách nhắn vào trang nào.
  const showPage = state.filters.page === "" && pagesOf(accounts ?? [], platform).length > 1;
  const broken = (accounts ?? []).filter((a) => a.status === "degraded");
  // Mất mạng thì băng chung trên đầu màn đã báo, kèm nút Tải lại ngay.
  const lost = realtime === "reconnecting";

  return (
    <>
      {!lost && list.isError && list.rows.length > 0 && (
        <Notice
          text="Chưa tải được tin mới"
          action={
            <Button size="sm" variant="outline" className="max-md:h-11" onClick={reload}>
              Tải lại ngay
            </Button>
          }
        />
      )}
      {broken[0] !== undefined && (
        <Notice
          text={broken.length === 1 ? `${broken[0].name} mất kết nối` : `${String(broken.length)} trang mất kết nối`}
          action={
            perms.can("channel.manage") ? (
              <Button asChild size="sm" variant="outline" className="max-md:h-11">
                <Link to="/settings/channels">Kết nối lại</Link>
              </Button>
            ) : undefined
          }
        />
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {view.fresh > 0 && (
          <Button
            size="sm"
            className="absolute top-2 left-1/2 z-10 -translate-x-1/2 shadow-md max-md:h-11"
            onClick={toTop}
          >
            <ArrowUp /> {view.fresh} tin mới
          </Button>
        )}
        <div ref={box} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto [overflow-anchor:none]">
          {list.isPending ? (
            <LoadingRows />
          ) : list.isError && list.rows.length === 0 ? (
            <ErrorBlock error={list.error} what="hội thoại" onRetry={reload} />
          ) : view.rows.length === 0 ? (
            <NoRows
              filtering={!isDefault({ ...state.filters, platform: "", q: "" }) || searchable(state.filters.q)}
              noPage={accounts?.length === 0}
              canConnect={perms.can("channel.manage")}
              onClear={() => {
                state.set({ ...DEFAULT_FILTERS, platform: state.filters.platform });
                state.setText("");
              }}
            />
          ) : (
            <ul>
              {view.rows.map((r) => (
                <ConversationRow
                  key={r.id}
                  row={r}
                  page={pageById.get(r.pageId)}
                  showPage={showPage}
                  now={now}
                  selected={r.id === selected}
                  flash={list.flash.has(r.id)}
                  to={`/inbox/${encodeURIComponent(r.id)}${state.search === "" ? "" : `?${state.search}`}`}
                />
              ))}
            </ul>
          )}
          {list.hasNextPage && (
            <div className="flex justify-center py-3">
              <Button
                variant="outline"
                size="sm"
                className="max-md:h-11"
                disabled={list.isFetchingNextPage}
                onClick={list.fetchNextPage}
              >
                {list.isFetchingNextPage && <Spinner />} Tải thêm 50
              </Button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function LoadingRows() {
  return (
    <div role="status" aria-label="Đang tải">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex h-16 items-center gap-3 px-3">
          <Skeleton className="size-10 rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-5/6" />
          </div>
        </div>
      ))}
    </div>
  );
}

function NoRows({
  filtering,
  noPage,
  canConnect,
  onClear,
}: {
  filtering: boolean;
  noPage: boolean;
  canConnect: boolean;
  onClear: () => void;
}) {
  if (noPage) {
    return (
      <EmptyBlock
        icon={Unplug}
        title="Chưa nối trang nào"
        text="Nối trang thì tin của khách mới về đây."
        {...(canConnect
          ? {
              action: (
                <Button asChild>
                  <Link to="/settings/channels">Nối trang</Link>
                </Button>
              ),
            }
          : {})}
      />
    );
  }
  if (filtering) {
    return (
      <EmptyBlock
        icon={Search}
        title="Không có hội thoại nào khớp"
        action={
          <Button variant="outline" onClick={onClear}>
            Bỏ lọc
          </Button>
        }
      />
    );
  }
  return <EmptyBlock icon={MessageSquareOff} title="Chưa có hội thoại đang mở" text="Khách nhắn thì hiện ở đây." />;
}
