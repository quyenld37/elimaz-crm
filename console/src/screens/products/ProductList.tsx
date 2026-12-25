// Danh sách sản phẩm /san-pham (plan docs/plan/san-pham.md việc 1). Tiêu đề, tab, bộ lọc, chân bảng đứng yên, chỉ các
// dòng cuộn. Bộ lọc và sắp xếp nằm trong đường link; ô ID và ô tên thì không.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { ChevronDown, Lock, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { listWarehouses } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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
  PageHeader,
  Pager,
  SIZES,
  TEXT_LATER,
  pageNav,
  useColumns,
  useDebounced,
  usePerms,
} from "../../shared/khung";
import { subscribeMedia } from "../../shared/media";
import {
  listProductRows,
  type ProductQuery,
  type ProductRowApi,
  type ProductSort,
  type SaleStatus,
} from "../../shared/productRows";
import {
  COST_COLUMNS,
  LATER_COLUMNS,
  NARROW_HIDDEN,
  PRODUCT_COLUMNS,
  PRODUCT_COLUMNS_KEY,
  SORT_OF,
  STOCK_COLUMNS,
  TIGHT_HIDDEN,
} from "./productColumns";
import { useCategories } from "./categoryQuery";
import { MAX_CODE, MAX_Q, STATUSES, STATUS_CHIP, categoryOptions, warehouseOptions, type Option } from "./productRules";
import { DeleteProduct } from "./DeleteProduct";
import { DeletedProducts } from "./DeletedProducts";
import { ProductDetail } from "./ProductDetail";
import { ProductForm } from "./ProductForm";
import { DesktopTable, PhoneCard, type RowProps, type SortState } from "./ProductTable";

const ALL = "all";
/** Giá trị của ô chọn khi không lọc (Select không nhận chuỗi rỗng). */
const NONE = "none";

const NARROW = "(width < 1440px)";
const onNarrow = subscribeMedia(NARROW);
const isNarrow = () => window.matchMedia(NARROW).matches;
const TIGHT = "(width < 1100px)";
const onTight = subscribeMedia(TIGHT);
const isTight = () => window.matchMedia(TIGHT).matches;

const STOCK_FILTERS: readonly Option[] = [
  { id: "in_stock", label: "Còn tồn" },
  { id: "available", label: "Còn có thể bán" },
];
/** `locked`: mục của Nhanh chưa làm được, hiện đúng chỗ, có khóa. */
type Choice = Option & { locked?: boolean };
const STATUS_OPTIONS: readonly Choice[] = [
  { id: ALL, label: "Tất cả trạng thái" },
  { id: "chua-co", label: "Chưa có trạng thái", locked: true },
  ...STATUSES.map((s) => ({ id: s, label: STATUS_CHIP[s].label })),
];

/** Bộ lọc trong đường link; đổi bộ lọc không thêm một bước "quay lại". */
function useFilters() {
  const [sp, setSp] = useSearchParams();
  const set = (patch: Record<string, string>) => {
    setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === "") next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );
  };
  const sort = Object.values(SORT_OF).find((s) => s === sp.get("xep"));
  const sorted: SortState | undefined =
    sort === undefined ? undefined : { sort, dir: sp.get("chieu") === "desc" ? "desc" : "asc" };
  return {
    set,
    warehouse: sp.get("kho") ?? "",
    category: sp.get("dm") ?? "",
    stock: (["in_stock", "available"] as const).find((s) => s === sp.get("ton")),
    status: STATUS_OPTIONS.find((s) => s.id === sp.get("tt") && s.locked !== true)?.id ?? "",
    sorted,
    /** Tab Đã xóa đang mở. */
    deleted: sp.get("muc") === "da-xoa",
    /** Form đang mở: thêm mới hay sửa một sản phẩm. */
    adding: sp.get("moi") === "1",
    editing: sp.get("sua") ?? "",
    /** Form sửa mở tại khối Sản phẩm con. */
    atVariants: sp.get("khoi") === "con",
    /** Popup chi tiết đang mở, tab của nó và sản phẩm con đang lọc. */
    viewing: sp.get("xem") ?? "",
    tab: sp.get("tab") ?? "",
    variant: sp.get("con") ?? "",
    size: SIZES.find((s) => s === sp.get("dong")) ?? "50",
  };
}
type Filters = ReturnType<typeof useFilters>;
const NO_FILTER = { kho: "", dm: "", ton: "", tt: "" };

