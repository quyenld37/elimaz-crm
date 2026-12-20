// Màn Khách hàng: bảng khách rộng, bấm một khách thì hồ sơ mở ở khung phải (?mo=id; mẫu src/mau1812/CustomerScreen.tsx
// hướng C). Thẻ nhóm là nhóm máy chủ biết (countCustomers), lọc nhãn, "Đã xóa" có Khôi phục; thêm khách ở ?mo=moi.
// Danh sách che giữa SĐT; hồ sơ hiện đủ. Tìm (q) không đi cùng nhóm, cách xếp (máy chủ trả 400), nên đang tìm thì khóa thẻ.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import {
  listCustomers,
  restoreCustomer,
  type CustomerCounts,
  type CustomerListItem,
  type DeletedItem,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import {
  DataTable,
  FilterBar,
  ListDetail,
  LoadingLines,
  Money,
  Num,
  OneLine,
  PageHeader,
  Phone,
  StatusBadge,
  formatCount,
  formatDate,
  NEW_ID,
  useOpenParam,
  useCursorPages,
  type Column,
  type TableState,
} from "../../shared/khung";
import {
  CUSTOMER_TOPIC,
  headers,
  reloadCustomers,
  useCustomerCounts,
  useDeletedCustomers,
  usePerms,
  useTags,
} from "./customerData";
import { CustomerPanel } from "./CustomerPanel";
import { CustomerTools } from "./CustomerTools";
import {
  daysLeft,
  isReturnsRisk,
  isSegmentKey,
  receiveReturnText,
  RETURNS_TAG,
  SEGMENT_TABS,
  segmentChips,
  segmentHint,
  type CustomerView,
  type SegmentKey,
} from "./customerRules";
import { NewCustomer } from "./NewCustomer";

type Sort = "created" | "last_order" | "total_spent" | "order_count";
const SORTS: readonly { key: Sort; label: string }[] = [
  { key: "created", label: "Mới tạo trước" },
  { key: "last_order", label: "Mua gần nhất" },
  { key: "total_spent", label: "Chi nhiều nhất" },
  { key: "order_count", label: "Nhiều đơn nhất" },
];
const ALL_TAGS = "tat-ca";

const SEGMENT_COUNT: Readonly<Record<SegmentKey, keyof CustomerCounts>> = {
  common: "common",
  frequent: "frequent",
  big_spender: "bigSpender",
  lapsed: "lapsed",
  prospect: "prospect",
};

const MATCH_TEXT: Readonly<Record<NonNullable<CustomerListItem["matchedBy"]>, string>> = {
  code: "mã khách",
  phone: "SĐT",
  phone_tail: "đuôi SĐT",
  name: "tên",
};

function viewParam(v: string | null): CustomerView {
  if (v === null) return "all";
  return isSegmentKey(v) || v === "returns" || v === "deleted" ? v : "all";
}

const initial = (name: string) => Array.from(name.trim())[0]?.toUpperCase() ?? "?";

function Initial({ name, className }: { name: string; className?: string }) {
  return (
    <Avatar className={cn("size-7 shrink-0", className)}>
      <AvatarFallback className="text-xs">{initial(name)}</AvatarFallback>
    </Avatar>
  );
}

const sendRestore = (key: string, d: DeletedItem) =>
  unwrap(restoreCustomer({ path: { id: d.id }, body: { version: d.version }, headers: headers(key) }));

