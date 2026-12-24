// Danh sách phiếu xuất nhập kho /kho/phieu (plan docs/plan/kho-hang.md việc 1). Tab và bộ lọc nằm trong đường link; ô ID
// thì không.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { ChevronDown, Plus, SlidersHorizontal, X } from "lucide-react";
import { listWarehouses } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import {
  type Choice,
  type Range,
  ColumnMenu,
  EmptyBlock,
  ErrorBlock,
  FilterSelect,
  LockedItem,
  PageHeader,
  Pager,
  RANGES,
  RANGE_TEXT,
  SIZES,
  SearchBox,
  TEXT_LATER,
  pageNav,
  rangeQuery,
  useColumns,
  useDebounced,
  usePerms,
  vnMidnight,
} from "../../shared/khung";
import { subscribeMedia } from "../../shared/media";
import { MOVE_SOURCE_TEXT, type MoveSource } from "../../shared/moveLine";
import { DeleteMove } from "./DeleteMove";
import { DocForm, type DocHead } from "./DocForm";
import { EditMove } from "./EditMove";
import { MoveDetail } from "./MoveDetail";
import { LATER_COLUMNS, MOVE_COLUMNS, MOVE_COLUMNS_KEY, NARROW_HIDDEN, TIGHT_HIDDEN } from "./moveColumns";
import { DesktopTable, PhoneCard, type RowProps } from "./MoveTable";
import { listStockMoves, type MoveQuery } from "./pendingApi";

const NARROW = "(width < 1440px)";
const onNarrow = subscribeMedia(NARROW);
const isNarrow = () => window.matchMedia(NARROW).matches;
const TIGHT = "(width < 1100px)";
const onTight = subscribeMedia(TIGHT);
const isTight = () => window.matchMedia(TIGHT).matches;

const DEFAULT_RANGE: Range = "30d";
const CODE_MAX = 64;

const DIRECTIONS = [
  { id: "nhap", label: "Nhập", value: "in" },
  { id: "xuat", label: "Xuất", value: "out" },
] as const;

const SOURCES: readonly MoveSource[] = ["delivery", "supplier", "stocktake", "other"];
const KIND_OPTIONS: readonly Choice[] = [
  ...SOURCES.map((s) => ({ id: s, label: MOVE_SOURCE_TEXT[s] })),
  ...["Bán lẻ", "Chuyển kho", "Tặng kèm (Bán lẻ)", "Bán sỉ", "Bảo hành", "Sửa chữa", "Linh kiện", "Combo"].map(
    (label) => ({ id: label, label, locked: true }),
  ),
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
  return {
    set,
    /** Tab Sản phẩm xuất nhập kho (việc 9). */
    products: sp.get("tab") === "san-pham",
    warehouse: sp.get("kho") ?? "",
    direction: DIRECTIONS.find((d) => d.id === sp.get("loai")),
    source: SOURCES.find((s) => s === sp.get("kieu")),
    range: RANGES.find((r) => r === sp.get("ky")) ?? DEFAULT_RANGE,
    size: SIZES.find((s) => s === sp.get("dong")) ?? "50",
    /** Phiếu đang xem. */
    viewing: sp.get("xem") ?? "",
    /** Phiếu đang sửa. */
    editing: sp.get("sua") ?? "",
    /** Đang lập phiếu nhập hay xuất. */
    adding: DIRECTIONS.find((d) => d.id === sp.get("moi"))?.value,
  };
}
type Filters = ReturnType<typeof useFilters>;
const NEW_HEAD: DocHead = { warehouseId: "", party: "other" };
const NO_FILTER = { kho: "", loai: "", kieu: "", ky: "" };

