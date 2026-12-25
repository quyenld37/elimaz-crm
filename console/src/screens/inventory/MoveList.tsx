// Danh sách phiếu xuất nhập kho /kho/phieu (plan docs/plan/kho-hang.md việc 1). Tab và bộ lọc nằm trong đường link; ô ID
// thì không.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, Plus } from "lucide-react";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import {
  ColumnMenu,
  EmptyBlock,
  ErrorBlock,
  LockedItem,
  PageHeader,
  Pager,
  RANGE_TEXT,
  TEXT_LATER,
  useColumns,
  usePerms,
} from "../../shared/khung";
import { subscribeMedia } from "../../shared/media";
import { DeleteMove } from "./DeleteMove";
import { DocForm, type DocHead } from "./DocForm";
import { EditMove } from "./EditMove";
import { MoveDetail } from "./MoveDetail";
import { LATER_COLUMNS, MOVE_COLUMNS, MOVE_COLUMNS_KEY, NARROW_HIDDEN, TIGHT_HIDDEN } from "./moveColumns";
import { NO_FILTER, filterChips, useFilters, useMoveFilter, useMovePages } from "./moveFilters";
import { MoveLines } from "./MoveLines";
import { DesktopTable, PhoneCard, type RowProps } from "./MoveTable";
import { Chips, Loading, Toolbar } from "./MoveToolbar";
import { listStockMoves, type MoveQuery } from "./pendingApi";
import { useCards } from "./useCards";

const NARROW = "(width < 1440px)";
const onNarrow = subscribeMedia(NARROW);
const isNarrow = () => window.matchMedia(NARROW).matches;
const TIGHT = "(width < 1100px)";
const onTight = subscribeMedia(TIGHT);
const isTight = () => window.matchMedia(TIGHT).matches;

const ACTIONS = ["Xuất dữ liệu", "In phiếu", "Gắn nhãn", "Gỡ nhãn", "Xóa"];
const NEW_HEAD: DocHead = { warehouseId: "", party: "other" };

/** Điện thoại: tab đang mở cuộn vào tầm nhìn. */
const showTab = (el: HTMLElement | null) => {
  el?.scrollIntoView({ block: "nearest", inline: "center" });
};

export function MoveList() {
  const f = useFilters();
  const { can, loaded } = usePerms();
  const canPost = can("inventory.documents.post");
  const canAdd = can("inventory.documents.create") && canPost;
  // "Tiếp tục thêm": form mới, giữ kho và loại.
  const [doc, setDoc] = useState({ round: 0, head: NEW_HEAD });
  const phone = useIsMobile();
  const cards = useCards();
  const narrow = useSyncExternalStore(onNarrow, isNarrow);
  const tight = useSyncExternalStore(onTight, isTight);
  const columns = useColumns(MOVE_COLUMNS_KEY, MOVE_COLUMNS, tight ? TIGHT_HIDDEN : narrow ? NARROW_HIDDEN : []);
  const [code, setCode] = useState("");
  const [deleting, setDeleting] = useState("");
  const warehouses = useQuery({
    queryKey: queryKey(TOPICS.balance, "warehouses"),
    queryFn: () => unwrap(listWarehouses()),
  });
  const stores = (warehouses.data ?? []).map((w) => ({ id: w.id, label: w.name }));

  const { filter, codeQ } = useMoveFilter(f, code);
  const pages = useMovePages(f, filter);
  const query: MoveQuery = { ...filter, ...pages.paging };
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
  }, [pages.filterKey, pages.cursor]);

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
  const chips = filterChips(f, stores, codeQ);
  const filtered = chips.length > 0 || codeQ !== "";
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
                  ref={(value === "products") === f.products ? showTab : undefined}
                  className="flex-none px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong"
                >
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        {f.products ? (
          <MoveLines
            f={f}
            phone={phone}
            cards={cards}
            code={code}
            onCode={setCode}
            warehouses={stores}
            canOrder={row.canOrder}
            onOpen={row.onOpen}
          />
        ) : (
          <>
            <Toolbar
              f={f}
              phone={phone}
              code={code}
              onCode={setCode}
              warehouses={stores}
              menu={!cards && <ColumnMenu c={columns} later={LATER_COLUMNS} />}
              actions={ACTIONS}
            />
            <Chips
              chips={chips}
              onRemove={(key) => {
                f.set({ [key]: "" });
              }}
              onClear={clear}
            />
            <div
              ref={scroller}
              className="min-h-0 flex-1 md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible"
            >
              {list.data === undefined && list.isError ? (
                <ErrorBlock error={list.error} what="danh sách phiếu" onRetry={() => void list.refetch()} />
              ) : list.data === undefined ? (
                <Loading label="Đang tải phiếu" />
              ) : rows.length === 0 ? (
                <EmptyBlock
                  title="Không có phiếu nào"
                  text={
                    codeQ === ""
                      ? `Đang xem ${RANGE_TEXT[f.range].toLowerCase()}. Bỏ bớt bộ lọc hoặc chọn khoảng ngày dài hơn.`
                      : "Không phiếu nào có ID này."
                  }
                  action={
                    <Button
                      variant="outline"
                      onClick={
                        filtered
                          ? clear
                          : () => {
                              f.set({ ky: "all" });
                            }
                      }
                    >
                      {filtered ? "Xóa lọc" : "Xem mọi ngày"}
                    </Button>
                  }
                />
              ) : (
                <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
                  {cards ? (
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
                {...pages.from(rows.length)}
                total={list.isPlaceholderData ? undefined : list.data?.total}
                size={f.size}
                onSize={(v) => {
                  f.set({ dong: v === "50" ? "" : v });
                }}
                {...pages.nav(list.isPlaceholderData ? undefined : list.data?.nextCursor)}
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
