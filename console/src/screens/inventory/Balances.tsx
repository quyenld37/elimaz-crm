// Màn Kho — tồn kho (kế hoạch M1 Task 51; chuyển sang src/ui ở Task 572, mockup ux-2911 mục 6, HV18, đối chiếu Nhanh 8).
// Mặc định gom theo mẫu (bấm ▸ mở các mã size-màu), "Theo mã" quay về mỗi dòng một mã để quét barcode. Cột: Tồn, Tồn trong
// kho (= Tồn − Đang giao), Lỗi, Tạm giữ, Đang giao, Có thể bán. Task 597: 4 ô tóm tắt và nhãn lọc nhanh có số
// (countBalances, cả kho); Sắp hết/Hết hàng gửi stock=low/out, "Thiếu so với phần giữ" (Q8) gửi onlyShort=true; dòng mẫu
// lấy tổng và ảnh bìa của máy chủ (BalancePage.products: mọi mã của mẫu ở kho). Ô chọn kho chỉ có kho người xem được đọc
// (máy chủ lọc theo phạm vi; API vẫn kiểm từng yêu cầu).
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  countBalances,
  getMe,
  listBalances,
  listWarehouses,
  type Balance,
  type BalanceCounts,
  type Warehouse,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import {
  ActionMenu,
  Button,
  buttonClass,
  cn,
  type DataColumn,
  DataTable,
  Dialog,
  EmptyState,
  groupDigits,
  LoadingState,
  Notice,
  PageHeader,
  ProductThumb,
  SearchField,
  Segmented,
  Select,
  ShadButton,
  Stack,
  StatTile,
  StatTiles,
  StatusChip,
} from "../../ui";
import { coverUrl } from "../products/productRules";
import { groupByProduct, inShelf, type ProductGroup } from "./stockRules";
import { canAt } from "./stocktakeRules";
import { warehouseSearchHint } from "./WarehouseSelect";
import { hasPermission } from "../../app/nav";
import "./inventory.css";
import { BALANCES_GUIDE } from "./balancesGuide";

export const PAGE_SIZE = 50;
/** Mẫu mở ra hiện tối đa bấy nhiêu mã, còn lại sau "Xem thêm N mã" (S22). */
export const VARIANT_PREVIEW = 4;
/** Chờ người gõ dừng rồi mới tìm (ms). */
export const SEARCH_DELAY_MS = 300;

export const TEXT_SHORT_TOGGLE = "Thiếu so với phần giữ";
export const TEXT_NO_SHORT = "Không có mã hàng nào thiếu so với phần giữ";
export const TEXT_NO_LOW = "Không có mã hàng nào sắp hết";
export const TEXT_NO_OUT = "Không có mã hàng nào hết hàng";
export const TEXT_COUNTS_ERR = "Không tải được số tóm tắt";

/** Lọc nhanh: "" là tất cả; low, out gửi stock; short gửi onlyShort=true. */
export type Quick = "" | "low" | "out" | "short";
export const TEXT_NO_MATCH = "Không có mã hàng nào khớp";
export const TEXT_NO_WAREHOUSE = "Bạn chưa được xem kho nào";

/** "−2" với dấu trừ thật (U+2212) như mockup. */
export function signed(n: number): string {
  return n < 0 ? `−${String(-n)}` : String(n);
}

/** Ngừng bán khi mẫu hoặc biến thể ngừng bán. */
export function discontinued(b: Balance): boolean {
  return b.productStatus === "discontinued" || b.variantStatus === "discontinued";
}

/** Giá trị trễ ms sau lần đổi cuối (chờ người gõ dừng). */
export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => {
      setV(value);
    }, ms);
    return () => {
      clearTimeout(t);
    };
  }, [value, ms]);
  return v;
}

/** Phiếu mới (Task 328); "?kind=import" chọn sẵn phiếu nhập. */
const NEW_DOC_PATH = "/kho/phieu/moi";
const PERM_CREATE_DOC = "inventory.documents.create";

