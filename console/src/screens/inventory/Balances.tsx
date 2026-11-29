// Màn Kho — tồn kho (kế hoạch M1 Task 51; chuyển sang src/ui ở Task 572, mockup ux-2911 mục 6, HV18, đối chiếu Nhanh 8).
// Mặc định gom theo mẫu (bấm ▸ mở các mã size-màu), "Theo mã" quay về mỗi dòng một mã để quét barcode. Cột: Tồn, Tồn trong
// kho (= Tồn − Đang giao), Lỗi, Tạm giữ, Đang giao, Có thể bán. Task 597: 4 ô tóm tắt và nhãn lọc nhanh có số
// (countBalances, cả kho); Sắp hết/Hết hàng gửi stock=low/out, "Thiếu so với phần giữ" (Q8) gửi onlyShort=true; dòng mẫu
// lấy tổng và ảnh bìa của máy chủ (BalancePage.products: mọi mã của mẫu ở kho). Ô chọn kho chỉ có kho người xem được đọc
// (máy chủ lọc theo phạm vi; API vẫn kiểm từng yêu cầu).
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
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
  Button,
  DataTable,
  Notice,
  PageHeader,
  ProductThumb,
  SearchField,
  Segmented,
  Select,
  StatTile,
  StatTiles,
  StatusChip,
  Tabs,
  groupDigits,
  type DataColumn,
  type TabItem,
} from "../../ui";
import { coverUrl } from "../products/productRules";
import { groupByProduct, inShelf, type ProductGroup } from "./stockRules";
import { canAt } from "./stocktakeRules";
import "./inventory.css";

export const PAGE_SIZE = 50;
/** Chờ người gõ dừng rồi mới tìm (ms). */
export const SEARCH_DELAY_MS = 300;

export const TEXT_SHORT_TOGGLE = "Thiếu so với phần giữ";
export const TEXT_NO_SHORT = "Không có mã hàng nào thiếu so với phần giữ";
export const TEXT_NO_LOW = "Không có mã hàng nào sắp hết";
export const TEXT_NO_OUT = "Không có mã hàng nào hết hàng";
export const TEXT_COUNTS_ERR = "Không tải được số tóm tắt";

/** Lọc nhanh: "" là tất cả; low, out gửi stock; short gửi onlyShort=true. */
export type Quick = "" | "low" | "out" | "short";
const QUICK_KEYS: readonly Quick[] = ["", "low", "out", "short"];
const asQuick = (k: string): Quick => QUICK_KEYS.find((q) => q === k) ?? "";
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
type Row = { kind: "group"; g: ProductGroup } | { kind: "variant"; b: Balance; indent: boolean };

