// Màn Kho — Kiểm kho mở sổ (kế hoạch M7 Task 273; Task 641; Task 729 làm lại trên khung). Đếm toàn bộ hàng của một kho
// CHƯA có tồn để làm số tồn đầu tiên; đăng xong tồn mỗi mã bằng đúng số đếm. Máy chủ giữ mọi luật (kho trống, đủ mã, đăng
// một lần, khóa); màn chỉ hiện đúng điều máy chủ báo.
//   OpeningStart   /kho/mo-so       chọn kho, tạo phiên
//   OpeningSession /kho/mo-so/:id   đếm (băng mất mạng, tiến độ, quét, Nhập 0, Excel trong khung bên S21), đăng, kiểm lại
// Task 729: nút Đăng khóa thì lý do hiện thành chữ cạnh thanh nút (khung chưa có chú thích nút khóa).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import {
  cancelStocktake,
  checkOpeningStocktake,
  createOpeningStocktake,
  getOpeningStocktake,
  getStocktake,
  listOpeningStocktakes,
  postOpeningStocktake,
  recordStocktakeCount,
  searchVariants,
  type OpeningCheckResult,
  type OpeningMismatch,
  type OpeningStocktake,
  type Warehouse,
} from "../../../api";
import { ApiError, errorMessage, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  Code,
  ConfirmDialog,
  DataTable,
  ErrorBlock,
  ErrorLine,
  ForbiddenBlock,
  LoadingLines,
  Num,
  PageHeader,
  Section,
  StatusBadge,
  formatCount,
  formatDateTime,
  useIsNarrow,
  type Column,
} from "../../../shared/khung";
import { useInventoryPerms, useWarehouses } from "../inventoryData";
import { ActionBar, WarehouseField, WarehouseGate } from "../parts";
import { canAt, matchHit } from "../stocktakeRules";
import { CountImport } from "./CountImport";
import { canPost, postBlockedReason, remaining } from "./openingRules";
import { OfflineScans, RecentScans, ScanPanel, useScanSession } from "./ScanCounter";

export const PERM_OPENING = "inventory.stocktake.opening";
export const TEXT_NO_OPENING_WAREHOUSE = "Bạn chưa được mở sổ kho nào";

const openingKey = (id: string) => queryKey("inventory.opening", id);

const whName = (list: readonly Warehouse[] | undefined, id: string) =>
  list?.find((w) => w.id === id)?.name ?? "kho này";

const PAGE = "flex min-w-0 flex-col gap-4 p-4 pb-24 md:p-6 md:pb-24";

function BackToStocktake() {
  return (
    <Button variant="outline" size="sm" asChild>
      <Link to="/kho/kiem-kho">Kiểm kho</Link>
    </Button>
  );
}

/** Chạy `fn` sau `ms` mili giây kể từ lần gọi cuối (gộp nhiều lần gọi nhanh thành một); hủy khi màn đóng. */
function useLater(fn: () => void, ms: number): () => void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef(fn);
  useEffect(() => {
    last.current = fn;
  });
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  return () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      last.current();
    }, ms);
  };
}

