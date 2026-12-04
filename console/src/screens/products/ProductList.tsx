// Màn Sản phẩm — danh sách (kế hoạch M1 Task 50; chuyển sang src/ui ở Task 572, mockup ux-2911 mục 5, HV17, HV23).
// Tìm, lọc trạng thái/danh mục/nhãn, cột "Size còn bán được", "Bán 30 ngày" và "Có thể bán" theo kho; trang theo con trỏ
// 50 mẫu, "Tải thêm". Nút Bảng / Lưới ảnh (HV17) và thẻ "Đã xóa" (HV23: xóa mềm, khôi phục trong 30 ngày) nằm trên URL
// cùng bộ lọc, nên quay lại từ trang sửa mẫu giữ nguyên. Khóa truy vấn bắt đầu bằng chủ đề catalog.product: báo hiệu
// realtime tải lại danh sách đang mở.
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  countProducts,
  deleteProduct,
  getMe,
  getProduct,
  listCategories,
  listDeletedProducts,
  listProducts,
  listTags,
  listWarehouses,
  restoreProduct,
  type ListProductsData,
  type ProductCounts,
  type ProductListItem,
} from "../../api";
import { unwrap } from "../../app/errors";
import { DeletedItemsTable, useSoftDelete } from "../../app/softDelete";
import { hasPermission } from "../../app/nav";
import { TOPICS, queryKey } from "../../app/queryClient";
import {
  ActionMenu,
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingState,
  PageHeader,
  ProductThumb,
  Segmented,
  Select,
  Stack,
  StatusChip,
  Tabs,
  type ActionMenuItem,
  type DataColumn,
  type TabItem,
  deletedStatusOptions,
} from "../../ui";
import {
  availableView,
  categoryOptions,
  coverPicture,
  coverUrl,
  filterSummary,
  hasFilters,
  MAX_Q,
  priceText,
  readFilters,
  readTab,
  readView,
  sizeChips,
  QUICK_KEYS,
  QUICK_LABEL,
  STOCK_QUICK,
  warehouseOptions,
  writeFilters,
  type Filters,
  type ListTab,
  type ListView,
  type QuickKey,
} from "./productRules";
import { usePhone } from "../inventory/m7Parts";
import { warehouseSearchHint } from "../inventory/WarehouseSelect";
import { ProductsExportButton } from "../reports/ProductsExportButton";
import { useReportAccess } from "../reports/reportAccess";
import "./products.css";

export const TEXT_EMPTY_SHOP = "Chưa có mẫu nào";
export const TEXT_DELETED_EMPTY = "Chưa có mẫu nào bị xóa";
const PAGE_SIZE = 50;
const NEW_PRODUCT = "/san-pham/moi";
const productPath = (id: string) => `/san-pham/${encodeURIComponent(id)}`;

/** Số của một nhãn lọc nhanh; chưa có số (đang tải, lỗi) thì không vẽ số. */
function quickCount(k: QuickKey, c: ProductCounts | undefined): { count?: number } {
  if (c === undefined) return {};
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
  const v = n[k];
  return v === undefined ? {} : { count: v };
}
const IMPORT_EXCEL = "/nhap-excel";
const PERM_MANAGE = "catalog.manage";
/** Chiều rộng ảnh (px) lấy cho ô lưới ảnh. */
const GRID_IMAGE = 480;
const EXPORT_LABEL = "Xuất danh sách sản phẩm";

type ListQuery = NonNullable<ListProductsData["query"]>;

function listQuery(f: Filters): ListQuery {
  const q: ListQuery = { limit: PAGE_SIZE };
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
  return q;
}

const EXPORT_SLOT_ID = "product-export-slot";

