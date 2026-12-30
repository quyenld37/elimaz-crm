// Danh sách đơn /don (plan docs/plan/don-hang.md việc 1, 2). Tiêu đề, tab, bộ lọc, chân bảng đứng yên, chỉ các dòng đơn
// cuộn. Bộ lọc và đơn đang mở nằm trong đường link; ô tìm thì không, vì có thể là SĐT khách và đường link vào log.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { ChevronDown, Lock, Plus, Search, X } from "lucide-react";
import {
  countOrders,
  getCustomer,
  listOrders,
  type CountOrdersData,
  type ListOrdersData,
  type OrderCounts,
  type OrderListItem,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useListPayMarks } from "../payments/attemptData";
import { listAwaitingOrders } from "../payments/pendingApi";
import { queryKey, subscribeChanged } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import {
  ColumnMenu,
  EmptyBlock,
  ErrorBlock,
  LockedItem,
  MoreFilters,
  RowsLoading,
  usePickedCursors,
  PageHeader,
  Pager,
  RangeOptions,
  RANGES,
  RANGE_TEXT,
  type Range,
  SIZES,
  TEXT_LATER,
  VariantSearch,
  formatCount,
  pageNav,
  rangeQuery,
  useColumns,
  PERM,
  usePerms,
  vnMidnight,
  forgetLeave,
  patchParams,
  AllSelect,
} from "../../shared/khung";
import { subscribeMedia } from "../../shared/media";
import {
  DATE_BASIS_TEXT,
  NO_SOURCE,
  NO_STAFF,
  ORDER_CHANNEL_TEXT,
  ORDER_REPORT_KEYS,
  readOrderReport,
  statusColsText,
  reportListQuery,
  type OrderReportFilter,
} from "../../shared/orderReport";
import { BulkBar } from "./BulkBar";
import { CallbackList, useCallbackCount } from "./CallbackList";
import type { FormDraft } from "./formRules";
import { linkChips, linkDaysText, linkFilters, linkQuery } from "./linkFilters";
import { EMPTY_HINT } from "./listRules";
import { ORDER_TOPIC, useSources } from "./orderData";
import { NARROW_HIDDEN, ORDER_COLUMNS, ORDER_COLUMNS_KEY } from "./orderColumns";
import { OrderDetail } from "./OrderDetail";
import { NewOrder } from "./OrderForm";
import { fromNewOrderLink, fromOrderLink, rememberSeed, seedOfOrder } from "../../shared/newOrder";
import { DesktopTable, PhoneRow, type RowProps } from "./OrderTable";
import { PrintDialog } from "./PrintDialog";
import { IncidentList, useIncidentCount } from "./IncidentList";
import { StuckList, useStuckCount } from "./StuckList";
import { STATUS_FILTERS, TABS, sliceCount, sliceQuery, type SubTab } from "./tabs";
import { DETAIL_TABS, useOrderJobs } from "./useOrderJobs";
import { useStaff } from "./useStaff";

const REFRESH_MS = 20_000;
const ALL = "all";
const DEFAULT_RANGE: Range = "30d";

const NARROW = "(width < 1440px)";
const onNarrow = subscribeMedia(NARROW);
const isNarrow = () => window.matchMedia(NARROW).matches;

/** Tab con là danh sách riêng: khóa quyền để thấy nó. */
const VIEW_PERM = { callbacks: PERM.callbackWork, stuck: PERM.shipmentRead, incidents: PERM.shipmentRead } as const;
const unlocked = (s: SubTab) => s.slice !== undefined || s.view !== undefined;