export function MoveList() {
  const f = useFilters();
  const { can, loaded } = usePerms();
  const canPost = can("inventory.documents.post");
  const canAdd = can("inventory.documents.create") && canPost;
  // "Tiếp tục thêm": form mới, giữ kho và loại.
  const [doc, setDoc] = useState({ round: 0, head: NEW_HEAD });
  const phone = useIsMobile();
  const narrow = useSyncExternalStore(onNarrow, isNarrow);
  const tight = useSyncExternalStore(onTight, isTight);
  const columns = useColumns(MOVE_COLUMNS_KEY, MOVE_COLUMNS, tight ? TIGHT_HIDDEN : narrow ? NARROW_HIDDEN : []);
  const [code, setCode] = useState("");
  const [deleting, setDeleting] = useState("");
  const codeQ = useDebounced(code.trim());
  const today = vnMidnight(useNow(), 0);

  const warehouses = useQuery({
    queryKey: queryKey(TOPICS.balance, "warehouses"),
    queryFn: () => unwrap(listWarehouses()),
  });
  const stores = (warehouses.data ?? []).map((w) => ({ id: w.id, label: w.name }));

  // Gõ ID thì tìm mọi ngày.
  const { createdFrom: from, createdTo: to } = codeQ === "" ? rangeQuery(f.range, today) : {};
  const filter: Omit<MoveQuery, "limit" | "cursor"> = {
    ...(codeQ === "" ? {} : { code: codeQ }),
    ...(f.warehouse === "" ? {} : { warehouseId: f.warehouse }),
    ...(f.direction === undefined ? {} : { direction: f.direction.value }),
    ...(f.source === undefined ? {} : { source: f.source }),
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
  };
  // Trang thuộc về một bộ lọc: đổi bộ lọc là về trang đầu.
  const filterKey = JSON.stringify([filter, f.size]);
  const [at, setAt] = useState<{ key: string; cursors: string[] }>({ key: "", cursors: [] });
  const cursors = at.key === filterKey ? at.cursors : [];
  const cursor = cursors.at(-1);
  const size = Number(f.size);
  const query: MoveQuery = { ...filter, limit: size, ...(cursor === undefined ? {} : { cursor }) };
  const list = useQuery({
    queryKey: queryKey(TOPICS.balance, "moves", query),
    enabled: loaded && !f.products,
    placeholderData: keepPreviousData,
    queryFn: () => listStockMoves(query),
  });
  const rows = list.data?.items ?? [];

  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [filterKey, cursor]);

  const row: RowProps = {
    canOrder: can("order.read"),
    canPost,
    onOpen: (key) => {
      f.set({ xem: key });
    },
    onEdit: (key) => {
      f.set({ sua: key });
    },
    onDelete: setDeleting,
  };

  const clear = () => {
    setCode("");
    f.set(NO_FILTER);
  };
  const chips = [
    f.warehouse !== "" && {
      key: "kho",
      text: stores.find((s) => s.id === f.warehouse)?.label ?? "Kho đã chọn",
    },
    f.direction !== undefined && { key: "loai", text: `Loại: ${f.direction.label}` },
    f.source !== undefined && { key: "kieu", text: `Kiểu: ${MOVE_SOURCE_TEXT[f.source]}` },
    f.range !== DEFAULT_RANGE && codeQ === "" && { key: "ky", text: RANGE_TEXT[f.range] },
  ].filter((x) => x !== false);

  return (
    <div className="flex flex-col gap-3 p-4 md:h-svh md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Xuất nhập kho"
        actions={
          canAdd && (
            <CreateMenu
              onNew={(kind) => {
                // Form mở theo ?moi=.
                setDoc((d) => ({ round: d.round + 1, head: NEW_HEAD }));
                f.set({ moi: kind, xem: "" });
              }}
            />
          )
        }
      />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <Tabs
          value={f.products ? "products" : "moves"}
          onValueChange={(v) => {
            f.set({ tab: v === "products" ? "san-pham" : "" });
          }}
        >
          <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
            <TabsList
              variant="line"
              aria-label="Phần của màn Xuất nhập kho"
              className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
            >
              {[
                ["moves", "Phiếu xuất nhập kho"],
                ["products", "Sản phẩm xuất nhập kho"],
              ].map(([value = "", label]) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="flex-none px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong"
                >
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        {f.products ? (
          <EmptyBlock title="Chưa có nội dung" text="Từng lần nhập, xuất của mỗi sản phẩm sẽ hiện ở đây." />
        ) : (
          <>
            <Toolbar
              f={f}
              phone={phone}
              code={code}
              onCode={setCode}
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
                <ErrorBlock error={list.error} what="danh sách phiếu" onRetry={() => void list.refetch()} />
              ) : list.data === undefined ? (
                <Loading />
              ) : rows.length === 0 ? (
                <EmptyBlock
                  title="Không có phiếu nào"
                  text={
                    codeQ === ""
                      ? `Đang xem ${RANGE_TEXT[f.range].toLowerCase()}. Bỏ bớt bộ lọc hoặc chọn khoảng ngày dài hơn.`
                      : "Không phiếu nào có ID này."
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
                      {rows.map((r) => (
                        <PhoneCard key={r.key} row={r} {...row} />
                      ))}
                    </ul>
                  ) : (
                    <DesktopTable rows={rows} columns={columns} measure={columns.measure} {...row} />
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
                {...pageNav(cursors, list.isPlaceholderData ? undefined : list.data?.nextCursor, (next) => {
                  setAt({ key: filterKey, cursors: next });
                })}
              />
            )}
          </>
        )}
      </Card>
      {f.viewing !== "" && f.editing === "" && (
        <MoveDetail
          key={f.viewing}
          moveKey={f.viewing}
          onClose={() => {
            f.set({ xem: "" });
          }}
          onEdit={() => {
            f.set({ sua: f.viewing });
          }}
          onDelete={() => {
            setDeleting(f.viewing);
          }}
        />
      )}
      {loaded && f.editing !== "" && (
        <EditMove
          key={f.editing}
          moveKey={f.editing}
          onClose={() => {
            f.set({ sua: "" });
          }}
        />
      )}
      {deleting !== "" && (
        <DeleteMove
          moveKey={deleting}
          onClose={() => {
            setDeleting("");
          }}
          onDeleted={() => {
            setDeleting("");
            f.set({ xem: "" });
          }}
        />
      )}
      {loaded && canAdd && f.adding !== undefined && (
        <DocForm
          key={`${f.adding}-${String(doc.round)}`}
          direction={f.adding}
          initial={doc.head}
          onClose={() => {
            f.set({ moi: "" });
          }}
          onNew={(head) => {
            setDoc((d) => ({ round: d.round + 1, head }));
          }}
          onView={(key) => {
            f.set({ moi: "", xem: key });
          }}
        />
      )}
    </div>
  );
}