export function ProductList() {
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  // Cùng khóa với khung (src/shell/App.tsx) nên không gọi lại /api/v1/me.
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const grants = me.data?.grants ?? [];
  // Kho tính "Có thể bán": listWarehouses (đòi inventory.read; máy chủ trả kho người xem đọc được). Không có quyền đó
  // thì không gọi (sẽ 403) và không có cột. Cùng khóa với các màn Kho.
  const canReadStock = hasPermission(grants, "inventory.read");
  const canManage = hasPermission(grants, PERM_MANAGE);
  const whQuery = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
    enabled: canReadStock,
  });
  const warehouses = useMemo(() => warehouseOptions(whQuery.data ?? []), [whQuery.data]);
  // Chờ danh sách kho (hay lỗi) rồi mới gọi listProducts, để không gọi một lần không kho rồi một lần có kho.
  const warehousesSettled = !canReadStock || !whQuery.isPending;
  const warehouseIds = useMemo(() => warehouses.map((w) => w.id), [warehouses]);
  const filters = readFilters(sp, warehouseIds);
  const view = readView(sp);
  const tab = readTab(sp);
  const setUrl = (next: Filters, mode: { view?: ListView; tab?: ListTab } = { view, tab }) => {
    setSp(writeFilters(next, mode), { replace: true });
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
  // Ô tìm tự chờ 300 ms (SearchField). Bỏ lọc từ chỗ khác thì dựng lại ô để chữ gõ theo URL.
  const [searchKey, setSearchKey] = useState(0);
  // Địa chỉ đổi sau lượt bấm (router cập nhật chậm một nhịp): dựng lại ô tìm khi chữ tìm đã rỗng trên URL, không phải lúc
  // bấm, nếu không ô dựng lại vẫn mang chữ cũ.
  const [clearing, setClearing] = useState(false);
  if (clearing && filters.q === "") {
    setClearing(false);
    setSearchKey((k) => k + 1);
  }

  const query = listQuery(filters);
  const counts = useQuery({
    queryKey: queryKey(TOPICS.product, "counts", filters.warehouseId),
    queryFn: () =>
      unwrap(countProducts({ query: filters.warehouseId === "" ? {} : { warehouseId: filters.warehouseId } })),
    enabled: warehousesSettled,
  });
  const list = useInfiniteQuery({
    queryKey: queryKey(TOPICS.product, "list", query),
    enabled: warehousesSettled && tab === "list",
    queryFn: ({ pageParam }) =>
      unwrap(listProducts({ query: pageParam === "" ? query : { ...query, cursor: pageParam } })),
    // "" là trang đầu (không gửi cursor); nextCursor thiếu là hết.
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = useMemo(() => list.data?.pages.flatMap((p) => p.items), [list.data]);
  const deleted = useQuery({
    queryKey: queryKey(TOPICS.product, "deleted"),
    queryFn: () => unwrap(listDeletedProducts()),
  });
  const showAvailable = filters.warehouseId !== "";
  const filtered = hasFilters(filters);

  const soft = useSoftDelete<ProductListItem, { id: string; version: number }>({
    // Danh sách không mang version: đọc mẫu một lần lúc xóa; máy chủ vẫn so version nên mẫu vừa bị sửa thì 409.
    prepare: async (p) => ({ id: p.id, version: (await unwrap(getProduct({ path: { id: p.id } }))).version }),
    remove: (key, r) =>
      unwrap(deleteProduct({ path: { id: r.id }, body: { version: r.version }, headers: { "Idempotency-Key": key } })),
    restore: (key, d) =>
      unwrap(restoreProduct({ path: { id: d.id }, body: { version: d.version }, headers: { "Idempotency-Key": key } })),
    refresh: () => qc.invalidateQueries({ queryKey: queryKey(TOPICS.product) }),
    ask: (p) => ({
      title: `Xóa mẫu ${p.code}?`,
      body: `"${p.name}" chuyển vào Đã xóa, khôi phục được trong 30 ngày. Website gỡ mẫu này ngay; mã, SKU và barcode vẫn giữ chỗ.`,
      confirmLabel: "Xóa mẫu",
    }),
    removedText: (p) => `Đã xóa mẫu ${p.code}`,
    restoredText: (d) => `Đã khôi phục "${d.name}"`,
  });
  const busy = soft.pending;
  const navigate = useNavigate();
  const rowActions = (p: ProductListItem): ActionMenuItem[] => [
    { label: "Mở mẫu", onSelect: () => void navigate(productPath(p.id)) },
    ...(canManage ? [{ label: "Xóa…", danger: true, onSelect: () => void soft.remove(p) }] : []),
  ];
  // S2: "Xuất danh sách sản phẩm" nằm trong nút ⋯ đầu trang. Hộp xuất do màn Báo cáo dựng (ProductsExportButton, không
  // thuộc thư mục này): giữ nút của nó ẩn và bấm hộ khi chọn mục.
  const report = useReportAccess();
  const headerMenu: ActionMenuItem[] =
    report.canExport && report.inventoryAll
      ? [
          {
            label: `${EXPORT_LABEL}…`,
            onSelect: () => {
              document.getElementById(EXPORT_SLOT_ID)?.querySelector("button")?.click();
            },
          },
        ]
      : [];

  const clearFilters = () => {
    setClearing(true);
    setFilters({ q: "", quick: "", categoryId: "", tagId: "", warehouseId: filters.warehouseId });
  };
  const chips = [
    ...(filters.categoryId !== ""
      ? [{ key: "category", label: `Danh mục: ${names.category.get(filters.categoryId) ?? "đã chọn"}` }]
      : []),
    ...(filters.tagId !== "" ? [{ key: "tag", label: `Nhãn: ${names.tag.get(filters.tagId) ?? "đã chọn"}` }] : []),
  ];
  const removeChip = (key: string) => {
    if (key === "category") setFilters({ ...filters, categoryId: "" });
    if (key === "tag") setFilters({ ...filters, tagId: "" });
  };

  const columns = productColumns(showAvailable);
  const quickTabs: TabItem[] = QUICK_KEYS.filter((k) => filters.warehouseId !== "" || !STOCK_QUICK.includes(k)).map(
    (k) => ({ key: k, label: QUICK_LABEL[k], ...quickCount(k, counts.data) }),
  );
  const empty = {
    title: TEXT_EMPTY_SHOP,
    text: "Thêm từng mẫu, hoặc nhập nhiều mẫu một lần bằng tệp Excel theo mẫu của CRM.",
    ...(canManage
      ? { action: { label: "Thêm mẫu", to: NEW_PRODUCT }, secondary: { label: "Nhập Excel", to: IMPORT_EXCEL } }
      : {}),
  };
  const summary = filterSummary(filters, names);

  // H3 (chủ shop duyệt 03/12): trên điện thoại nút phụ "Nhập Excel" vào menu "…".
  const phone = usePhone();
  // Điện thoại: các ô chọn thu vào nút "Bộ lọc · n" (ô tìm giữ hiện); n = số ô đang lọc (kho, danh mục, nhãn).
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount =
    (filters.warehouseId !== "" ? 1 : 0) + (filters.categoryId !== "" ? 1 : 0) + (filters.tagId !== "" ? 1 : 0);
  const phoneMenu: ActionMenuItem[] = [
    ...(canManage ? [{ label: "Nhập Excel", onSelect: () => void navigate(IMPORT_EXCEL) }] : []),
    ...headerMenu,
  ];

  // Điểm 3: "Đã xóa" là một lựa chọn của ô lọc Trạng thái (trước là tab); địa chỉ ?tab=deleted giữ nguyên.
  const statusSelect = (
    <div className="pl-sel">
      <Select
        label="Trạng thái"
        value={tab === "deleted" ? "deleted" : "active"}
        onChange={(v) => {
          setUrl(filters, { view, tab: v === "deleted" ? "deleted" : "list" });
        }}
        options={deletedStatusOptions(deleted.data?.length)}
      />
    </div>
  );

  const selects = (
    <>
      {statusSelect}
      {warehouses.length > 0 && (
        <div className="pl-sel pl-sel-wh">
          <Select
            label="Kho tính có thể bán"
            placeholder={warehouseSearchHint(warehouses.length)}
            value={filters.warehouseId}
            options={warehouses.map((w) => ({ value: w.id, label: w.label }))}
            onChange={(v) => {
              setFilters({ ...filters, warehouseId: v });
            }}
          />
        </div>
      )}
      <div className="pl-sel">
        <Select
          label="Danh mục"
          value={filters.categoryId}
          placeholder="Mọi danh mục"
          options={catOptions.map((c) => ({ value: c.id, label: c.label }))}
          onChange={(v) => {
            setFilters({ ...filters, categoryId: v });
          }}
        />
      </div>
      <div className="pl-sel">
        <Select
          label="Nhãn"
          value={filters.tagId}
          placeholder="Mọi nhãn"
          options={(tags.data ?? []).map((t) => ({ value: t.id, label: t.name }))}
          onChange={(v) => {
            setFilters({ ...filters, tagId: v });
          }}
        />
      </div>
    </>
  );

  return (
    <div className="pl-page">
      <Stack gap="lg">
        <PageHeader
          title="Sản phẩm"
          actions={
            <>
              {phone ? (
                phoneMenu.length > 0 && <ActionMenu label="Thao tác khác" items={phoneMenu} />
              ) : (
                <>
                  {headerMenu.length > 0 && <ActionMenu label="Thao tác khác" items={headerMenu} />}
                  {canManage && <Button to={IMPORT_EXCEL}>Nhập Excel</Button>}
                </>
              )}
              {canManage && (
                <Button variant="primary" to={NEW_PRODUCT}>
                  Thêm mẫu
                </Button>
              )}
            </>
          }
        />
        <span hidden id={EXPORT_SLOT_ID}>
          <ProductsExportButton />
        </span>
        <Stack gap="md">
          {tab === "deleted" && <div className="pl-fb pl-status-only">{statusSelect}</div>}

          {tab === "list" && (
            <>
              <div className="pl-fb">
                <FilterBar
                  key={searchKey}
                  search={{
                    label: "Tìm sản phẩm",
                    placeholder: "Tìm theo mã mẫu, tên, SKU hoặc barcode",
                    defaultValue: filters.q,
                    onSearch: (q) => {
                      setFilters({ ...filters, q: q.trim().slice(0, MAX_Q) });
                    },
                  }}
                  chips={chips}
                  onRemoveChip={removeChip}
                  onClearAll={clearFilters}
                  {...(phone
                    ? {
                        filterCount,
                        filtersOpen,
                        onToggleFilters: () => {
                          setFiltersOpen(!filtersOpen);
                        },
                        panel: <div className="pl-panel">{selects}</div>,
                      }
                    : {})}
                  extra={
                    <>
                      {!phone && selects}
                      <Segmented
                        label="Cách xem"
                        value={view}
                        onChange={(v) => {
                          setUrl(filters, { view: v === "grid" ? "grid" : "table", tab });
                        }}
                        options={[
                          { value: "table", label: "Bảng" },
                          { value: "grid", label: "Lưới ảnh" },
                        ]}
                      />
                    </>
                  }
                />
              </div>
              <div className="pl-quick">
                <Tabs
                  label="Lọc nhanh"
                  value={filters.quick}
                  onChange={(k) => {
                    setFilters({ ...filters, quick: QUICK_KEYS.find((q) => q === k) ?? "" });
                  }}
                  tabs={quickTabs}
                />
              </div>
              {counts.isError && (
                <p className="xs muted">
                  Chưa có số đếm của các nhãn lọc.{" "}
                  <Button size="sm" variant="text" onClick={() => void counts.refetch()}>
                    Thử lại
                  </Button>
                </p>
              )}
              {view === "table" && (
                <DataTable
                  caption="Sản phẩm"
                  columns={columns}
                  rows={items}
                  rowKey={(p) => p.id}
                  rowActions={rowActions}
                  actionsLabel={(p) => `Thao tác với mẫu ${p.code}`}
                  loading={list.isPending}
                  refreshing={busy || (list.isFetching && !list.isFetchingNextPage && items !== undefined)}
                  error={list.isError ? list.error : undefined}
                  onRetry={() => void list.refetch()}
                  empty={empty}
                  filtered={filtered}
                  filteredText={summary !== "" ? `Đang lọc: ${summary}.` : undefined}
                  onClearFilters={clearFilters}
                  more={
                    items === undefined
                      ? undefined
                      : {
                          shown: items.length,
                          hasMore: list.hasNextPage,
                          noun: "mẫu",
                          step: PAGE_SIZE,
                          onMore: () => void list.fetchNextPage(),
                          loading: list.isFetchingNextPage,
                        }
                  }
                />
              )}
              {view === "grid" && list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
              {view === "grid" && <LoadingState active={list.isPending} label="Đang tải sản phẩm" kind="cards" />}
              {view === "grid" && items?.length === 0 && (
                <EmptyState
                  title={filtered ? "Không có kết quả nào khớp" : empty.title}
                  text={
                    filtered ? (summary !== "" ? `Đang lọc: ${summary}.` : "Bỏ bớt bộ lọc để xem thêm.") : empty.text
                  }
                  action={filtered ? { label: "Bỏ mọi bộ lọc", onClick: clearFilters } : empty.action}
                  secondary={filtered ? undefined : empty.secondary}
                />
              )}
              {view === "grid" && items !== undefined && items.length > 0 && (
                <ProductGrid
                  items={items}
                  showAvailable={showAvailable}
                  hasMore={list.hasNextPage}
                  loadingMore={list.isFetchingNextPage}
                  onMore={() => void list.fetchNextPage()}
                  rowActions={rowActions}
                />
              )}
            </>
          )}

          {tab === "deleted" && (
            <DeletedItemsTable
              caption="Mẫu đã xóa"
              nameColumn={{
                key: "name",
                header: "Mẫu",
                cell: (d) => (
                  <span className="p-cell">
                    <span className="grow">
                      <span className="code">{d.code ?? ""}</span>
                      <span className="p-name">{d.name}</span>
                    </span>
                  </span>
                ),
              }}
              query={deleted}
              busy={busy}
              emptyTitle={TEXT_DELETED_EMPTY}
              emptyText="Mẫu xóa trong 30 ngày gần nhất hiện ở đây."
              label={(d) => `Thao tác với mẫu ${d.code ?? d.name}`}
              onRestore={canManage ? (d) => void soft.undo(d) : undefined}
            />
          )}
        </Stack>
      </Stack>
    </div>
  );
}

const STATUS_TEXT = { active: "Đang bán", draft: "Nháp · ẩn với khách", discontinued: "Ngừng bán" } as const;

function productColumns(showAvailable: boolean): DataColumn<ProductListItem>[] {
  return [
    {
      key: "name",
      header: "Mẫu",
      phone: "title",
      width: "100%",
      grow: true,
      cell: (p) => {
        const parts = [
          p.code,
          p.categoryPath.length > 0 ? p.categoryPath.join(" › ") : "Chưa có danh mục",
          ...(p.colorCount !== undefined && p.colorCount > 0 ? [`${String(p.colorCount)} màu`] : []),
        ];
        const sub = parts.join(" · ");
        return (
          <Link className="p-cell" to={productPath(p.id)}>
            <Thumb p={p} />
            <span className="grow">
              <span className="p-name" title={p.name}>
                {p.name}
              </span>
              <span className="p-sub" title={sub}>
                {parts.map((x, i) => (
                  <span key={`${String(i)}:${x}`}>
                    {i > 0 && " · "}
                    <span>{x}</span>
                  </span>
                ))}
              </span>
            </span>
          </Link>
        );
      },
    },
    {
      key: "status",
      header: <span className="sr-only">Trạng thái</span>,
      phone: "badge",
      width: "1%",
      cell: (p) => (p.status === "active" ? null : <StatusChip tone="off">{STATUS_TEXT[p.status]}</StatusChip>),
    },
    {
      key: "price",
      header: "Giá bán",
      kind: "money",
      phone: "value",
      cell: (p) => <span className="num nowrap">{priceText(p)}</span>,
    },
    ...(showAvailable
      ? [
          {
            key: "sizes",
            header: "Size còn bán được",
            cell: (p: ProductListItem) => <SizeCell p={p} />,
          },
          {
            key: "sold",
            header: "Bán 30 ngày",
            kind: "number" as const,
            phone: "hide" as const,
            cell: (p: ProductListItem) => <span className="num">{p.sold30d ?? 0}</span>,
          },
          {
            key: "available",
            header: "Có thể bán",
            kind: "number" as const,
            cell: (p: ProductListItem) => <AvailableCell p={p} />,
          },
        ]
      : [
          {
            key: "sold",
            header: "Bán 30 ngày",
            kind: "number" as const,
            cell: (p: ProductListItem) => <span className="num">{p.sold30d ?? 0}</span>,
          },
        ]),
  ];
}

function SizeCell({ p }: { p: ProductListItem }) {
  const chips = sizeChips(p.sizes);
  if (chips.length === 0) return <span className="muted">—</span>;
  return (
    <span className="pl-sizes">
      {chips.map((c) => (
        <span key={c.size} className={`pl-size pl-size-${c.tone}`} title={c.text}>
          {c.text}
        </span>
      ))}
    </span>
  );
}

function AvailableCell({ p }: { p: ProductListItem }) {
  const a = availableView(p);
  if (a === null) return null;
  if (a.tone === "short")
    return (
      <span className="err-text">
        <b className="num">{a.text}</b>
        <br />
        <span className="xs">{a.note}</span>
      </span>
    );
  if (a.tone === "zero")
    return (
      <span>
        <span className="num">{a.text}</span> <span className="xs muted">{a.note}</span>
      </span>
    );
  return <b className="num">{a.text}</b>;
}

function Thumb({ p }: { p: ProductListItem }) {
  const c = coverPicture(p.cover);
  if (c.kind === "lost") return <ProductThumb lost alt={p.name} />;
  return <ProductThumb src={c.kind === "ready" ? c.src : undefined} alt={p.name} />;
}

interface ProductGridProps {
  items: readonly ProductListItem[];
  showAvailable: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
  rowActions: (p: ProductListItem) => ActionMenuItem[];
}

/** Lưới ảnh (HV17): ảnh to như trang web để soát ảnh; bấm vào ô mở trang sửa mẫu. */
function ProductGrid({ items, showAvailable, hasMore, loadingMore, onMore, rowActions }: ProductGridProps) {
  return (
    <>
      <ul className="pl-grid" aria-label="Sản phẩm dạng lưới ảnh">
        {items.map((p) => {
          const c = coverPicture(p.cover);
          const a = showAvailable ? availableView(p) : null;
          return (
            <li key={p.id} className="pl-card">
              <Link to={productPath(p.id)}>
                {c.kind === "lost" ? (
                  <ProductThumb lost alt={p.name} />
                ) : (
                  <ProductThumb src={coverUrl(p.cover, GRID_IMAGE)} alt={p.name} />
                )}
                <span className="code">{p.code}</span>
                <span className="p-name">{p.name}</span>
                <span className="num">{p.minPrice !== undefined ? priceText(p) : "—"}</span>
                {a !== null && (
                  <span className={a.tone === "short" ? "xs err-text" : "xs muted"}>
                    Có thể bán {a.text}
                    {a.note !== undefined ? ` · ${a.note}` : ""}
                  </span>
                )}
                {p.status !== "active" && <StatusChip tone="off">{STATUS_TEXT[p.status]}</StatusChip>}
              </Link>
              <span className="pl-card-menu">
                <ActionMenu label={`Thao tác với mẫu ${p.code}`} items={rowActions(p)} />
              </span>
            </li>
          );
        })}
      </ul>
      <div className="pl-more">
        <span>
          {hasMore ? `Đang xem ${String(items.length)} mẫu, còn nữa` : `Đã xem hết ${String(items.length)} mẫu`}
        </span>
        {hasMore && (
          <Button size="sm" loading={loadingMore} loadingLabel="Đang tải thêm…" onClick={onMore}>
            {`Tải thêm ${String(PAGE_SIZE)}`}
          </Button>
        )}
      </div>
    </>
  );
}