const statusQuery = (s: string): SaleStatus[] | undefined =>
  s === "" ? undefined : s === ALL ? [...STATUSES] : STATUSES.filter((x) => x === s);

export function ProductList() {
  const f = useFilters();
  const { can, loaded } = usePerms();
  const canStock = can("inventory.read");
  const canCost = can("catalog.cost.read");
  const phone = useIsMobile();
  const narrow = useSyncExternalStore(onNarrow, isNarrow);
  const tight = useSyncExternalStore(onTight, isTight);
  const specs = useMemo(
    () =>
      PRODUCT_COLUMNS.filter(
        (c) => (canStock || !STOCK_COLUMNS.includes(c.id)) && (canCost || !COST_COLUMNS.includes(c.id)),
      ),
    [canStock, canCost],
  );
  const columns = useColumns(PRODUCT_COLUMNS_KEY, specs, tight ? TIGHT_HIDDEN : narrow ? NARROW_HIDDEN : []);
  const [code, setCode] = useState("");
  const [text, setText] = useState("");
  const codeQ = useDebounced(code.trim());
  const q = useDebounced(text.trim());

  const categories = useCategories();
  const warehouses = useQuery({
    queryKey: queryKey(TOPICS.balance, "warehouses"),
    enabled: canStock,
    queryFn: () => unwrap(listWarehouses()),
  });

  // Người thiếu quyền mở đường link có lọc, sắp xếp theo kho hay giá vốn: bỏ phần đó.
  const sorted =
    (f.sorted?.sort === "onHand" && !canStock) || (f.sorted?.sort === "cost" && !canCost) ? undefined : f.sorted;
  const status = statusQuery(f.status);
  const filter: Omit<ProductQuery, "limit" | "cursor"> = {
    ...(q === "" ? {} : { q }),
    ...(codeQ === "" ? {} : { code: codeQ }),
    ...(status === undefined ? {} : { status }),
    ...(f.category === "" ? {} : { categoryId: f.category }),
    ...(!canStock || f.warehouse === "" ? {} : { warehouseId: f.warehouse }),
    ...(!canStock || f.stock === undefined ? {} : { stock: f.stock }),
    ...sorted,
  };
  // Trang và các dòng đã tích thuộc về một bộ lọc: đổi bộ lọc là về trang đầu, bỏ tích.
  const filterKey = JSON.stringify([filter, f.size]);
  const [at, setAt] = useState<{ key: string; cursors: string[]; picked: ReadonlySet<string> }>({
    key: "",
    cursors: [],
    picked: new Set(),
  });
  const { cursors, picked } = at.key === filterKey ? at : { cursors: [], picked: new Set<string>() };
  const cursor = cursors.at(-1);
  const size = Number(f.size);
  const query: ProductQuery = { ...filter, limit: size, ...(cursor === undefined ? {} : { cursor }) };
  const list = useQuery({
    queryKey: queryKey(TOPICS.product, "rows", query),
    enabled: loaded && !f.deleted,
    placeholderData: keepPreviousData,
    queryFn: () => listProductRows(query),
  });
  const rows = list.data?.items ?? [];
  const nextCursor = list.isPlaceholderData ? undefined : list.data?.nextCursor;

  // Thu gọn, mở ra được giữ khi sang trang rồi quay lại; máy tính và điện thoại mặc định khác nhau.
  const [flipped, setFlipped] = useState<{ phone: boolean; ids: ReadonlySet<string> }>({
    phone,
    ids: new Set(),
  });
  const flippedIds = flipped.phone === phone ? flipped.ids : new Set<string>();

  // Đổi trang hay bộ lọc: danh sách cuộn về đầu.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [filterKey, cursor]);

  // "Thêm mới" sau khi lưu: dựng lại form trống.
  const [round, setRound] = useState(0);
  const closeForm = () => {
    f.set({ moi: "", sua: "", khoi: "" });
  };

  const [deleting, setDeleting] = useState<ProductRowApi | null>(null);
  const onDeleted = () => {
    setDeleting(null);
    // Xóa dòng cuối của một trang sau: lùi một trang, không đứng ở trang trống.
    setAt({ key: filterKey, cursors: rows.length === 1 ? cursors.slice(0, -1) : cursors, picked: new Set() });
  };

  const row: RowProps = {
    canManage: can("catalog.manage"),
    canStock,
    onEdit: (id) => {
      f.set({ sua: id });
    },
    onDelete: setDeleting,
    onOpen: (id) => {
      f.set({ xem: id, tab: "", con: "" });
    },
    onMoves: (id, con) => {
      f.set({ xem: id, tab: "xnk", con });
    },
    picked,
    // Tính từ trạng thái mới nhất: bấm dồn dập vẫn đủ.
    toggle: (id, on) => {
      setAt((prev) => {
        const now = prev.key === filterKey ? prev : { key: filterKey, cursors, picked: new Set<string>() };
        const next = new Set(now.picked);
        if (on) next.add(id);
        else next.delete(id);
        return { ...now, picked: next };
      });
    },
    flipped: flippedIds,
    flip: (id) => {
      setFlipped((prev) => {
        const next = new Set(prev.phone === phone ? prev.ids : []);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return { phone, ids: next };
      });
    },
  };

  const clear = () => {
    setCode("");
    setText("");
    f.set(NO_FILTER);
  };
  const cats = categoryOptions(categories.data ?? []);
  const stores = warehouseOptions(warehouses.data ?? []);
  const labelOf = (options: readonly Option[], id: string, other: string) =>
    options.find((o) => o.id === id)?.label ?? other;
  const chips = [
    canStock && f.warehouse !== "" && { key: "kho", text: labelOf(stores, f.warehouse, "Cửa hàng đã chọn") },
    f.category !== "" && { key: "dm", text: labelOf(cats, f.category, "Danh mục đã chọn") },
    canStock && f.stock !== undefined && { key: "ton", text: labelOf(STOCK_FILTERS, f.stock, "") },
    f.status !== "" && { key: "tt", text: `Trạng thái bán: ${labelOf(STATUS_OPTIONS, f.status, "")}` },
  ].filter((x) => x !== false);

  return (
    <div className="flex flex-col gap-3 p-4 md:h-svh md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Sản phẩm"
        actions={
          can("catalog.manage") && (
            <CreateMenu
              onAdd={() => {
                f.set({ moi: "1" });
              }}
            />
          )
        }
      />
      {/* Form sửa mở từ popup chi tiết: đóng form thì về lại popup. */}
      {f.viewing !== "" && !f.adding && f.editing === "" && (
        <ProductDetail
          key={f.viewing}
          id={f.viewing}
          tab={f.tab}
          variantId={f.variant}
          onTab={(tab) => {
            f.set({ tab: tab === "tin" ? "" : tab });
          }}
          onVariant={(con) => {
            f.set({ con });
          }}
          onClose={() => {
            f.set({ xem: "", tab: "", con: "" });
          }}
          onEdit={() => {
            f.set({ sua: f.viewing });
          }}
          onAddVariant={() => {
            f.set({ sua: f.viewing, khoi: "con" });
          }}
        />
      )}
      {can("catalog.manage") && (f.adding || f.editing !== "") && (
        <ProductForm
          key={`${f.editing}:${String(round)}`}
          {...(f.editing === "" ? {} : { id: f.editing })}
          atVariants={f.atVariants}
          onClose={closeForm}
          onNew={() => {
            setRound(round + 1);
            f.set({ moi: "1", sua: "" });
          }}
          onEdit={(id) => {
            f.set({ moi: "", sua: id });
          }}
        />
      )}
      {deleting !== null && (
        <DeleteProduct
          key={deleting.id}
          row={deleting}
          canStock={canStock}
          onDeleted={onDeleted}
          onClose={() => {
            setDeleting(null);
          }}
        />
      )}
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <Tabs
          value={f.deleted ? "deleted" : "list"}
          onValueChange={(v) => {
            f.set({ muc: v === "deleted" ? "da-xoa" : "" });
          }}
        >
          <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
            <TabsList
              variant="line"
              aria-label="Phần của màn Sản phẩm"
              className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
            >
              <TabsTrigger
                value="list"
                className="flex-none px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong"
              >
                Sản phẩm
              </TabsTrigger>
              <TabsTrigger
                value="deleted"
                className="flex-none px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong"
              >
                Đã xóa
              </TabsTrigger>
              <TabsTrigger value="log" disabled className="flex-none gap-1.5 px-3">
                Lịch sử sửa xóa <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5" />
              </TabsTrigger>
            </TabsList>
          </div>
        </Tabs>
        {f.deleted ? (
          <DeletedProducts
            canManage={can("catalog.manage")}
            size={f.size}
            onSize={(v) => {
              f.set({ dong: v === "50" ? "" : v });
            }}
          />
        ) : (
          <>
            <Toolbar
              f={f}
              phone={phone}
              canStock={canStock}
              code={code}
              onCode={setCode}
              text={text}
              onText={setText}
              categories={cats}
              warehouses={stores}
              menu={<ColumnMenu c={columns} later={LATER_COLUMNS} />}
            />
            {chips.length > 0 && (
              <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 pb-3">
                {chips.map((c) => (
                  <Button
                    key={c.key}
                    variant="secondary"
                    size="sm"
                    className="max-w-full rounded-full pr-2 pl-3 text-xs"
                    aria-label={`Bỏ lọc ${c.text}`}
                    onClick={() => {
                      f.set({ [c.key]: "" });
                    }}
                  >
                    <span className="truncate">{c.text}</span> <X />
                  </Button>
                ))}
                <Button variant="link" size="sm" className="text-xs" onClick={clear}>
                  Xóa lọc
                </Button>
              </div>
            )}
            <div
              ref={scroller}
              className="min-h-0 flex-1 md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible"
            >
              {list.data === undefined && list.isError ? (
                <ErrorBlock error={list.error} what="danh sách sản phẩm" onRetry={() => void list.refetch()} />
              ) : list.data === undefined ? (
                <Loading phone={phone} />
              ) : rows.length === 0 ? (
                <EmptyBlock
                  title="Không có sản phẩm nào"
                  text="Bỏ bớt bộ lọc hoặc đổi chữ tìm."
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
                      {rows.map((r) => (
                        <PhoneCard key={r.id} row={r} {...row} />
                      ))}
                    </ul>
                  ) : (
                    <DesktopTable
                      rows={rows}
                      columns={columns}
                      measure={columns.measure}
                      sorted={sorted}
                      onSort={(s: ProductSort) => {
                        // Bấm lần lượt: tăng, giảm, thôi sắp xếp.
                        const next = sorted?.sort !== s ? "asc" : sorted.dir === "asc" ? "desc" : "";
                        f.set({ xep: next === "" ? "" : s, chieu: next === "desc" ? "desc" : "" });
                      }}
                      onPickAll={(on) => {
                        setAt({ key: filterKey, cursors, picked: new Set(on ? rows.map((r) => r.id) : []) });
                      }}
                      {...row}
                    />
                  )}
                </div>
              )}
            </div>
            {rows.length > 0 && (
              <Pager
                from={cursors.length * size + 1}
                to={cursors.length * size + rows.length}
                total={list.isPlaceholderData ? undefined : list.data?.total}
                size={f.size}
                onSize={(v) => {
                  f.set({ dong: v === "50" ? "" : v });
                }}
                {...pageNav(cursors, nextCursor, (next) => {
                  setAt({ key: filterKey, cursors: next, picked: new Set() });
                })}
              />
            )}
          </>
        )}
      </Card>
    </div>
  );
}

