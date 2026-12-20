// Tồn kho /kho/ton (Task 729 làm lại trên khung; chức năng từ màn cũ 41cddb47: M1 Task 51, Task 572, 597, ux-1612).
// - Mặc định gom theo mẫu (bấm ▸ mở các mã size-màu, tối đa 4 rồi "Xem thêm N mã"); "Theo mã" mỗi dòng một mã để quét.
// - Cột: Trong kho (= Tồn − Đang giao), Lỗi, Tạm giữ, Có thể bán; Tồn, Đang giao xem ở hộp "Cách tính".
// - Thanh lọc nhanh có số cả kho (countBalances): Sắp hết, Hết hàng gửi stock=low/out, "Thiếu so với phần giữ" gửi
//   onlyShort=true. Dòng mẫu lấy tổng và ảnh bìa của máy chủ (BalancePage.products).
// - Ô chọn kho chỉ có kho người xem được đọc; nút Tạo phiếu kho khi soạn được ở ít nhất một kho đang dùng (quyền theo kho).
// - Khác màn cũ: phân trang theo con trỏ của khung (Trang sau) thay cho "Tải thêm".
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronRight, ScanBarcode } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { countBalances, listBalances, type Balance, type BalanceCounts } from "../../api";
import { ApiError, listState, unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "cn";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import {
  DataTable,
  EmptyBlock,
  ErrorBlock,
  FilterBar,
  LoadingLines,
  Num,
  OneLine,
  PageHeader,
  StatusBadge,
  Thumb,
  formatCount,
  useCursorPages,
  type Column,
  type Hue,
} from "../../shared/khung";
import { coverPicture } from "../products/productRules";
import { useInventoryPerms, useWarehouses } from "./inventoryData";
import { groupByProduct, inShelf, type ProductGroup } from "./stockRules";

/** Mẫu mở ra hiện tối đa bấy nhiêu mã, còn lại sau "Xem thêm N mã" (S22). */
export const VARIANT_PREVIEW = 4;
const SEARCH_DELAY_MS = 300;
const Q_MAX = 100;
const NEW_DOC_PATH = "/kho/phieu?mo=moi";
const STOCKTAKE_PATH = "/kho/kiem-kho";
const PERM_CREATE_DOC = "inventory.documents.create";

export const TEXT_SHORT_TOGGLE = "Thiếu so với phần giữ";
export const TEXT_NO_WAREHOUSE = "Bạn chưa được xem kho nào";

/** Lọc nhanh: "" là tất cả; low, out gửi stock; short gửi onlyShort=true. */
export type Quick = "" | "low" | "out" | "short";
const QUICK: readonly { key: Quick; label: string; count: (c: BalanceCounts) => number }[] = [
  { key: "", label: "Tất cả", count: (c) => c.variants },
  { key: "low", label: "Sắp hết", count: (c) => c.lowStock },
  { key: "out", label: "Hết hàng", count: (c) => c.outOfStock },
  { key: "short", label: TEXT_SHORT_TOGGLE, count: (c) => c.shortage },
];
const ALL = "tat-ca";
const asQuick = (v: string): Quick => QUICK.find((q) => (q.key === "" ? ALL : q.key) === v)?.key ?? "";

const NO_QUICK: Readonly<Record<Exclude<Quick, "">, string>> = {
  low: "Không có mã hàng nào sắp hết",
  out: "Không có mã hàng nào hết hàng",
  short: "Không có mã hàng nào thiếu so với phần giữ",
};

/** "−2" với dấu trừ thật (U+2212). */
export function signed(n: number): string {
  return n < 0 ? `−${String(-n)}` : String(n);
}

/** Ngừng bán khi mẫu hoặc biến thể ngừng bán. */
export function discontinued(b: Balance): boolean {
  return b.productStatus === "discontinued" || b.variantStatus === "discontinued";
}

/** Từ mức này trở xuống ghi "sắp hết" (khớp bộ lọc Sắp hết của máy chủ). */
const LOW_AT = 2;
/** Nhãn tình trạng của dòng: Ngừng bán (xám), Thiếu (đỏ), Hết hàng, Sắp hết (hổ phách). */
export function stockChip(p: {
  available: number;
  discontinued: boolean;
  short: boolean;
  /** Chữ khi mẫu có mã thiếu ("Thiếu 3" món, hay "Thiếu 2 mã" khi chưa tải hết các mã). */
  shortText?: string;
}): { hue: Hue; text: string } | null {
  if (p.discontinued) return { hue: "gray", text: "Ngừng bán" };
  if (p.available < 0) return { hue: "red", text: `Thiếu ${String(-p.available)}` };
  if (p.short) return { hue: "red", text: p.shortText ?? "Thiếu" };
  if (p.available === 0) return { hue: "amber", text: "Hết hàng" };
  if (p.available <= LOW_AT) return { hue: "amber", text: "Sắp hết" };
  return null;
}

/** "Thiếu 3" (số món thiếu, cộng các mã âm) khi đã tải đủ các mã của mẫu; chưa đủ thì "Thiếu 2 mã". */
export function groupShortText(g: ProductGroup): string {
  const units = g.variants.reduce((n, b) => n + Math.max(0, -b.available), 0);
  if (g.variants.length >= g.variantCount && units > 0) return `Thiếu ${String(units)}`;
  return `Thiếu ${String(g.shortCount)} mã`;
}

/** Một dòng của bảng: mẫu (gom), một mã size-màu, hoặc "Xem thêm N mã". */
type Row =
  | { kind: "group"; g: ProductGroup }
  | { kind: "variant"; b: Balance; indent: boolean }
  | { kind: "more"; code: string; n: number };
const rowKey = (r: Row) =>
  r.kind === "group" ? `g:${r.g.code}` : r.kind === "more" ? `m:${r.code}` : `v:${r.b.variantId}`;

const NUM_COLS = [
  { key: "inShelf", title: "Trong kho" },
  { key: "damaged", title: "Lỗi" },
  { key: "held", title: "Tạm giữ" },
] as const;
const numOf = (r: Exclude<Row, { kind: "more" }>, k: (typeof NUM_COLS)[number]["key"]): number =>
  r.kind === "group" ? r.g[k] : k === "inShelf" ? inShelf(r.b) : r.b[k];

function chipOf(r: Exclude<Row, { kind: "more" }>): ReactNode {
  const c =
    r.kind === "group"
      ? stockChip({
          available: r.g.available,
          discontinued: r.g.discontinuedAll,
          short: r.g.shortCount > 0,
          shortText: groupShortText(r.g),
        })
      : stockChip({ available: r.b.available, discontinued: discontinued(r.b), short: false });
  return c === null ? null : <StatusBadge hue={c.hue}>{c.text}</StatusBadge>;
}

function coverSrc(g: ProductGroup): string | null {
  const c = coverPicture(g.cover);
  return c.kind === "ready" ? c.src : null;
}

/** Giờ:phút lần tải số dư gần nhất ("cập nhật 14:22"). */
const CLOCK = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Ho_Chi_Minh",
});

