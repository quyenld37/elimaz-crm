// Màn Kho — Kiểm kho mở sổ (kế hoạch M7 Task 273; mockup đã duyệt docs/mockups/m7/kiem-kho-mo-so.html; làm lại theo
// mockup nhom-san-pham-kho mục 7, Task 641). Đếm toàn bộ hàng của một kho CHƯA có tồn để làm số tồn đầu tiên; đăng xong tồn
// mỗi mã bằng đúng số đếm. Máy chủ giữ mọi luật (kho trống, đủ mã, đăng một lần, khóa); màn chỉ hiện đúng điều máy chủ báo.
//   OpeningStart   /kho/mo-so       chọn kho, tạo phiên
//   OpeningSession /kho/mo-so/:id   đếm (băng mất mạng, tiến độ, quét, Nhập 0, Excel trong khung bên S21), đăng, kiểm lại
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { useParams, useSearchParams } from "react-router";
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
import { shortTime } from "../../../app/time";
import { fmtInt } from "../../imports/importRules";
import {
  ActionBar,
  ActionMenu,
  Button,
  DataTable,
  Dialog,
  Drawer,
  ErrorState,
  LoadingState,
  Notice,
  PageHeader,
  Progress,
  StatusChip,
  TextField,
  type DataColumn,
} from "../../../ui";
import { useMeAndWarehouses } from "../Stocktake";
import { matchHit, canAt } from "../stocktakeRules";
import { WarehouseField } from "../WarehouseSelect";
import { ConfirmFooter, useLater, usePhone, WarehouseGate } from "../m7Parts";
import "../stocktake.css";
import "../m7.css";
import { CountImport } from "./CountImport";
import { canPost, postBlockedReason, remaining } from "./openingRules";
import { OfflineScans, RecentScans, ScanPanel, useScanSession } from "./ScanCounter";

export const PERM_OPENING = "inventory.stocktake.opening";
export const TEXT_NO_OPENING_WAREHOUSE = "Bạn chưa được mở sổ kho nào";

const openingKey = (id: string) => queryKey("inventory.opening", id);
const CRUMBS = [{ label: "Kiểm kho", to: "/kho/kiem-kho" }, { label: "Mở sổ" }];

const whName = (list: readonly Warehouse[] | undefined, id: string) =>
  list?.find((w) => w.id === id)?.name ?? "kho này";