export function CustomerList() {
  const perms = usePerms();
  const qc = useQueryClient();
  const [sp] = useSearchParams();
  const [view, setView] = useState<CustomerView>(() => viewParam(sp.get("nhom")));
  const [q, setQ] = useState("");
  const [tagId, setTagId] = useState("");
  const [sort, setSort] = useState<Sort>("created");
  const [openId, setOpen] = useOpenParam();
  const pages = useCursorPages("khach");
  const { size, page } = pages;
  const [dirty, setDirty] = useState(false);
  const resetPage = pages.reset;

  const counts = useCustomerCounts();
  const tags = useTags();
  const tagList = tags.data?.items ?? [];
  const returnsTag = tagList.find((t) => t.name === RETURNS_TAG);
  const deleted = useDeletedCustomers(view === "deleted");
  const term = q.trim();
  const searching = term !== "";
  // Gõ 1–3 chữ số: chưa đủ để tìm theo đuôi SĐT (máy chủ cần từ 4 số), nhắc gõ thêm, chưa gửi.
  const shortDigits = /^\d{1,3}$/.test(term);
  const segment = !searching && isSegmentKey(view) ? view : undefined;
  const tag = view === "returns" ? returnsTag?.id : tagId === "" ? undefined : tagId;
  const query = {
    ...(searching ? { q: term } : { sort }),
    ...(segment === undefined ? {} : { segment }),
    ...(tag === undefined ? {} : { tagId: tag }),
    limit: size,
    ...pages.cursorQuery,
  };
  const list = useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "list", query),
    enabled: view !== "deleted" && !shortDigits && (view !== "returns" || returnsTag !== undefined),
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listCustomers({ query })),
  });
  const rows = list.data?.items ?? [];
  const th = counts.data?.thresholds;
  const now = new Date();

  const viewCount = (v: CustomerView): number | undefined => {
    const c = counts.data;
    if (v === "deleted") return deleted.data?.length;
    if (c === undefined) return undefined;
    if (v === "all") return c.total;
    if (v === "returns") return c.tags.find((t) => t.tagId === returnsTag?.id)?.count ?? 0;
    const n = c[SEGMENT_COUNT[v]];
    return typeof n === "number" ? n : undefined;
  };
  const tagCount = (id: string) => counts.data?.tags.find((t) => t.tagId === id)?.count;
  const views: { key: CustomerView; label: string }[] = [
    { key: "all", label: "Tất cả" },
    ...SEGMENT_TABS.map((s) => ({ key: s.key, label: s.label })),
    ...(returnsTag === undefined ? [] : [{ key: "returns" as const, label: RETURNS_TAG }]),
    { key: "deleted", label: "Đã xóa" },
  ];
  const pickView = (v: CustomerView) => {
    setView(v);
    if (v === "returns" || v === "deleted") setTagId("");
    resetPage();
  };
  const total = searching || (tag !== undefined && view !== "returns") ? undefined : viewCount(view);
  const seen = page * size + rows.length;

  const restore = useWriteAction(sendRestore);

  const head = (
    <PageHeader
      title="Khách hàng"
      aside={counts.data === undefined ? "Đang tải" : `${formatCount(counts.data.total)} khách`}
      actions={
        <>
          <CustomerTools />
          {perms.can("customer.write") && (
            <Button
              onClick={() => {
                setDirty(false);
                setOpen(NEW_ID);
              }}
            >
              <Plus />
              Thêm khách
            </Button>
          )}
        </>
      }
    />
  );

  const tabs = (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Tabs
        value={view}
        onValueChange={(v) => {
          const f = views.find((x) => x.key === v);
          if (f !== undefined) pickView(f.key);
        }}
      >
        <TabsList
          aria-label="Nhóm khách"
          className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
        >
          {views.map((v) => (
            <TabsTrigger
              key={v.key}
              value={v.key}
              disabled={searching && v.key !== "all" && v.key !== "deleted"}
              className="h-7 flex-none gap-1.5 px-2.5"
            >
              {v.label}
              {viewCount(v.key) !== undefined && (
                <Num
                  value={viewCount(v.key) ?? 0}
                  className={cn("text-xs", v.key === view ? "text-primary" : "text-muted-foreground")}
                />
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {searching && view !== "all" && view !== "deleted" ? (
        <p className="text-xs text-muted-foreground">Đang tìm: tìm trong mọi khách, không theo nhóm.</p>
      ) : (
        segmentHint(view, th) !== "" && <p className="text-xs text-muted-foreground">{segmentHint(view, th)}</p>
      )}
    </div>
  );

  const searchBox = (wide: boolean) => (
    <InputGroup className={wide ? "w-full md:w-72 xl:w-96" : "h-ctl"}>
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupInput
        aria-label="Tìm khách"
        placeholder={wide ? "Mã KH, SĐT (đủ hoặc 4 số cuối), tên" : "Mã KH, SĐT, tên"}
        maxLength={100}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          resetPage();
        }}
      />
    </InputGroup>
  );

  const filters = view !== "deleted" && (
    <FilterBar>
      {searchBox(true)}
      {view !== "returns" && tagList.length > 0 && (
        <Select
          value={tagId === "" ? ALL_TAGS : tagId}
          onValueChange={(v) => {
            setTagId(v === ALL_TAGS ? "" : v);
            resetPage();
          }}
        >
          <SelectTrigger className="w-44" aria-label="Nhãn">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_TAGS}>Mọi nhãn</SelectItem>
            {tagList.map((t) => (
              <SelectItem key={t.id} value={t.id} className="wrap-anywhere">
                {t.name}
                {tagCount(t.id) !== undefined && ` · ${formatCount(tagCount(t.id) ?? 0)}`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Select
        value={sort}
        disabled={searching}
        onValueChange={(v) => {
          setSort(SORTS.find((s) => s.key === v)?.key ?? "created");
          resetPage();
        }}
      >
        <SelectTrigger className="w-40" aria-label="Xếp theo">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SORTS.map((s) => (
            <SelectItem key={s.key} value={s.key}>
              {s.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {shortDigits && <span className="text-sm text-muted-foreground">Gõ đủ SĐT hoặc ít nhất 4 số cuối</span>}
    </FilterBar>
  );

  const err = list.error;
  const state: TableState =
    err !== null
      ? err instanceof ApiError && err.status === 403
        ? "forbidden"
        : "error"
      : list.isPending && list.fetchStatus !== "idle"
        ? "loading"
        : "ready";

  const chips = (k: CustomerListItem): ReactNode =>
    segmentChips(k.stats, th, now).map((c) => (
      <StatusBadge key={c.label} hue={c.tone}>
        {c.label}
      </StatusBadge>
    ));

  const nameCell = (k: CustomerListItem) => (
    <div className="flex min-w-0 items-center gap-2.5">
      <Initial name={k.fullName} />
      <div className="flex min-w-0 flex-1 flex-col leading-tight">
        <OneLine text={k.fullName} className="font-medium text-primary" />
        <OneLine
          text={k.matchedBy === undefined ? k.code : `${k.code} · khớp ${MATCH_TEXT[k.matchedBy]}`}
          className="text-xs text-muted-foreground"
        />
      </div>
    </div>
  );

  const phoneCell = (k: CustomerListItem) =>
    k.phones[0] === undefined ? (
      <span className="text-muted-foreground">—</span>
    ) : (
      <span className="flex min-w-0 gap-1 whitespace-nowrap">
        <Phone value={k.phones[0]} />
        {k.phones.length > 1 && <span className="text-xs text-muted-foreground">+{k.phones.length - 1}</span>}
      </span>
    );

  const columns: Column<CustomerListItem>[] = [
    { key: "khach", header: "Khách", cell: nameCell },
    { key: "sdt", header: "SĐT", width: "w-40", className: "text-muted-foreground", cell: phoneCell },
    {
      key: "don",
      header: "Số đơn",
      width: "w-20",
      align: "right",
      className: "tabular-nums",
      cell: (k) => <Num value={k.stats.orderCount} />,
    },
    {
      key: "nhan",
      header: "Nhận / hoàn",
      width: "w-52",
      hideBelow: "xl",
      cell: (k) => (
        <OneLine
          text={receiveReturnText(k.stats)}
          className={isReturnsRisk(k.stats.returnRateBp) ? "text-destructive" : "text-muted-foreground"}
        />
      ),
    },
    {
      key: "chi",
      header: "Tổng chi",
      width: "w-36",
      align: "right",
      cell: (k) => <Money value={k.stats.totalSpent} />,
    },
    {
      key: "gan",
      header: "Mua gần nhất",
      width: "w-32",
      hideBelow: "xl",
      className: "text-muted-foreground tabular-nums",
      cell: (k) => (k.stats.lastOrderAt === undefined ? "Chưa mua" : formatDate(k.stats.lastOrderAt)),
    },
    {
      key: "nhom",
      header: "Nhóm",
      width: "w-48",
      cell: (k) => <div className="flex min-w-0 flex-wrap gap-1">{chips(k)}</div>,
    },
  ];

  const card = (k: CustomerListItem) => (
    <div className="flex min-w-0 gap-3 rounded-lg border bg-card p-3">
      <Initial name={k.fullName} className="size-9" />
      <div className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
        <OneLine text={k.fullName} className="font-semibold" />
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          {phoneCell(k)}
          <span className="shrink-0">· {k.stats.orderCount} đơn</span>
          <Money value={k.stats.totalSpent} className="ml-auto text-sm font-semibold text-foreground" />
        </div>
        <div className="flex min-w-0 flex-wrap gap-1">{chips(k)}</div>
      </div>
    </div>
  );

  const empty = searching
    ? { title: "Không tìm thấy khách nào", text: `Không có khách khớp "${term}".` }
    : view === "all" && tag === undefined
      ? { title: "Chưa có khách nào", text: "Khách được tạo khi lên đơn, nhắn tin hay thêm tay." }
      : { title: "Không có khách nào trong nhóm này" };

  const pager = {
    page,
    pageSize: size,
    total: total ?? seen + (list.data?.nextCursor === undefined ? 0 : 1),
    hasNext: list.data?.nextCursor !== undefined,
    busy: list.isFetching && list.isPlaceholderData,
    onPage: (p: number) => {
      pages.goTo(p, list.data?.nextCursor);
    },
    onPageSize: pages.setSize,
  };

  const deletedRows = deleted.data ?? [];
  const deletedColumns: Column<DeletedItem>[] = [
    {
      key: "khach",
      header: "Khách",
      cell: (d) => (
        <div className="flex min-w-0 items-center gap-2.5">
          <Initial name={d.name} />
          <div className="flex min-w-0 flex-1 flex-col leading-tight">
            <OneLine text={d.name} className="font-medium" />
            {d.code !== undefined && <OneLine text={d.code} className="text-xs text-muted-foreground" />}
          </div>
        </div>
      ),
    },
    {
      key: "luc",
      header: "Xóa lúc",
      width: "w-48",
      className: "text-muted-foreground",
      cell: (d) => (
        <OneLine text={`${formatDate(d.deletedAt)}${d.deletedBy === undefined ? "" : ` · ${d.deletedBy}`}`} />
      ),
    },
    {
      key: "con",
      header: "Còn khôi phục",
      width: "w-36",
      cell: (d) => `${String(daysLeft(d.restoreUntil, now))} ngày`,
    },
    {
      key: "kp",
      header: "",
      width: "w-32",
      align: "right",
      cell: (d) =>
        perms.can("customer.write") && (
          <Button
            size="sm"
            variant="outline"
            disabled={restore.pending}
            onClick={(e) => {
              e.stopPropagation();
              void restore.run(d).then((r) => {
                if (r.ok) reloadCustomers(qc);
              });
            }}
          >
            Khôi phục
          </Button>
        ),
    },
  ];

  const table =
    view === "deleted" ? (
      <>
        {restore.message !== null && <p className="text-sm text-destructive">{restore.message}</p>}
        <DataTable
          columns={deletedColumns}
          rows={deletedRows}
          rowId={(d) => d.id}
          noun="khách"
          state={
            deleted.isError
              ? deleted.error instanceof ApiError && deleted.error.status === 403
                ? "forbidden"
                : "error"
              : deleted.isPending
                ? "loading"
                : "ready"
          }
          onRetry={() => void deleted.refetch()}
          empty={{ title: "Không có khách nào đã xóa", text: "Khách đã xóa giữ 30 ngày ở đây." }}
          pager={{
            page: 0,
            pageSize: size,
            total: deletedRows.length,
            hasNext: false,
            onPage: () => undefined,
            onPageSize: pages.setSize,
          }}
        />
      </>
    ) : (
      <DataTable
        columns={columns}
        rows={rows}
        rowId={(k) => k.id}
        noun="khách"
        state={state}
        onRetry={() => void list.refetch()}
        requestId={err instanceof ApiError ? err.requestId : undefined}
        empty={empty}
        card={card}
        pager={pager}
      />
    );

  return (
    <ListDetail
      rows={view === "deleted" ? [] : rows}
      rowId={(k) => k.id}
      openId={openId}
      onOpen={(id) => {
        setDirty(false);
        setOpen(id);
      }}
      noun="Khách"
      dirty={dirty}
      expandable
      wide={
        <>
          {head}
          {tabs}
          {filters}
          {table}
        </>
      }
      compactHead={
        <div className="flex shrink-0 flex-col gap-2 border-b p-3">
          <h1 className="text-lg font-semibold max-md:sr-only">Khách hàng</h1>
          {searchBox(false)}
        </div>
      }
      compactRow={(k) => (
        <div className="flex min-w-0 items-center gap-2.5 px-3 py-2.5 text-sm">
          <Initial name={k.fullName} className="size-8" />
          <div className="flex min-w-0 flex-1 flex-col">
            <OneLine text={k.fullName} className="font-medium" />
            <span className="flex min-w-0 gap-1 text-xs whitespace-nowrap text-muted-foreground">
              <Num value={k.stats.orderCount} /> đơn · <Money value={k.stats.totalSpent} />
            </span>
          </div>
        </div>
      )}
      detail={(id) => <CustomerPanel id={id} onOpen={setOpen} onDirty={setDirty} />}
      {...(!perms.loaded
        ? { create: <LoadingLines /> }
        : perms.can("customer.write")
          ? {
              create: (
                <NewCustomer
                  onDirty={setDirty}
                  onOpen={(id) => {
                    setDirty(false);
                    setOpen(id);
                  }}
                />
              ),
            }
          : {})}
    />
  );
}