/** Bộ lọc trong đường link; đổi bộ lọc không thêm một bước "quay lại". */
function useFilters() {
  const { can } = usePerms();
  const [sp, setSp] = useSearchParams();
  const from: unknown = useLocation().state;
  const set = (patch: Record<string, string>) => {
    // Còn mở popup đơn thì giữ dấu "đi từ màn khác", để đổi tab rồi đóng vẫn về đúng chỗ.
    const keep = (patch.don ?? sp.get("don") ?? "") !== "";
    setSp((prev) => patchParams(prev, patch), { replace: true, ...(keep ? { state: from } : {}) });
  };
  const tab = TABS.find((t) => t.key === sp.get("nhom") && t.slice !== undefined) ?? TABS[0];
  const status = STATUS_FILTERS.find((s) => s.key === sp.get("tt"));
  // Cần xử lý mở thẳng tab con đầu như Nhanh; In & đóng gói thì để tất cả.
  const sub =
    tab?.subs?.find(
      (s) => s.key === sp.get("con") && unlocked(s) && (s.view === undefined || can(VIEW_PERM[s.view])),
    ) ?? (tab?.key === "todo" ? tab.subs?.[0] : undefined);
  // Mở từ một ô báo cáo: kỳ của ô đó thay cho "30 ngày qua" mặc định.
  const report = readOrderReport(sp);
  const defaultRange: Range = report === undefined ? DEFAULT_RANGE : "all";
  return {
    set,
    report,
    defaultRange,
    tab,
    sub,
    status,
    link: linkFilters(sp),
    range: RANGES.find((r) => r === sp.get("ky")) ?? defaultRange,
    source: sp.get("nguon") ?? "",
    care: sp.get("nv") ?? "",
    carrier: sp.get("hang") === "spx" ? "spx" : "",
    customer: sp.get("khach") ?? "",
    dup: sp.get("trung") === "1",
    tracking: sp.get("mvd") ?? "",
    variant: sp.get("sp") ?? "",
    variantName: sp.get("spten") ?? "",
    size: SIZES.find((s) => s === sp.get("dong")) ?? "50",
    open: sp.get("don"),
    detailTab: DETAIL_TABS.find((t) => t === sp.get("tab")) ?? "tin",
    /** "1": đơn trống; mã khách: đơn cho khách đó. */
    create: sp.get("moi"),
    linkTo: (id: string) => {
      const next = new URLSearchParams(sp);
      next.set("don", id);
      next.delete("tab");
      return `?${next.toString()}`;
    },
  };
}
type Filters = ReturnType<typeof useFilters>;
const NO_REPORT = Object.fromEntries(ORDER_REPORT_KEYS.map((k) => [k, ""]));
const NO_LINK = { statusGroup: "", createdFrom: "", createdTo: "", orderType: "", channel: "" };
const NO_FILTER = {
  ...NO_REPORT,
  ...NO_LINK,
  ky: "",
  nguon: "",
  nv: "",
  hang: "",
  khach: "",
  trung: "",
  tt: "",
  mvd: "",
  sp: "",
  spten: "",
};

/** Chữ đang gõ và chữ đem đi tìm (sau khi ngừng gõ 300ms). */
function useSearchText() {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim());
    }, 300);
    return () => {
      clearTimeout(t);
    };
  }, [text]);
  return {
    text,
    setText,
    q,
    clear: () => {
      setText("");
      setQ("");
    },
  };
}

/** Có đơn đổi: đọc lại danh sách và số đếm, gom các báo hiệu dồn dập thành một lần mỗi 2 giây. */
function useLiveReload() {
  const qc = useQueryClient();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = subscribeChanged(qc, (e) => {
      if (e.topic !== ORDER_TOPIC || timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC, "list") });
        void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC, "counts") });
      }, 2_000);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [qc]);
}

