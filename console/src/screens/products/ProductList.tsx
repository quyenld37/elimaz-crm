// Màn Sản phẩm /san-pham (Task 723, giao diện bước 4; mẫu đã chốt src/mau1812/ProductListScreen.tsx, ProductsDesk.tsx;
// logic chuyển từ ProductList cũ, Task 50/572). Bảng rộng → bấm một mẫu thì bảng thu thành cột trái, form sửa mở bên
// phải (?mo=<id>); "Thêm sản phẩm" mở form trống ở khung phải (?mo=moi). Lọc nhanh theo trạng thái, ba lọc theo tồn
// chỉ khi có kho tính "Có thể bán" (máy chủ đòi warehouseId), thẻ Đã xóa (khôi phục trong 30 ngày). Bộ lọc nằm trên URL.
// Điều phối chốt V1 (docs/tasks/task-723.md): không chọn nhiều (máy chủ chưa có API sửa nhiều mẫu), không lưới ảnh.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { cn } from "cn";
import { Download, ListFilter, Plus, Search, X } from "lucide-react";
import {
  countProducts,
  listCategories,
  listDeletedProducts,
  listProducts,
  listTags,
  listWarehouses,
  restoreProduct,
  type DeletedItem,
  type ListProductsData,
  type ProductCounts,
  type ProductListItem,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Clamp,
  Code,
  DataTable,
  FilterBar,
  ListDetail,
  Num,
  NEW_ID,
  MoreTag,
  OneLine,
  PageHeader,
  StatusBadge,
  Thumb,
  formatCount,
  formatDate,
  useOpenParam,
  usePageSize,
  type Column,
  type TableState,
} from "../../shared/khung";
import { subscribeMedia } from "../../shared";
import {
  availableView,
  categoryOptions,
  coverPicture,
  filterSummary,
  hasFilters,
  MAX_Q,
  priceText,
  QUICK_KEYS,
  QUICK_LABEL,
  readFilters,
  readTab,
  sizeChips,
  STATUS_CHIP,
  STOCK_QUICK,
  warehouseOptions,
  writeFilters,
  type Filters,
  type ListTab,
  type QuickKey,
  turnPage,
} from "./productRules";
import { ProductPanel } from "./ProductPanel";
import { usePerms } from "../don/orderData";

export const TEXT_EMPTY_SHOP = "Chưa có mẫu nào";
export const TEXT_DELETED_EMPTY = "Chưa có mẫu nào bị xóa";
const IMPORT_EXCEL = "/nhap-excel";
/** Khóa thẻ Đã xóa trong hàng tab (cạnh các khóa lọc nhanh). */
const DELETED_TAB = "da-xoa";

type ListQuery = NonNullable<ListProductsData["query"]>;

function listQuery(f: Filters, limit: number, cursor: string): ListQuery {
  const q: ListQuery = { limit };
  const text = f.q.trim();
  if (text !== "") q.q = text;
  switch (f.quick) {
    case "":
      break;
    case "noimage":
      q.missingImage = true;
      break;
    case "low":
    case "out":
    case "shortage":
      q.stock = f.quick;
      break;
    default:
      q.status = [f.quick];
  }
  if (f.categoryId !== "") q.categoryId = f.categoryId;
  if (f.tagId !== "") q.tagId = f.tagId;
  if (f.warehouseId !== "") q.warehouseId = f.warehouseId;
  if (cursor !== "") q.cursor = cursor;
  return q;
}

/** Số của một nhãn lọc nhanh; chưa có số (đang tải, lỗi) thì undefined (không vẽ số). */
function quickCount(k: QuickKey, c: ProductCounts | undefined): number | undefined {
  if (c === undefined) return undefined;
  const n: Record<QuickKey, number | undefined> = {
    "": c.total,
    active: c.active,
    draft: c.draft,
    discontinued: c.discontinued,
    low: c.stock?.lowStock,
    out: c.stock?.outOfStock,
    shortage: c.stock?.shortage,
    noimage: c.missingImage,
  };
  return n[k];
}