const rowKey = (r: Row) => (r.kind === "group" ? `g:${r.g.code}` : `v:${r.b.variantId}`);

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
  const [picked, setPicked] = useState<string | null>(null);
  const [term, setTerm] = useState("");
  const [quick, setQuick] = useState<Quick>("");
  const [view, setView] = useState<"model" | "code">("model");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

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
    return groupByProduct(loaded, totals).flatMap<Row>((g) => [
      { kind: "group", g },
      ...(open.has(g.code) ? g.variants.map((b): Row => ({ kind: "variant", b, indent: true })) : []),
    ]);
  }, [loaded, totals, view, open]);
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
      cell: (r) =>
        r.kind === "group" ? (
          <GroupCell g={r.g} open={open.has(r.g.code)} onToggle={toggle} />
        ) : (
          <VariantCell b={r.b} indent={r.indent} />
        ),
    },
    ...(["onHand", "inShelf", "damaged", "held", "inTransit"] as const).map<DataColumn<Row>>((k) => ({
      key: k,
      header: COLUMN_TITLE[k],
      align: "right",
      cell: (r) => <span className="num">{r.kind === "group" ? r.g[k] : variantNumber(r.b, k)}</span>,
    })),
    {
      key: "available",
      header: "Có thể bán",
      align: "right",
      cell: (r) => <AvailableCell n={r.kind === "group" ? r.g.available : r.b.available} strong={r.kind === "group"} />,
    },
  ];

  return (
    <>
      <PageHeader
        title="Tồn kho"
        actions={
          canCreateDoc ? (
            <Button variant="primary" to={NEW_DOC_PATH}>
              Tạo phiếu kho
            </Button>
          ) : undefined
        }
      />
      <p className="muted">
        Có thể bán = Tồn − Lỗi − Tạm giữ − Đang giao · Tồn trong kho = Tồn − Đang giao · số tự cập nhật khi có phiếu,
        đơn, kiểm kho
      </p>

      {warehouses.isPending && <p className="muted">Đang tải…</p>}
      {warehouses.isError && (
        <div className="box box-err" role="alert">
          {errorMessage(warehouses.error)}
        </div>
      )}
      {warehouses.isSuccess && wh === undefined && (
        <div className="empty">
          <h2>{TEXT_NO_WAREHOUSE}</h2>
          <p className="muted">Nhờ Chủ shop gán vai trò có quyền xem kho.</p>
        </div>
      )}

      {wh !== undefined && (
        <>
          <SummaryTiles
            query={counts}
            quick={quick}
            onQuick={(q) => {
              setQuick(quick === q ? "" : q);
            }}
          />
          <div className="stk-bar">
            <Select
              label="Kho"
              value={wh.id}
              options={list.map((w) => ({
                value: w.id,
                label: w.status === "closed" ? `${w.name} (đã đóng)` : w.name,
              }))}
              onChange={setPicked}
            />
            <SearchField
              label="Tìm mã hàng"
              placeholder="Tìm theo SKU, barcode, mã mẫu, tên"
              onSearch={(q) => {
                setTerm(q.trim().slice(0, 100));
              }}
            />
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
          <Tabs
            label="Lọc nhanh"
            tabs={quickTabs(counts.data)}
            value={quick}
            onChange={(k) => {
              setQuick(asQuick(k));
            }}
          />
          {onlyShort && (rows?.length ?? 0) > 0 && (
            <div className="box box-soft" style={{ marginBottom: 16 }}>
              <b>Các mã dưới đang thiếu so với hàng đã giữ cho đơn.</b> Các đơn đã giữ vẫn giữ nguyên. Cần nhập thêm
              hàng, hoặc báo khách đổi mẫu và hủy phần giữ ở đơn.
            </div>
          )}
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
              loaded === undefined
                ? undefined
                : {
                    shown: loaded.length,
                    hasMore: balances.hasNextPage,
                    noun: `mã hàng ở ${name}`,
                    step: PAGE_SIZE,
                    onMore: () => void balances.fetchNextPage(),
                    loading: balances.isFetchingNextPage,
                  }
            }
          />
        </>
      )}
    </>
  );
}