export function OrderList() {
  const f = useFilters();
  const { can } = usePerms();
  // Form Thêm đơn mở từ màn Khách: đóng hay lưu xong thì lùi về đó. In thì in xong mới về.
  const navigate = useNavigate();
  const from: unknown = useLocation().state;
  const goBack = fromNewOrderLink(from);
  const [backAfterPrint, setBackAfterPrint] = useState(false);
  const sources = useSources();
  const phone = useIsMobile();
  const narrow = useSyncExternalStore(onNarrow, isNarrow);
  const columns = useColumns(ORDER_COLUMNS_KEY, ORDER_COLUMNS, narrow ? NARROW_HIDDEN : []);
  const search = useSearchText();
  const now = useNow();
  const today = vnMidnight(now, 0);
  const [printing, setPrinting] = useState<readonly string[] | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  // Đơn đang copy: nội dung đầu của form Thêm đơn.
  const [copying, setCopying] = useState<FormDraft | null>(null);
  const jobs = useOrderJobs(
    (id, tab) => {
      f.set({ don: id, tab: tab === "tin" ? "" : tab });
    },
    (draft) => {
      setCopying(draft);
      f.set({ don: "", tab: "", moi: "1" });
    },
    (id) => {
      if (f.open !== id) return;
      // Đơn không còn: chữ đang gõ dở không giữ lại được, khỏi hỏi.
      forgetLeave();
      f.set({ don: "", tab: "" });
    },
  );
  useLiveReload();
  const customer = useQuery({
    queryKey: queryKey("customer.changed", "detail", f.customer),
    enabled: f.customer !== "" && can(PERM.customerDetail),
    queryFn: () => unwrap(getCustomer({ path: { id: f.customer } })),
  });
  const staff = useStaff();

  // Lọc ngày từ link thì thay ô Ngày tạo.
  const days = linkDaysText(f.link);
  const base: NonNullable<CountOrdersData["query"]> = {
    ...(f.report === undefined ? {} : reportListQuery(f.report)),
    ...(days === "" ? rangeQuery(f.range, today) : {}),
    ...linkQuery(f.link),
    ...(search.q === "" ? {} : { q: search.q }),
    ...(f.source === "" ? {} : { trafficSourceId: [f.source] }),
    ...(f.care === "" ? {} : { careBy: f.care }),
    ...(f.customer === "" ? {} : { customerId: f.customer }),
    ...(f.dup ? { duplicateSuspect: true } : {}),
    ...(f.carrier === "" ? {} : { carrierKey: f.carrier }),
    ...(f.tracking === "" ? {} : { trackingCode: f.tracking }),
    ...(f.variant === "" ? {} : { variantId: f.variant }),
  };
  const counts = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "counts", base),
    meta: { realtimeManual: true },
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(countOrders({ query: base })),
  });

  // Cần gọi lại, Chuyển chậm: danh sách riêng thay cho bảng đơn.
  const view = f.status === undefined ? f.sub?.view : undefined;
  const slice = f.status?.slice ?? f.sub?.slice ?? f.tab?.slice ?? { labels: [] };
  const filter: NonNullable<ListOrdersData["query"]> = { ...base, ...sliceQuery(slice) };
  const {
    key: filterKey,
    cursors,
    cursor,
    picked,
    goTo,
    pick,
    toggle,
  } = usePickedCursors([filter, f.size, slice.awaitingPayment === true]);
  const size = Number(f.size);
  const query = { ...filter, limit: size, ...(cursor === undefined ? {} : { cursor }) };
  const list = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "list", query, slice.awaitingPayment === true),
    enabled: view === undefined,
    meta: { realtimeManual: true },
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
    queryFn: () => (slice.awaitingPayment === true ? listAwaitingOrders(query) : unwrap(listOrders({ query }))),
  });
  const rows: readonly OrderListItem[] = view === undefined ? (list.data?.items ?? []) : [];
  const payOf = useListPayMarks(rows, now, REFRESH_MS);
  const nextCursor = list.isPlaceholderData ? undefined : list.data?.nextCursor;
  const total = counts.data === undefined ? undefined : sliceCount(counts.data, slice);

  // Đổi trang hay bộ lọc: danh sách cuộn về đầu.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [filterKey, cursor]);
  useEffect(() => {
    if (fresh === null) return;
    const t = setTimeout(() => {
      setFresh(null);
    }, 2_500);
    return () => {
      clearTimeout(t);
    };
  }, [fresh]);

  const clear = () => {
    search.clear();
    f.set({ ...NO_FILTER, ky: "all" });
  };
  const chips = filterChips(f, {
    report: f.report === undefined ? "" : reportText(f.report, sources.nameOf, staff),
    source: sources.nameOf(f.source),
    care: staff.find((x) => x.id === f.care)?.name ?? "nhân viên",
    customer: customer.data?.fullName ?? "",
  });
  const row: RowProps = {
    today,
    sourceOf: sources.nameOf,
    can,
    picked,
    toggle,
    linkTo: f.linkTo,
    open: (id) => {
      f.set({ don: id, tab: "" });
    },
    busy: jobs.busy,
    payOf,
    fresh,
    onAct: jobs.run,
    onlyCustomer: (id) => {
      f.set({ ...NO_FILTER, khach: id, ky: "all", nhom: "", con: "" });
    },
    newFor: (o) => {
      rememberSeed(seedOfOrder(o));
      f.set({ moi: o.customerId });
    },
  };
  const chosen = rows.filter((o) => picked.has(o.id));

  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Đơn hàng"
        actions={
          can(PERM.orderCreate) && (
            <CreateButton
              onNew={() => {
                f.set({ moi: "1" });
              }}
            />
          )
        }
      />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <OrderTabs f={f} counts={counts.data} />
        <SubTabs f={f} counts={counts.data} />
        {view === "callbacks" && <CallbackList onOpenOrder={row.open} />}
        {view === "stuck" && <StuckList onOpenOrder={row.open} />}
        {view === "incidents" && <IncidentList onOpenOrder={row.open} />}
        {view === undefined && (
          <Toolbar
            f={f}
            search={search}
            sources={sources.items}
            staff={staff}
            phone={phone}
            menu={<ColumnMenu c={columns} />}
          />
        )}
        {view === undefined && chips.length > 0 && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 pb-3">
            {chips.map((c) => (
              <Button
                key={c.key}
                variant="secondary"
                size="sm"
                className="max-w-full rounded-full pr-2 pl-3 text-xs"
                aria-label={`Bỏ lọc ${c.text}`}
                onClick={() => {
                  f.set(
                    c.key === "bc"
                      ? NO_REPORT
                      : {
                          [c.key]: "",
                          ...(c.key === "sp" ? { spten: "" } : {}),
                          ...(c.key === "createdFrom" ? { createdTo: "" } : {}),
                        },
                  );
                }}
              >
                <span className="min-w-0 truncate">{c.text}</span> <X />
              </Button>
            ))}
            <Button variant="link" size="sm" className="text-xs" onClick={clear}>
              Xóa lọc
            </Button>
          </div>
        )}
        <div
          ref={scroller}
          className={cn(
            "min-h-0 flex-1 md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible",
            view !== undefined && "hidden",
          )}
        >
          {view !== undefined ? null : list.data === undefined && list.isError ? (
            <ErrorBlock error={list.error} what="danh sách đơn" onRetry={() => void list.refetch()} />
          ) : list.data === undefined ? (
            <Loading phone={phone} />
          ) : rows.length === 0 ? (
            <EmptyBlock
              title="Không có đơn nào"
              text={
                (slice.awaitingPayment === true ? "Chưa có đơn nào đang chờ khách chuyển khoản." : undefined) ??
                (slice.labels.length === 1 && slice.labels[0] !== undefined
                  ? EMPTY_HINT[slice.labels[0]]
                  : undefined) ??
                `Đang xem ${days === "" ? RANGE_TEXT[f.range].toLowerCase() : `ngày tạo ${days}`}. Bỏ bớt bộ lọc hoặc chọn khoảng ngày dài hơn.`
              }
              action={
                <Button variant="outline" onClick={clear}>
                  Xóa lọc
                </Button>
              }
            />
          ) : (
            <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
              {phone ? (
                <ul className="divide-y divide-input">
                  {rows.map((o) => (
                    <PhoneRow key={o.id} o={o} {...row} />
                  ))}
                </ul>
              ) : (
                <DesktopTable
                  rows={rows}
                  columns={columns}
                  measure={columns.measure}
                  {...row}
                  onPickAll={(on) => {
                    pick(new Set(on ? rows.map((o) => o.id) : []));
                  }}
                />
              )}
            </div>
          )}
        </div>
        {rows.length > 0 && (
          <Pager
            from={cursors.length * size + 1}
            to={cursors.length * size + rows.length}
            total={total}
            size={f.size}
            onSize={(v) => {
              f.set({ dong: v === "50" ? "" : v });
            }}
            {...pageNav(cursors, nextCursor, goTo)}
          />
        )}
      </Card>
      {chosen.length > 0 && (
        <BulkBar
          chosen={chosen}
          can={can}
          held={(o) => payOf(o).hold !== undefined}
          onPicked={pick}
          onPrint={setPrinting}
          onFix={(id) => {
            f.set({ don: id, tab: "sua" });
          }}
        />
      )}
      {f.open !== null && (
        <OrderDetail
          id={f.open}
          tab={f.detailTab}
          ids={rows.map((o) => o.id)}
          jobs={jobs}
          onTab={(tab) => {
            f.set({ tab: tab === "tin" ? "" : tab });
          }}
          onGo={(id) => {
            f.set({ don: id, tab: "" });
          }}
          onClose={() => {
            if (fromOrderLink(from)) void navigate(-1);
            else f.set({ don: "", tab: "" });
          }}
          onPrint={setPrinting}
        />
      )}
      {f.create !== null && can(PERM.orderCreate) && (
        <NewOrder
          key={copying?.fromCode ?? "moi"}
          customerId={f.create === "1" ? undefined : f.create}
          draft={copying ?? undefined}
          onClose={() => {
            setCopying(null);
            if (goBack) void navigate(-1);
            else f.set({ moi: "" });
          }}
          {...(goBack
            ? {
                onOpenOrder: (o) => {
                  void navigate(`/don?don=${o.id}${o.label === "confirmed" ? "&tab=gui" : ""}`);
                },
              }
            : {})}
          onSaved={(o, print) => {
            setCopying(null);
            if (goBack && !print) {
              void navigate(-1);
              return;
            }
            setBackAfterPrint(goBack);
            // Đơn mới phải thấy được ngay ở đầu danh sách, dù đang lọc gì.
            search.clear();
            f.set({
              ...NO_FILTER,
              nhom: "",
              con: "",
              moi: "",
              ...(print || o.label !== "confirmed" ? {} : { don: o.id, tab: "gui" }),
            });
            setFresh(o.id);
            if (print) setPrinting([o.id]);
          }}
        />
      )}
      {jobs.dialogs}
      {printing !== null && (
        <PrintDialog
          ids={printing}
          onClose={() => {
            setPrinting(null);
            if (backAfterPrint) void navigate(-1);
            setBackAfterPrint(false);
          }}
        />
      )}
    </div>
  );
}