function CreateMenu({ onAdd }: { onAdd: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="lg" className="h-10">
          <Plus /> Thêm mới <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuItem onSelect={onAdd}>Thêm sản phẩm</DropdownMenuItem>
        <LockedItem text="Nhập từ file" />
        <LockedItem text="Nhập từ Excel sản phẩm Combo" />
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ACTIONS = [
  "Xuất dữ liệu",
  "Xuất Excel sản phẩm combo",
  "In mã vạch",
  "Đổi trạng thái sản phẩm",
  "Set lại SP hot",
  "Set lại SP new",
  "Set lại cha con",
  "Gắn nhãn",
  "Gỡ nhãn",
  "Xóa các dòng đã chọn",
  "Xem giá sản phẩm theo chi nhánh",
  "Cập nhật danh mục",
];

function ActionMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="lg">
          Thao tác <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {ACTIONS.map((t) => (
          <LockedItem key={t} text={t} />
        ))}
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  /** Tên ô, cũng là dòng "không lọc". */
  label: string;
  value: string;
  options: readonly Choice[];
  onChange: (v: string) => void;
}) {
  return (
    <Select
      value={value === "" ? NONE : value}
      onValueChange={(v) => {
        onChange(v === NONE ? "" : v);
      }}
    >
      <SelectTrigger
        aria-label={label}
        className={cn("w-full data-[size=default]:h-9 md:w-auto md:max-w-52", value !== "" && "border-primary")}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{label}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id} disabled={o.locked === true}>
            {o.label}
            {o.locked === true && <Lock aria-label="Đang khóa" className="size-3.5" />}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function SearchBox({
  label,
  placeholder,
  value,
  onChange,
  maxLength = MAX_Q,
  className,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  maxLength?: number;
  className?: string;
}) {
  return (
    <InputGroup className={cn("h-9", className)}>
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupInput
        aria-label={label}
        placeholder={placeholder}
        maxLength={maxLength}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
      {value !== "" && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            aria-label={`Xóa ô ${label}`}
            onClick={() => {
              onChange("");
            }}
          >
            <X />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}

/** Ô trong "Tất cả bộ lọc" của Nhanh mà CRM chưa làm: vẫn hiện, có khóa. */
const LOCKED_FILTERS = [
  [
    "Danh mục nội bộ",
    "ID từ API",
    "Tồn theo SP cha",
    "IMEI",
    "ID cha",
    "Tồn từ – đến",
    "Ngày tạo",
    "Cha con",
    "Trạng thái tồn",
    "Thương hiệu",
    "Loại",
    "Nhà cung cấp",
    "Nhãn",
    "Giá",
    "Đặc điểm",
    "Tag website",
    "Giá từ – đến",
    "Cân nặng",
  ],
  ["Lưu bộ lọc", "Bộ lọc đã lưu", "Bộ lọc hay dùng"],
];

function Toolbar({
  f,
  phone,
  canStock,
  code,
  onCode,
  text,
  onText,
  categories,
  warehouses,
  menu,
}: {
  f: Filters;
  phone: boolean;
  canStock: boolean;
  code: string;
  onCode: (v: string) => void;
  text: string;
  onText: (v: string) => void;
  categories: readonly Option[];
  warehouses: readonly Option[];
  menu: ReactNode;
}) {
  const warehouse = canStock && (
    <FilterSelect
      label="Cửa hàng"
      value={f.warehouse}
      options={warehouses}
      onChange={(v) => {
        f.set({ kho: v });
      }}
    />
  );
  const id = (
    <SearchBox
      label="ID"
      placeholder="ID"
      maxLength={MAX_CODE}
      value={code}
      onChange={onCode}
      className="w-full md:w-32"
    />
  );
  const category = (
    <FilterSelect
      label="Danh mục"
      value={f.category}
      options={categories}
      onChange={(v) => {
        f.set({ dm: v });
      }}
    />
  );
  const stock = canStock && (
    <FilterSelect
      label="Tồn"
      value={f.stock ?? ""}
      options={STOCK_FILTERS}
      onChange={(v) => {
        f.set({ ton: v });
      }}
    />
  );
  const status = (
    <FilterSelect
      label="Trạng thái bán"
      value={f.status}
      options={STATUS_OPTIONS}
      onChange={(v) => {
        f.set({ tt: v });
      }}
    />
  );
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 p-3">
      {!phone && warehouse}
      {!phone && id}
      <SearchBox
        label="Tên, mã sản phẩm"
        placeholder="Tên, mã sản phẩm"
        value={text}
        onChange={onText}
        className="min-w-48 flex-1"
      />
      {!phone && category}
      {!phone && stock}
      {/* Đang lọc khác mặc định thì ô này ra ngoài, để biết vì sao thiếu hay thừa dòng. */}
      {!phone && f.status !== "" && status}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="lg">
            <SlidersHorizontal /> {phone ? "Lọc" : "Lọc thêm"}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="flex max-h-[70svh] w-72 flex-col gap-3 overflow-y-auto">
          {phone && (
            <>
              {warehouse}
              {id}
              {category}
              {stock}
            </>
          )}
          {status}
          {LOCKED_FILTERS.map((group) => (
            <div key={group[0]} className="flex flex-col gap-3">
              <Separator />
              {group.map((t) => (
                <div key={t} className="flex items-center justify-between gap-3 text-muted-foreground">
                  {t} <Lock aria-label="Đang khóa" className="size-3.5" />
                </div>
              ))}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">{TEXT_LATER}</p>
        </PopoverContent>
      </Popover>
      {!phone && <ActionMenu />}
      {!phone && menu}
    </div>
  );
}

function Loading({ phone }: { phone: boolean }) {
  return (
    <div className="divide-y" role="status" aria-label="Đang tải sản phẩm">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex h-20 items-center gap-6 px-4">
          <Skeleton className="size-10 rounded-lg" />
          {!phone && <Skeleton className="h-4 w-24" />}
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-6 w-24 rounded-full" />
        </div>
      ))}
    </div>
  );
}