const COLUMN_TITLE = {
  onHand: "Tồn",
  inShelf: "Tồn trong kho",
  damaged: "Lỗi",
  held: "Tạm giữ",
  inTransit: "Đang giao",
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

function GroupCell({ g, open, onToggle }: { g: ProductGroup; open: boolean; onToggle: (code: string) => void }) {
  return (
    <span className="v-cell">
      <button
        type="button"
        className="ui-btn ui-btn-text ui-btn-sm"
        aria-expanded={open}
        aria-label={`${open ? "Thu gọn" : "Mở"} ${g.code}`}
        onClick={() => {
          onToggle(g.code);
        }}
      >
        {open ? "▾" : "▸"}
      </button>{" "}
      <ProductThumbOf g={g} />
      <b>{g.name}</b>
      <span className="sku">
        {g.variants.length < g.variantCount
          ? `${g.code} · đang hiện ${String(g.variants.length)}/${String(g.variantCount)} mã (do bộ lọc hoặc chưa tải hết)`
          : `${g.code} · ${String(g.variantCount)} mã`}
        {g.shortCount > 0 ? ` · ${String(g.shortCount)} mã thiếu` : ""}
      </span>
      {g.discontinuedAll && <StatusChip tone="off">Ngừng bán</StatusChip>}
    </span>
  );
}

function VariantCell({ b, indent }: { b: Balance; indent: boolean }) {
  const off = discontinued(b);
  return (
    <span className="v-cell" style={indent ? { paddingLeft: 28 } : undefined}>
      <span className="sku">
        {b.sku} · {b.barcode}
      </span>
      <span>
        {indent ? `${b.color} · ${b.size}` : `${b.productName} · ${b.color} · ${b.size}`}
        {off && (
          <>
            {" "}
            <StatusChip tone="off">Ngừng bán</StatusChip>
          </>
        )}
      </span>
    </span>
  );
}

function AvailableCell({ n, strong }: { n: number; strong: boolean }) {
  if (n < 0) {
    return (
      <span className="err-text">
        <b className="num">{signed(n)}</b>
        <br />
        <span className="xs">{`Thiếu ${String(-n)} so với phần giữ`}</span>
      </span>
    );
  }
  if (n === 0) {
    return (
      <span>
        <b className="num">0</b> <span className="xs muted">Hết hàng</span>
      </span>
    );
  }
  return strong ? <b className="num">{n}</b> : <span className="num">{n}</span>;
}

/** Nhãn lọc nhanh; chưa có số (đang tải, lỗi) thì không vẽ số. */
function quickTabs(c: BalanceCounts | undefined): TabItem[] {
  const n = (v: number | undefined) => (v === undefined ? {} : { count: v });
  return [
    { key: "", label: "Tất cả", ...n(c?.variants) },
    { key: "low", label: "Sắp hết", ...n(c?.lowStock) },
    { key: "out", label: "Hết hàng", ...n(c?.outOfStock) },
    { key: "short", label: TEXT_SHORT_TOGGLE, ...n(c?.shortage) },
  ];
}

/** 4 ô tóm tắt (mockup mục 6): Hết hàng, Thiếu là nút lọc; đang tải không vẽ số; lỗi có Thử lại riêng. */
function SummaryTiles({
  query,
  quick,
  onQuick,
}: {
  query: { data?: BalanceCounts; isError: boolean; refetch: () => unknown };
  quick: Quick;
  onQuick: (q: Quick) => void;
}) {
  if (query.isError)
    return (
      <Notice tone="err" action={{ label: "Thử lại", onClick: () => void query.refetch() }}>
        {TEXT_COUNTS_ERR}
      </Notice>
    );
  const c = query.data;
  if (c === undefined) return <p className="xs muted">Đang tải số tóm tắt…</p>;
  return (
    <StatTiles label="Tóm tắt tồn kho">
      <StatTile
        label="Có thể bán"
        value={groupDigits(c.availableUnits)}
        sub={`cái · ${groupDigits(c.availableVariants)} mã`}
      />
      <StatTile label="Tạm giữ cho đơn" value={groupDigits(c.heldUnits)} sub="cái" />
      <StatTile
        label="Hết hàng"
        value={groupDigits(c.outOfStock)}
        sub="mã"
        pressed={quick === "out"}
        onClick={() => {
          onQuick("out");
        }}
      />
      <StatTile
        label={TEXT_SHORT_TOGGLE}
        value={groupDigits(c.shortage)}
        sub="mã · cần nhập hoặc hủy giữ"
        alert={c.shortage > 0}
        pressed={quick === "short"}
        onClick={() => {
          onQuick("short");
        }}
      />
    </StatTiles>
  );
}

/** Ảnh bìa của mẫu (máy chủ gửi kèm tổng theo mẫu): mất ảnh khác chưa có ảnh. */
function ProductThumbOf({ g }: { g: ProductGroup }) {
  if (g.cover?.status === "lost") return <ProductThumb lost alt={g.name} />;
  return <ProductThumb src={coverUrl(g.cover, 80)} alt={g.name} />;
}