const thumbSrc = (p: ProductListItem) => {
  const c = coverPicture(p.cover);
  return c.kind === "ready" ? c.src : undefined;
};

/** Tồn "Có thể bán" ở kho đang chọn: âm đỏ "Thiếu n", 0 của mẫu đang bán là "Hết hàng", chưa chọn kho "—". */
function Stock({ p, label }: { p: ProductListItem; label?: boolean }) {
  const a = availableView(p);
  if (a === null) return <span className="text-muted-foreground">{label === true ? "Tồn —" : "—"}</span>;
  if (a.tone === "short")
    return (
      <span className="flex flex-col items-end leading-tight text-destructive">
        <span className="font-mono font-semibold tabular-nums">{a.text}</span>
        <span className="text-xs whitespace-nowrap">Thiếu so với phần giữ</span>
      </span>
    );
  if (a.tone === "zero") return <StatusBadge hue="red">Hết hàng</StatusBadge>;
  return (
    <span className="font-mono tabular-nums">
      {label === true && <span className="font-sans text-muted-foreground">Tồn </span>}
      {a.text}
    </span>
  );
}

const SIZE_MAX = 4;

/** Chip size còn bán được: tối đa 4 chip (mỗi chip dài cắt "…"), còn lại gộp "+N"; chip nằm gọn trong cột. */
function Sizes({ p }: { p: ProductListItem }) {
  const chips = sizeChips(p.sizes);
  if (chips.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1 whitespace-normal">
      {/* Chỉ để đọc: key theo vị trí (size có thể trùng chữ ở dữ liệu nhập tay). */}
      {chips.slice(0, SIZE_MAX).map((c, i) => (
        <Badge
          key={i}
          variant="outline"
          className={cn(
            "max-w-24 min-w-0 font-mono tabular-nums",
            c.tone === "out" && "border-dashed text-muted-foreground",
            c.tone === "low" && "border-st-amber-line bg-st-amber-bg text-st-amber-fg",
          )}
        >
          <OneLine text={c.text} />
        </Badge>
      ))}
      <MoreTag hidden={chips.slice(SIZE_MAX).map((c) => c.text)} />
    </div>
  );
}

const State = ({ p }: { p: ProductListItem }) => (
  <StatusBadge hue={STATUS_CHIP[p.status].hue}>{STATUS_CHIP[p.status].label}</StatusBadge>
);

// Cột Danh mục chỉ ở màn rộng (2xl, ≥ 1536px; điều phối 20/12): dưới đó nhường chỗ cho tên sản phẩm, danh mục đã có ở
// bộ lọc và khung sửa. Khung chỉ có `hideBelow: "xl"` nên màn tự theo dõi mốc.
const WIDE = "(min-width: 1536px)";
const subscribeWide = subscribeMedia(WIDE);
const useWide = () =>
  useSyncExternalStore(subscribeWide, () => typeof window.matchMedia === "function" && window.matchMedia(WIDE).matches);

const catText = (p: ProductListItem) => (p.categoryPath.length > 0 ? p.categoryPath.join(" › ") : "Chưa có danh mục");

