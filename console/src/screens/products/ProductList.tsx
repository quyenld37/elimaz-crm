// Màn Sản phẩm — danh sách (kế hoạch M1 Task 50; chuyển sang src/ui ở Task 572, mockup ux-2911 mục 5, HV17, HV23).
// Tìm, lọc trạng thái/danh mục/nhãn, cột "Size còn bán được", "Bán 30 ngày" và "Có thể bán" theo kho; trang theo con trỏ
// 50 mẫu, "Tải thêm". Nút Bảng / Lưới ảnh (HV17) và thẻ "Đã xóa" (HV23: xóa mềm, khôi phục trong 30 ngày) nằm trên URL
// cùng bộ lọc, nên quay lại từ trang sửa mẫu giữ nguyên. Khóa truy vấn bắt đầu bằng chủ đề catalog.product: báo hiệu
// realtime tải lại danh sách đang mở.
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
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
  type ProductListItem,
} from "../../api";
import { unwrap } from "../../app/errors";
import { DeletedItemsTable, useSoftDelete } from "../../app/softDelete";
import { hasPermission } from "../../app/nav";
import { TOPICS, queryKey } from "../../app/queryClient";
import {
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
  StatusChip,
  Tabs,
  type ActionMenuItem,
  type DataColumn,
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
  STATUS_FILTER,
  STATUSES,
  warehouseOptions,
  writeFilters,
  type Filters,
  type ListTab,
  type ListView,
} from "./productRules";
import { ProductsExportButton } from "../reports/ProductsExportButton";
import "./products.css";

export const TEXT_EMPTY_SHOP = "Chưa có mẫu nào";
export const TEXT_DELETED_EMPTY = "Chưa có mẫu nào bị xóa";
const PAGE_SIZE = 50;
const NEW_PRODUCT = "/san-pham/moi";
const IMPORT_EXCEL = "/nhap-excel";
const PERM_MANAGE = "catalog.manage";
/** Chiều rộng ảnh (px) lấy cho ô lưới ảnh. */
const GRID_IMAGE = 480;

type ListQuery = NonNullable<ListProductsData["query"]>;