/** Màn bắt đầu: chọn kho (chỉ kho được quyền mở sổ), bắt đầu phiên; báo đúng lỗi máy chủ trả. */
export function OpeningStart() {
  const { me, warehouses } = useMeAndWarehouses();
  const [params] = useSearchParams();
  const [picked, setPicked] = useState<string | null>(params.get("kho"));
  const [created, setCreated] = useState<OpeningStocktake | null>(null);
  const [refusal, setRefusal] = useState<{
    code: string;
    warehouseId: string;
    existing: OpeningStocktake | null;
  } | null>(null);
  const grants = me.data?.grants;
  const options = useMemo(
    () => (warehouses.data ?? []).filter((w) => w.status === "active" && canAt(grants ?? [], PERM_OPENING, w.id)),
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

  const loading = me.isPending || warehouses.isPending;
  const failed = me.error ?? warehouses.error;
  const refusedName = refusal === null ? "" : whName(warehouses.data, refusal.warehouseId);

  return (
    <div className="stk-narrow">
      <PageHeader title="Kiểm kho mở sổ" crumbs={CRUMBS} />
      <WarehouseGate
        loading={loading}
        error={failed}
        hasWarehouse={wh !== undefined}
        onRetry={() => {
          void me.refetch();
          void warehouses.refetch();
        }}
        emptyTitle={TEXT_NO_OPENING_WAREHOUSE}
        emptyText="Nhờ Chủ shop gán vai trò có quyền mở sổ kho."
      />
      <div className="stk-stack">
        {wh !== undefined && (
          <div className="stk-panel">
            <h2>Bắt đầu mở sổ</h2>
            <WarehouseField
              warehouses={options}
              value={wh.id}
              hint="Chỉ kho bạn có quyền mở sổ, chưa có phiếu, tồn hay hàng giữ."
              onChange={setPicked}
            />
            <div>
              <Button
                variant="primary"
                title={`Bắt đầu đếm ${wh.name}`}
                loading={create.pending}
                loadingLabel="Đang tạo phiên"
                onClick={() => {
                  void begin();
                }}
              >
                {`Bắt đầu đếm ${wh.name}`}
              </Button>
            </div>
          </div>
        )}

        {created !== null && (
          <>
            <Notice tone="ok" title="Đã tạo phiên.">
              {`${whName(warehouses.data, created.warehouseId)} · ${fmtInt(created.linesExpected)} mã phải đếm.`}
            </Notice>
            <div>
              <Button variant="primary" to={`/kho/mo-so/${created.stocktakeId}`}>
                Vào đếm
              </Button>
            </div>
          </>
        )}

        {refusal !== null && refusal.code === "opening_exists" && (
          <>
            <Notice tone="info" title={`${refusedName} đã có phiên mở sổ.`}>
              Mọi người cùng đếm vào một phiên.
            </Notice>
            {refusal.existing !== null && (
              <div>
                <Button variant="primary" to={`/kho/mo-so/${refusal.existing.stocktakeId}`}>
                  Vào phiên đang đếm
                </Button>
              </div>
            )}
          </>
        )}
        {refusal !== null && (refusal.code === "warehouse_not_empty" || refusal.code === "stocktake_open") && (
          <>
            <Notice
              tone="err"
              title={
                refusal.code === "stocktake_open"
                  ? `${refusedName} đang có phiên kiểm thường.`
                  : `${refusedName} đã có hàng hoặc phiếu kho.`
              }
            >
              {errorMessage(create.error)}
            </Notice>
            <div>
              <Button variant="secondary" to="/kho/kiem-kho">
                Sang Kiểm kho
              </Button>
            </div>
          </>
        )}
        {refusal !== null &&
          refusal.code !== "opening_exists" &&
          refusal.code !== "warehouse_not_empty" &&
          refusal.code !== "stocktake_open" && <Notice tone="err" title={errorMessage(create.error)} />}
      </div>
    </div>
  );
}

/** Màn một phiên mở sổ: đếm khi đang mở; kết quả và kiểm lại khi đã đăng. */
export function OpeningSession() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const { warehouses } = useMeAndWarehouses();
  const op = useQuery({ queryKey: openingKey(id), queryFn: () => unwrap(getOpeningStocktake({ path: { id } })) });

  // Làm mới tiến độ sau các lần cộng, gộp lại để quét nhanh không bắn một GET mỗi lần.
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: openingKey(id) });
  };
  const refreshSoon = useLater(refresh, 700);

  if (op.data === undefined) {
    if (op.isPending) {
      return (
        <div className="stk-wide">
          <PageHeader title="Kiểm kho mở sổ" crumbs={CRUMBS} />
          <LoadingState active label="Đang tải phiên mở sổ" kind="lines" />
        </div>
      );
    }
    const forbidden = op.error instanceof ApiError && op.error.status === 403;
    return (
      <div className="stk-wide">
        <PageHeader title="Kiểm kho mở sổ" crumbs={CRUMBS} />
        <ErrorState
          error={op.error}
          title={forbidden ? "Bạn không có quyền ở kho này" : "Không tải được phiên"}
          message={
            forbidden
              ? `${errorMessage(op.error)} Cần quyền mở sổ kho của kho này (Chủ, Quản lý hoặc nhân viên kho được giao kho).`
              : `${errorMessage(op.error)} Các lần quét chờ gửi vẫn giữ trên máy.`
          }
          onRetry={() => {
            void op.refetch();
          }}
          retrying={op.isFetching}
        />
      </div>
    );
  }
  const o = op.data;
  const name = whName(warehouses.data, o.warehouseId);
  return (
    <div className="stk-wide">
      {o.status === "open" ? (
        <OpenBody o={o} name={name} onSaved={refreshSoon} onChanged={refresh} />
      ) : (
        <>
          <PageHeader title={`Mở sổ · ${name}`} crumbs={CRUMBS} />
          <div className="stk-stack">
            <div className="stk-head">
              <StatusChip tone={o.status === "applied" ? "success" : "off"}>
                {o.status === "applied" ? "Đã đăng" : "Đã hủy"}
              </StatusChip>
              {o.appliedAt !== undefined && <span className="small muted">{`Đăng lúc ${shortTime(o.appliedAt)}`}</span>}
            </div>
            {o.status === "cancelled" && (
              <Notice tone="info" title="Phiên này đã hủy.">
                Tồn không đổi. Kho vẫn mở sổ được bằng một phiên mới ở màn Mở sổ.
              </Notice>
            )}
            {o.status === "applied" && <AppliedBody o={o} name={name} />}
          </div>
        </>
      )}
    </div>
  );
}

