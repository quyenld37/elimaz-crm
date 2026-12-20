// Màn Kho — kiểm kho (kế hoạch M1 Task 329, Task 641; Task 729 làm lại trên khung). Đếm hàng đang nằm trên kệ: quét
// barcode hoặc gõ SKU, số lưu sau 800 ms (useBarcodeScan); xem trước chênh lệch do máy chủ tính (trên kệ theo sổ = Tồn −
// Đang giao); áp dụng chỉ sửa Tồn, không đụng phần giữ (Q8, KH05, KH07).
// Máy này nhớ phiên đang mở của từng kho (localStorage) và mỗi phiên có đường dẫn riêng (docs/tasks/task-329.md,
// Quyết định 1). Task 729: "Các lần kiểm" phân trang theo con trỏ thay 10 dòng; bỏ nút hướng dẫn (khung chưa có).
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  applyStocktake,
  cancelStocktake,
  getStocktake,
  listBalances,
  listStocktakes,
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
import { ApiError, listState, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Code,
  ConfirmDialog,
  DataTable,
  EmptyBlock,
  ErrorBlock,
  ErrorLine,
  LoadingLines,
  Num,
  OneLine,
  PageHeader,
  Section,
  StatusBadge,
  formatDateTime,
  useCursorPages,
  useIsNarrow,
  type Column,
  type Hue,
} from "../../shared/khung";
import { useInventoryPerms, useWarehouses } from "./inventoryData";
import { ActionBar, CountStepper, WarehouseField, WarehouseGate } from "./parts";
import {
  canAt,
  confirmText,
  lineKind,
  matchHit,
  matchesQuery,
  preview,
  signedDelta,
  totals,
  type LineKind,
} from "./stocktakeRules";
import { useBarcodeScan, type SaveStatus, type ScanEntry } from "./useBarcodeScan";

export const TEXT_NO_COUNT_WAREHOUSE = "Bạn chưa được kiểm kho nào";
const PERM_COUNT = "inventory.stocktake";
const PERM_APPLY = "inventory.stocktake.apply";
const PERM_OPENING = "inventory.stocktake.opening";
/** Đọc tên mã của dòng đếm từ máy khác: tối đa bấy nhiêu trang Tồn kho (100 dòng một trang). */
const NAME_PAGES = 20;
const NAME_PAGE_SIZE = 100;
/** Danh sách đã đếm hiện bấy nhiêu mã một lần; "Hiện thêm" mở thêm bấy nhiêu. */
const SHOWN_STEP = 50;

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

/** Ba bước giải thích ngắn trên đầu màn bắt đầu (mockup ux-1612 chốt 16/12). */
const HOW_TO = [
  ["Chọn kho, bắt đầu", "trong lúc kiểm vẫn bán, giao bình thường"],
  ["Quét hoặc gõ số đếm", "điện thoại quét barcode, hoặc gõ số"],
  ["Xem chênh lệch, ghi sổ", "thiếu, thừa thành một phiếu kiểm kho"],
] as const;