/** Một dòng của bảng: mẫu (gom) hoặc một mã size-màu. */
type Row =
  | { kind: "group"; g: ProductGroup }
  | { kind: "variant"; b: Balance; indent: boolean }
  | { kind: "more"; code: string; n: number };

const rowKey = (r: Row) =>
  r.kind === "group" ? `g:${r.g.code}` : r.kind === "more" ? `m:${r.code}` : `v:${r.b.variantId}`;
const PERM_STOCKTAKE = "inventory.stocktake";
const STOCKTAKE_PATH = "/kho/kiem-kho";

export function Balances() {
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const grants = me.data?.grants ?? [];
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
  });
  // Máy chủ kiểm quyền soạn theo kho: nút đầu trang khi soạn được ở ít nhất một kho đang dùng.
  const canCreateDoc = (warehouses.data ?? []).some(
    (w) => w.status === "active" && canAt(grants, PERM_CREATE_DOC, w.id),
  );
  const canStocktake = hasPermission(grants, PERM_STOCKTAKE);
  const navigate = useNavigate();
  const [picked, setPicked] = useState<string | null>(null);
  const [term, setTerm] = useState("");
  const [quick, setQuick] = useState<Quick>("");
  const [view, setView] = useState<"model" | "code">("model");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  /** Mẫu đã bấm "Xem thêm N mã": hiện đủ các mã đã tải. */
  const [all, setAll] = useState<ReadonlySet<string>>(new Set());
  const [how, setHow] = useState(false);
  const searchBox = useRef<HTMLDivElement>(null);

  const list = warehouses.data ?? [];
  const wh: Warehouse | undefined = list.find((w) => w.id === picked) ?? list[0];

  const counts = useQuery({
    queryKey: queryKey(TOPICS.balance, "counts", { warehouseId: wh?.id }),
    enabled: wh !== undefined,
    queryFn: () => unwrap(countBalances({ query: { warehouseId: wh?.id ?? "" } })),
  });
  const onlyShort = quick === "short";
  const balances = useInfiniteQuery({
    queryKey: queryKey(TOPICS.balance, "list", { warehouseId: wh?.id, q: term, quick }),
    enabled: wh !== undefined,
    // "" là trang đầu (không gửi cursor).
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      unwrap(
        listBalances({
          query: {
            warehouseId: wh?.id ?? "",
            limit: PAGE_SIZE,
            ...(term !== "" && { q: term }),
            ...(onlyShort && { onlyShort: true }),
            ...((quick === "low" || quick === "out") && { stock: quick }),
            ...(pageParam !== "" && { cursor: pageParam }),
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
  });

  const loaded = balances.data?.pages.flatMap((p) => p.items);
  const totals = balances.data?.pages.flatMap((p) => p.products ?? []);
  const rows = useMemo<Row[] | undefined>(() => {
    if (loaded === undefined) return undefined;
    if (view === "code") return loaded.map((b) => ({ kind: "variant", b, indent: false }));
    return groupByProduct(loaded, totals).flatMap<Row>((g) => {
      if (!open.has(g.code)) return [{ kind: "group", g }];
      const shown = all.has(g.code) ? g.variants : g.variants.slice(0, VARIANT_PREVIEW);
      const rest = g.variants.length - shown.length;
      return [
        { kind: "group", g },
        ...shown.map((b): Row => ({ kind: "variant", b, indent: true })),
        ...(rest > 0 ? [{ kind: "more", code: g.code, n: rest } satisfies Row] : []),
      ];
    });
  }, [loaded, totals, view, open, all]);
  const name = wh?.name ?? "";
  const toggle = (code: string) => {
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(code)) next.add(code);
      return next;
    });
  };

  const columns: DataColumn<Row>[] = [
    {
      key: "item",
      header: view === "model" ? "Mẫu" : "Mã hàng",
      phone: "title",
      width: "100%",
      cell: (r) => {
        if (r.kind === "group") return <GroupCell g={r.g} open={open.has(r.g.code)} onToggle={toggle} />;
        if (r.kind === "more")
          return (
            <span className="bal-item bal-indent">
              <ShadButton
                variant="ghost"
                type="button"
                className={cn(
                  "inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent",
                  buttonClass("text", "sm"),
                )}
                onClick={() => {
                  setAll((prev) => new Set(prev).add(r.code));
                }}
              >
                {`Xem thêm ${String(r.n)} mã của ${r.code}`}
              </ShadButton>
            </span>
          );
        return <VariantCell b={r.b} indent={r.indent} />;
      },
    },
    {
      key: "state",
      header: <span className="sr-only">Tình trạng</span>,
      phone: "badge",
      width: "1%",
      cell: (r) => (r.kind === "more" ? null : <RowChip r={r} />),
    },
    ...(["inShelf", "damaged", "held"] as const).map<DataColumn<Row>>((k) => ({
      key: k,
      header: COLUMN_TITLE[k],
      kind: "number",
      phone: "hide",
      cell: (r) =>
        r.kind === "more" ? null : <span className="num">{r.kind === "group" ? r.g[k] : variantNumber(r.b, k)}</span>,
    })),
    {
      key: "available",
      header: "Có thể bán",
      kind: "number",
      phone: "value",
      cell: (r) =>
        r.kind === "more" ? null : (
          <b className="num bal-avail">{signed(r.kind === "group" ? r.g.available : r.b.available)}</b>
        ),
    },
  ];

  return (
    <div className="bal">
      <Stack gap="lg">
        <PageHeader
          guide={BALANCES_GUIDE}
          title="Tồn kho"
          meta={
            <span className="bal-meta">
              {wh !== undefined && (
                <>
                  <span className="bal-ell" title={wh.name}>
                    {wh.name}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {balances.dataUpdatedAt > 0 && (
                <>
                  <span className="bal-at num">{`cập nhật ${clock(balances.dataUpdatedAt)}`}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <ShadButton
                variant="ghost"
                type="button"
                className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent bal-how"
                onClick={() => {
                  setHow(true);
                }}
              >
                Cách tính &ldquo;Có thể bán&rdquo;
              </ShadButton>
            </span>
          }
          actions={
            <>
              {canStocktake && (
                <span className="bal-desk">
                  <Button to={STOCKTAKE_PATH}>Kiểm kho</Button>
                </span>
              )}
              {canCreateDoc && (
                <Button variant="primary" to={NEW_DOC_PATH}>
                  Tạo phiếu kho
                </Button>
              )}
              {canStocktake && (
                <span className="bal-phone">
                  <ActionMenu
                    label="Thêm thao tác"
                    items={[
                      {
                        label: "Kiểm kho",
                        onSelect: () => {
                          void navigate(STOCKTAKE_PATH);
                        },
                      },
                    ]}
                  />
                </span>
              )}
            </>
          }
        />
        {how && (
          <Dialog
            open
            title="Cách tính tồn kho"
            onClose={() => {
              setHow(false);
            }}
            footer={
              <Button
                variant="primary"
                onClick={() => {
                  setHow(false);
                }}
              >
                Đóng
              </Button>
            }
          >
            <p>
              <b>Có thể bán</b> = Tồn − Lỗi − Tạm giữ − Đang giao
            </p>
            <p>
              <b>Tồn trong kho</b> = Tồn − Đang giao (hàng đang nằm trên kệ)
            </p>
            <p className="small muted">Số tự cập nhật khi có phiếu, đơn, kiểm kho.</p>
          </Dialog>
        )}

        <LoadingState active={warehouses.isPending} label="Đang tải kho" kind="lines" />
        {warehouses.isError && (
          <Notice
            tone="err"
            action={{
              label: "Thử lại",
              onClick: () => {
                void warehouses.refetch();
              },
            }}
          >
            {errorMessage(warehouses.error)}
          </Notice>
        )}
        {warehouses.isSuccess && wh === undefined && (
          <EmptyState title={TEXT_NO_WAREHOUSE} text="Nhờ Chủ shop gán vai trò có quyền xem kho." />
        )}

        {wh !== undefined && (
          <SummaryTiles
            query={counts}
            quick={quick}
            onQuick={(q) => {
              setQuick(quick === q ? "" : q);
            }}
          />
        )}
        {wh !== undefined && (
          <Stack gap="md">
            <div className="bal-filters">
              <div className="bal-wh inv-nolbl">
                <Select
                  label="Kho"
                  placeholder={warehouseSearchHint(list.length)}
                  value={wh.id}
                  options={list.map((w) => ({
                    value: w.id,
                    label: `Kho · ${w.status === "closed" ? `${w.name} (đã đóng)` : w.name}`,
                  }))}
                  onChange={setPicked}
                />
              </div>
              <div className="bal-find" ref={searchBox}>
                <div className="bal-search">
                  <SearchField
                    label="Tìm mã hàng"
                    placeholder="SKU, barcode, mã mẫu hoặc tên"
                    onSearch={(q) => {
                      setTerm(q.trim().slice(0, 100));
                    }}
                  />
                </div>
                <span className="bal-phone">
                  <Button
                    aria-label="Quét mã"
                    onClick={() => {
                      setView("code");
                      searchBox.current?.querySelector("input")?.focus();
                    }}
                  >
                    ▦ Quét mã
                  </Button>
                </span>
              </div>
              <Segmented
                label="Cách xem"
                value={view}
                onChange={(v) => {
                  setView(v === "code" ? "code" : "model");
                }}
                options={[
                  { value: "model", label: "Theo mẫu" },
                  { value: "code", label: "Theo mã" },
                ]}
              />
            </div>
            {onlyShort && (rows?.length ?? 0) > 0 && (
              <Notice tone="warn" title="Các mã dưới đang thiếu so với hàng đã giữ cho đơn.">
                Các đơn đã giữ vẫn giữ nguyên. Cần nhập thêm hàng, hoặc báo khách đổi mẫu và hủy phần giữ ở đơn.
              </Notice>
            )}
            <div className="bal-table">
              <DataTable
                caption="Tồn kho"
                columns={columns}
                rows={rows}
                rowKey={rowKey}
                loading={balances.isPending}
                refreshing={balances.isFetching && !balances.isFetchingNextPage && rows !== undefined}
                error={balances.isError ? balances.error : undefined}
                onRetry={() => void balances.refetch()}
                empty={emptyOf({
                  name,
                  quick,
                  searching: term !== "",
                  canCreate: canAt(grants, PERM_CREATE_DOC, wh.id),
                  clearQuick: () => {
                    setQuick("");
                  },
                })}
                more={
                  loaded === undefined || rows === undefined
                    ? undefined
                    : {
                        ...moreCount({ view, rows, loaded: loaded.length, quick, term, counts: counts.data }),
                        hasMore: balances.hasNextPage,
                        step: PAGE_SIZE,
                        onMore: () => void balances.fetchNextPage(),
                        loading: balances.isFetchingNextPage,
                      }
                }
              />
            </div>
          </Stack>
        )}
      </Stack>
    </div>
  );
}

/** Giờ:phút lần tải số dư gần nhất (dòng mô tả "cập nhật 14:22"). */
function clock(ms: number): string {
  return new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ms));
}

/** Chân bảng: "N trên M mã hàng" khi biết tổng (xem theo mã, không tìm); theo mẫu đếm số mẫu đang hiện. */
function moreCount(p: {
  view: "model" | "code";
  rows: readonly Row[];
  loaded: number;
  quick: Quick;
  term: string;
  counts: BalanceCounts | undefined;
}): { shown: number; total?: number; noun: string } {
  if (p.view === "model") return { shown: p.rows.filter((r) => r.kind === "group").length, noun: "mẫu" };
  const c = p.counts;
  const total =
    c === undefined || p.term !== ""
      ? undefined
      : { "": c.variants, low: c.lowStock, out: c.outOfStock, short: c.shortage }[p.quick];
  return { shown: p.loaded, ...(total === undefined ? {} : { total }), noun: "mã hàng" };
}

// ux-1612 (chủ shop chốt 16/12): bảng chỉ còn các số trừ ra "Có thể bán": Trong kho − Lỗi − Tạm giữ; Tồn, Đang giao
// xem ở hộp "Cách tính" và chi tiết mã.
const COLUMN_TITLE = {
  inShelf: "Trong kho",
  damaged: "Lỗi",
  held: "Tạm giữ",
} as const;

function variantNumber(b: Balance, k: keyof typeof COLUMN_TITLE): number {
  return k === "inShelf" ? inShelf(b) : b[k];
}

const NO_QUICK: Readonly<Record<Exclude<Quick, "">, string>> = {
  low: TEXT_NO_LOW,
  out: TEXT_NO_OUT,
  short: TEXT_NO_SHORT,
};

function emptyOf(p: { name: string; quick: Quick; searching: boolean; canCreate: boolean; clearQuick: () => void }) {
  if (p.quick !== "") return { title: NO_QUICK[p.quick], action: { label: "Tắt lọc", onClick: p.clearQuick } };
  if (p.searching) return { title: TEXT_NO_MATCH };
  return {
    title: `${p.name} chưa có hàng`,
    text: "Tồn kho tăng khi ghi sổ phiếu nhập.",
    action: p.canCreate ? { label: "Tạo phiếu nhập", to: `${NEW_DOC_PATH}?kind=import` } : undefined,
  };
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg className={open ? "bal-chev is-open" : "bal-chev"} viewBox="0 0 24 24" aria-hidden="true">
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

function GroupCell({ g, open, onToggle }: { g: ProductGroup; open: boolean; onToggle: (code: string) => void }) {
  const partial = g.variants.length < g.variantCount;
  const meta = partial
    ? `${g.code} · đang hiện ${String(g.variants.length)}/${String(g.variantCount)} mã`
    : `${g.code} · ${String(g.variantCount)} mã`;
  const short = g.shortCount > 0 ? ` · ${String(g.shortCount)} mã thiếu` : "";
  return (
    <span className="bal-item">
      <ShadButton
        variant="ghost"
        type="button"
        className={cn(
          "inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent",
          cn(buttonClass("text", "sm"), "bal-tog"),
        )}
        aria-expanded={open}
        aria-label={`${open ? "Thu gọn" : "Mở"} ${g.code}`}
        onClick={() => {
          onToggle(g.code);
        }}
      >
        <Chevron open={open} />
      </ShadButton>
      <ProductThumbOf g={g} />
      <span className="bal-two">
        <span className="bal-name" title={g.name}>
          {g.name}
        </span>
        <span className="small muted num bal-ell" title={partial ? `${meta} (do bộ lọc hoặc chưa tải hết)` : undefined}>
          {meta}
          {short}
        </span>
        <span className="small muted num bal-ph">{`Giữ ${String(g.held)} · Lỗi ${String(g.damaged)}`}</span>
      </span>
    </span>
  );
}

function VariantCell({ b, indent }: { b: Balance; indent: boolean }) {
  const name = indent ? `${b.color} · ${b.size}` : `${b.productName} · ${b.color} · ${b.size}`;
  return (
    <span className={indent ? "bal-item bal-indent" : "bal-item"}>
      <span className="bal-two">
        <span className="bal-name" title={name}>
          {name}
        </span>
        <span className="small muted num bal-ell">
          {b.sku} · {b.barcode}
        </span>
        <span className="small muted num bal-ph">{`Giữ ${String(b.held)} · Lỗi ${String(b.damaged)}`}</span>
      </span>
    </span>
  );
}

/** Từ mức này trở xuống ghi "sắp hết" (khớp bộ lọc Sắp hết của máy chủ). */
const LOW_AT = 2;

/** Chip tình trạng của dòng (ux-0312 ton-kho): Ngừng bán (tắt), Thiếu (gấp), Hết hàng, Sắp hết (cần chú ý). */
export function stockChip(p: {
  available: number;
  discontinued: boolean;
  short: boolean;
  /** Chữ chip khi mẫu có mã thiếu ("Thiếu 3" món, hay "Thiếu 2 mã" khi chưa tải hết các mã). */
  shortText?: string;
}): { tone: "off" | "danger" | "attention"; text: string } | null {
  if (p.discontinued) return { tone: "off", text: "Ngừng bán" };
  if (p.available < 0) return { tone: "danger", text: `Thiếu ${String(-p.available)}` };
  if (p.short) return { tone: "danger", text: p.shortText ?? "Thiếu" };
  if (p.available === 0) return { tone: "attention", text: "Hết hàng" };
  if (p.available <= LOW_AT) return { tone: "attention", text: "Sắp hết" };
  return null;
}

/** "Thiếu 3" (số món thiếu, cộng các mã âm) khi đã tải đủ các mã của mẫu; chưa đủ thì "Thiếu 2 mã". */
export function groupShortText(g: ProductGroup): string {
  const units = g.variants.reduce((n, b) => n + Math.max(0, -b.available), 0);
  if (g.variants.length >= g.variantCount && units > 0) return `Thiếu ${String(units)}`;
  return `Thiếu ${String(g.shortCount)} mã`;
}

function RowChip({ r }: { r: Exclude<Row, { kind: "more" }> }) {
  const c =
    r.kind === "group"
      ? stockChip({
          available: r.g.available,
          discontinued: r.g.discontinuedAll,
          short: r.g.shortCount > 0,
          shortText: groupShortText(r.g),
        })
      : stockChip({ available: r.b.available, discontinued: discontinued(r.b), short: false });
  return c === null ? null : <StatusChip tone={c.tone}>{c.text}</StatusChip>;
}

/** 4 ô tóm tắt là bộ lọc nhanh (ux-1612, thay hàng tab trùng số): bấm ô lọc, bấm lại bỏ lọc; đang tải hay lỗi vẫn bấm được
 * (số là "—"), lỗi có Thử lại riêng. */
function SummaryTiles({
  query,
  quick,
  onQuick,
}: {
  query: { data?: BalanceCounts; isError: boolean; refetch: () => unknown };
  quick: Quick;
  onQuick: (q: Quick) => void;
}) {
  const c = query.data;
  const n = (v: number | undefined) => (v === undefined ? "—" : groupDigits(v));
  return (
    <div className="bal-tiles">
      {query.isError && (
        <Notice tone="err" action={{ label: "Thử lại", onClick: () => void query.refetch() }}>
          {TEXT_COUNTS_ERR}
        </Notice>
      )}
      <StatTiles label="Lọc nhanh">
        <StatTile
          label="Tất cả"
          value={n(c?.variants)}
          sub={
            c === undefined
              ? "mã"
              : `mã · ${groupDigits(c.availableUnits)} cái có thể bán · ${groupDigits(c.heldUnits)} cái tạm giữ`
          }
          pressed={quick === ""}
          onClick={() => {
            onQuick("");
          }}
        />
        <StatTile
          label="Sắp hết"
          value={n(c?.lowStock)}
          sub="mã"
          attention={(c?.lowStock ?? 0) > 0}
          pressed={quick === "low"}
          onClick={() => {
            onQuick("low");
          }}
        />
        <StatTile
          label="Hết hàng"
          value={n(c?.outOfStock)}
          sub="mã"
          pressed={quick === "out"}
          onClick={() => {
            onQuick("out");
          }}
        />
        <StatTile
          label={TEXT_SHORT_TOGGLE}
          value={n(c?.shortage)}
          sub="mã · cần nhập hoặc hủy giữ"
          alert={(c?.shortage ?? 0) > 0}
          pressed={quick === "short"}
          onClick={() => {
            onQuick("short");
          }}
        />
      </StatTiles>
    </div>
  );
}

/** Ảnh bìa của mẫu (máy chủ gửi kèm tổng theo mẫu): mất ảnh khác chưa có ảnh. */
function ProductThumbOf({ g }: { g: ProductGroup }) {
  if (g.cover?.status === "lost") return <ProductThumb lost alt={g.name} />;
  return <ProductThumb src={coverUrl(g.cover, 80)} alt={g.name} />;
}