function listQuery(f: Filters): ListQuery {
  const q: ListQuery = { limit: PAGE_SIZE };
  const text = f.q.trim();
  if (text !== "") q.q = text;
  if (f.status !== "") q.status = [f.status];
  if (f.categoryId !== "") q.categoryId = f.categoryId;
  if (f.tagId !== "") q.tagId = f.tagId;
  if (f.warehouseId !== "") q.warehouseId = f.warehouseId;
  return q;
}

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

  const query = listQuery(filters);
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
    enabled: tab === "deleted",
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
  const rowActions = canManage
    ? (p: ProductListItem): ActionMenuItem[] => [{ label: "Xóa", danger: true, onSelect: () => void soft.remove(p) }]
    : undefined;

  const clearFilters = () => {
    setSearchKey((k) => k + 1);
    setFilters({ q: "", status: "", categoryId: "", tagId: "", warehouseId: filters.warehouseId });
  };
  const chips = [
    ...(filters.status !== "" ? [{ key: "status", label: `Trạng thái: ${STATUS_FILTER[filters.status]}` }] : []),
    ...(filters.categoryId !== ""
      ? [{ key: "category", label: `Danh mục: ${names.category.get(filters.categoryId) ?? "đã chọn"}` }]
      : []),
    ...(filters.tagId !== "" ? [{ key: "tag", label: `Nhãn: ${names.tag.get(filters.tagId) ?? "đã chọn"}` }] : []),
  ];
  const removeChip = (key: string) => {
    if (key === "status") setFilters({ ...filters, status: "" });
    if (key === "category") setFilters({ ...filters, categoryId: "" });
    if (key === "tag") setFilters({ ...filters, tagId: "" });
  };

  const columns = productColumns(showAvailable);
  const empty = {
    title: TEXT_EMPTY_SHOP,
    text: "Thêm từng mẫu, hoặc nhập nhiều mẫu một lần bằng tệp Excel theo mẫu của CRM.",
    action: { label: "Thêm mẫu", to: NEW_PRODUCT },
    secondary: { label: "Nhập Excel", to: IMPORT_EXCEL },
  };
  const summary = filterSummary(filters, names);

  return (
    <>
      <PageHeader
        title="Sản phẩm"
        actions={
          <>
            <Button to={IMPORT_EXCEL}>Nhập Excel</Button>
            <ProductsExportButton />
            <Button variant="primary" to={NEW_PRODUCT}>
              Thêm mẫu
            </Button>
          </>
        }
      />
      <Tabs
        label="Nhóm sản phẩm"
        value={tab}
        onChange={(k) => {
          setUrl(filters, { view, tab: k === "deleted" ? "deleted" : "list" });
        }}
        tabs={[
          { key: "list", label: "Sản phẩm" },
          { key: "deleted", label: "Đã xóa" },
        ]}
      />

      {tab === "list" && (
        <>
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
          />
          <div className="pl-bar">
            {warehouses.length > 0 && (
              <Select
                label="Kho tính có thể bán"
                value={filters.warehouseId}
                options={warehouses.map((w) => ({ value: w.id, label: w.label }))}
                onChange={(v) => {
                  setFilters({ ...filters, warehouseId: v });
                }}
              />
            )}
            <Select
              label="Trạng thái"
              value={filters.status}
              placeholder="Mọi trạng thái"
              options={STATUSES.map((s) => ({ value: s, label: STATUS_FILTER[s] }))}
              onChange={(v) => {
                setFilters({ ...filters, status: STATUSES.find((s) => s === v) ?? "" });
              }}
            />
            <Select
              label="Danh mục"
              value={filters.categoryId}
              placeholder="Mọi danh mục"
              options={catOptions.map((c) => ({ value: c.id, label: c.label }))}
              onChange={(v) => {
                setFilters({ ...filters, categoryId: v });
              }}
            />
            <Select
              label="Nhãn"
              value={filters.tagId}
              placeholder="Mọi nhãn"
              options={(tags.data ?? []).map((t) => ({ value: t.id, label: t.name }))}
              onChange={(v) => {
                setFilters({ ...filters, tagId: v });
              }}
            />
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
          </div>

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
              text={filtered ? (summary !== "" ? `Đang lọc: ${summary}.` : "Bỏ bớt bộ lọc để xem thêm.") : empty.text}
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
              canDelete={canManage}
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
                  <span className="clamp2">{d.name}</span>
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
    </>
  );
}

function productColumns(showAvailable: boolean): DataColumn<ProductListItem>[] {
  return [
    {
      key: "name",
      header: "Mẫu",
      cell: (p) => (
        <Link className="p-cell" to={`/san-pham/${encodeURIComponent(p.id)}`}>
          <Thumb p={p} />
          <span className="grow">
            <span className="code">{p.code}</span>
            <span className="clamp2">{p.name}</span>
            {p.status !== "active" && (
              <StatusChip tone="off">{p.status === "draft" ? "Đang nhập · ẩn với khách" : "Ngừng bán"}</StatusChip>
            )}
          </span>
        </Link>
      ),
    },
    {
      key: "category",
      header: "Danh mục",
      cell: (p) =>
        p.categoryPath.length > 0 ? p.categoryPath.join(" > ") : <span className="muted">Chưa có danh mục</span>,
    },
    {
      key: "price",
      header: "Giá bán",
      align: "right",
      cell: (p) => <span className="num nowrap">{priceText(p)}</span>,
    },
    ...(showAvailable
      ? [
          { key: "sizes", header: "Size còn bán được", cell: (p: ProductListItem) => <SizeCell p={p} /> },
          {
            key: "sold",
            header: "Bán 30 ngày",
            align: "right" as const,
            cell: (p: ProductListItem) => <span className="num">{p.sold30d ?? 0}</span>,
          },
          {
            key: "available",
            header: "Có thể bán",
            align: "right" as const,
            cell: (p: ProductListItem) => <AvailableCell p={p} />,
          },
        ]
      : [
          {
            key: "sold",
            header: "Bán 30 ngày",
            align: "right" as const,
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
        <span key={c.size} className={`pl-size pl-size-${c.tone}`}>
          {c.text}
        </span>
      ))}
      {p.colorCount !== undefined && p.colorCount > 0 && <span className="xs muted">{p.colorCount} màu</span>}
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
  canDelete: boolean;
}

/** Lưới ảnh (HV17): ảnh to như trang web để soát ảnh; bấm vào ô mở trang sửa mẫu. */
function ProductGrid({ items, showAvailable, hasMore, loadingMore, onMore, canDelete }: ProductGridProps) {
  return (
    <>
      <ul className="pl-grid" aria-label="Sản phẩm dạng lưới ảnh">
        {items.map((p) => {
          const c = coverPicture(p.cover);
          const a = showAvailable ? availableView(p) : null;
          return (
            <li key={p.id} className="pl-card">
              <Link to={`/san-pham/${encodeURIComponent(p.id)}`}>
                {c.kind === "lost" ? (
                  <ProductThumb lost alt={p.name} />
                ) : (
                  <ProductThumb src={coverUrl(p.cover, GRID_IMAGE)} alt={p.name} />
                )}
                <span className="code">{p.code}</span>
                <span className="clamp2">{p.name}</span>
                <span className="num">{p.minPrice !== undefined ? priceText(p) : "—"}</span>
                {a !== null && (
                  <span className={a.tone === "short" ? "xs err-text" : "xs muted"}>
                    Có thể bán {a.text}
                    {a.note !== undefined ? ` · ${a.note}` : ""}
                  </span>
                )}
                {p.status !== "active" && (
                  <StatusChip tone="off">{p.status === "draft" ? "Đang nhập · ẩn với khách" : "Ngừng bán"}</StatusChip>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      {canDelete && <p className="xs muted">Muốn xóa mẫu: chuyển sang Bảng, mở ⋯ ở dòng của mẫu.</p>}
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