/** Chữ của chip "đang lọc theo báo cáo". */
function reportText(
  r: OrderReportFilter,
  sourceOf: (id: string) => string,
  staff: readonly { id: string; name: string }[],
) {
  const day = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
  return [
    `Báo cáo: ${statusColsText(r.cols)}`,
    `${DATE_BASIS_TEXT[r.basis]} ${r.from === r.to ? day(r.from) : `${day(r.from)} – ${day(r.to)}`}`,
    r.channel === undefined ? "" : (ORDER_CHANNEL_TEXT[r.channel] ?? r.channel),
    r.sourceId === undefined ? "" : r.sourceId === NO_SOURCE ? "Không rõ nguồn" : sourceOf(r.sourceId),
    r.careBy === undefined
      ? ""
      : r.careBy === NO_STAFF
        ? "Chưa gán nhân viên"
        : (staff.find((x) => x.id === r.careBy)?.name ?? ""),
    r.warehouseId === undefined ? "" : "Một kho",
    r.pageId === undefined ? "" : "Một Fanpage",
  ]
    .filter((x) => x !== "")
    .join(" · ");
}

function filterChips(f: Filters, name: { report: string; source: string; care: string; customer: string }) {
  return [
    f.report !== undefined && { key: "bc", text: name.report },
    f.customer !== "" && { key: "khach", text: `Khách: ${name.customer}` },
    ...linkChips(f.link),
    linkDaysText(f.link) === "" && f.range !== f.defaultRange && { key: "ky", text: RANGE_TEXT[f.range] },
    f.status !== undefined && { key: "tt", text: f.status.text },
    f.carrier !== "" && { key: "hang", text: "SPX" },
    f.tracking !== "" && { key: "mvd", text: `Mã vận đơn: ${f.tracking}` },
    f.variant !== "" && { key: "sp", text: `Sản phẩm: ${f.variantName === "" ? "đã chọn" : f.variantName}` },
    f.source !== "" && { key: "nguon", text: name.source },
    f.care !== "" && { key: "nv", text: name.care },
    f.dup && { key: "trung", text: "Đơn nghi trùng" },
  ].filter((x) => x !== false);
}