function HowTo() {
  return (
    <ol aria-label="Các bước kiểm kho" className="grid gap-2 sm:grid-cols-3">
      {HOW_TO.map(([t, sub], i) => (
        <li key={t} className="flex min-w-0 items-start gap-2 rounded-lg border bg-card p-3">
          <span
            aria-hidden="true"
            className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold"
          >
            {i + 1}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="font-medium">{t}</span>
            <span className="text-sm text-muted-foreground">{sub}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Chữ cột "Chênh lệch" của một lần kiểm: đang kiểm, đã hủy, khớp, hay ±N cái (N mã chênh). */
export function diffText(s: StocktakeSummary): { label: string; hue: Hue } {
  if (s.status === "open") return { label: "đang kiểm", hue: "blue" };
  if (s.status === "cancelled") return { label: "đã hủy", hue: "gray" };
  if (s.linesDiff === 0) return { label: "khớp", hue: "green" };
  return { label: `${signedDelta(s.unitsDelta)} cái · ${String(s.linesDiff)} mã chênh`, hue: "amber" };
}

/** Khung "Các lần kiểm gần đây" (mockup ux-1612, Task 695): mới nhất trước, của các kho người xem được đọc. */
function RecentStocktakes({ warehouses }: { warehouses: readonly Warehouse[] }) {
  const pages = useCursorPages("kiem-kho");
  const query = { limit: pages.size, ...pages.cursorQuery };
  const list = useQuery({
    queryKey: queryKey(TOPICS.balance, "stocktakes", query),
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listStocktakes({ query })),
  });
  const rows = list.data?.items ?? [];
  const whName = (id: string) => warehouses.find((w) => w.id === id)?.name ?? "—";
  const who = (s: StocktakeSummary) =>
    `${formatDateTime(s.appliedAt ?? s.createdAt)}${s.startedBy === undefined ? "" : ` · ${s.startedBy.name}`}`;
  const code = (s: StocktakeSummary) => (
    <Link className="font-medium text-primary hover:underline" to={`/kho/kiem-kho/${s.id}`}>
      {s.code}
    </Link>
  );
  const diff = (s: StocktakeSummary) => {
    const d = diffText(s);
    return <StatusBadge hue={d.hue}>{d.label}</StatusBadge>;
  };
  const columns: Column<StocktakeSummary>[] = [
    {
      key: "code",
      header: "Lần kiểm",
      cell: (s) => (
        <span className="flex min-w-0 flex-col">
          {code(s)}
          <OneLine className="text-sm text-muted-foreground" text={who(s)} />
        </span>
      ),
    },
    { key: "wh", header: "Kho", cell: (s) => <OneLine text={whName(s.warehouseId)} /> },
    { key: "lines", header: "Mã đã đếm", align: "right", cell: (s) => <Num value={s.linesCounted} /> },
    { key: "diff", header: "Chênh lệch", cell: diff },
  ];
  return (
    <Section title="Các lần kiểm gần đây">
      <DataTable
        columns={columns}
        rows={rows}
        rowId={(s) => s.id}
        noun="lần kiểm"
        state={listState(list)}
        onRetry={() => void list.refetch()}
        {...(list.error instanceof ApiError ? { requestId: list.error.requestId } : {})}
        empty={{ title: "Chưa có lần kiểm nào", text: "Lần kiểm đầu tiên sẽ hiện ở đây." }}
        card={(s) => (
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              {code(s)}
              {diff(s)}
            </div>
            <OneLine className="text-sm text-muted-foreground" text={`${whName(s.warehouseId)} · ${who(s)}`} />
            <span className="text-sm">{`${String(s.linesCounted)} mã đã đếm`}</span>
          </div>
        )}
        pager={pages.pager(list, rows.length)}
      />
    </Section>
  );
}

/** Màn bắt đầu: chọn kho, bắt đầu phiên; phiên đang mở của kho (nếu máy này biết) → Vào phiên. */
export function StocktakeStart() {
  const perms = useInventoryPerms();
  const warehouses = useWarehouses();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [picked, setPicked] = useState<string | null>(null);
  const [busyAt, setBusyAt] = useState<string | null>(null);
  const grants = perms.grants;
  const options = useMemo(
    () => (warehouses.data ?? []).filter((w) => w.status === "active" && canAt(grants, PERM_COUNT, w.id)),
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
  const begin = (id: string) => {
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
  };
  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:p-6">
      <PageHeader title="Kiểm kho" aside="Đếm hàng thật, so với số trên máy, ghi sổ phần chênh" />
      <WarehouseGate
        loading={!perms.loaded || warehouses.isPending}
        error={warehouses.error}
        hasWarehouse={wh !== undefined}
        onRetry={() => void warehouses.refetch()}
        emptyTitle={TEXT_NO_COUNT_WAREHOUSE}
        emptyText="Nhờ Chủ shop gán vai trò có quyền kiểm kho."
      />
      {wh !== undefined && (
        <>
          <HowTo />
          <div className="grid min-w-0 gap-4 lg:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-3">
              <Section title="Bắt đầu phiên kiểm">
                <div className="flex flex-col gap-3">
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
                      aria-label={`Bắt đầu kiểm ${wh.name}`}
                      disabled={start.pending}
                      onClick={() => {
                        begin(wh.id);
                      }}
                    >
                      {start.pending ? "Đang bắt đầu…" : "Bắt đầu kiểm"}
                    </Button>
                  </div>
                  <p className="text-sm text-muted-foreground">Mỗi kho chỉ một phiên mở.</p>
                  {/* S13: mở sổ là việc làm một lần, chỉ là liên kết nhỏ và chỉ hiện khi có quyền mở sổ kho này (HV01). */}
                  {canAt(grants, PERM_OPENING, wh.id) && (
                    <p className="text-sm">
                      <span className="text-muted-foreground">Kho mới chưa có tồn? </span>
                      <Link className="text-primary hover:underline" to={`/kho/mo-so?kho=${wh.id}`}>
                        Mở sổ kho này
                      </Link>
                    </p>
                  )}
                </div>
              </Section>
              {start.message !== null && <ErrorLine text={start.message} />}
              {open !== undefined && (
                <Alert>
                  <AlertTitle>{`${wh.name} đang có phiên ${open.code}`}</AlertTitle>
                  <AlertDescription>
                    <p>{`mở lúc ${formatDateTime(open.createdAt)}. Mọi người cùng đếm vào một phiên.`}</p>
                    <Button size="sm" variant="outline" asChild>
                      <Link to={`/kho/kiem-kho/${open.id}`}>{`Vào phiên ${open.code}`}</Link>
                    </Button>
                  </AlertDescription>
                </Alert>
              )}
              {open === undefined && busyAt === wh.id && (
                <Alert>
                  <AlertTitle>{`${wh.name} đang có phiên kiểm chưa xong.`}</AlertTitle>
                  <AlertDescription>
                    Mọi người cùng đếm vào một phiên: nhờ người mở gửi đường dẫn phiên.
                  </AlertDescription>
                </Alert>
              )}
            </div>
            <div className="min-w-0 lg:col-span-2">
              <RecentStocktakes warehouses={warehouses.data ?? []} />
            </div>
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

const nameFrom = (h: { sku: string; productName: string; color: string; size: string }): VariantName => ({
  sku: h.sku,
  title: `${h.productName} · ${h.color} · ${h.size}`,
  productName: h.productName,
  color: h.color,
  size: h.size,
});

/** Tên mã của các dòng: từ kết quả quét trên máy này, còn thiếu thì đọc Tồn kho của kho theo trang. */
function useNames(warehouseId: string | undefined, entries: readonly ScanEntry[]) {
  const fromScan = new Map<string, VariantName>();
  for (const e of entries) if (e.hit !== null) fromScan.set(e.variantId, nameFrom(e.hit));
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
        for (const b of page.items) if (want.has(b.variantId)) found.set(b.variantId, nameFrom(b));
        cursor = page.nextCursor;
        if (cursor === undefined) break;
      }
      return found;
    },
  });
  return (variantId: string): VariantName | undefined => fromScan.get(variantId) ?? balances.data?.get(variantId);
}

type NameOf = (variantId: string) => VariantName | undefined;

const STATUS_TEXT: Record<Exclude<SaveStatus, "error" | "saved">, { text: string; cls: string }> = {
  pending: { text: "Đang lưu…", cls: "text-muted-foreground" },
  saving: { text: "Đang lưu…", cls: "text-muted-foreground" },
  retrying: { text: "Chưa lưu được, đang thử lại", cls: "text-destructive" },
};

function SaveState({ e }: { e: ScanEntry }) {
  if (e.status === "error") return <span className="text-sm text-destructive">{e.message}</span>;
  // Đã lưu là trạng thái bình thường: chỉ đọc cho trình đọc màn hình, không lặp chữ ở mọi dòng.
  if (e.status === "saved") return <span className="sr-only">Đã lưu</span>;
  const s = STATUS_TEXT[e.status];
  return <span className={`text-sm ${s.cls}`}>{s.text}</span>;
}

/** Phiên kiểm: đếm, chênh lệch, xác nhận áp dụng, đã áp dụng, không có quyền áp dụng, đã hủy. */
export function StocktakeSession() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const perms = useInventoryPerms();
  const warehouses = useWarehouses();
  const st = useQuery({ queryKey: stocktakeKey(id), queryFn: () => unwrap(getStocktake({ path: { id } })) });
  useEffect(() => {
    if (st.data !== undefined) remember(st.data);
  }, [st.data]);
  const back = (
    <div>
      <Button variant="outline" asChild>
        <Link to="/kho/kiem-kho">Về Kiểm kho</Link>
      </Button>
    </div>
  );
  let body;
  if (st.data !== undefined) {
    const data = st.data;
    body = (
      <Session
        key={data.id}
        st={data}
        grants={perms.grants}
        warehouse={warehouses.data?.find((w) => w.id === data.warehouseId)}
        reload={async () => (await st.refetch()).data}
        setData={(s) => {
          qc.setQueryData(stocktakeKey(s.id), s);
        }}
      />
    );
  } else if (st.isError) {
    const e = st.error;
    body = (
      <>
        {e instanceof ApiError && e.status === 404 ? (
          <EmptyBlock title="Không tìm thấy phiên kiểm kho" text="Phiên có thể ở kho bạn chưa được xem." />
        ) : (
          <ErrorBlock
            what="phiên kiểm kho"
            {...(e instanceof ApiError ? { requestId: e.requestId } : {})}
            onRetry={() => void st.refetch()}
          />
        )}
        {back}
      </>
    );
  } else {
    body = <LoadingLines />;
  }
  return <div className="flex min-w-0 flex-col gap-4 p-4 pb-24 md:p-6 md:pb-24">{body}</div>;
}

interface SessionProps {
  st: Stocktake;
  grants: readonly Grant[];
  warehouse: Warehouse | undefined;
  reload: () => Promise<Stocktake | undefined>;
  setData: (s: Stocktake) => void;
}

function Session({ st, grants, warehouse, reload, setData }: SessionProps) {
  const [mode, setMode] = useState<"count" | "preview">("count");
  const [dialog, setDialog] = useState<"apply" | "cancel" | null>(null);
  const [result, setResult] = useState<ApplyStocktakeResult | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const phone = useIsNarrow();
  const canCount = canAt(grants, PERM_COUNT, st.warehouseId);
  const canApply = canAt(grants, PERM_APPLY, st.warehouseId);
  const whName = warehouse?.name ?? "";
  const heading = whName === "" ? st.code : `${whName} · ${st.code}`;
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
  const backLink = (
    <Button variant="outline" size="sm" asChild>
      <Link to="/kho/kiem-kho">Kiểm kho</Link>
    </Button>
  );

  if (st.status === "cancelled") {
    return (
      <>
        <PageHeader title={heading} aside={<StatusBadge hue="gray">Đã hủy</StatusBadge>} actions={backLink} />
        <Alert>
          <AlertTitle>{`Phiên ${st.code} đã hủy.`}</AlertTitle>
          <AlertDescription>Tồn không đổi.</AlertDescription>
        </Alert>
        <div>
          <Button variant="outline" asChild>
            <Link to="/kho/kiem-kho">Mở phiên mới</Link>
          </Button>
        </div>
      </>
    );
  }
  if (st.status === "applied") {
    return (
      <>
        <PageHeader title={heading} aside={<StatusBadge hue="green">Đã áp dụng</StatusBadge>} actions={backLink} />
        <Applied st={st} result={result} nameOf={nameOf} />
      </>
    );
  }
  if (mode === "preview") {
    const p = preview(st.lines);
    const t = totals(st.lines);
    return (
      <>
        <PageHeader title={`Chênh lệch · ${st.code}`} aside={whName} actions={backLink} />
        <p className="text-sm text-muted-foreground">
          Trên kệ theo sổ = Tồn − Đang giao, chụp lúc đếm từng mã. Áp dụng chỉ sửa Tồn; hàng đang giữ cho đơn và các đơn
          không bị đổi.
        </p>
        {unsaved && (
          <ErrorLine text="Còn mã chưa lưu được. Xem trước dùng số đã lưu trên máy chủ; quay lại Đếm tiếp để sửa." />
        )}
        {st.lines.length === 0 ? (
          <EmptyBlock title="Chưa đếm mã nào" text="Quét barcode đầu tiên để bắt đầu." />
        ) : (
          <>
            <dl aria-label="Tóm tắt chênh lệch" className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <Tile label="Khớp sổ" value={`${String(t.matched)} mã`} sub="không chỉnh" />
              <Tile label="Thừa" value={`${String(t.over.codes)} mã`} sub={`${signedDelta(t.over.units)} cái`} />
              <Tile
                label="Thiếu"
                value={`${String(t.under.codes)} mã`}
                sub={t.under.units === 0 ? "0 cái" : `${signedDelta(-t.under.units)} cái`}
              />
              <Tile
                label="Thiếu so với phần giữ"
                value={`${String(t.shortHeld)} mã`}
                sub="sau khi áp dụng"
                alert={t.shortHeld > 0}
              />
            </dl>
            {p.shortHeld.length > 0 && (
              <Alert>
                <AlertTitle>{`${String(p.shortHeld.length)} mã sẽ thiếu so với hàng đã giữ cho đơn.`}</AlertTitle>
                <AlertDescription>
                  {p.shortHeld
                    .map(
                      (l) =>
                        `${nameOf(l.variantId)?.sku ?? ""}: đang giữ ${String(l.held)}, đếm được ${String(l.counted)} → có thể bán ${signedDelta(l.availableAfter)}.`,
                    )
                    .join(" ")}{" "}
                  Các đơn vẫn giữ hàng; sau khi áp dụng hệ thống gửi một cảnh báo thường và mã này hiện ở lọc "Thiếu so
                  với phần giữ".
                </AlertDescription>
              </Alert>
            )}
            <DiffList rows={p.rows} nameOf={nameOf} />
            {p.matched.length > 0 && <MatchedFold lines={p.matched} nameOf={nameOf} />}
          </>
        )}
        {apply.message !== null && <ErrorLine text={apply.message} />}
        {!canApply && (
          <Alert>
            <AlertTitle>Cần quyền áp dụng kiểm kho (Chủ hoặc Quản lý).</AlertTitle>
            <AlertDescription>{`Đếm xong thì báo người duyệt vào phiên ${st.code}.`}</AlertDescription>
          </Alert>
        )}
        <ActionBar
          note={
            p.changed.length === 0
              ? "Không mã nào lệch sổ."
              : `Sửa Tồn của ${String(p.changed.length)} mã. ${String(p.matched.length)} mã khớp không đổi.`
          }
        >
          <Button
            variant="outline"
            onClick={() => {
              setMode("count");
            }}
          >
            Đếm tiếp
          </Button>
          <Button
            disabled={!canApply || st.lines.length === 0}
            onClick={() => {
              apply.reset();
              setDialog("apply");
            }}
          >
            Áp dụng…
          </Button>
        </ActionBar>
        <ConfirmDialog
          open={dialog === "apply"}
          onOpenChange={(o) => {
            if (!o) setDialog(null);
          }}
          title={`Áp dụng phiên ${st.code}?`}
          text={`${confirmText(st.lines)} Phiên đã áp dụng không mở lại được. Đếm sai thì mở phiên mới.`}
          confirmLabel="Áp dụng"
          cancelLabel="Quay lại"
          danger={false}
          busy={apply.pending}
          onConfirm={() => {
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
        />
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
        title={heading}
        aside={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge hue="blue">Đang mở</StatusBadge>
            <span>{`Mở lúc ${formatDateTime(st.createdAt)} · ${String(scan.entries.length)} mã đã đếm · vẫn bán và giao bình thường`}</span>
          </span>
        }
        actions={backLink}
      />
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <ScanPanel scan={scan} nameOf={nameOf} canCount={canCount} />
        <CountedList scan={scan} nameOf={nameOf} canCount={canCount} />
      </div>
      {cancel.message !== null && <ErrorLine text={cancel.message} />}
      <ActionBar
        {...(failing > 0
          ? { note: `${String(failing)} mã chưa lưu được: xem chênh lệch dùng số đã lưu trên máy chủ` }
          : {})}
      >
        {canCount && !phone && (
          <Button variant="outline" className="text-destructive" onClick={askCancel}>
            Hủy phiên…
          </Button>
        )}
        {canCount && phone && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">Thao tác khác</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem variant="destructive" onSelect={askCancel}>
                Hủy phiên…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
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
      <ConfirmDialog
        open={dialog === "cancel"}
        onOpenChange={(o) => {
          if (!o) setDialog(null);
        }}
        title={`Hủy phiên ${st.code}?`}
        text={`Số đã đếm của ${String(scan.entries.length)} mã bỏ đi, Tồn không đổi. Phiên đã hủy không mở lại được.`}
        confirmLabel="Hủy phiên"
        cancelLabel="Quay lại"
        busy={cancel.pending}
        onConfirm={() => {
          void cancel.run({ id: st.id, version: st.version }).then((r) => {
            setDialog(null);
            if (r.ok) setData(r.data);
            else void reload();
          });
        }}
      />
    </>
  );
}

function Tile(p: { label: string; value: string; sub: string; alert?: boolean }) {
  return (
    <div className={`flex min-w-0 flex-col rounded-lg border p-3 ${p.alert === true ? "border-destructive" : ""}`}>
      <dt className="text-sm text-muted-foreground">{p.label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{p.value}</dd>
      <dd className="text-sm text-muted-foreground">{p.sub}</dd>
    </div>
  );
}

type Scan = ReturnType<typeof useBarcodeScan>;

/** Cột trái: ô quét to, lỗi quét sai ngay dưới ô, mã vừa quét. */
function ScanPanel({ scan, nameOf, canCount }: { scan: Scan; nameOf: NameOf; canCount: boolean }) {
  const last = scan.last === null ? undefined : scan.entries.find((e) => e.variantId === scan.last?.variantId);
  const lastName = last === undefined ? undefined : nameOf(last.variantId);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {canCount && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="stocktake-scan">Quét barcode hoặc gõ mã</Label>
          <Input
            id="stocktake-scan"
            className="h-12 text-lg"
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
        <ErrorLine
          text={`Không thấy mã ${scan.notFound}. Mã này không có trong danh mục. Kiểm lại tem, hoặc gõ SKU.`}
        />
      )}
      {scan.lookupError !== null && <ErrorLine text={scan.lookupError} />}
      {last !== undefined && scan.last !== null && (
        <section aria-label="Mã vừa quét" className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <OneLine className="text-sm text-muted-foreground" text={`Vừa quét · ${scan.last.code}`} />
            <SaveState e={last} />
          </div>
          <div className="flex min-w-0 flex-col">
            <OneLine className="font-medium" text={lastName?.productName ?? TEXT_NO_NAME} />
            {lastName !== undefined && (
              <OneLine className="text-sm" text={`${lastName.color} · ${lastName.size} · ${lastName.sku}`} />
            )}
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-3xl font-semibold tabular-nums">{last.counted}</span>
            <CountStepper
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
          <p className="text-sm text-muted-foreground">
            Quét cùng mã thêm lần nữa để cộng 1. Gõ số vào ô để sửa. Số được lưu khi ngừng quét chưa tới 1 giây.
          </p>
        </section>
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
    <Section title={`Đã đếm (${String(all.length)})`}>
      <div className="flex min-w-0 flex-col gap-3">
        {all.length > 0 && (
          <Input
            type="search"
            aria-label="Tìm trong đã đếm"
            placeholder="Tìm theo mã hoặc tên"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setShown(SHOWN_STEP);
            }}
          />
        )}
        {all.length === 0 && <EmptyBlock title="Chưa đếm mã nào" text="Quét barcode đầu tiên để bắt đầu." />}
        {all.length > 0 && hits.length === 0 && (
          <p className="text-muted-foreground">{`Không có mã nào khớp "${q.trim()}".`}</p>
        )}
        {rows.length > 0 && (
          <ul aria-label="Mã đã đếm" className="flex min-w-0 flex-col divide-y">
            {rows.map((e) => {
              const n = nameOf(e.variantId);
              const sku = n?.sku ?? "";
              return (
                <li className="flex min-w-0 items-center gap-3 py-2" key={e.variantId}>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <Code cut>{sku}</Code>
                    <OneLine className="text-sm" text={n?.title ?? TEXT_NO_NAME} />
                    <SaveState e={e} />
                  </div>
                  {canCount ? (
                    <CountStepper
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
                    <span className="font-semibold tabular-nums">{e.counted}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {rest > 0 && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">{`Mới quét lên đầu · ${String(rest)} mã nữa`}</span>
            <Button
              variant="link"
              onClick={() => {
                setShown((s) => s + SHOWN_STEP);
              }}
            >
              Hiện thêm
            </Button>
          </div>
        )}
      </div>
    </Section>
  );
}

const KIND_CHIP: Record<LineKind, { text: string; hue: Hue }> = {
  match: { text: "Không chỉnh", hue: "gray" },
  over: { text: "Thừa", hue: "blue" },
  under: { text: "Thiếu", hue: "amber" },
  short_held: { text: "Thiếu so với phần giữ", hue: "red" },
};

function KindChip({ l }: { l: StocktakeLine }) {
  const k = KIND_CHIP[lineKind(l)];
  return <StatusBadge hue={k.hue}>{k.text}</StatusBadge>;
}

function LineName({ l, nameOf }: { l: StocktakeLine; nameOf: NameOf }) {
  const n = nameOf(l.variantId);
  return (
    <span className="flex min-w-0 flex-col">
      <Code cut>{n?.sku ?? ""}</Code>
      <OneLine className="text-sm" text={n?.title ?? TEXT_NO_NAME} />
    </span>
  );
}

/** Bảng một dòng mỗi mã lệch (điện thoại: thẻ). Chênh âm không tô đỏ: chip "Thiếu" đã báo (ux-0312). */
function DiffList({ rows, nameOf }: { rows: readonly StocktakeLine[]; nameOf: NameOf }) {
  if (rows.length === 0) return null;
  const num = (n: number) => <Num value={n} />;
  const columns: Column<StocktakeLine>[] = [
    { key: "sku", header: "Mã", cell: (l) => <LineName l={l} nameOf={nameOf} /> },
    { key: "onHand", header: "Tồn", align: "right", cell: (l) => num(l.onHand) },
    { key: "inTransit", header: "Đang giao", align: "right", cell: (l) => num(l.inTransit) },
    { key: "expected", header: "Trên kệ theo sổ", align: "right", cell: (l) => num(l.expectedOnShelf) },
    { key: "counted", header: "Đếm", align: "right", cell: (l) => num(l.counted) },
    {
      key: "delta",
      header: "Chênh",
      align: "right",
      cell: (l) => <span className="font-semibold tabular-nums">{signedDelta(l.delta)}</span>,
    },
    { key: "kind", header: "Kết quả", cell: (l) => <KindChip l={l} /> },
  ];
  return (
    <Section title="Mã lệch sổ" aside={`${String(rows.length)} mã, xếp thiếu so với phần giữ trước`}>
      <DataTable
        columns={columns}
        rows={rows}
        rowId={(l) => l.variantId}
        noun="mã"
        card={(l) => (
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <LineName l={l} nameOf={nameOf} />
              <KindChip l={l} />
            </div>
            <dl className="grid grid-cols-3 gap-1 text-sm">
              {(
                [
                  ["Tồn", String(l.onHand)],
                  ["Đang giao", String(l.inTransit)],
                  ["Trên kệ theo sổ", String(l.expectedOnShelf)],
                  ["Đếm", String(l.counted)],
                  ["Chênh", signedDelta(l.delta)],
                ] satisfies [string, string][]
              ).map(([k, v]) => (
                <div key={k} className="flex min-w-0 flex-col">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="font-medium tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        pager={{
          page: 0,
          pageSize: 100,
          total: rows.length,
          hasNext: false,
          onPage: () => undefined,
          onPageSize: () => undefined,
        }}
      />
    </Section>
  );
}

/** Mã khớp sổ gom một dòng gập (S12); mã khớp mà còn hàng đang giao vẫn ghi rõ "Tồn 10, đang giao 3" (KH05). */
function MatchedFold({ lines, nameOf }: { lines: readonly StocktakeLine[]; nameOf: NameOf }) {
  return (
    <Collapsible>
      <CollapsibleTrigger asChild>
        <Button variant="ghost" className="group/fold px-0">
          {`${String(lines.length)} mã khớp sổ · Không chỉnh`}
          <ChevronDown className="transition-transform group-aria-expanded/fold:rotate-180" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent forceMount className="data-[state=closed]:hidden">
        <ul className="flex min-w-0 flex-col divide-y">
          {lines.map((l) => (
            <li className="flex min-w-0 items-center justify-between gap-3 py-2" key={l.variantId}>
              <LineName l={l} nameOf={nameOf} />
              <span className="shrink-0 text-sm text-muted-foreground">
                {l.inTransit > 0
                  ? `Tồn ${String(l.onHand)}, đang giao ${String(l.inTransit)}`
                  : `Đếm ${String(l.counted)}`}
              </span>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Applied(p: { st: Stocktake; result: ApplyStocktakeResult | null; nameOf: NameOf }) {
  const adjusted = p.result?.adjusted ?? p.st.lines.filter((l) => l.delta !== 0).length;
  const matched = p.st.lines.length - adjusted;
  const shortages = p.result?.shortages ?? [];
  return (
    <>
      <Alert>
        <AlertTitle>{`Đã áp dụng ${p.st.code}.`}</AlertTitle>
        <AlertDescription>
          {`${String(adjusted)} mã đã chỉnh, ${String(matched)} mã khớp.`}
          {p.st.appliedAt !== undefined && ` Áp dụng lúc ${formatDateTime(p.st.appliedAt)}.`}
        </AlertDescription>
      </Alert>
      {shortages.length > 0 && (
        <Section title={`Thiếu so với phần giữ (${String(shortages.length)})`}>
          <ul className="flex min-w-0 flex-col divide-y">
            {shortages.map((s) => {
              const n = p.nameOf(s.variantId);
              return (
                <li className="flex min-w-0 items-center justify-between gap-3 py-2" key={s.variantId}>
                  <span className="flex min-w-0 flex-col">
                    <Code cut>{n?.sku ?? ""}</Code>
                    <OneLine className="text-sm" text={n?.title ?? TEXT_NO_NAME} />
                    {s.orders.length > 0 && (
                      <span className="text-sm wrap-anywhere">
                        {`Đơn đang giữ: ${s.orders.map((o) => `${o.orderCode} (${String(o.quantity)})`).join(", ")}`}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-semibold text-destructive tabular-nums">
                    {signedDelta(s.available)}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-sm text-muted-foreground">
            Đã gửi một cảnh báo thường (chỉ ghi mã phiên và số mã thiếu). Hãng lấy hàng của các đơn đang giữ sẽ bị chặn
            tới khi điều chỉnh tồn, đổi kho hoặc hủy đơn.
          </p>
        </Section>
      )}
      <div>
        <Button variant="outline" asChild>
          <Link to="/kho/ton">Xem ở Tồn kho</Link>
        </Button>
      </div>
    </>
  );
}
