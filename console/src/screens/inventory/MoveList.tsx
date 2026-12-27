// Danh sách phiếu xuất nhập kho /kho/phieu (plan docs/plan/kho-hang.md việc 1). Tab và bộ lọc nằm trong đường link; ô ID
// thì không.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import { listStockMoves, listWarehouses } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import {
  ColumnMenu,
  CreateMenu,
  EmptyBlock,
  ErrorBlock,
  PageHeader,
  RANGE_TEXT,
  useColumns,
  useTableFit,
  usePerms,
} from "../../shared/khung";
import { DeleteMove } from "./DeleteMove";
import { DocForm, type DocHead } from "./DocForm";
import { EditMove } from "./EditMove";
import { MoveDetail } from "./MoveDetail";
import { LATER_COLUMNS, MOVE_COLUMNS, MOVE_COLUMNS_KEY, NARROW_HIDDEN, TIGHT_HIDDEN } from "./moveColumns";
import {
  DIRECTIONS,
  NO_FILTER,
  filterChips,
  useFilters,
  useMoveFilter,
  useMovePages,
  type MoveQuery,
} from "./moveFilters";
import { MoveLines } from "./MoveLines";
import { moveRights } from "./moveActions";
import { DesktopTable, PhoneCard, type RowProps } from "./MoveTable";
import { Chips, Loading, Toolbar } from "./MoveToolbar";
import { MovePager } from "./MovePager";
import { useCards } from "./useCards";

const ACTIONS = ["Xuất dữ liệu", "In phiếu", "Gắn nhãn", "Gỡ nhãn", "Xóa"];
const NEW_HEAD: DocHead = { warehouseId: "", party: "other" };

/** Điện thoại: tab đang mở cuộn vào tầm nhìn. */
const showTab = (el: HTMLElement | null) => {
  el?.scrollIntoView({ block: "nearest", inline: "center" });
};

export function MoveList() {
  const f = useFilters();
  const { can, loaded } = usePerms();
  const canAdd = can("inventory.documents.create") && can("inventory.documents.post");
  const rights = moveRights(can);
  const canLines = can("inventory.move_lines.read");
  const products = f.products && canLines;
  // "Tiếp tục thêm": form mới, giữ kho và loại.
  const [doc, setDoc] = useState({ round: 0, head: NEW_HEAD });
  const phone = useIsMobile();
  const cards = useCards();
  const { narrow, tight } = useTableFit();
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
    enabled: loaded && !products,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listStockMoves({ query })),
  });
  const rows = list.data?.items ?? [];

  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [pages.filterKey, pages.cursor]);

  const row: RowProps = {
    canOrder: can("order.read"),
    rights,
    onOpen: rights.detail
      ? (key) => {
          f.set({ xem: key });
        }
      : undefined,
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
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Xuất nhập kho"
        actions={
          canAdd && (
            <CreateMenu later="Nhập excel" menuClassName="w-60">
              {DIRECTIONS.map((d) => (
                <DropdownMenuItem
                  key={d.id}
                  onSelect={() => {
                    // Form mở theo ?moi=.
                    setDoc((x) => ({ round: x.round + 1, head: NEW_HEAD }));
                    f.set({ moi: d.id, xem: "" });
                  }}
                >
                  {d.label} kho
                </DropdownMenuItem>
              ))}
            </CreateMenu>
          )
        }
      />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <Tabs
          value={products ? "products" : "moves"}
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
              {[["moves", "Phiếu xuất nhập kho"], ...(canLines ? [["products", "Sản phẩm xuất nhập kho"]] : [])].map(
                ([value = "", label]) => (
                  <TabsTrigger
                    key={value}
                    value={value}
                    ref={(value === "products") === products ? showTab : undefined}
                    className="flex-none px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong"
                  >
                    {label}
                  </TabsTrigger>
                ),
              )}
            </TabsList>
          </div>
        </Tabs>
        {products ? (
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
            {rows.length > 0 && <MovePager f={f} pages={pages} count={rows.length} list={list} />}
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