function OpenBody(props: { o: OpeningStocktake; name: string; onSaved: () => void; onChanged: () => void }) {
  const { o, name, onSaved, onChanged } = props;
  const left = remaining(o);
  const [importing, setImporting] = useState(false);
  const scan = useScanSession({ stocktakeId: o.stocktakeId, onSaved, onClosed: onChanged });
  const post = usePosting(o, name, onChanged);
  return (
    <>
      <OfflineScans s={scan} />
      <PageHeader title={`Mở sổ · ${name}`} crumbs={CRUMBS} />
      <div className="stk-stack">
        <div className="stk-head">
          <StatusChip tone="current">Đang đếm</StatusChip>
        </div>
        <div className="m7-prog">
          <Progress value={o.linesCounted} max={o.linesExpected} unit="mã" warnAt={2} />
          <span className="small muted">
            {left > 0 ? `Còn ${fmtInt(left)} mã chưa đếm` : "Đã đếm đủ mọi mã"}
            {` · ${fmtInt(o.unitsCounted)} cái đã đếm`}
          </span>
        </div>
        {post.notices}
        <div className="stk-grid">
          <ScanPanel s={scan} />
          <div className="stk-stack">
            <ZeroCount o={o} onDone={onChanged} left={left} />
            <div>
              <Button
                variant="secondary"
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
      </div>
      {post.bar}
      {post.dialogs}
      <ImportDrawer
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

/** S21: nhập số đếm từ Excel trong khung bên phải (thay thẻ luôn mở). */
function ImportDrawer(props: { open: boolean; stocktakeId: string; onDone: () => void; onClose: () => void }) {
  const [reading, setReading] = useState(false);
  return (
    <Drawer
      open={props.open}
      title="Nhập số đếm từ Excel"
      busy={reading}
      onClose={props.onClose}
      footer={
        <Button disabled={reading} onClick={props.onClose}>
          Đóng
        </Button>
      }
    >
      <CountImport stocktakeId={props.stocktakeId} onDone={props.onDone} onReadingChange={setReading} />
    </Drawer>
  );
}

/** "Nhập 0": mã không có hàng trên kệ vẫn phải có số đếm 0 thì mới đăng được (máy chủ chưa có danh sách mã chưa đếm). */
function ZeroCount(props: { o: OpeningStocktake; left: number; onDone: () => void }) {
  const { o, left, onDone } = props;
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
    <div className="stk-panel">
      <h2>{left > 0 ? `Còn ${fmtInt(left)} mã chưa đếm` : "Mã không có hàng"}</h2>
      <p className="small muted">Mã thật sự không có trên kệ: nhập mã đó rồi bấm "Nhập 0".</p>
      <div className="m7-inline">
        <TextField label="Mã không có hàng trên kệ" placeholder="Gõ SKU hoặc barcode" value={code} onChange={setCode} />
        <Button
          variant="secondary"
          loading={busy}
          loadingLabel="Đang nhập"
          disabled={code.trim() === ""}
          onClick={() => void run()}
        >
          Nhập 0
        </Button>
      </div>
      {note !== null && (
        <p className={note.ok ? "small ok-text" : "small err-text"} role="status">
          {note.text}
        </p>
      )}
    </div>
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
  const phone = usePhone();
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

  const notices = (
    <>
      {result?.code === "uncounted_lines" && (
        <Notice
          tone="err"
          title={`Chưa đăng: còn ${result.count === null ? "mã" : fmtInt(result.count)} ${result.count === null ? "chưa đếm" : "mã chưa đếm"}.`}
        >
          Có mã mới được bật bán trong lúc đếm. Đếm các mã đó rồi đăng lại.
        </Notice>
      )}
      {result?.code === "stocktake_not_open" && (
        <Notice tone="info" title="Phiên này đã được đăng hoặc hủy bởi người khác.">
          Không đăng lại. Màn chuyển sang kết quả.
        </Notice>
      )}
      {result?.code === "warehouse_not_empty" && (
        <Notice
          tone="err"
          title={`Không đăng được: ${name} vừa có phiếu kho khác.`}
          action={{ label: "Hủy phiên…", onClick: askCancel }}
        >
          Có người ghi phiếu vào kho này sau khi bắt đầu đếm, nên kho không còn trống. Không số nào được ghi. Kho này
          không mở sổ được nữa: hủy phiên mở sổ rồi dùng Kiểm kho thường.
        </Notice>
      )}
      {result !== null &&
        result.code !== "uncounted_lines" &&
        result.code !== "stocktake_not_open" &&
        result.code !== "warehouse_not_empty" && <Notice tone="err" title={post.message ?? errorMessage(post.error)} />}
      {cancel.message !== null && <Notice tone="err" title={cancel.message} />}
    </>
  );

  const bar = (
    <ActionBar note={`${fmtInt(o.linesCounted)} / ${fmtInt(o.linesExpected)} mã · ${fmtInt(o.unitsCounted)} cái`}>
      {!phone && (
        <Button variant="danger-line" onClick={askCancel}>
          Hủy phiên…
        </Button>
      )}
      {phone && (
        <ActionMenu label="Thao tác khác" items={[{ label: "Hủy phiên…", danger: true, onSelect: askCancel }]} />
      )}
      <Button
        variant="primary"
        loading={post.pending}
        loadingLabel="Đang đăng"
        disabled={!canPost(o)}
        disabledReason={reason ?? undefined}
        onClick={() => {
          setConfirm(true);
        }}
      >
        Đăng mở sổ…
      </Button>
    </ActionBar>
  );

  const dialogs = (
    <>
      {confirm && (
        <Dialog
          open
          title={`Đăng mở sổ ${name}?`}
          tone="warn"
          busy={post.pending}
          onClose={() => {
            setConfirm(false);
          }}
          footer={
            <ConfirmFooter
              onBack={() => {
                setConfirm(false);
              }}
              onConfirm={() => {
                void doPost();
              }}
              pending={post.pending}
              label="Đăng"
            />
          }
        >
          <p>
            Tồn của <b>{`${fmtInt(o.linesExpected)} mã`}</b> sẽ bằng đúng số đếm, tổng{" "}
            <b>{`${fmtInt(o.unitsCounted)} cái`}</b>. Mã đếm 0 có tồn 0.
          </p>
          <p className="small muted">
            Đăng xong phiên không sửa được nữa. Sai số sau đó sửa bằng phiếu điều chỉnh có lý do ở Phiếu kho.
          </p>
        </Dialog>
      )}
      {cancelAsk && (
        <Dialog
          open
          title="Hủy phiên mở sổ?"
          tone="danger"
          busy={cancel.pending}
          onClose={() => {
            setCancelAsk(false);
          }}
          footer={
            <ConfirmFooter
              onBack={() => {
                setCancelAsk(false);
              }}
              onConfirm={() => {
                void doCancel();
              }}
              pending={cancel.pending}
              label="Hủy phiên"
              danger
            />
          }
        >
          <p>{`Số đã đếm của ${fmtInt(o.linesCounted)} mã bị bỏ. Tồn không đổi. Kho vẫn mở sổ được bằng một phiên mới.`}</p>
        </Dialog>
      )}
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
    <div className="stk-stack">
      <Notice tone="ok" title={`Đã mở sổ ${name}.`}>
        {`${fmtInt(o.linesCounted)} mã, ${fmtInt(o.unitsCounted)} cái.`}
        {o.appliedAt !== undefined && ` Đăng lúc ${shortTime(o.appliedAt)}.`}
      </Notice>
      <div className="stk-panel">
        <div className="stk-between">
          <h2>Kiểm lại</h2>
          {res !== null && <ResultChip r={res} />}
        </div>
        {res === null && <p className="small muted">So số đếm với sổ kho và tồn hiện tại. Đây là mốc A của đêm mở.</p>}
        {res !== null && <CheckBody o={o} r={res} at={at} />}
        {err !== null && <Notice tone="err" title={errorMessage(err)} />}
        <div>
          <Button
            variant="secondary"
            loading={busy}
            loadingLabel="Đang kiểm"
            onClick={() => {
              void check();
            }}
          >
            Kiểm lại
          </Button>
        </div>
      </div>
      <Notice tone="info" title="Phát hiện đếm sai sau khi đăng?">
        Tạo phiếu điều chỉnh có lý do ở Phiếu kho. Phiên mở sổ không mở lại.
      </Notice>
      <div>
        <Button variant="secondary" to="/kho/phieu">
          Sang Phiếu kho
        </Button>
      </div>
    </div>
  );
}

function ResultChip({ r }: { r: OpeningCheckResult }) {
  if (!r.ok) return <StatusChip tone="danger">{`Lệch ${String(r.mismatches.length)} mã`}</StatusChip>;
  return <StatusChip tone="success">{r.changedSince ? "Sổ khớp" : "Khớp"}</StatusChip>;
}

const MISMATCH_COLUMNS: readonly DataColumn<OpeningMismatch>[] = [
  { key: "sku", header: "Mã", cell: (m) => <span className="bold nowrap">{m.sku}</span> },
  { key: "counted", header: "Đếm", align: "right", cell: (m) => <span className="num">{m.counted}</span> },
  { key: "ledger", header: "Sổ mở sổ", align: "right", cell: (m) => <span className="num">{m.ledgerOpening}</span> },
  { key: "onHand", header: "Tồn hiện tại", align: "right", cell: (m) => <span className="num">{m.onHand}</span> },
];

function CheckBody({ o, r, at }: { o: OpeningStocktake; r: OpeningCheckResult; at: string | null }) {
  if (!r.ok) {
    return (
      <>
        <DataTable
          caption="Mã lệch ở mốc A"
          columns={MISMATCH_COLUMNS}
          rows={r.mismatches}
          rowKey={(m) => m.variantId}
          rowClass={() => "is-err"}
        />
        <p className="small">Mốc A chưa đạt. Báo người quyết đêm mở trước khi mở bán.</p>
      </>
    );
  }
  return (
    <>
      <p>
        {r.changedSince
          ? `Sổ mở sổ khớp số đếm của ${fmtInt(o.linesCounted)} mã.`
          : `Sổ kho và tồn của cả ${fmtInt(o.linesCounted)} mã bằng đúng số đếm.`}
      </p>
      <p className="small muted">
        {r.changedSince
          ? "Kho đã có đơn và phiếu khác sau giờ mở bán, nên chỉ so sổ mở sổ với số đếm, không so tồn hiện tại."
          : `Kiểm lúc ${at === null ? "" : shortTime(at)}. Đây là mốc A của đêm mở.`}
      </p>
    </>
  );
}