export function Balances() {
  const perms = useInventoryPerms();
  const warehouses = useWarehouses();
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [quick, setQuick] = useState<Quick>("");
  const [view, setView] = useState<"model" | "code">("model");
  const [open, setOpenSet] = useState<ReadonlySet<string>>(new Set());
  /** Mẫu đã bấm "Xem thêm N mã": hiện đủ các mã đã tải. */
  const [all, setAll] = useState<ReadonlySet<string>>(new Set());
  const [how, setHow] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const pages = useCursorPages("kho-ton");

  const list = warehouses.data ?? [];
  const wh = list.find((w) => w.id === picked) ?? list[0];
  const canCreateDoc = list.some((w) => w.status === "active" && perms.canAt(PERM_CREATE_DOC, w.id));
  const canStocktake = perms.can("inventory.stocktake");

  useEffect(() => {
    const t = setTimeout(() => {
      const v = text.trim().slice(0, Q_MAX);
      if (v !== term) {
        setTerm(v);
        pages.reset();
      }
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(t);
    };
  }, [text, term, pages]);

  const counts = useQuery({
    queryKey: queryKey(TOPICS.balance, "counts", { warehouseId: wh?.id }),
    enabled: wh !== undefined,
    queryFn: () => unwrap(countBalances({ query: { warehouseId: wh?.id ?? "" } })),
  });
  const query = {
    warehouseId: wh?.id ?? "",
    limit: pages.size,
    ...(term === "" ? {} : { q: term }),
    ...(quick === "short" ? { onlyShort: true } : {}),
    ...(quick === "low" || quick === "out" ? { stock: quick } : {}),
    ...pages.cursorQuery,
  };
  const balances = useQuery({
    queryKey: queryKey(TOPICS.balance, "list", query),
    enabled: wh !== undefined,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listBalances({ query })),
  });
  const loaded = balances.data?.items ?? [];
  const rows: Row[] =
    view === "code"
      ? loaded.map((b) => ({ kind: "variant", b, indent: false }))
      : groupByProduct(loaded, balances.data?.products).flatMap<Row>((g) => {
          if (!open.has(g.code)) return [{ kind: "group", g }];
          const shown = all.has(g.code) ? g.variants : g.variants.slice(0, VARIANT_PREVIEW);
          const rest = g.variants.length - shown.length;
          return [
            { kind: "group", g },
            ...shown.map((b): Row => ({ kind: "variant", b, indent: true })),
            ...(rest > 0 ? [{ kind: "more", code: g.code, n: rest } satisfies Row] : []),
          ];
        });
  const toggle = (code: string) => {
    setOpenSet((prev) => {
      const next = new Set(prev);
      if (!next.delete(code)) next.add(code);
      return next;
    });
  };
  const c = counts.data;
  const total =
    view === "code" && term === "" && c !== undefined ? QUICK.find((q) => q.key === quick)?.count(c) : undefined;

  const itemCell = (r: Row) => {
    if (r.kind === "more")
      return (
        <Button
          variant="link"
          size="sm"
          className="h-auto px-0 pl-14"
          onClick={() => {
            setAll((prev) => new Set(prev).add(r.code));
          }}
        >
          {`Xem thêm ${String(r.n)} mã của ${r.code}`}
        </Button>
      );
    if (r.kind === "group") {
      const g = r.g;
      const partial = g.variants.length < g.variantCount;
      const meta = partial
        ? `${g.code} · đang hiện ${String(g.variants.length)}/${String(g.variantCount)} mã`
        : `${g.code} · ${String(g.variantCount)} mã`;
      return (
        <span className="flex min-w-0 items-center gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-expanded={open.has(g.code)}
            aria-label={`${open.has(g.code) ? "Thu gọn" : "Mở"} ${g.code}`}
            onClick={() => {
              toggle(g.code);
            }}
          >
            <ChevronRight className={cn("transition-transform", open.has(g.code) && "rotate-90")} />
          </Button>
          <Thumb src={coverSrc(g)} alt={g.name} size="sm" />
          <span className="flex min-w-0 flex-col">
            <OneLine text={g.name} className="font-medium" />
            <OneLine
              text={`${meta}${g.shortCount > 0 ? ` · ${String(g.shortCount)} mã thiếu` : ""}`}
              className="text-xs text-muted-foreground tabular-nums"
            />
          </span>
        </span>
      );
    }
    const b = r.b;
    return (
      <span className={cn("flex min-w-0 flex-col", r.indent && "pl-14")}>
        <OneLine
          text={r.indent ? `${b.color} · ${b.size}` : `${b.productName} · ${b.color} · ${b.size}`}
          className="font-medium"
        />
        <OneLine text={`${b.sku} · ${b.barcode}`} className="font-mono text-xs text-muted-foreground" />
      </span>
    );
  };

  const columns: Column<Row>[] = [
    { key: "item", header: view === "model" ? "Mẫu" : "Mã hàng", cell: itemCell },
    {
      key: "state",
      header: <span className="sr-only">Tình trạng</span>,
      width: "w-32",
      cell: (r) => (r.kind === "more" ? null : chipOf(r)),
    },
    ...NUM_COLS.map<Column<Row>>((k) => ({
      key: k.key,
      header: k.title,
      width: "w-24",
      align: "right",
      className: "tabular-nums",
      cell: (r) => (r.kind === "more" ? null : <Num value={numOf(r, k.key)} />),
    })),
    {
      key: "available",
      header: "Có thể bán",
      width: "w-28",
      align: "right",
      className: "font-semibold tabular-nums",
      cell: (r) =>
        r.kind === "more" ? null : (
          <span className={(r.kind === "group" ? r.g.available : r.b.available) < 0 ? "text-st-red-fg" : ""}>
            {signed(r.kind === "group" ? r.g.available : r.b.available)}
          </span>
        ),
    },
  ];

  const card = (r: Row) =>
    r.kind === "more" ? (
      itemCell(r)
    ) : (
      <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card p-3 text-sm">
        <div className="flex min-w-0 items-start gap-2">
          <span className="min-w-0 flex-1">{itemCell(r)}</span>
          <span className="shrink-0 text-right">
            <span className="block text-xs text-muted-foreground">Có thể bán</span>
            <b className="tabular-nums">{signed(r.kind === "group" ? r.g.available : r.b.available)}</b>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
          {chipOf(r)}
          <span>{`Trong kho ${String(numOf(r, "inShelf"))} · Giữ ${String(numOf(r, "held"))} · Lỗi ${String(numOf(r, "damaged"))}`}</span>
        </div>
      </div>
    );

  const err = balances.error;
  const empty =
    quick !== ""
      ? {
          title: NO_QUICK[quick],
          action: (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setQuick("");
                pages.reset();
              }}
            >
              Tắt lọc
            </Button>
          ),
        }
      : term !== ""
        ? { title: "Không có mã hàng nào khớp" }
        : {
            title: `${wh?.name ?? "Kho"} chưa có hàng`,
            text: "Tồn kho tăng khi ghi sổ phiếu nhập.",
            ...(wh !== undefined && perms.canAt(PERM_CREATE_DOC, wh.id)
              ? {
                  action: (
                    <Button asChild variant="outline" size="sm">
                      <Link to={`${NEW_DOC_PATH}&kind=import`}>Tạo phiếu nhập</Link>
                    </Button>
                  ),
                }
              : {}),
          };

  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:p-6">
      <PageHeader
        title="Tồn kho"
        aside={
          <span className="flex min-w-0 flex-wrap items-center gap-x-2">
            {wh !== undefined && <OneLine text={wh.name} className="max-w-60" />}
            {balances.dataUpdatedAt > 0 && <span>{`· cập nhật ${CLOCK.format(balances.dataUpdatedAt)}`}</span>}
            {c !== undefined && (
              <span className="tabular-nums">{`· ${formatCount(c.availableUnits)} cái có thể bán · ${formatCount(c.heldUnits)} cái tạm giữ`}</span>
            )}
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0"
              onClick={() => {
                setHow(true);
              }}
            >
              Cách tính &ldquo;Có thể bán&rdquo;
            </Button>
          </span>
        }
        actions={
          <>
            {canStocktake && (
              <Button asChild variant="outline">
                <Link to={STOCKTAKE_PATH}>Kiểm kho</Link>
              </Button>
            )}
            {canCreateDoc && (
              <Button asChild>
                <Link to={NEW_DOC_PATH}>Tạo phiếu kho</Link>
              </Button>
            )}
          </>
        }
      />
      <Dialog open={how} onOpenChange={setHow}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cách tính tồn kho</DialogTitle>
            <DialogDescription>Số tự cập nhật khi có phiếu, đơn, kiểm kho.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 text-sm">
            <p>
              <b>Có thể bán</b> = Tồn − Lỗi − Tạm giữ − Đang giao
            </p>
            <p>
              <b>Trong kho</b> = Tồn − Đang giao (hàng đang nằm trên kệ)
            </p>
          </div>
          <DialogFooter>
            <Button
              onClick={() => {
                setHow(false);
              }}
            >
              Đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {warehouses.isPending ? (
        <LoadingLines rows={4} />
      ) : warehouses.isError ? (
        <ErrorBlock
          what="danh sách kho"
          {...(warehouses.error instanceof ApiError ? { requestId: warehouses.error.requestId } : {})}
          onRetry={() => void warehouses.refetch()}
        />
      ) : wh === undefined ? (
        <EmptyBlock title={TEXT_NO_WAREHOUSE} text="Nhờ Chủ shop gán vai trò có quyền xem kho." />
      ) : (
        <>
          {counts.isError && (
            <Alert variant="destructive">
              <AlertTitle>Không tải được số tóm tắt</AlertTitle>
              <AlertDescription>
                <Button size="sm" variant="outline" onClick={() => void counts.refetch()}>
                  Thử lại
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <Tabs
            value={quick === "" ? ALL : quick}
            onValueChange={(v) => {
              setQuick(asQuick(v));
              pages.reset();
            }}
          >
            <TabsList
              aria-label="Lọc nhanh"
              className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
            >
              {QUICK.map((q) => (
                <TabsTrigger key={q.key} value={q.key === "" ? ALL : q.key} className="h-7 flex-none gap-1.5 px-2.5">
                  {q.label}
                  {c !== undefined && " "}
                  {c !== undefined && (
                    <Num
                      value={q.count(c)}
                      className={cn(
                        "text-xs",
                        q.key === "short" && q.count(c) > 0 ? "text-st-red-fg" : "text-muted-foreground",
                      )}
                    />
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <FilterBar>
            <Select
              value={wh.id}
              onValueChange={(v) => {
                setPicked(v);
                pages.reset();
              }}
            >
              <SelectTrigger className="w-56 max-w-full" aria-label="Kho">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {list.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {`Kho · ${w.status === "closed" ? `${w.name} (đã đóng)` : w.name}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              ref={searchRef}
              type="search"
              className="w-72 max-w-full"
              aria-label="Tìm mã hàng"
              placeholder="SKU, barcode, mã mẫu hoặc tên"
              maxLength={Q_MAX}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
              }}
            />
            <Button
              variant="outline"
              className="md:hidden"
              onClick={() => {
                setView("code");
                searchRef.current?.focus();
              }}
            >
              <ScanBarcode />
              Quét mã
            </Button>
            <ToggleGroup
              type="single"
              variant="outline"
              aria-label="Cách xem"
              value={view}
              onValueChange={(v) => {
                if (v === "model" || v === "code") setView(v);
              }}
            >
              <ToggleGroupItem value="model">Theo mẫu</ToggleGroupItem>
              <ToggleGroupItem value="code">Theo mã</ToggleGroupItem>
            </ToggleGroup>
          </FilterBar>
          {quick === "short" && loaded.length > 0 && (
            <Alert>
              <AlertTitle>Các mã dưới đang thiếu so với hàng đã giữ cho đơn.</AlertTitle>
              <AlertDescription>
                Các đơn đã giữ vẫn giữ nguyên. Cần nhập thêm hàng, hoặc báo khách đổi mẫu và hủy phần giữ ở đơn.
              </AlertDescription>
            </Alert>
          )}
          <DataTable
            columns={columns}
            rows={rows}
            rowId={rowKey}
            noun={view === "model" ? "mã hàng (theo mẫu)" : "mã hàng"}
            state={listState(balances)}
            onRetry={() => void balances.refetch()}
            requestId={err instanceof ApiError ? err.requestId : undefined}
            empty={empty}
            card={card}
            pager={pages.pager(balances, loaded.length, total)}
          />
        </>
      )}
    </div>
  );
}
