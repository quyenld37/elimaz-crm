// Tab Sản phẩm xuất nhập kho (plan docs/plan/kho-hang.md việc 9): mỗi dòng một lần nhập hay xuất của một sản phẩm. Chỉ xem.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { getProduct, listStockMoveLines } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import {
  type Choice,
  type Columns,
  columnHeads,
  ColumnMenu,
  ColumnTable,
  EmptyBlock,
  ErrorBlock,
  RANGE_TEXT,
  formatDateTime,
  useColumns,
  useTableFit,
  usePerms,
  useKeptScroll,
} from "../../shared/khung";
import { MOVE_SOURCE_TEXT, listPrice, moveNote, variantLabel, type MoveLine } from "../../shared/moveLine";
import { Direction, LinePrice, LineQuantity, MoveLineCard, OrderLink, lineIdClass } from "../../shared/moveLineParts";
import { NO_FILTER, filterChips, useMoveFilter, useMovePages, type Filters } from "./moveFilters";
import {
  LATER_COLUMNS,
  LINE_COLUMNS,
  LINE_COLUMNS_KEY,
  NARROW_HIDDEN,
  TIGHT_HIDDEN,
  type LineColumnId,
} from "./moveLineColumns";
import { Chips, Loading, Toolbar } from "./MoveToolbar";
import { MovePager } from "./MovePager";
import { ProductFilter } from "./ProductFilter";

const ACTIONS = ["Xuất dữ liệu"];

export function MoveLines({
  f,
  phone,
  cards,
  code,
  onCode,
  warehouses,
  canOrder,
  onOpen,
}: {
  f: Filters;
  phone: boolean;
  /** Màn hẹp: thẻ thay bảng. */
  cards: boolean;
  code: string;
  onCode: (v: string) => void;
  warehouses: readonly Choice[];
  canOrder: boolean;
  onOpen?: ((key: string) => void) | undefined;
}) {
  const { can, loaded } = usePerms();
  const { narrow, tight } = useTableFit();
  const columns = useColumns(LINE_COLUMNS_KEY, LINE_COLUMNS, tight ? TIGHT_HIDDEN : narrow ? NARROW_HIDDEN : []);
  const { filter: base, codeQ } = useMoveFilter(f, code);
  const filter = {
    ...base,
    // Đã chọn một màu, size thì lọc đúng nó, không cần mã sản phẩm cha.
    ...(f.variant !== "" ? { variantId: f.variant } : f.product !== "" ? { productId: f.product } : {}),
  };
  const pages = useMovePages(f, filter);
  const query = { ...filter, ...pages.paging };
  const list = useQuery({
    queryKey: queryKey(TOPICS.balance, "move-lines", query),
    enabled: loaded,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listStockMoveLines({ query })),
  });
  const rows = list.data?.items ?? [];

  // Tên sản phẩm đang lọc: hỏi sản phẩm (khoảng ngày có thể không có dòng nào); không hỏi được thì lấy từ dòng.
  const product = useQuery({
    queryKey: queryKey(TOPICS.product, "move-filter", f.product),
    enabled: f.product !== "" && can("catalog.detail"),
    queryFn: () => unwrap(getProduct({ path: { id: f.product } })),
  });
  const filtered = f.product !== "" || f.variant !== "";
  const first = list.isPlaceholderData ? undefined : rows[0];
  const variant =
    f.variant === ""
      ? undefined
      : (product.data?.variants.find((v) => v.id === f.variant) ??
        (first?.variantId === f.variant ? first : undefined));
  const productName = product.data?.name ?? first?.productName;
  const name = !filtered
    ? ""
    : [productName ?? "Sản phẩm đã chọn", variant === undefined ? "" : variantLabel(variant)]
        .filter((x) => x !== "")
        .join(" · ");
  const clearProduct = () => {
    f.set({ product: "", variant: "" });
  };

  const scroller = useKeptScroll(pages.filterKey + (pages.cursor ?? ""), list.data !== undefined);

  const clear = () => {
    onCode("");
    f.set(NO_FILTER);
  };
  const chips = [
    ...(filtered ? [{ key: "product", text: `Sản phẩm: ${name}` }] : []),
    ...filterChips(f, warehouses, codeQ),
  ];
  // Từ danh sách sản phẩm vào mà 30 ngày không có gì: giữ sản phẩm, mở rộng ngày.
  const widen = codeQ === "" && f.range !== "all";

  return (
    <>
      <Toolbar
        f={f}
        phone={phone}
        code={code}
        onCode={onCode}
        warehouses={warehouses}
        menu={!cards && <ColumnMenu c={columns} later={LATER_COLUMNS} />}
        actions={ACTIONS}
        product={
          <ProductFilter
            name={name}
            canSearch={can("catalog.read")}
            onPick={(id) => {
              f.set({ product: id, variant: "" });
            }}
            onClear={clearProduct}
          />
        }
      />
      <Chips
        chips={chips}
        onRemove={(key) => {
          if (key === "product") clearProduct();
          else f.set({ [key]: "" });
        }}
        onClear={clear}
      />
      <div
        ref={scroller}
        className="min-h-0 flex-1 md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible"
      >
        {list.data === undefined && list.isError ? (
          <ErrorBlock error={list.error} what="lịch sử xuất nhập" onRetry={() => void list.refetch()} />
        ) : list.data === undefined ? (
          <Loading label="Đang tải lịch sử xuất nhập" />
        ) : rows.length === 0 ? (
          <EmptyBlock
            title="Không có lần nhập, xuất nào"
            text={
              codeQ === ""
                ? `Đang xem ${RANGE_TEXT[f.range].toLowerCase()}. Bỏ bớt bộ lọc hoặc chọn khoảng ngày dài hơn.`
                : "Không phiếu nào có ID này."
            }
            action={
              <Button
                variant="outline"
                onClick={
                  widen
                    ? () => {
                        f.set({ ky: "all" });
                      }
                    : clear
                }
              >
                {widen ? "Xem mọi ngày" : "Xóa lọc"}
              </Button>
            }
          />
        ) : (
          <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
            {cards ? (
              <ul className="divide-y divide-input">
                {rows.map((l) => (
                  <MoveLineCard key={l.id} line={l} canOrder={canOrder} id={<IdButton line={l} onOpen={onOpen} />} />
                ))}
              </ul>
            ) : (
              <LineTable rows={rows} c={columns} measure={columns.measure} canOrder={canOrder} onOpen={onOpen} />
            )}
          </div>
        )}
      </div>
      {rows.length > 0 && <MovePager f={f} pages={pages} count={rows.length} list={list} />}
    </>
  );
}