export function ProductList() {
  const perms = usePerms();
  const wide = useWide();
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const canManage = perms.can("catalog.manage");
  const canImport = perms.can("catalog.import");
  const canReadStock = perms.can("inventory.read");
  const whQuery = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
    enabled: canReadStock,
  });
  const warehouses = useMemo(() => warehouseOptions(whQuery.data ?? []), [whQuery.data]);
  // Chờ danh sách kho (hay lỗi) rồi mới gọi listProducts: không gọi một lần không kho rồi một lần có kho.
  const warehousesSettled = perms.loaded && (!canReadStock || !whQuery.isPending);
  const filters = readFilters(
    sp,
    warehouses.map((w) => w.id),
  );
  const tab = readTab(sp);
  const [openId, setOpen] = useOpenParam();
  const [size, setSize] = usePageSize("san-pham");
  const [cursors, setCursors] = useState<string[]>([""]);
  const [dirty, setDirty] = useState(false);
  const page = cursors.length - 1;

  const setUrl = (next: Filters, nextTab: ListTab = tab) => {
    setSp(writeFilters(next, { tab: nextTab, keep: sp }), { replace: true });
    setCursors([""]);
  };
  const setFilters = (next: Filters) => {
    setUrl(next);
  };

  const cats = useQuery({ queryKey: queryKey("catalog.categories"), queryFn: () => unwrap(listCategories()) });
  const tags = useQuery({ queryKey: queryKey("catalog.tags"), queryFn: () => unwrap(listTags()) });
  const catOptions = useMemo(() => categoryOptions(cats.data ?? []), [cats.data]);
  const names = useMemo(
    () => ({
      category: new Map(catOptions.map((c) => [c.id, c.label])),
      tag: new Map((tags.data ?? []).map((t) => [t.id, t.name])),
    }),
    [catOptions, tags.data],
  );

  const counts = useQuery({
    queryKey: queryKey(TOPICS.product, "counts", filters.warehouseId),
    queryFn: () =>
      unwrap(countProducts({ query: filters.warehouseId === "" ? {} : { warehouseId: filters.warehouseId } })),
    enabled: warehousesSettled,
    placeholderData: keepPreviousData,
  });
  const query = listQuery(filters, size, cursors[page] ?? "");
  const list = useQuery({
    queryKey: queryKey(TOPICS.product, "list", query),
    enabled: warehousesSettled && tab === "list",
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listProducts({ query })),
  });
  const deleted = useQuery({
    queryKey: queryKey(TOPICS.product, "deleted"),
    queryFn: () => unwrap(listDeletedProducts()),
  });
  const rows = list.data?.items ?? [];
  const showStock = filters.warehouseId !== "";
  const filtered = hasFilters(filters);

  const clearFilters = () => {
    setFilters({ q: "", quick: "", categoryId: "", tagId: "", warehouseId: filters.warehouseId });
  };
  const quickKeys = QUICK_KEYS.filter((k) => showStock || !STOCK_QUICK.includes(k));
  const tabValue = tab === "deleted" ? DELETED_TAB : filters.quick === "" ? "tat-ca" : filters.quick;
  const pickTab = (v: string) => {
    if (v === DELETED_TAB) {
      setUrl(filters, "deleted");
      return;
    }
    setUrl({ ...filters, quick: quickKeys.find((k) => k !== "" && k === v) ?? "" }, "list");
  };

  const head = (
    <PageHeader
      title="Sản phẩm"
      aside={counts.data === undefined ? undefined : `${formatCount(counts.data.total)} sản phẩm`}
      actions={
        <>
          {canImport && (
            <Button variant="outline" className="max-md:hidden" asChild>
              <Link to={IMPORT_EXCEL}>
                <Download />
                Nhập từ Excel
              </Link>
            </Button>
          )}
          {canManage && (
            <Button
              onClick={() => {
                setOpen(NEW_ID);
              }}
            >
              <Plus />
              Thêm sản phẩm
            </Button>
          )}
        </>
      }
    />
  );

  const tabs = (
    <div className="min-w-0 overflow-x-auto">
      <Tabs value={tabValue} onValueChange={pickTab}>
        <TabsList
          aria-label="Lọc nhanh"
          className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
        >
          {quickKeys.map((k) => {
            const v = k === "" ? "tat-ca" : k;
            const n = quickCount(k, counts.data);
            return (
              <TabsTrigger key={v} value={v} className="h-7 flex-none gap-1.5 px-2.5">
                {QUICK_LABEL[k]}
                {n !== undefined && (
                  <Num
                    value={n}
                    className={cn(
                      "text-xs",
                      v === tabValue ? "text-primary" : "text-muted-foreground",
                      k === "shortage" && n > 0 && "font-semibold text-destructive",
                    )}
                  />
                )}
              </TabsTrigger>
            );
          })}
          <TabsTrigger value={DELETED_TAB} className="h-7 flex-none gap-1.5 px-2.5">
            Đã xóa
            {deleted.data !== undefined && (
              <Num value={deleted.data.length} className="text-xs text-muted-foreground" />
            )}
          </TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  );

  const search = (wide: boolean) => (
    <InputGroup className={wide ? "w-full md:w-80" : "h-ctl"}>
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupInput
        aria-label="Tìm sản phẩm"
        placeholder={wide ? "Mã mẫu, tên, SKU hoặc barcode" : "Tên, SKU, mã vạch"}
        defaultValue={filters.q}
        key={filters.q === "" ? "rong" : "co"}
        onChange={(e) => {
          setFilters({ ...filters, q: e.target.value.trim().slice(0, MAX_Q) });
        }}
      />
    </InputGroup>
  );

  const active: { text: string; off: () => void }[] = [];
  if (filters.categoryId !== "")
    active.push({
      text: `Danh mục: ${names.category.get(filters.categoryId) ?? "đã chọn"}`,
      off: () => {
        setFilters({ ...filters, categoryId: "" });
      },
    });
  if (filters.tagId !== "")
    active.push({
      text: `Nhãn: ${names.tag.get(filters.tagId) ?? "đã chọn"}`,
      off: () => {
        setFilters({ ...filters, tagId: "" });
      },
    });

  const filterBar = tab === "list" && (
    <FilterBar>
      {search(true)}
      <Select
        value={filters.categoryId === "" ? "all" : filters.categoryId}
        onValueChange={(v) => {
          setFilters({ ...filters, categoryId: v === "all" ? "" : v });
        }}
      >
        <SelectTrigger className="w-44 max-md:hidden" aria-label="Danh mục">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Mọi danh mục</SelectItem>
          {catOptions.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {warehouses.length > 0 && (
        <Select
          value={filters.warehouseId}
          onValueChange={(v) => {
            setFilters({ ...filters, warehouseId: v, quick: STOCK_QUICK.includes(filters.quick) ? "" : filters.quick });
          }}
        >
          <SelectTrigger className="w-48 max-md:hidden" aria-label="Kho tính có thể bán">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {warehouses.map((w) => (
              <SelectItem key={w.id} value={w.id}>
                Tồn ở {w.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant={active.length > 0 ? "secondary" : "outline"}>
            <ListFilter />
            Lọc thêm{active.length > 0 && ` · ${String(active.length)}`}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="flex w-72 flex-col gap-3">
          <Field className="md:hidden">
            <FieldLabel>Danh mục</FieldLabel>
            <Select
              value={filters.categoryId === "" ? "all" : filters.categoryId}
              onValueChange={(v) => {
                setFilters({ ...filters, categoryId: v === "all" ? "" : v });
              }}
            >
              <SelectTrigger aria-label="Danh mục (lọc thêm)">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Mọi danh mục</SelectItem>
                {catOptions.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {warehouses.length > 0 && (
            <Field className="md:hidden">
              <FieldLabel>Kho tính có thể bán</FieldLabel>
              <Select
                value={filters.warehouseId}
                onValueChange={(v) => {
                  setFilters({ ...filters, warehouseId: v });
                }}
              >
                <SelectTrigger aria-label="Kho tính có thể bán (lọc thêm)">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {warehouses.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field>
            <FieldLabel>Nhãn</FieldLabel>
            <Select
              value={filters.tagId === "" ? "all" : filters.tagId}
              onValueChange={(v) => {
                setFilters({ ...filters, tagId: v === "all" ? "" : v });
              }}
            >
              <SelectTrigger aria-label="Nhãn">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Mọi nhãn</SelectItem>
                {(tags.data ?? []).map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </PopoverContent>
      </Popover>
      {active.map(({ text, off }) => (
        <Badge key={text} variant="secondary" className="h-7 max-w-64 gap-1 pr-1">
          <OneLine text={text} />
          <Button variant="ghost" size="icon-xs" aria-label={`Bỏ lọc ${text}`} onClick={off}>
            <X />
          </Button>
        </Badge>
      ))}
      {filtered && (
        <Button variant="link" size="sm" className="px-1" onClick={clearFilters}>
          Xóa lọc
        </Button>
      )}
    </FilterBar>
  );

  const summary = filterSummary(filters, names);
  const empty = filtered
    ? {
        title: "Không có kết quả nào khớp",
        text: summary !== "" ? `Đang lọc: ${summary}.` : `Không có mẫu khớp "${filters.q}".`,
        action: (
          <Button variant="outline" onClick={clearFilters}>
            Bỏ mọi bộ lọc
          </Button>
        ),
      }
    : {
        title: TEXT_EMPTY_SHOP,
        text: "Thêm từng mẫu, hoặc nhập nhiều mẫu một lần bằng tệp Excel theo mẫu của CRM.",
        action: canManage ? (
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              onClick={() => {
                setOpen(NEW_ID);
              }}
            >
              Thêm sản phẩm
            </Button>
            {canImport && (
              <Button variant="outline" asChild>
                <Link to={IMPORT_EXCEL}>Nhập từ Excel</Link>
              </Button>
            )}
          </div>
        ) : undefined,
      };

  const err = list.error;
  const state: TableState =
    err !== null
      ? err instanceof ApiError && err.status === 403
        ? "forbidden"
        : "error"
      : list.isPending
        ? "loading"
        : "ready";

  const columns: Column<ProductListItem>[] = [
    {
      key: "sp",
      header: "Sản phẩm",
      cell: (p) => (
        <div className="flex min-w-0 items-center gap-3">
          <Thumb src={thumbSrc(p)} alt={p.name} />
          <div className="flex min-w-0 flex-col leading-tight">
            <Clamp text={p.name} className="font-medium whitespace-normal text-primary" />
            <Code cut className="text-xs text-muted-foreground">
              {p.code}
            </Code>
          </div>
        </div>
      ),
    },
    ...(wide
      ? [
          {
            key: "dm",
            header: "Danh mục",
            width: "w-40",
            cell: (p: ProductListItem) => <OneLine text={catText(p)} className="text-muted-foreground" />,
          },
        ]
      : []),
    ...(showStock
      ? [
          {
            key: "size",
            header: "Size còn bán được",
            width: "w-48",
            hideBelow: "xl" as const,
            cell: (p: ProductListItem) => <Sizes p={p} />,
          },
        ]
      : []),
    {
      key: "bt",
      header: "Biến thể",
      width: "w-20",
      align: "right",
      cell: (p) => <Num value={p.variantCount} />,
    },
    { key: "ton", header: "Tồn", width: "w-36", align: "right", cell: (p) => <Stock p={p} /> },
    {
      key: "gia",
      header: "Giá bán",
      width: "w-48",
      align: "right",
      cell: (p) => <span className="font-mono whitespace-nowrap tabular-nums">{priceText(p)}</span>,
    },
    {
      key: "ban",
      header: "Bán 30 ngày",
      width: "w-24",
      align: "right",
      hideBelow: "xl",
      cell: (p) => <Num value={p.sold30d ?? 0} />,
    },
    { key: "tt", header: "Trạng thái", width: "w-36", cell: (p) => <State p={p} /> },
  ];

  const card = (p: ProductListItem, check: ReactNode) => (
    <div className="flex min-w-0 gap-3 rounded-lg border bg-card p-3">
      {check}
      <Thumb src={thumbSrc(p)} alt={p.name} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Clamp text={p.name} className="text-sm font-medium" />
        <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
          <Code cut>{p.code}</Code>
          <span className="shrink-0">· {formatCount(p.variantCount)} biến thể</span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-mono tabular-nums">{priceText(p)}</span>
          {p.status === "active" ? <Stock p={p} label /> : <State p={p} />}
        </div>
      </div>
    </div>
  );

  const pager = {
    page,
    pageSize: size,
    total: quickCount(filters.quick, counts.data),
    hasNext: list.data?.nextCursor !== undefined,
    busy: list.isFetching && list.isPlaceholderData,
    onPage: (p: number) => {
      setCursors(turnPage(cursors, p, list.data?.nextCursor));
    },
    onPageSize: (n: typeof size) => {
      setSize(n);
      setCursors([""]);
    },
  };

  return (
    <ListDetail
      rows={tab === "list" ? rows : []}
      rowId={(r) => r.id}
      openId={openId}
      onOpen={(id) => {
        setDirty(false);
        setOpen(id);
      }}
      noun="Sản phẩm"
      dirty={dirty}
      expandable
      wide={
        <>
          {head}
          {tabs}
          {filterBar}
          {/* Danh sách lỗi hay thiếu quyền đã có khối riêng (có Thử lại): không thêm dòng số đếm. */}
          {counts.isError && list.error === null && (
            <p className="text-xs text-muted-foreground">
              Chưa có số đếm của các nhãn lọc.{" "}
              <Button variant="link" size="sm" className="h-auto p-0" onClick={() => void counts.refetch()}>
                Thử lại
              </Button>
            </p>
          )}
          {tab === "list" ? (
            <DataTable
              columns={columns}
              rows={rows}
              rowId={(r) => r.id}
              noun="mẫu"
              state={state}
              onRetry={() => void list.refetch()}
              empty={empty}
              card={card}
              pager={pager}
            />
          ) : (
            <DeletedList canManage={canManage} />
          )}
        </>
      }
      compactHead={
        <div className="flex shrink-0 flex-col gap-2 border-b p-3">
          <h1 className="text-lg font-semibold max-md:sr-only">Sản phẩm</h1>
          {search(false)}
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Badge variant="secondary">
              {tab === "deleted" ? "Đã xóa" : QUICK_LABEL[filters.quick]}
              {quickCount(filters.quick, counts.data) !== undefined &&
                tab === "list" &&
                ` · ${formatCount(quickCount(filters.quick, counts.data) ?? 0)}`}
            </Badge>
            giữ nguyên bộ lọc của bảng
          </div>
        </div>
      }
      compactRow={(p) => (
        <div className="flex min-w-0 gap-2.5 px-3 py-2.5 text-sm">
          <Thumb src={thumbSrc(p)} alt={p.name} />
          <div className="min-w-0 flex-1">
            <OneLine text={p.name} className="font-medium" />
            <div className="flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground">
              <Code cut>{p.code}</Code>
              <span className="shrink-0">
                <Stock p={p} />
              </span>
            </div>
          </div>
        </div>
      )}
      detail={(id) => (
        <ProductPanel
          key={id}
          id={id}
          onDirty={setDirty}
          onCreated={(newId) => {
            setDirty(false);
            setOpen(newId);
            void qc.invalidateQueries({ queryKey: queryKey(TOPICS.product, "list") });
          }}
          onDeleted={() => {
            setDirty(false);
            setOpen(null);
          }}
        />
      )}
      create={
        canManage ? (
          <ProductPanel
            key={NEW_ID}
            id={NEW_ID}
            onDirty={setDirty}
            onCreated={(newId) => {
              setDirty(false);
              setOpen(newId);
            }}
          />
        ) : undefined
      }
    />
  );
}

/** "Xóa ngày 29/11, khôi phục được tới 29/12" của một mục trong Đã xóa. */
export function deletedNote(d: DeletedItem): string {
  return `Xóa ngày ${formatDate(d.deletedAt)}, khôi phục được tới ${formatDate(d.restoreUntil)}`;
}

/** Thẻ Đã xóa (HV23): mẫu xóa trong 30 ngày, nút Khôi phục khi có quyền sửa. */
function DeletedList({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const deleted = useQuery({
    queryKey: queryKey(TOPICS.product, "deleted"),
    queryFn: () => unwrap(listDeletedProducts()),
  });
  const restore = useWriteAction((key, d: { id: string; version: number }) =>
    unwrap(restoreProduct({ path: { id: d.id }, body: { version: d.version }, headers: { "Idempotency-Key": key } })),
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const items = deleted.data ?? [];
  const err = deleted.error;
  const state: TableState =
    err !== null
      ? err instanceof ApiError && err.status === 403
        ? "forbidden"
        : "error"
      : deleted.isPending
        ? "loading"
        : "ready";
  const run = async (d: DeletedItem) => {
    setBusyId(d.id);
    setNote(null);
    const r = await restore.run({ id: d.id, version: d.version });
    setBusyId(null);
    if (r.ok) {
      setNote({ ok: true, text: `Đã khôi phục "${d.name}"` });
      await qc.invalidateQueries({ queryKey: queryKey(TOPICS.product) });
    } else setNote({ ok: false, text: errorMessage(r.error) });
  };
  const columns: Column<DeletedItem>[] = [
    {
      key: "mau",
      header: "Mẫu",
      cell: (d) => (
        <div className="flex min-w-0 flex-col leading-tight">
          <Clamp text={d.name} className="font-medium whitespace-normal" />
          {d.code !== undefined && (
            <Code cut className="text-xs text-muted-foreground">
              {d.code}
            </Code>
          )}
        </div>
      ),
    },
    {
      key: "xoa",
      header: "Đã xóa",
      width: "w-72",
      cell: (d) => <Clamp text={deletedNote(d)} className="whitespace-normal text-muted-foreground" />,
    },
    ...(canManage
      ? [
          {
            key: "kp",
            header: <span className="sr-only">Thao tác</span>,
            width: "w-32",
            align: "right" as const,
            cell: (d: DeletedItem) => (
              <Button size="sm" variant="outline" disabled={busyId !== null} onClick={() => void run(d)}>
                {busyId === d.id ? "Đang khôi phục…" : "Khôi phục"}
              </Button>
            ),
          },
        ]
      : []),
  ];
  return (
    <>
      {note !== null && (
        <Alert variant={note.ok ? "default" : "destructive"} role="status">
          <AlertDescription>{note.text}</AlertDescription>
        </Alert>
      )}
      <DataTable
        columns={columns}
        rows={items}
        rowId={(d) => d.id}
        noun="mẫu đã xóa"
        state={state}
        onRetry={() => void deleted.refetch()}
        empty={{ title: TEXT_DELETED_EMPTY, text: "Mẫu xóa trong 30 ngày gần nhất hiện ở đây." }}
        card={(d) => (
          <div className="flex min-w-0 flex-col gap-1 rounded-lg border bg-card p-3 text-sm">
            <Clamp text={d.name} className="font-medium" />
            <OneLine text={deletedNote(d)} className="text-xs text-muted-foreground" />
            {canManage && (
              <Button
                size="sm"
                variant="outline"
                className="self-start"
                disabled={busyId !== null}
                onClick={() => void run(d)}
              >
                {busyId === d.id ? "Đang khôi phục…" : "Khôi phục"}
              </Button>
            )}
          </div>
        )}
        pager={{
          page: 0,
          pageSize: 100,
          total: items.length,
          hasNext: false,
          onPage: () => undefined,
          onPageSize: () => undefined,
        }}
      />
    </>
  );
}