function CreateMenu({ onNew }: { onNew: (kind: "nhap" | "xuat") => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="lg" className="h-10">
          <Plus /> Thêm mới <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem
          onSelect={() => {
            onNew("nhap");
          }}
        >
          Nhập kho
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            onNew("xuat");
          }}
        >
          Xuất kho
        </DropdownMenuItem>
        <LockedItem text="Nhập excel" />
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ACTIONS = ["Xuất dữ liệu", "In phiếu", "Gắn nhãn", "Gỡ nhãn", "Xóa"];

function ActionMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="lg">
          Thao tác <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {ACTIONS.map((t) => (
          <LockedItem key={t} text={t} />
        ))}
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Toolbar({
  f,
  phone,
  code,
  onCode,
  warehouses,
  menu,
}: {
  f: Filters;
  phone: boolean;
  code: string;
  onCode: (v: string) => void;
  warehouses: readonly Choice[];
  menu: ReactNode;
}) {
  const warehouse = (
    <FilterSelect
      label="Kho hàng"
      value={f.warehouse}
      options={warehouses}
      onChange={(v) => {
        f.set({ kho: v });
      }}
    />
  );
  const direction = (
    <FilterSelect
      label="Loại"
      value={f.direction?.id ?? ""}
      options={DIRECTIONS}
      onChange={(v) => {
        f.set({ loai: v });
      }}
    />
  );
  const kind = (
    <FilterSelect
      label="Kiểu"
      value={f.source ?? ""}
      options={KIND_OPTIONS}
      onChange={(v) => {
        f.set({ kieu: v });
      }}
    />
  );
  // Đang tìm theo ID thì tìm mọi ngày: ô Ngày nói đúng như vậy.
  const searching = code.trim() !== "";
  const range = (
    <Select
      value={searching ? "all" : f.range}
      disabled={searching}
      onValueChange={(v) => {
        f.set({ ky: v === DEFAULT_RANGE ? "" : v });
      }}
    >
      <SelectTrigger aria-label="Ngày" className="data-[size=default]:h-9 max-md:flex-1 md:w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {RANGES.map((r) => (
          <SelectItem key={r} value={r}>
            {RANGE_TEXT[r]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  const id = (
    <SearchBox
      label="ID"
      placeholder="ID"
      maxLength={CODE_MAX}
      value={code}
      onChange={onCode}
      className="min-w-28 flex-1 md:w-40 md:flex-none"
    />
  );
  if (phone) {
    return (
      <div className="flex shrink-0 flex-wrap items-center gap-2 p-3">
        {id}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="lg">
              <SlidersHorizontal /> Lọc
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="flex w-72 flex-col gap-3">
            {warehouse}
            {direction}
            {kind}
          </PopoverContent>
        </Popover>
        <div className="flex w-full">{range}</div>
      </div>
    );
  }
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 p-3">
      {warehouse}
      {id}
      {direction}
      {kind}
      {range}
      <div className="ml-auto flex gap-2">
        <ActionMenu />
        {menu}
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div className="divide-y" role="status" aria-label="Đang tải phiếu">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex h-16 items-center gap-6 px-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}