/** Màn bắt đầu: chọn kho (chỉ kho được quyền mở sổ), bắt đầu phiên; báo đúng lỗi máy chủ trả. */
export function OpeningStart() {
  const perms = useInventoryPerms();
  const warehouses = useWarehouses();
  const [params] = useSearchParams();
  const [picked, setPicked] = useState<string | null>(params.get("kho"));
  const [created, setCreated] = useState<OpeningStocktake | null>(null);
  const [refusal, setRefusal] = useState<{
    code: string;
    warehouseId: string;
    existing: OpeningStocktake | null;
  } | null>(null);
  const grants = perms.grants;
  const options = useMemo(
    () => (warehouses.data ?? []).filter((w) => w.status === "active" && canAt(grants, PERM_OPENING, w.id)),
    [warehouses.data, grants],
  );
  const wh = options.find((w) => w.id === picked) ?? options[0];
  const create = useWriteAction((key: string, body: { warehouseId: string }) =>
    unwrap(createOpeningStocktake({ body, headers: { "Idempotency-Key": key } })),
  );
  const begin = async () => {
    if (wh === undefined) return;
    setCreated(null);
    setRefusal(null);
    const r = await create.run({ warehouseId: wh.id });
    if (r.ok) {
      setCreated(r.data);
      return;
    }
    if (!(r.error instanceof ApiError)) return;
    let existing: OpeningStocktake | null = null;
    if (r.error.code === "opening_exists") {
      try {
        const list = await unwrap(listOpeningStocktakes({ query: { warehouseId: wh.id } }));
        existing = list.items.find((o) => o.status === "open") ?? null;
      } catch {
        existing = null;
      }
    }
    setRefusal({ code: r.error.code, warehouseId: wh.id, existing });
  };
  const refusedName = refusal === null ? "" : whName(warehouses.data, refusal.warehouseId);
  const known = new Set(["opening_exists", "warehouse_not_empty", "stocktake_open"]);
  return (
    <div className="mx-auto flex w-full max-w-2xl min-w-0 flex-col gap-4 p-4 md:p-6">
      <PageHeader title="Kiểm kho mở sổ" actions={<BackToStocktake />} />
      <WarehouseGate
        loading={!perms.loaded || warehouses.isPending}
        error={warehouses.error}
        hasWarehouse={wh !== undefined}
        onRetry={() => void warehouses.refetch()}
        emptyTitle={TEXT_NO_OPENING_WAREHOUSE}
        emptyText="Nhờ Chủ shop gán vai trò có quyền mở sổ kho."
      />
      {wh !== undefined && (
        <Section title="Bắt đầu mở sổ">
          <div className="flex flex-col gap-3">
            <WarehouseField warehouses={options} value={wh.id} onChange={setPicked} />
            <p className="text-sm text-muted-foreground">
              Chỉ kho bạn có quyền mở sổ, chưa có phiếu, tồn hay hàng giữ.
            </p>
            <div>
              <Button aria-label={`Bắt đầu đếm ${wh.name}`} disabled={create.pending} onClick={() => void begin()}>
                {create.pending ? "Đang tạo phiên…" : "Bắt đầu đếm"}
              </Button>
            </div>
          </div>
        </Section>
      )}
      {created !== null && (
        <Alert role="status">
          <AlertTitle>Đã tạo phiên.</AlertTitle>
          <AlertDescription>
            <p>{`${whName(warehouses.data, created.warehouseId)} · ${formatCount(created.linesExpected)} mã phải đếm.`}</p>
            <Button size="sm" asChild>
              <Link to={`/kho/mo-so/${created.stocktakeId}`}>Vào đếm</Link>
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {refusal?.code === "opening_exists" && (
        <Alert>
          <AlertTitle>{`${refusedName} đã có phiên mở sổ.`}</AlertTitle>
          <AlertDescription>
            <p>Mọi người cùng đếm vào một phiên.</p>
            {refusal.existing !== null && (
              <Button size="sm" asChild>
                <Link to={`/kho/mo-so/${refusal.existing.stocktakeId}`}>Vào phiên đang đếm</Link>
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {refusal !== null && (refusal.code === "warehouse_not_empty" || refusal.code === "stocktake_open") && (
        <ErrorLine
          text={
            refusal.code === "stocktake_open"
              ? `${refusedName} đang có phiên kiểm thường.`
              : `${refusedName} đã có hàng hoặc phiếu kho.`
          }
          action={
            <>
              <p>{errorMessage(create.error)}</p>
              <Button size="sm" variant="outline" asChild>
                <Link to="/kho/kiem-kho">Sang Kiểm kho</Link>
              </Button>
            </>
          }
        />
      )}
      {refusal !== null && !known.has(refusal.code) && <ErrorLine text={errorMessage(create.error)} />}
    </div>
  );
}

/** Màn một phiên mở sổ: đếm khi đang mở; kết quả và kiểm lại khi đã đăng. */
export function OpeningSession() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const warehouses = useWarehouses();
  const op = useQuery({ queryKey: openingKey(id), queryFn: () => unwrap(getOpeningStocktake({ path: { id } })) });
  // Làm mới tiến độ sau các lần cộng, gộp lại để quét nhanh không bắn một GET mỗi lần.
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: openingKey(id) });
  };
  const refreshSoon = useLater(refresh, 700);
  if (op.data === undefined) {
    const e = op.error;
    return (
      <div className={PAGE}>
        <PageHeader title="Kiểm kho mở sổ" actions={<BackToStocktake />} />
        {op.isPending ? (
          <LoadingLines />
        ) : e instanceof ApiError && e.status === 403 ? (
          <ForbiddenBlock what="phiên mở sổ của kho này" />
        ) : (
          <ErrorBlock
            what="phiên mở sổ. Các lần quét chờ gửi vẫn giữ trên máy"
            {...(e instanceof ApiError ? { requestId: e.requestId } : {})}
            onRetry={() => void op.refetch()}
          />
        )}
      </div>
    );
  }
  const o = op.data;
  const name = whName(warehouses.data, o.warehouseId);
  if (o.status === "open") {
    return (
      <div className={PAGE}>
        <OpenBody o={o} name={name} onSaved={refreshSoon} onChanged={refresh} />
      </div>
    );
  }
  return (
    <div className={PAGE}>
      <PageHeader
        title={`Mở sổ · ${name}`}
        aside={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge hue={o.status === "applied" ? "green" : "gray"}>
              {o.status === "applied" ? "Đã đăng" : "Đã hủy"}
            </StatusBadge>
            {o.appliedAt !== undefined && <span>{`Đăng lúc ${formatDateTime(o.appliedAt)}`}</span>}
          </span>
        }
        actions={<BackToStocktake />}
      />
      {o.status === "cancelled" && (
        <Alert>
          <AlertTitle>Phiên này đã hủy.</AlertTitle>
          <AlertDescription>Tồn không đổi. Kho vẫn mở sổ được bằng một phiên mới ở màn Mở sổ.</AlertDescription>
        </Alert>
      )}
      {o.status === "applied" && <AppliedBody o={o} name={name} />}
    </div>
  );
}

function OpenBody(props: { o: OpeningStocktake; name: string; onSaved: () => void; onChanged: () => void }) {
  const { o, name, onSaved, onChanged } = props;
  const left = remaining(o);
  const [importing, setImporting] = useState(false);
  const scan = useScanSession({ stocktakeId: o.stocktakeId, onSaved, onClosed: onChanged });
  const post = usePosting(o, name, onChanged);
  const pct = o.linesExpected === 0 ? 0 : Math.min(100, Math.round((o.linesCounted / o.linesExpected) * 100));
  return (
    <>
      <OfflineScans s={scan} />
      <PageHeader
        title={`Mở sổ · ${name}`}
        aside={<StatusBadge hue="blue">Đang đếm</StatusBadge>}
        actions={<BackToStocktake />}
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <span className="font-medium tabular-nums">{`${formatCount(o.linesCounted)} / ${formatCount(o.linesExpected)} mã`}</span>
          <span className="text-muted-foreground">
            {left > 0 ? `Còn ${formatCount(left)} mã chưa đếm` : "Đã đếm đủ mọi mã"}
          </span>
        </div>
        <Progress value={pct} aria-label="Tiến độ đếm" />
      </div>
      {post.notices}
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <ScanPanel s={scan} />
        <div className="flex min-w-0 flex-col gap-4">
          <ZeroCount o={o} onDone={onChanged} />
          <div>
            <Button
              variant="outline"
              onClick={() => {
                setImporting(true);
              }}
            >
              Nhập số đếm từ Excel…
            </Button>
          </div>
          <RecentScans s={scan} />
        </div>
      </div>
      {post.bar}
      {post.dialogs}
      <ImportSheet
        open={importing}
        stocktakeId={o.stocktakeId}
        onDone={onChanged}
        onClose={() => {
          setImporting(false);
          onChanged();
        }}
      />
    </>
  );
}

/** S21: nhập số đếm từ Excel trong khung bên phải; đang đọc tệp thì chưa đóng được. */
function ImportSheet(props: { open: boolean; stocktakeId: string; onDone: () => void; onClose: () => void }) {
  const [reading, setReading] = useState(false);
  return (
    <Sheet
      open={props.open}
      onOpenChange={(o) => {
        if (!o && !reading) props.onClose();
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Nhập số đếm từ Excel</SheetTitle>
          <SheetDescription className="sr-only">Tải tệp số đếm vào phiên mở sổ.</SheetDescription>
        </SheetHeader>
        <div className="px-4">
          <CountImport stocktakeId={props.stocktakeId} onDone={props.onDone} onReadingChange={setReading} />
        </div>
        <SheetFooter>
          <Button variant="outline" disabled={reading} onClick={props.onClose}>
            Đóng
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/** "Nhập 0": mã không có hàng trên kệ vẫn phải có số đếm 0 thì mới đăng được (máy chủ chưa có danh sách mã chưa đếm). */
function ZeroCount(props: { o: OpeningStocktake; onDone: () => void }) {
  const { o, onDone } = props;
  const [code, setCode] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const record = useWriteAction((key: string, b: { id: string; variantId: string }) =>
    unwrap(
      recordStocktakeCount({
        path: { id: b.id, variantId: b.variantId },
        body: { counted: 0 },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const run = async () => {
    const c = code.trim();
    if (c === "" || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const hit = matchHit(c, await unwrap(searchVariants({ query: { q: c, limit: 20 } })));
      if (hit === null) {
        setNote({ ok: false, text: `Không thấy mã ${c}.` });
        return;
      }
      // Chỉ nhập 0 khi mã chưa có số đếm: đã có người quét thì ghi 0 sẽ xóa số của họ.
      const st = await unwrap(getStocktake({ path: { id: o.stocktakeId } }));
      const line = st.lines.find((l) => l.variantId === hit.variantId);
      if (line !== undefined) {
        setNote({ ok: false, text: `${hit.sku} đã có số đếm ${String(line.counted)}. Dùng −1 để bớt.` });
        return;
      }
      const r = await record.run({ id: o.stocktakeId, variantId: hit.variantId });
      if (r.ok) {
        setNote({ ok: true, text: `Đã nhập 0 cho ${hit.sku}.` });
        setCode("");
        onDone();
      } else setNote({ ok: false, text: errorMessage(r.error) });
    } catch (e) {
      setNote({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Mã không có hàng">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 gap-2">
          <Input
            aria-label="Mã không có hàng trên kệ"
            placeholder="Gõ SKU hoặc barcode"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
            }}
          />
          <Button variant="outline" disabled={busy || code.trim() === ""} onClick={() => void run()}>
            {busy ? "Đang nhập…" : "Nhập 0"}
          </Button>
        </div>
        {note !== null && (
          <p className={note.ok ? "text-sm text-st-green-fg" : "text-sm text-destructive"} role="status">
            {note.text}
          </p>
        )}
      </div>
    </Section>
  );
}

interface Posting {
  /** Hộp báo kết quả đăng (hiện trong trang, phía trên cột quét). */
  notices: ReactNode;
  /** Thanh dính đáy: Hủy phiên…, Đăng mở sổ…. */
  bar: ReactNode;
  /** Hộp hỏi Đăng, Hủy phiên. */
  dialogs: ReactNode;
}

/** Đăng và hủy phiên mở sổ (hỏi trước, báo từng lỗi máy chủ trả); giao diện chia ba phần để đặt đúng chỗ của trang. */
function usePosting(o: OpeningStocktake, name: string, onChanged: () => void): Posting {
  const [confirm, setConfirm] = useState(false);
  const [cancelAsk, setCancelAsk] = useState(false);
  const [result, setResult] = useState<{ code: string; count: number | null } | null>(null);
  const phone = useIsNarrow();
  const post = useWriteAction((key: string, b: { id: string }) =>
    unwrap(postOpeningStocktake({ path: { id: b.id }, headers: { "Idempotency-Key": key } })),
  );
  const cancel = useWriteAction(async (key: string, b: { id: string }) => {
    const st = await unwrap(getStocktake({ path: { id: b.id } }));
    return unwrap(
      cancelStocktake({ path: { id: b.id }, body: { version: st.version }, headers: { "Idempotency-Key": key } }),
    );
  });
  const reason = postBlockedReason(o);
  const doPost = async () => {
    setResult(null);
    const r = await post.run({ id: o.stocktakeId });
    setConfirm(false);
    if (r.ok) {
      onChanged();
      return;
    }
    if (r.error instanceof ApiError) {
      const c = r.error.details.count;
      setResult({ code: r.error.code, count: typeof c === "number" ? c : null });
      if (r.error.code === "uncounted_lines" || r.error.code === "stocktake_not_open") onChanged();
    } else setResult({ code: "", count: null });
  };
  const doCancel = async () => {
    const r = await cancel.run({ id: o.stocktakeId });
    setCancelAsk(false);
    if (r.ok) onChanged();
  };
  const askCancel = () => {
    cancel.reset();
    setCancelAsk(true);
  };
  const handled = new Set(["uncounted_lines", "stocktake_not_open", "warehouse_not_empty"]);
  const notices = (
    <>
      {result?.code === "uncounted_lines" && (
        <ErrorLine
          text={`Chưa đăng: còn ${result.count === null ? "mã chưa đếm" : `${formatCount(result.count)} mã chưa đếm`}.`}
          action={<p>Có mã mới được bật bán trong lúc đếm. Đếm các mã đó rồi đăng lại.</p>}
        />
      )}
      {result?.code === "stocktake_not_open" && (
        <Alert>
          <AlertTitle>Phiên này đã được đăng hoặc hủy bởi người khác.</AlertTitle>
          <AlertDescription>Không đăng lại. Màn chuyển sang kết quả.</AlertDescription>
        </Alert>
      )}
      {result?.code === "warehouse_not_empty" && (
        <ErrorLine
          text={`Không đăng được: ${name} vừa có phiếu kho khác.`}
          action={
            <>
              <p>
                Có người ghi phiếu vào kho này sau khi bắt đầu đếm, nên kho không còn trống. Không số nào được ghi. Kho
                này không mở sổ được nữa: hủy phiên mở sổ rồi dùng Kiểm kho thường.
              </p>
              <Button size="sm" variant="outline" onClick={askCancel}>
                Hủy phiên…
              </Button>
            </>
          }
        />
      )}
      {result !== null && !handled.has(result.code) && <ErrorLine text={post.message ?? errorMessage(post.error)} />}
      {cancel.message !== null && <ErrorLine text={cancel.message} />}
    </>
  );
  const bar = (
    <ActionBar note={reason ?? `${formatCount(o.unitsCounted)} cái đã đếm`}>
      {!phone && (
        <Button variant="outline" className="text-destructive" onClick={askCancel}>
          Hủy phiên…
        </Button>
      )}
      {phone && (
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
        disabled={!canPost(o) || post.pending}
        onClick={() => {
          setConfirm(true);
        }}
      >
        {post.pending ? "Đang đăng…" : "Đăng mở sổ…"}
      </Button>
    </ActionBar>
  );
  const dialogs = (
    <>
      <ConfirmDialog
        open={confirm}
        onOpenChange={(v) => {
          if (!v) setConfirm(false);
        }}
        title={`Đăng mở sổ ${name}?`}
        text={`Tồn của ${formatCount(o.linesExpected)} mã sẽ bằng đúng số đếm, tổng ${formatCount(o.unitsCounted)} cái. Mã đếm 0 có tồn 0. Đăng xong phiên không sửa được nữa. Sai số sau đó sửa bằng phiếu điều chỉnh có lý do ở Phiếu kho.`}
        confirmLabel="Đăng"
        cancelLabel="Quay lại"
        danger={false}
        busy={post.pending}
        onConfirm={() => void doPost()}
      />
      <ConfirmDialog
        open={cancelAsk}
        onOpenChange={(v) => {
          if (!v) setCancelAsk(false);
        }}
        title="Hủy phiên mở sổ?"
        text={`Số đã đếm của ${formatCount(o.linesCounted)} mã bị bỏ. Tồn không đổi. Kho vẫn mở sổ được bằng một phiên mới.`}
        confirmLabel="Hủy phiên"
        cancelLabel="Quay lại"
        busy={cancel.pending}
        onConfirm={() => void doCancel()}
      />
    </>
  );
  return { notices, bar, dialogs };
}

function AppliedBody(props: { o: OpeningStocktake; name: string }) {
  const { o, name } = props;
  const [res, setRes] = useState<OpeningCheckResult | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState<string | null>(null);
  const check = async () => {
    setBusy(true);
    setErr(null);
    try {
      setRes(await unwrap(checkOpeningStocktake({ path: { id: o.stocktakeId } })));
      setAt(new Date().toISOString());
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Alert role="status">
        <AlertTitle>{`Đã mở sổ ${name}.`}</AlertTitle>
        <AlertDescription>
          {`${formatCount(o.linesCounted)} mã, ${formatCount(o.unitsCounted)} cái.`}
          {o.appliedAt !== undefined && ` Đăng lúc ${formatDateTime(o.appliedAt)}.`}
        </AlertDescription>
      </Alert>
      <Section title="Kiểm lại" aside={res === null ? undefined : <ResultChip r={res} />}>
        <div className="flex min-w-0 flex-col gap-3">
          {res === null && (
            <p className="text-sm text-muted-foreground">
              So số đếm với sổ kho và tồn hiện tại. Đây là mốc A của đêm mở.
            </p>
          )}
          {res !== null && <CheckBody o={o} r={res} at={at} />}
          {err !== null && <ErrorLine text={errorMessage(err)} />}
          <div>
            <Button variant="outline" disabled={busy} onClick={() => void check()}>
              {busy ? "Đang kiểm…" : "Kiểm lại"}
            </Button>
          </div>
        </div>
      </Section>
      <Alert>
        <AlertTitle>Phát hiện đếm sai sau khi đăng?</AlertTitle>
        <AlertDescription>
          <p>Tạo phiếu điều chỉnh có lý do ở Phiếu kho. Phiên mở sổ không mở lại.</p>
          <Button size="sm" variant="outline" asChild>
            <Link to="/kho/phieu">Sang Phiếu kho</Link>
          </Button>
        </AlertDescription>
      </Alert>
    </>
  );
}

function ResultChip({ r }: { r: OpeningCheckResult }) {
  if (!r.ok) return <StatusBadge hue="red">{`Lệch ${String(r.mismatches.length)} mã`}</StatusBadge>;
  return <StatusBadge hue="green">{r.changedSince ? "Sổ khớp" : "Khớp"}</StatusBadge>;
}

const MISMATCH_COLUMNS: readonly Column<OpeningMismatch>[] = [
  { key: "sku", header: "Mã", cell: (m) => <Code cut>{m.sku}</Code> },
  { key: "counted", header: "Đếm", align: "right", cell: (m) => <Num value={m.counted} /> },
  { key: "ledger", header: "Sổ mở sổ", align: "right", cell: (m) => <Num value={m.ledgerOpening} /> },
  { key: "onHand", header: "Tồn hiện tại", align: "right", cell: (m) => <Num value={m.onHand} /> },
];

function CheckBody({ o, r, at }: { o: OpeningStocktake; r: OpeningCheckResult; at: string | null }) {
  if (!r.ok) {
    return (
      <>
        <DataTable
          columns={MISMATCH_COLUMNS}
          rows={r.mismatches}
          rowId={(m) => m.variantId}
          noun="mã lệch"
          card={(m) => (
            <div className="flex min-w-0 flex-col gap-1">
              <Code cut>{m.sku}</Code>
              <span className="text-sm tabular-nums">{`Đếm ${String(m.counted)} · Sổ ${String(m.ledgerOpening)} · Tồn ${String(m.onHand)}`}</span>
            </div>
          )}
          pager={{
            page: 0,
            pageSize: 100,
            total: r.mismatches.length,
            hasNext: false,
            onPage: () => undefined,
            onPageSize: () => undefined,
          }}
        />
        <p className="text-sm">Mốc A chưa đạt. Báo người quyết đêm mở trước khi mở bán.</p>
      </>
    );
  }
  return (
    <>
      <p>
        {r.changedSince
          ? `Sổ mở sổ khớp số đếm của ${formatCount(o.linesCounted)} mã.`
          : `Sổ kho và tồn của cả ${formatCount(o.linesCounted)} mã bằng đúng số đếm.`}
      </p>
      <p className="text-sm text-muted-foreground">
        {r.changedSince
          ? "Kho đã có đơn và phiếu khác sau giờ mở bán, nên chỉ so sổ mở sổ với số đếm, không so tồn hiện tại."
          : `Kiểm lúc ${at === null ? "" : formatDateTime(at)}. Đây là mốc A của đêm mở.`}
      </p>
    </>
  );
}
