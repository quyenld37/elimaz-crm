// Màn Kho — kiểm kho (kế hoạch M1 Task 329; làm lại theo mockup nhom-san-pham-kho mục 6, Task 641). Đếm hàng đang nằm
// trên kệ: quét barcode hoặc gõ SKU, số lưu sau 800 ms (useBarcodeScan); xem trước chênh lệch do máy chủ tính (trên kệ
// theo sổ = Tồn − Đang giao); áp dụng chỉ sửa Tồn, không đụng phần giữ (Q8, KH05, KH07).
// API không có danh sách phiên: máy này nhớ phiên đang mở của từng kho (localStorage) và mỗi phiên có đường dẫn riêng
// (docs/tasks/task-329.md, Quyết định 1).
import { ChevronDownIcon, MinusIcon, PlusIcon } from "lucide-react";
import { Button as ShadButton } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  applyStocktake,
  cancelStocktake,
  getMe,
  getStocktake,
  listBalances,
  listStocktakes,
  listWarehouses,
  recordStocktakeCount,
  searchVariants,
  startStocktake,
  type ApplyStocktakeResult,
  type Grant,
  type Stocktake,
  type StocktakeLine,
  type StocktakeSummary,
  type Warehouse,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { TOPICS, queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import {
  ActionBar,
  ActionMenu,
  Button,
  type DataColumn,
  DataTable,
  Dialog,
  EmptyState,
  Input,
  Notice,
  PageHeader,
  PageState,
  SearchField,
  StatTile,
  StatTiles,
  StatusChip,
  type Tone,
  Label,
  Tip,
} from "../../ui";
import { usePhone, WarehouseGate } from "./m7Parts";
import {
  canAt,
  confirmText,
  lineKind,
  matchHit,
  matchesQuery,
  parseCount,
  preview,
  signedDelta,
  totals,
  type LineKind,
} from "./stocktakeRules";
import { WarehouseField } from "./WarehouseSelect";
import { useBarcodeScan, type SaveStatus, type ScanEntry } from "./useBarcodeScan";
import "./stocktake.css";
import { STOCKTAKE_GUIDE } from "./stocktakeGuide";

export const TEXT_NO_COUNT_WAREHOUSE = "Bạn chưa được kiểm kho nào";
const PERM_COUNT = "inventory.stocktake";
const PERM_APPLY = "inventory.stocktake.apply";
const PERM_OPENING = "inventory.stocktake.opening";
/** Đọc tên mã của dòng đếm từ máy khác: tối đa bấy nhiêu trang Tồn kho (100 dòng một trang). */
const NAME_PAGES = 20;
const NAME_PAGE_SIZE = 100;
/** Danh sách đã đếm hiện bấy nhiêu mã một lần; "Hiện thêm" mở thêm bấy nhiêu. */
const SHOWN_STEP = 50;

const meKey = queryKey("identity.me");
const warehousesKey = queryKey("inventory.warehouses");
const stocktakeKey = (id: string) => queryKey(TOPICS.balance, "stocktake", id);

// Phiên đang mở mà máy này đã mở hoặc đã vào, theo kho. Chỉ là gợi ý: luôn hỏi lại máy chủ trước khi hiện.
const rememberKey = (warehouseId: string) => `crm.stocktake.open.${warehouseId}`;
function remembered(warehouseId: string): string | null {
  try {
    return localStorage.getItem(rememberKey(warehouseId));
  } catch {
    return null;
  }
}
function remember(st: Stocktake) {
  try {
    if (st.status === "open") localStorage.setItem(rememberKey(st.warehouseId), st.id);
    else if (localStorage.getItem(rememberKey(st.warehouseId)) === st.id) {
      localStorage.removeItem(rememberKey(st.warehouseId));
    }
  } catch {
    // Trình duyệt chặn bộ nhớ: chỉ mất gợi ý "Vào phiên".
  }
}

export function useMeAndWarehouses() {
  const me = useQuery({ queryKey: meKey, queryFn: () => unwrap(getMe()) });
  const warehouses = useQuery({ queryKey: warehousesKey, queryFn: () => unwrap(listWarehouses()) });
  return { me, warehouses };
}

/** Ba bước giải thích ngắn trên đầu màn bắt đầu (mockup ux-1612 chốt 16/12). */
const HOW_TO = [
  ["Chọn kho, bắt đầu", "trong lúc kiểm vẫn bán, giao bình thường"],
  ["Quét hoặc gõ số đếm", "điện thoại quét barcode, hoặc gõ số"],
  ["Xem chênh lệch, ghi sổ", "thiếu, thừa thành một phiếu kiểm kho"],
] as const;

function HowTo() {
  return (
    <ol className="stk-howto" aria-label="Các bước kiểm kho">
      {HOW_TO.map(([t, sub], i) => (
        <li key={t}>
          <i aria-hidden="true">{i + 1}</i>
          <span>
            <b>{t}</b>
            <span className="small muted">{sub}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Số lần kiểm gần đây hiện ở màn bắt đầu. */
const RECENT_LIMIT = 10;

/** Chữ cột "Chênh lệch" của một lần kiểm: đang kiểm, đã hủy, khớp, hay ±N cái (N mã chênh). */
export function diffText(s: StocktakeSummary): { label: string; tone: Tone } {
  if (s.status === "open") return { label: "đang kiểm", tone: "current" };
  if (s.status === "cancelled") return { label: "đã hủy", tone: "off" };
  if (s.linesDiff === 0) return { label: "khớp", tone: "success" };
  return { label: `${signedDelta(s.unitsDelta)} cái · ${String(s.linesDiff)} mã chênh`, tone: "attention" };
}

/** Khung "Các lần kiểm gần đây" (mockup ux-1612, Task 695): mới nhất trước, của các kho người xem được đọc. */
function RecentStocktakes({ warehouses }: { warehouses: readonly Warehouse[] }) {
  const list = useQuery({
    queryKey: queryKey(TOPICS.balance, "stocktakes", "recent"),
    queryFn: () => unwrap(listStocktakes({ query: { limit: RECENT_LIMIT } })),
  });
  const whName = (id: string) => warehouses.find((w) => w.id === id)?.name ?? "—";
  return (
    <section className="stk-panel" aria-labelledby="stk-recent-h">
      <h2 id="stk-recent-h">Các lần kiểm gần đây</h2>
      <DataTable
        caption="Các lần kiểm gần đây"
        rows={list.data?.items}
        rowKey={(s) => s.id}
        loading={list.isPending}
        loadingLabel="Đang tải các lần kiểm"
        error={list.isError ? list.error : undefined}
        onRetry={() => void list.refetch()}
        empty={{ title: "Chưa có lần kiểm nào", text: "Lần kiểm đầu tiên sẽ hiện ở đây." }}
        columns={[
          {
            key: "code",
            header: "Lần kiểm",
            phone: "title",
            cell: (s) => (
              <span className="stk-recent-who">
                <Link className="bold cell-a" to={`/kho/kiem-kho/${s.id}`}>
                  {s.code}
                </Link>
                <span className="small muted">
                  <span className="num">{shortTime(s.appliedAt ?? s.createdAt)}</span>
                  {s.startedBy === undefined ? "" : ` · ${s.startedBy.name}`}
                </span>
              </span>
            ),
          },
          { key: "wh", header: "Kho", truncate: true, phone: "meta", cell: (s) => whName(s.warehouseId) },
          {
            key: "lines",
            header: "Mã đã đếm",
            kind: "number",
            phone: "value",
            cell: (s) => <span className="num">{s.linesCounted}</span>,
          },
          {
            key: "diff",
            header: "Chênh lệch",
            phone: "badge",
            cell: (s) => {
              const d = diffText(s);
              return <StatusChip tone={d.tone}>{d.label}</StatusChip>;
            },
          },
        ]}
      />
      {list.data?.nextCursor !== undefined && (
        <p className="small muted">{`Đang hiện ${String(RECENT_LIMIT)} lần kiểm mới nhất.`}</p>
      )}
    </section>
  );
}

/** Màn bắt đầu: chọn kho, bắt đầu phiên; phiên đang mở của kho (nếu máy này biết) → Vào phiên. */
export function StocktakeStart() {
  const { me, warehouses } = useMeAndWarehouses();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [picked, setPicked] = useState<string | null>(null);
  const [busyAt, setBusyAt] = useState<string | null>(null);
  const grants = me.data?.grants;
  const options = useMemo(
    () => (warehouses.data ?? []).filter((w) => w.status === "active" && canAt(grants ?? [], PERM_COUNT, w.id)),
    [warehouses.data, grants],
  );
  const wh: Warehouse | undefined = options.find((w) => w.id === picked) ?? options[0];
  const knownId = wh === undefined ? null : remembered(wh.id);
  const known = useQuery({
    queryKey: stocktakeKey(knownId ?? ""),
    enabled: knownId !== null,
    queryFn: () => unwrap(getStocktake({ path: { id: knownId ?? "" } })),
  });
  const open = known.data?.status === "open" && known.data.warehouseId === wh?.id ? known.data : undefined;
  useEffect(() => {
    if (known.data !== undefined) remember(known.data);
  }, [known.data]);

  const start = useWriteAction((key: string, body: { warehouseId: string }) =>
    unwrap(startStocktake({ body, headers: { "Idempotency-Key": key } })),
  );

  const loading = me.isPending || warehouses.isPending;
  const failed = me.error ?? warehouses.error;

  return (
    <div className="stk-wide">
      <PageHeader
        guide={STOCKTAKE_GUIDE}
        title="Kiểm kho"
        meta="Đếm hàng thật, so với số trên máy, ghi sổ phần chênh"
      />
      <WarehouseGate
        loading={loading}
        error={failed}
        hasWarehouse={wh !== undefined}
        onRetry={() => {
          void me.refetch();
          void warehouses.refetch();
        }}
        emptyTitle={TEXT_NO_COUNT_WAREHOUSE}
        emptyText="Nhờ Chủ shop gán vai trò có quyền kiểm kho."
      />
      {wh !== undefined && (
        <>
          <HowTo />
          <div className="stk-grid stk-start">
            <div className="stk-stack">
              <div className="stk-panel">
                <h2>Bắt đầu phiên kiểm</h2>
                <WarehouseField
                  warehouses={options}
                  value={wh.id}
                  onChange={(id) => {
                    setPicked(id);
                    setBusyAt(null);
                    start.reset();
                  }}
                />
                <div>
                  <Button
                    variant="primary"
                    aria-label={`Bắt đầu kiểm ${wh.name}`}
                    loading={start.pending}
                    loadingLabel="Đang bắt đầu"
                    onClick={() => {
                      const id = wh.id;
                      setBusyAt(null);
                      void start.run({ warehouseId: id }).then((r) => {
                        if (r.ok) {
                          remember(r.data);
                          qc.setQueryData(stocktakeKey(r.data.id), r.data);
                          void navigate(`/kho/kiem-kho/${r.data.id}`);
                        } else if (r.error instanceof ApiError && r.error.code === "stocktake_open") {
                          start.reset();
                          setBusyAt(id);
                        }
                      });
                    }}
                  >
                    Bắt đầu kiểm
                  </Button>
                </div>
                <p className="small muted">Mỗi kho chỉ một phiên mở.</p>
                {/* S13: mở sổ là việc làm một lần, chỉ là liên kết nhỏ và chỉ hiện khi có quyền mở sổ kho này (HV01 của M7). */}
                {canAt(grants ?? [], PERM_OPENING, wh.id) && (
                  <p className="small">
                    <span className="muted">Kho mới chưa có tồn? </span>
                    <Link className="stk-link" to={`/kho/mo-so?kho=${wh.id}`}>
                      Mở sổ kho này
                    </Link>
                  </p>
                )}
              </div>
              {start.message !== null && <Notice tone="err" title={start.message} />}
              {open !== undefined && (
                <Notice
                  tone="info"
                  title={`${wh.name} đang có phiên ${open.code}`}
                  action={{
                    label: `Vào phiên ${open.code}`,
                    onClick: () => void navigate(`/kho/kiem-kho/${open.id}`),
                  }}
                >
                  {`mở lúc ${shortTime(open.createdAt)}. Mọi người cùng đếm vào một phiên.`}
                </Notice>
              )}
              {open === undefined && busyAt === wh.id && (
                <Notice tone="info" title={`${wh.name} đang có phiên kiểm chưa xong.`}>
                  Mọi người cùng đếm vào một phiên: nhờ người mở gửi đường dẫn phiên.
                </Notice>
              )}
            </div>
            <RecentStocktakes warehouses={warehouses.data ?? []} />
          </div>
        </>
      )}
    </div>
  );
}

interface VariantName {
  sku: string;
  /** "Tên mẫu · Màu · Size" */
  title: string;
  productName: string;
  color: string;
  size: string;
}

const TEXT_NO_NAME = "Mã chưa có trong Tồn kho";

/** Tên mã của các dòng: từ kết quả quét trên máy này, còn thiếu thì đọc Tồn kho của kho theo trang. */
function useNames(warehouseId: string | undefined, entries: readonly ScanEntry[]) {
  const fromScan = new Map<string, VariantName>();
  for (const e of entries) {
    if (e.hit !== null) {
      const h = e.hit;
      fromScan.set(e.variantId, {
        sku: h.sku,
        title: `${h.productName} · ${h.color} · ${h.size}`,
        productName: h.productName,
        color: h.color,
        size: h.size,
      });
    }
  }
  const missing = entries
    .map((e) => e.variantId)
    .filter((v) => !fromScan.has(v))
    .sort();
  const balances = useQuery({
    queryKey: queryKey(TOPICS.balance, "stocktake-names", warehouseId, missing),
    enabled: warehouseId !== undefined && missing.length > 0,
    staleTime: Infinity,
    queryFn: async () => {
      const want = new Set(missing);
      const found = new Map<string, VariantName>();
      let cursor: string | undefined;
      for (let i = 0; i < NAME_PAGES && found.size < want.size; i++) {
        const page = await unwrap(
          listBalances({
            query: {
              warehouseId: warehouseId ?? "",
              limit: NAME_PAGE_SIZE,
              ...(cursor === undefined ? {} : { cursor }),
            },
          }),
        );
        for (const b of page.items) {
          if (want.has(b.variantId)) {
            found.set(b.variantId, {
              sku: b.sku,
              title: `${b.productName} · ${b.color} · ${b.size}`,
              productName: b.productName,
              color: b.color,
              size: b.size,
            });
          }
        }
        cursor = page.nextCursor;
        if (cursor === undefined) break;
      }
      return found;
    },
  });
  return (variantId: string): VariantName | undefined => fromScan.get(variantId) ?? balances.data?.get(variantId);
}

type NameOf = (variantId: string) => VariantName | undefined;

const STATUS_TEXT: Record<Exclude<SaveStatus, "error">, { text: string; cls: string }> = {
  pending: { text: "Đang lưu…", cls: "muted" },
  saving: { text: "Đang lưu…", cls: "muted" },
  saved: { text: "Đã lưu", cls: "ok-text" },
  retrying: { text: "Chưa lưu được, đang thử lại", cls: "err-text" },
};

function SaveState({ e }: { e: ScanEntry }) {
  if (e.status === "error") return <span className="stk-save err-text">{e.message}</span>;
  // Đã lưu là trạng thái bình thường: chỉ đọc cho trình đọc màn hình, không lặp chữ ở mọi dòng.
  if (e.status === "saved") return <span className="sr-only">Đã lưu</span>;
  const s = STATUS_TEXT[e.status];
  return <span className={`stk-save ${s.cls}`}>{s.text}</span>;
}

function Stepper(p: { label: string; value: number; onSet: (n: number) => void; onAdd: (d: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <span className="stk-stepper">
      <Button
        aria-label="Bớt 1"
        onClick={() => {
          p.onAdd(-1);
        }}
      >
        <MinusIcon aria-hidden="true" />
      </Button>
      <Input
        className="stk-qty"
        inputMode="numeric"
        placeholder="0"
        aria-label={p.label}
        value={draft ?? String(p.value)}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = parseCount(e.target.value);
          if (n !== null) p.onSet(n);
        }}
        onBlur={() => {
          setDraft(null);
        }}
      />
      <Button
        aria-label="Thêm 1"
        onClick={() => {
          p.onAdd(1);
        }}
      >
        <PlusIcon aria-hidden="true" />
      </Button>
    </span>
  );
}

/** Hộp xác nhận bằng Dialog của ui/: Esc, nền, ✕ đóng; tấm trượt từ đáy trên điện thoại. */
function Confirm(p: {
  title: string;
  tone: "warn" | "danger";
  children: ReactNode;
  footer: ReactNode;
  onClose: () => void;
}) {
  return (
    <Dialog open title={p.title} tone={p.tone} onClose={p.onClose} footer={p.footer}>
      {p.children}
    </Dialog>
  );
}

type Mode = "count" | "preview";

/** Phiên kiểm: đếm, chênh lệch, xác nhận áp dụng, đã áp dụng, không có quyền áp dụng, đã hủy. */
export function StocktakeSession() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const { me, warehouses } = useMeAndWarehouses();
  const st = useQuery({
    queryKey: stocktakeKey(id),
    queryFn: () => unwrap(getStocktake({ path: { id } })),
  });
  useEffect(() => {
    if (st.data !== undefined) remember(st.data);
  }, [st.data]);

  return (
    <div className="stk-wide">
      <PageState
        query={st}
        label="Đang tải phiên kiểm kho"
        what="tải phiên kiểm kho"
        skeleton={{ kind: "lines" }}
        notFound={{ title: "Không tìm thấy phiên kiểm kho", back: { label: "Về Kiểm kho", to: "/kho/kiem-kho" } }}
      >
        {(data) => (
          <Session
            key={data.id}
            st={data}
            grants={me.data?.grants ?? []}
            warehouse={warehouses.data?.find((w) => w.id === data.warehouseId)}
            reload={async () => {
              const r = await st.refetch();
              return r.data;
            }}
            setData={(s) => {
              qc.setQueryData(stocktakeKey(s.id), s);
            }}
          />
        )}
      </PageState>
      {st.data === undefined && !(st.error instanceof ApiError && st.error.status === 404) && (
        <div className="stk-back">
          <Button variant="secondary" to="/kho/kiem-kho">
            Về Kiểm kho
          </Button>
        </div>
      )}
    </div>
  );
}

interface SessionProps {
  st: Stocktake;
  grants: readonly Grant[];
  warehouse: Warehouse | undefined;
  reload: () => Promise<Stocktake | undefined>;
  setData: (s: Stocktake) => void;
}

function Session({ st, grants, warehouse, reload, setData }: SessionProps) {
  const [mode, setMode] = useState<Mode>("count");
  const [dialog, setDialog] = useState<"apply" | "cancel" | null>(null);
  const [result, setResult] = useState<ApplyStocktakeResult | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const phone = usePhone();
  const canCount = canAt(grants, PERM_COUNT, st.warehouseId);
  const canApply = canAt(grants, PERM_APPLY, st.warehouseId);
  const whName = warehouse?.name ?? "";
  const heading = whName === "" ? st.code : `${whName} · ${st.code}`;
  const crumbs = [{ label: "Kiểm kho", to: "/kho/kiem-kho" }, { label: st.code }];

  const scan = useBarcodeScan({
    stocktakeId: st.id,
    lines: st.lines,
    lookup: async (code) => matchHit(code, await unwrap(searchVariants({ query: { q: code, limit: 20 } }))),
    save: (key, b) =>
      unwrap(
        recordStocktakeCount({
          path: { id: b.stocktakeId, variantId: b.variantId },
          body: { counted: b.counted, ...(b.lineVersion === undefined ? {} : { lineVersion: b.lineVersion }) },
          headers: { "Idempotency-Key": key },
        }),
      ),
    reload: async () => (await reload())?.lines ?? [],
  });
  const nameOf = useNames(st.warehouseId, scan.entries);

  const apply = useWriteAction((key: string, b: { id: string; version: number }) =>
    unwrap(applyStocktake({ path: { id: b.id }, body: { version: b.version }, headers: { "Idempotency-Key": key } })),
  );
  const cancel = useWriteAction((key: string, b: { id: string; version: number }) =>
    unwrap(cancelStocktake({ path: { id: b.id }, body: { version: b.version }, headers: { "Idempotency-Key": key } })),
  );

  if (st.status === "cancelled") {
    return (
      <>
        <PageHeader
          guide={STOCKTAKE_GUIDE}
          title={heading}
          crumbs={crumbs}
          status={<StatusChip tone="off">Đã hủy</StatusChip>}
        />
        <Notice tone="info" title={`Phiên ${st.code} đã hủy.`}>
          Tồn không đổi.
        </Notice>
        <div className="stk-back">
          <Button variant="secondary" to="/kho/kiem-kho">
            Mở phiên mới
          </Button>
        </div>
      </>
    );
  }

  if (st.status === "applied") {
    return (
      <>
        <PageHeader guide={STOCKTAKE_GUIDE} title={heading} crumbs={crumbs} />
        <Applied st={st} result={result} nameOf={nameOf} />
      </>
    );
  }

  if (mode === "preview") {
    const p = preview(st.lines);
    const t = totals(st.lines);
    return (
      <>
        <PageHeader
          guide={STOCKTAKE_GUIDE}
          title={`Chênh lệch · ${st.code}`}
          crumbs={[{ label: "Kiểm kho", to: "/kho/kiem-kho" }, { label: st.code }, { label: "Chênh lệch" }]}
        />
        <div className="stk-stack">
          <p className="small muted">
            Trên kệ theo sổ = Tồn − Đang giao, chụp lúc đếm từng mã. Áp dụng chỉ sửa Tồn; hàng đang giữ cho đơn và các
            đơn không bị đổi.
          </p>
          {unsaved && (
            <Notice tone="err" title="Còn mã chưa lưu được.">
              Xem trước dùng số đã lưu trên máy chủ; quay lại Đếm tiếp để sửa.
            </Notice>
          )}
          {st.lines.length === 0 ? (
            <EmptyState title="Chưa đếm mã nào" text="Quét barcode đầu tiên để bắt đầu." />
          ) : (
            <>
              <StatTiles label="Tóm tắt chênh lệch">
                <StatTile label="Khớp sổ" value={`${String(t.matched)} mã`} sub="không chỉnh" />
                <StatTile label="Thừa" value={`${String(t.over.codes)} mã`} sub={`${signedDelta(t.over.units)} cái`} />
                <StatTile
                  label="Thiếu"
                  value={`${String(t.under.codes)} mã`}
                  sub={t.under.units === 0 ? "0 cái" : `${signedDelta(-t.under.units)} cái`}
                />
                <StatTile
                  label="Thiếu so với phần giữ"
                  value={`${String(t.shortHeld)} mã`}
                  sub="sau khi áp dụng"
                  alert={t.shortHeld > 0}
                />
              </StatTiles>
              {p.shortHeld.length > 0 && (
                <Notice tone="warn" title={`${String(p.shortHeld.length)} mã sẽ thiếu so với hàng đã giữ cho đơn.`}>
                  {p.shortHeld
                    .map(
                      (l) =>
                        `${nameOf(l.variantId)?.sku ?? ""}: đang giữ ${String(l.held)}, đếm được ${String(l.counted)} → có thể bán ${signedDelta(l.availableAfter)}.`,
                    )
                    .join(" ")}{" "}
                  Các đơn vẫn giữ hàng; sau khi áp dụng hệ thống gửi một cảnh báo thường và mã này hiện ở lọc "Thiếu so
                  với phần giữ".
                </Notice>
              )}
              <DiffList rows={p.rows} nameOf={nameOf} phone={phone} />
              {p.matched.length > 0 && <MatchedFold lines={p.matched} nameOf={nameOf} />}
              {p.rows.length > 0 && (
                <p className="small muted">{`Đang hiện ${String(p.rows.length)} mã lệch, xếp thiếu so với phần giữ trước.`}</p>
              )}
            </>
          )}
          {apply.message !== null && <Notice tone="err" title={apply.message} />}
          {!canApply && (
            <Notice tone="warn" title="Cần quyền áp dụng kiểm kho (Chủ hoặc Quản lý).">
              {`Đếm xong thì báo người duyệt vào phiên ${st.code}.`}
            </Notice>
          )}
        </div>
        <ActionBar
          note={
            p.changed.length === 0
              ? "Không mã nào lệch sổ."
              : `Sửa Tồn của ${String(p.changed.length)} mã. ${String(p.matched.length)} mã khớp không đổi.`
          }
        >
          <Button
            onClick={() => {
              setMode("count");
            }}
          >
            Đếm tiếp
          </Button>
          <Button
            variant={canApply ? "primary" : "secondary"}
            disabled={!canApply || st.lines.length === 0}
            onClick={() => {
              apply.reset();
              setDialog("apply");
            }}
          >
            Áp dụng…
          </Button>
        </ActionBar>
        {dialog === "apply" && (
          <Confirm
            title={`Áp dụng phiên ${st.code}?`}
            tone="warn"
            onClose={() => {
              setDialog(null);
            }}
            footer={
              <>
                <Button
                  onClick={() => {
                    setDialog(null);
                  }}
                >
                  Quay lại
                </Button>
                <Button
                  variant="primary"
                  loading={apply.pending}
                  loadingLabel="Đang áp dụng"
                  onClick={() => {
                    void apply.run({ id: st.id, version: st.version }).then((r) => {
                      if (r.ok) {
                        setResult(r.data);
                        setData(r.data.stocktake);
                      } else {
                        setDialog(null);
                        void reload();
                      }
                    });
                  }}
                >
                  Áp dụng
                </Button>
              </>
            }
          >
            <p>{confirmText(st.lines)}</p>
            <p className="small muted">Phiên đã áp dụng không mở lại được. Đếm sai thì mở phiên mới.</p>
          </Confirm>
        )}
      </>
    );
  }

  const failing = scan.entries.filter((e) => e.status === "retrying" || e.status === "error").length;
  const askCancel = () => {
    cancel.reset();
    setDialog("cancel");
  };
  return (
    <>
      <PageHeader
        guide={STOCKTAKE_GUIDE}
        title={heading}
        crumbs={crumbs}
        status={<StatusChip tone="current">Đang mở</StatusChip>}
        meta={`Mở lúc ${shortTime(st.createdAt)} · ${String(scan.entries.length)} mã đã đếm · vẫn bán và giao bình thường`}
      />
      <div className="stk-stack">
        <div className="stk-grid">
          <ScanPanel scan={scan} nameOf={nameOf} canCount={canCount} />
          <CountedList scan={scan} nameOf={nameOf} canCount={canCount} />
        </div>
        {cancel.message !== null && <Notice tone="err" title={cancel.message} />}
      </div>
      <ActionBar
        note={
          failing > 0 ? `${String(failing)} mã chưa lưu được: xem chênh lệch dùng số đã lưu trên máy chủ` : undefined
        }
      >
        {canCount && !phone && (
          <Button variant="danger-line" onClick={askCancel}>
            Hủy phiên…
          </Button>
        )}
        {canCount && phone && (
          <ActionMenu label="Thao tác khác" items={[{ label: "Hủy phiên…", danger: true, onSelect: askCancel }]} />
        )}
        <Button
          variant="primary"
          onClick={() => {
            void scan.flush().then(async (ok) => {
              setUnsaved(!ok);
              await reload();
              setMode("preview");
            });
          }}
        >
          Xem chênh lệch
        </Button>
      </ActionBar>
      {dialog === "cancel" && (
        <Confirm
          title={`Hủy phiên ${st.code}?`}
          tone="danger"
          onClose={() => {
            setDialog(null);
          }}
          footer={
            <>
              <Button
                onClick={() => {
                  setDialog(null);
                }}
              >
                Quay lại
              </Button>
              <Button
                variant="danger"
                loading={cancel.pending}
                loadingLabel="Đang hủy"
                onClick={() => {
                  void cancel.run({ id: st.id, version: st.version }).then((r) => {
                    setDialog(null);
                    if (r.ok) setData(r.data);
                    else void reload();
                  });
                }}
              >
                Hủy phiên
              </Button>
            </>
          }
        >
          <p>{`Số đã đếm của ${String(scan.entries.length)} mã bỏ đi, Tồn không đổi.`}</p>
          <p className="small muted">Phiên đã hủy không mở lại được.</p>
        </Confirm>
      )}
    </>
  );
}

type Scan = ReturnType<typeof useBarcodeScan>;

/** Cột trái: ô quét to, hộp lỗi quét sai ngay dưới ô, mã vừa quét. */
function ScanPanel({ scan, nameOf, canCount }: { scan: Scan; nameOf: NameOf; canCount: boolean }) {
  const last = scan.last === null ? undefined : scan.entries.find((e) => e.variantId === scan.last?.variantId);
  const lastName = last === undefined ? undefined : nameOf(last.variantId);
  return (
    <div className="stk-stack">
      {canCount && (
        <div className="stk-scanbox">
          <Label htmlFor="stocktake-scan">Quét barcode hoặc gõ mã</Label>
          <Input
            id="stocktake-scan"
            className="stk-scan"
            placeholder="Quét hoặc gõ SKU rồi Enter"
            autoComplete="off"
            autoCapitalize="characters"
            enterKeyHint="done"
            // Máy quét dạng bàn phím gõ vào ô đang có focus.
            autoFocus
            maxLength={100}
            {...scan.input}
          />
        </div>
      )}
      {scan.notFound !== null && (
        <Notice tone="err" title={`Không thấy mã ${scan.notFound}.`}>
          Mã này không có trong danh mục. Kiểm lại tem, hoặc gõ SKU.
        </Notice>
      )}
      {scan.lookupError !== null && <Notice tone="err" title={scan.lookupError} />}
      {last !== undefined && scan.last !== null && (
        <div className="stk-last">
          <div className="stk-between">
            <span className="small muted">{`Vừa quét · ${scan.last.code}`}</span>
            <SaveState e={last} />
          </div>
          <div>
            <span className="stk-nm bold">{lastName?.productName ?? TEXT_NO_NAME}</span>
            <br />
            <span className="small">
              {lastName === undefined ? "" : `${lastName.color} · ${lastName.size} · ${lastName.sku}`}
            </span>
          </div>
          <div className="stk-between">
            <span className="stk-big">{last.counted}</span>
            <Stepper
              label="Số đếm"
              value={last.counted}
              onSet={(n) => {
                scan.setCount(last.variantId, n);
              }}
              onAdd={(d) => {
                scan.add(last.variantId, d);
              }}
            />
          </div>
          <p className="small muted">
            Quét cùng mã thêm lần nữa để cộng 1. Gõ số vào ô để sửa. Số được lưu khi ngừng quét chưa tới 1 giây.
          </p>
        </div>
      )}
    </div>
  );
}

/** Cột phải: danh sách đã đếm, mới quét lên đầu, có ô tìm chỉ lọc trên máy (S11). */
function CountedList({ scan, nameOf, canCount }: { scan: Scan; nameOf: NameOf; canCount: boolean }) {
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(SHOWN_STEP);
  const all = scan.entries;
  const hits = all.filter((e) => {
    const n = nameOf(e.variantId);
    return matchesQuery(q, [n?.sku, n?.productName, n?.color, n?.size]);
  });
  const rows = hits.slice(0, shown);
  const rest = hits.length - rows.length;
  return (
    <div className="stk-stack">
      <h2>{`Đã đếm (${String(all.length)})`}</h2>
      {all.length > 0 && (
        <SearchField
          label="Tìm trong đã đếm"
          placeholder="Tìm theo mã hoặc tên"
          onSearch={(v) => {
            setQ(v);
            setShown(SHOWN_STEP);
          }}
        />
      )}
      {all.length === 0 && <EmptyState title="Chưa đếm mã nào" text="Quét barcode đầu tiên để bắt đầu." />}
      {all.length > 0 && hits.length === 0 && <p className="muted">{`Không có mã nào khớp "${q.trim()}".`}</p>}
      {rows.length > 0 && (
        <div className="stk-lines">
          {rows.map((e) => {
            const n = nameOf(e.variantId);
            const sku = n?.sku ?? "";
            return (
              <div className="stk-line" key={e.variantId}>
                <div className="stk-line-main">
                  <span className="stk-sku">{sku}</span>
                  <span className="stk-nm stk-clamp">{n?.title ?? TEXT_NO_NAME}</span>
                  <SaveState e={e} />
                </div>
                {canCount ? (
                  <Stepper
                    label={`Số đếm ${sku}`}
                    value={e.counted}
                    onSet={(c) => {
                      scan.setCount(e.variantId, c);
                    }}
                    onAdd={(d) => {
                      scan.add(e.variantId, d);
                    }}
                  />
                ) : (
                  <span className="bold num">{e.counted}</span>
                )}
              </div>
            );
          })}
        </div>
      )}
      {rest > 0 && (
        <div className="stk-more">
          <span className="small muted">{`Mới quét lên đầu · ${String(rest)} mã nữa`}</span>
          <Button
            variant="text"
            onClick={() => {
              setShown((s) => s + SHOWN_STEP);
            }}
          >
            Hiện thêm
          </Button>
        </div>
      )}
    </div>
  );
}

const KIND_CHIP: Record<LineKind, { text: string; tone: Tone }> = {
  match: { text: "Không chỉnh", tone: "off" },
  over: { text: "Thừa", tone: "current" },
  under: { text: "Thiếu", tone: "attention" },
  short_held: { text: "Thiếu so với phần giữ", tone: "danger" },
};

function KindChip({ l }: { l: StocktakeLine }) {
  const k = KIND_CHIP[lineKind(l)];
  return <StatusChip tone={k.tone}>{k.text}</StatusChip>;
}

function LineName({ l, nameOf }: { l: StocktakeLine; nameOf: NameOf }) {
  const n = nameOf(l.variantId);
  return (
    <div className="stk-cell">
      <span className="stk-sku">{n?.sku ?? ""}</span>
      <Tip text={n?.title}>
        <span className="stk-nm stk-clamp">{n?.title ?? TEXT_NO_NAME}</span>
      </Tip>
    </div>
  );
}

// Chênh âm không tô đỏ: chip "Thiếu" (vàng) đã báo; đỏ chỉ cho "Thiếu so với phần giữ" (ux-0312).
const DELTA_CLS = "bold num";

/** Bảng một dòng mỗi mã lệch (điện thoại: thẻ). */
function DiffList({ rows, nameOf, phone }: { rows: readonly StocktakeLine[]; nameOf: NameOf; phone: boolean }) {
  if (rows.length === 0) return null;
  if (phone) {
    return (
      <div className="stk-lines">
        {rows.map((l) => (
          <div className="stk-card" key={l.variantId}>
            <div className="stk-between">
              <LineName l={l} nameOf={nameOf} />
              <KindChip l={l} />
            </div>
            <dl className="stk-nums">
              <div>
                <dt>Tồn</dt>
                <dd>{l.onHand}</dd>
              </div>
              <div>
                <dt>Đang giao</dt>
                <dd>{l.inTransit}</dd>
              </div>
              <div>
                <dt>Trên kệ theo sổ</dt>
                <dd>{l.expectedOnShelf}</dd>
              </div>
              <div>
                <dt>Đếm</dt>
                <dd>{l.counted}</dd>
              </div>
              <div>
                <dt>Chênh</dt>
                <dd className={DELTA_CLS}>{signedDelta(l.delta)}</dd>
              </div>
            </dl>
          </div>
        ))}
      </div>
    );
  }
  const columns: DataColumn<StocktakeLine>[] = [
    { key: "sku", header: "Mã", cell: (l) => <LineName l={l} nameOf={nameOf} /> },
    { key: "onHand", header: "Tồn", align: "right", cell: (l) => <span className="num">{l.onHand}</span> },
    { key: "inTransit", header: "Đang giao", align: "right", cell: (l) => <span className="num">{l.inTransit}</span> },
    {
      key: "expected",
      header: "Trên kệ theo sổ",
      align: "right",
      cell: (l) => <span className="num">{l.expectedOnShelf}</span>,
    },
    { key: "counted", header: "Đếm", align: "right", cell: (l) => <span className="num">{l.counted}</span> },
    {
      key: "delta",
      header: "Chênh",
      align: "right",
      cell: (l) => <span className={DELTA_CLS}>{signedDelta(l.delta)}</span>,
    },
    { key: "kind", header: "Kết quả", cell: (l) => <KindChip l={l} /> },
  ];
  return <DataTable caption="Mã lệch sổ" columns={columns} rows={rows} rowKey={(l) => l.variantId} />;
}

/** Mã khớp sổ gom một dòng gập (S12); mã khớp mà còn hàng đang giao vẫn ghi rõ "Tồn 10, đang giao 3" (KH05). */
function MatchedFold({ lines, nameOf }: { lines: readonly StocktakeLine[]; nameOf: NameOf }) {
  return (
    <Collapsible className="stk-fold">
      <CollapsibleTrigger asChild>
        <ShadButton
          variant="ghost"
          className="group/fold h-auto min-h-tap justify-start gap-1 px-0 hover:bg-transparent aria-expanded:bg-transparent active:not-aria-[haspopup]:translate-y-0 py-2 font-medium text-label hover:text-label aria-expanded:text-label"
        >
          {`${String(lines.length)} mã khớp sổ · Không chỉnh`}
          <ChevronDownIcon aria-hidden="true" className="transition-transform group-aria-expanded/fold:rotate-180" />
        </ShadButton>
      </CollapsibleTrigger>
      <CollapsibleContent forceMount className="data-[state=closed]:hidden">
        <div className="stk-lines">
          {lines.map((l) => (
            <div className="stk-line" key={l.variantId}>
              <LineName l={l} nameOf={nameOf} />
              <span className="small muted">
                {l.inTransit > 0
                  ? `Tồn ${String(l.onHand)}, đang giao ${String(l.inTransit)}`
                  : `Đếm ${String(l.counted)}`}
              </span>
            </div>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Applied(p: { st: Stocktake; result: ApplyStocktakeResult | null; nameOf: NameOf }) {
  const adjusted = p.result?.adjusted ?? p.st.lines.filter((l) => l.delta !== 0).length;
  const matched = p.st.lines.length - adjusted;
  const shortages = p.result?.shortages ?? [];
  return (
    <div className="stk-stack">
      <Notice tone="ok" title={`Đã áp dụng ${p.st.code}.`}>
        {`${String(adjusted)} mã đã chỉnh, ${String(matched)} mã khớp.`}
        {p.st.appliedAt !== undefined && ` Áp dụng lúc ${shortTime(p.st.appliedAt)}.`}
      </Notice>
      {shortages.length > 0 && (
        <Notice tone="warn" title={`Thiếu so với phần giữ (${String(shortages.length)})`}>
          <span className="stk-lines">
            {shortages.map((s) => {
              const n = p.nameOf(s.variantId);
              return (
                <span className="stk-line" key={s.variantId}>
                  <span className="stk-cell">
                    <span className="stk-sku">{n?.sku ?? ""}</span>
                    <span className="stk-nm">{n?.title ?? TEXT_NO_NAME}</span>
                    {s.orders.length > 0 && (
                      <span className="small">
                        {`Đơn đang giữ: ${s.orders.map((o) => `${o.orderCode} (${String(o.quantity)})`).join(", ")}`}
                      </span>
                    )}
                  </span>
                  <span className="bold err-text num">{signedDelta(s.available)}</span>
                </span>
              );
            })}
          </span>
          <span className="small stk-block">
            Đã gửi một cảnh báo thường (chỉ ghi mã phiên và số mã thiếu). Hãng lấy hàng của các đơn đang giữ sẽ bị chặn
            tới khi điều chỉnh tồn, đổi kho hoặc hủy đơn.
          </span>
        </Notice>
      )}
      <div className="stk-back">
        <Button variant="secondary" to="/kho/ton">
          Xem ở Tồn kho
        </Button>
      </div>
    </div>
  );
}