function IdButton({ line, onOpen }: { line: MoveLine; onOpen?: ((key: string) => void) | undefined }) {
  if (onOpen === undefined) return <div className="font-semibold tabular-nums">{line.code}</div>;
  return (
    <Button
      variant="link"
      className={cn(lineIdClass, "h-auto shrink justify-start p-0 whitespace-normal")}
      onClick={() => {
        onOpen(line.moveKey);
      }}
    >
      {line.code}
    </Button>
  );
}

interface CellProps {
  line: MoveLine;
  c: Columns<LineColumnId>;
  canOrder: boolean;
  onOpen?: ((key: string) => void) | undefined;
}

function Cell({ id, line: l, c, canOrder, onOpen }: CellProps & { id: LineColumnId }) {
  switch (id) {
    case "id":
      return (
        <>
          <IdButton line={l} onOpen={onOpen} />
          <div className="text-xs text-foreground-mid tabular-nums">{formatDateTime(l.at)}</div>
        </>
      );
    case "warehouse":
      return (
        <>
          <div>{l.warehouseName}</div>
          <Direction row={l} />
          <div className="text-xs">{MOVE_SOURCE_TEXT[l.source]}</div>
          <OrderLink row={l} canOrder={canOrder} />
        </>
      );
    case "sku":
      return <div className="text-xs [overflow-wrap:anywhere] tabular-nums">{l.sku}</div>;
    case "name":
      return (
        <>
          <div className="line-clamp-3 [overflow-wrap:anywhere]">
            {l.productName} · {variantLabel(l)}
          </div>
          {c.folded("sku") && (
            <div className="text-xs [overflow-wrap:anywhere] text-foreground-mid tabular-nums">{l.sku}</div>
          )}
          {c.folded("note") && moveNote(l) !== "" && (
            <div className="line-clamp-2 text-xs text-foreground-mid [overflow-wrap:anywhere]">{moveNote(l)}</div>
          )}
          {c.folded("customer") && l.customerName !== undefined && (
            <div className="truncate text-xs text-foreground-mid">Khách {l.customerName}</div>
          )}
        </>
      );
    case "units":
      return <LineQuantity line={l} />;
    case "price":
      return <LinePrice value={listPrice(l)} />;
    case "discount":
      return <LinePrice value={l.discount} />;
    case "total":
      return (
        <>
          <LinePrice value={l.total} />
          {c.folded("price") && l.unitPrice !== undefined && (
            <div className="text-xs text-foreground-mid">
              Giá <LinePrice value={listPrice(l)} />
            </div>
          )}
        </>
      );
    case "note":
      return <div className="line-clamp-3 [overflow-wrap:anywhere]">{moveNote(l)}</div>;
    case "by":
      return <div className="line-clamp-2 wrap-anywhere">{l.createdByName ?? "—"}</div>;
    case "customer":
      return <div className="truncate">{l.customerName ?? "—"}</div>;
  }
}

const ALIGN: Partial<Record<LineColumnId, string>> = {
  id: "pl-4",
  units: "text-right",
  price: "text-right",
  discount: "text-right",
  total: "text-right",
  note: "pl-4",
};

function LineTable({
  rows,
  c,
  measure,
  canOrder,
  onOpen,
}: {
  rows: readonly MoveLine[];
  c: Columns<LineColumnId>;
  measure: Columns<LineColumnId>["measure"];
  canOrder: boolean;
  onOpen?: ((key: string) => void) | undefined;
}) {
  return (
    <ColumnTable measure={measure} width={c.total} head={columnHeads(c.shown, ALIGN)}>
      <TableBody className="bg-card">
        {rows.map((l) => (
          <TableRow key={l.id} className="border-0 bg-inherit transition-none hover:bg-muted">
            {c.shown.map((col) => (
              <TableCell
                key={col.id}
                style={col.style}
                className={cn("border-b py-2.5 align-middle whitespace-normal", ALIGN[col.id], col.className)}
              >
                <Cell id={col.id} line={l} c={c} canOrder={canOrder} onOpen={onOpen} />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </ColumnTable>
  );
}