function CreateButton({ onNew }: { onNew: () => void }) {
  return (
    <ButtonGroup>
      <Button size="lg" className="h-10" onClick={onNew}>
        <Plus /> Thêm mới
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="lg" className="h-10 border-l border-l-primary-foreground/25 px-2" aria-label="Cách thêm khác">
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <LockedItem text="Nhập từ file" />
          <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  );
}

const lockedText = (s: SubTab) => !unlocked(s) && <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5" />;

function OrderTabs({ f, counts }: { f: Filters; counts: OrderCounts | undefined }) {
  return (
    <Tabs
      value={f.status === undefined ? (f.tab?.key ?? ALL) : ""}
      onValueChange={(v) => {
        f.set({ nhom: v === ALL ? "" : v, con: "", tt: "" });
      }}
    >
      <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
        <TabsList
          variant="line"
          aria-label="Nhóm đơn"
          className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
        >
          {TABS.map((t) => (
            <TabsTrigger
              key={t.key}
              value={t.key}
              disabled={t.slice === undefined}
              className="flex-none gap-1.5 px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong"
            >
              {t.text}
              {lockedText(t)}
              {t.slice !== undefined && counts !== undefined && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatCount(sliceCount(counts, t.slice))}
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
    </Tabs>
  );
}

function SubTabs({ f, counts }: { f: Filters; counts: OrderCounts | undefined }) {
  const { can } = usePerms();
  const shown = f.tab?.key === "todo" && f.status === undefined;
  const callbacks = useCallbackCount(shown && can(VIEW_PERM.callbacks));
  const stuck = useStuckCount(shown && can(VIEW_PERM.stuck));
  const incidents = useIncidentCount(shown && can(VIEW_PERM.incidents));
  const countOf = (s: SubTab) => {
    if (s.view === "callbacks") return callbacks === undefined ? undefined : formatCount(callbacks);
    if (s.view === "stuck") return stuck;
    if (s.view === "incidents") return incidents === undefined ? undefined : formatCount(incidents);
    return s.slice === undefined || counts === undefined ? undefined : formatCount(sliceCount(counts, s.slice));
  };
  if (f.tab?.subs === undefined || f.status !== undefined) return null;
  return (
    <div className="no-scrollbar flex shrink-0 gap-2 overflow-x-auto px-3 pt-3">
      {f.tab.subs.map((s) => {
        const on = s.key === f.sub?.key;
        if (s.view !== undefined && !can(VIEW_PERM[s.view])) return null;
        return (
          <Button
            key={s.key}
            size="sm"
            variant="secondary"
            aria-pressed={on}
            disabled={!unlocked(s)}
            className={cn(
              "rounded-full px-3 text-xs text-foreground-mid max-md:h-9",
              on && "bg-primary-soft text-primary-strong ring-1 ring-primary ring-inset hover:bg-primary-soft",
            )}
            onClick={() => {
              f.set({ con: on && f.tab?.key !== "todo" ? "" : s.key });
            }}
          >
            {s.text}
            {lockedText(s)}
            {countOf(s) !== undefined && <span className="tabular-nums opacity-70">{countOf(s)}</span>}
          </Button>
        );
      })}
    </div>
  );
}

/** Bộ lọc của Nhanh mà CRM chưa làm: vẫn hiện, có khóa. */
const LOCKED_GROUPS = [["Lọc theo cửa hàng"], ["Kênh sàn: Shopee, Tiktok, Lazada, Tiki", "Lưu bộ lọc"]];

function Toolbar({
  f,
  search,
  sources,
  staff,
  phone,
  menu,
}: {
  f: Filters;
  search: ReturnType<typeof useSearchText>;
  sources: readonly { id: string; name: string; active: boolean }[];
  staff: readonly { id: string; name: string }[];
  phone: boolean;
  menu: ReactNode;
}) {
  const days = linkDaysText(f.link);
  const range = (
    <Select
      value={days === "" ? f.range : "link"}
      onValueChange={(v) => {
        f.set({ ky: v === f.defaultRange ? "" : v, createdFrom: "", createdTo: "" });
      }}
    >
      <SelectTrigger aria-label="Ngày tạo" className="w-full data-[size=default]:h-9 md:w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {days !== "" && <SelectItem value="link">{days}</SelectItem>}
        <RangeOptions />
      </SelectContent>
    </Select>
  );
  const selects: ReactNode = (
    <>
      <AllSelect
        label="Trạng thái"
        all="Trạng thái"
        value={f.status?.key ?? ""}
        options={STATUS_FILTERS.map((s) => ({ id: s.key, name: s.text }))}
        className={cn("w-full md:w-auto md:max-w-44", f.status !== undefined && "border-primary")}
        onChange={(v) => {
          f.set(v === "" ? { tt: "" } : { tt: v, nhom: "", con: "" });
        }}
      />
      <AllSelect
        label="Hãng vận chuyển"
        all="Hãng vận chuyển"
        value={f.carrier}
        options={[{ id: "spx", name: "SPX" }]}
        className={cn("w-full md:w-auto md:max-w-44", f.carrier !== "" && "border-primary")}
        onChange={(v) => {
          f.set({ hang: v });
        }}
      />
      <AllSelect
        label="Nguồn đơn hàng"
        all="Nguồn đơn hàng"
        value={f.source}
        options={sources}
        className={cn("w-full md:w-auto md:max-w-44", f.source !== "" && "border-primary")}
        onChange={(v) => {
          f.set({ nguon: v });
        }}
      />
      <AllSelect
        label="Nhân viên bán hàng"
        all="Nhân viên"
        value={f.care}
        options={staff}
        className={cn("w-full md:w-auto md:max-w-44", f.care !== "" && "border-primary")}
        onChange={(v) => {
          f.set({ nv: v });
        }}
      />
    </>
  );
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 p-3">
      {!phone && range}
      <InputGroup className="h-9 min-w-48 flex-1">
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          aria-label="Tìm đơn"
          placeholder="ID, SĐT, tên khách"
          value={search.text}
          onChange={(e) => {
            search.setText(e.target.value);
          }}
        />
        {search.text !== "" && (
          <InputGroupAddon align="inline-end">
            <InputGroupButton size="icon-xs" aria-label="Xóa ô tìm" onClick={search.clear}>
              <X />
            </InputGroupButton>
          </InputGroupAddon>
        )}
      </InputGroup>
      {!phone && selects}
      <MoreFilters phone={phone}>
        {phone && (
          <>
            {range}
            {selects}
          </>
        )}
        <TrackingFilter key={f.tracking} f={f} />
        <VariantFilter f={f} />
        <Label htmlFor="loc-trung" className="font-normal">
          <Checkbox
            id="loc-trung"
            checked={f.dup}
            onCheckedChange={(v) => {
              f.set({ trung: v === true ? "1" : "" });
            }}
          />
          Đơn nghi trùng
        </Label>
        {LOCKED_GROUPS.map((group) => (
          <Fragment key={group[0]}>
            <Separator />
            {group.map((text) => (
              <div key={text} className="flex items-center justify-between gap-3 text-muted-foreground">
                {text} <Lock aria-label="Đang khóa" className="size-3.5" />
              </div>
            ))}
          </Fragment>
        ))}
        <p className="text-xs text-muted-foreground">{TEXT_LATER}</p>
      </MoreFilters>
      {!phone && menu}
    </div>
  );
}

/** Lọc theo mã vận đơn: gõ xong bấm Enter hoặc rời ô thì lọc. */
function TrackingFilter({ f }: { f: Filters }) {
  const [text, setText] = useState(f.tracking);
  const apply = () => {
    if (text.trim() !== f.tracking) f.set({ mvd: text.trim() });
  };
  return (
    <Label htmlFor="loc-mvd" className="flex-col items-stretch gap-1.5 font-normal">
      Mã vận đơn
      <Input
        id="loc-mvd"
        placeholder="Nhập mã vận đơn"
        maxLength={64}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
        onBlur={apply}
        onKeyDown={(e) => {
          if (e.key === "Enter") apply();
        }}
      />
    </Label>
  );
}

/** Lọc theo sản phẩm: tìm theo mã hoặc tên, chọn một sản phẩm. */
function VariantFilter({ f }: { f: Filters }) {
  return (
    <Label htmlFor="loc-sp" className="flex-col items-stretch gap-1.5 font-normal">
      Sản phẩm
      <VariantSearch
        id="loc-sp"
        placeholder={f.variantName === "" ? "Tìm theo mã hoặc tên" : f.variantName}
        onPick={(v) => {
          f.set({ sp: v.variantId, spten: v.sku });
        }}
      />
    </Label>
  );
}

function Loading({ phone }: { phone: boolean }) {
  return (
    <RowsLoading label="Đang tải đơn">
      <Skeleton className="h-4 w-24" />
      {!phone && <Skeleton className="h-4 w-36" />}
      <Skeleton className="size-10 rounded-lg" />
      <Skeleton className="h-4 flex-1" />
      <Skeleton className="h-6 w-24 rounded-full" />
    </RowsLoading>
  );
}
