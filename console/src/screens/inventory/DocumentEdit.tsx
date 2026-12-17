// Màn Kho — soạn, ghi sổ, hủy phiếu kho (kế hoạch M1 Task 328; mockup đã duyệt docs/mockups/m1/kho-phieu.html, trạng
// thái B–F). "/kho/phieu/moi" là phiếu mới (?kind=import chọn sẵn loại); "/kho/phieu/<id>" là phiếu đã có.
//
// - API không có sửa đầu phiếu: loại, kho, nhà cung cấp, ghi chú chỉ chọn được trước lần lưu đầu (tệp task, Q2).
// - Lưu nháp phiếu mới: createStockDocument rồi replaceStockDocumentLines (hai yêu cầu, mỗi cái một khóa chống trùng).
// - Ghi sổ: hộp xác nhận lần hai; dòng chưa lưu thì lưu trước rồi ghi sổ với version mới. Thiếu hàng (insufficient_stock)
//   → câu "Không đủ hàng: còn N" ở hộp lỗi và ở đúng dòng, phiếu vẫn nháp.
// - Tên mã hàng của dòng: API phiếu chỉ trả variantId, nên lấy từ kết quả tìm khi thêm dòng và từ số dư của kho
//   (listBalances, cũng cho cột "Có thể bán").
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import {
  cancelStockDocument,
  createStockDocument,
  getMe,
  getStockDocument,
  listBalances,
  listWarehouses,
  postStockDocument,
  replaceStockDocumentLines,
  searchVariants,
  type Balance,
  type CreateStockDocumentRequest,
  type ReplaceStockDocumentLinesRequest,
  type StockDocument,
  type StockDocumentKind,
  type StockDocumentVersion,
  type Supplier,
  type VariantSearchHit,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { hasPermission } from "../../app/nav";
import { TOPICS, queryKey } from "../../app/queryClient";
import { formatMoney } from "../products/productRules";
import {
  Button,
  type DataColumn,
  DataTable,
  Dialog,
  Input,
  LoadingState,
  Notice,
  PageHeader,
  Select,
  ShadButton,
  Stack,
  StatusChip,
  statusTone,
} from "../../ui";
import { DOCS_PATH, NEW_DOC } from "./DocumentList";
import { SupplierPicker } from "./SupplierPicker";
import {
  KINDS,
  KIND_LABEL,
  KIND_TITLE,
  MAX_LINES,
  STATUS_LABEL,
  addScanned,
  checkLines,
  formatTime,
  formatUnits,
  fromApiLines,
  hasSupplier,
  lineCost,
  sameLines,
  stepQty,
  toApiLines,
  totals,
  type EditLine,
} from "./documentRules";
import { canAt } from "./stocktakeRules";
import { WarehouseField } from "./WarehouseSelect";
import "./inventory.css";

export const TEXT_NO_POST_RIGHT =
  "Cần quyền ghi sổ phiếu kho (vai trò Chủ hoặc Quản lý). Lưu nháp rồi báo người duyệt.";
export const TEXT_NO_ADJUST_WAREHOUSE =
  "Phiếu điều chỉnh cần cả quyền soạn và quyền ghi sổ phiếu kho ở cùng một kho. Bạn chưa có kho nào như vậy.";
export const TEXT_FIX_LINES = "Có dòng chưa đúng. Sửa các dòng được đánh dấu rồi lưu lại.";
export const TEXT_NO_MATCH = "Không có mã hàng nào khớp";
export const TEXT_TOO_MANY = `Một phiếu tối đa ${String(MAX_LINES)} dòng`;
const TEXT_SAVED = "Đã lưu nháp.";
/** Số trang số dư (mỗi trang 100) đọc để lấy tên mã hàng của dòng. */
const BALANCE_PAGES = 10;

/** Tên một mã hàng để hiện ở dòng. */
interface VariantInfo {
  sku: string;
  productName: string;
  color: string;
  size: string;
}

const HITS_KEY = queryKey("inventory.documentHits");
const pendingKey = (id: string) => queryKey("inventory.documentPending", id);
const docKey = (id: string) => queryKey(TOPICS.balance, "document", id);

/** Nhớ tên mã hàng vừa tìm thấy (sống qua lần chuyển từ phiếu mới sang phiếu đã lưu). */
function rememberHit(qc: QueryClient, h: VariantSearchHit) {
  qc.setQueryData<Record<string, VariantInfo>>(HITS_KEY, (prev) => ({
    ...prev,
    [h.variantId]: { sku: h.sku, productName: h.productName, color: h.color, size: h.size },
  }));
}

/** Dòng chưa lưu được của phiếu vừa tạo: màn phiếu đã có nhận lại để người dùng lưu lại. */
interface Pending {
  lines: EditLine[];
  notice: string;
}

const isKind = (v: string | null): v is StockDocumentKind => KINDS.some((k) => k === v);

const PERM_CREATE = "inventory.documents.create";
const PERM_POST = "inventory.documents.post";

/**
 * Quyền phiếu như máy chủ (handlers_inventory.go): soạn, hủy theo inventory.documents.create ở kho của phiếu; ghi sổ
 * theo inventory.documents.post ở kho đó; phiếu điều chỉnh đòi cả hai khi tạo và thay dòng. Nhà cung cấp: quyền
 * loại none (grant bất kỳ).
 */
function useGrants() {
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const g = me.data?.grants ?? [];
  return {
    hasCreate: hasPermission(g, PERM_CREATE),
    canEditAt: (warehouseId: string, kind: StockDocumentKind) =>
      canAt(g, PERM_CREATE, warehouseId) && (kind !== "adjust" || canAt(g, PERM_POST, warehouseId)),
    canPostAt: (warehouseId: string) => canAt(g, PERM_POST, warehouseId),
    canSupplier: hasPermission(g, "inventory.suppliers.manage"),
  };
}

function useWarehouses() {
  return useQuery({ queryKey: queryKey("inventory.warehouses"), queryFn: () => unwrap(listWarehouses()) });
}

/** Số dư của kho (tối đa BALANCE_PAGES trang) để lấy tên mã hàng và "có thể bán" của dòng. */
function useBalances(warehouseId: string) {
  return useQuery({
    queryKey: queryKey(TOPICS.balance, "documentLines", warehouseId),
    enabled: warehouseId !== "",
    queryFn: async () => {
      const all: Balance[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < BALANCE_PAGES; i++) {
        const page = await unwrap(
          listBalances({ query: { warehouseId, limit: 100, ...(cursor !== undefined && { cursor }) } }),
        );
        all.push(...page.items);
        cursor = page.nextCursor;
        if (cursor === undefined) break;
      }
      return all;
    },
  });
}

function useHits() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: HITS_KEY,
    queryFn: () => qc.getQueryData<Record<string, VariantInfo>>(HITS_KEY) ?? {},
    staleTime: Infinity,
    gcTime: Infinity,
  }).data;
}

/** Thay toàn bộ dòng của phiếu nháp (khóa chống trùng; version nằm trong body). */
function useReplaceLines() {
  return useWriteAction((key, b: { id: string; body: ReplaceStockDocumentLinesRequest }) =>
    unwrap(replaceStockDocumentLines({ path: { id: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
  );
}

export function DocumentEdit() {
  const { id = "" } = useParams();
  const [sp] = useSearchParams();
  if (id === NEW_DOC) {
    const k = sp.get("kind");
    return <NewDocument key={NEW_DOC} initialKind={isKind(k) ? k : "import"} />;
  }
  return <ExistingDocument key={id} id={id} />;
}

// ---------------------------------------------------------------------------------------------------------------
// Phiếu mới

function NewDocument({ initialKind }: { initialKind: StockDocumentKind }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { hasCreate, canEditAt, canSupplier } = useGrants();
  const warehouses = useWarehouses();
  const [kind, setKind] = useState<StockDocumentKind>(initialKind);
  const [picked, setPicked] = useState("");
  const [supplier, setSupplier] = useState<Supplier | null>(null);
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<EditLine[]>([]);
  const [checked, setChecked] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Chỉ kho người dùng soạn được loại phiếu này (máy chủ trả 403 ở kho khác).
  const list = (warehouses.data ?? []).filter((w) => w.status === "active" && canEditAt(w.id, kind));
  const wh = list.find((w) => w.id === picked) ?? list[0];
  const noAdjustWarehouse = kind === "adjust" && warehouses.isSuccess && list.length === 0;
  const balances = useBalances(wh?.id ?? "");

  const create = useWriteAction((key, body: CreateStockDocumentRequest) =>
    unwrap(createStockDocument({ body, headers: { "Idempotency-Key": key } })),
  );
  const replace = useReplaceLines();

  const errs = checked ? checkLines(lines, kind) : {};

  const save = async () => {
    if (saving || wh === undefined) return;
    setChecked(true);
    if (Object.keys(checkLines(lines, kind)).length > 0) {
      setMessage(TEXT_FIX_LINES);
      return;
    }
    setMessage(null);
    setSaving(true);
    try {
      const body: CreateStockDocumentRequest = {
        warehouseId: wh.id,
        kind,
        ...(hasSupplier(kind) && supplier !== null && { supplierId: supplier.id }),
        ...(note.trim() !== "" && { note: note.trim() }),
      };
      const c = await create.run(body);
      if (!c.ok) {
        setMessage(errorMessage(c.error));
        return;
      }
      let saved = c.data;
      if (lines.length > 0) {
        const r = await replace.run({ id: saved.id, body: { version: saved.version, lines: toApiLines(lines, kind) } });
        if (r.ok) saved = r.data;
        else {
          const pending: Pending = {
            lines,
            notice: `Đã tạo phiếu nháp ${saved.code}, nhưng các dòng chưa lưu: ${errorMessage(r.error)} Bấm Lưu nháp lại.`,
          };
          qc.setQueryData(pendingKey(saved.id), pending);
        }
      }
      qc.setQueryData(docKey(saved.id), saved);
      void qc.invalidateQueries({ queryKey: [TOPICS.balance, "documents"] });
      void navigate(`${DOCS_PATH}/${encodeURIComponent(saved.id)}`, { replace: true });
    } finally {
      setSaving(false);
    }
  };

  const title = `${KIND_TITLE[kind]} mới`;
  if (!hasCreate) {
    return (
      <Stack gap="lg">
        <PageHeader title={title} crumbs={docCrumbs("Phiếu mới")} />
        <Notice tone="err">Bạn chưa được cấp quyền soạn phiếu kho.</Notice>
      </Stack>
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        title={title}
        crumbs={docCrumbs("Phiếu mới")}
        status={<StatusChip tone={statusTone("stockDocument", "draft")}>Nháp</StatusChip>}
        meta="Chưa lưu. Loại, kho, nhà cung cấp chọn được tới lần lưu đầu."
      />
      <div className="card">
        <Stack gap="lg">
          {warehouses.isError && <Notice tone="err">{errorMessage(warehouses.error)}</Notice>}
          {noAdjustWarehouse && <p className="reason">{TEXT_NO_ADJUST_WAREHOUSE}</p>}
          <div className="grid-f">
            <Select
              label="Loại phiếu"
              value={kind}
              onChange={(v) => {
                if (isKind(v)) setKind(v);
              }}
              options={KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
            />
            <WarehouseField warehouses={list} value={wh?.id ?? ""} onChange={setPicked} />
            {hasSupplier(kind) && <SupplierPicker value={supplier} onChange={setSupplier} canCreate={canSupplier} />}
            <label className="field">
              <span>Ghi chú</span>
              <Input
                className="input"
                maxLength={1000}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                }}
              />
            </label>
          </div>

          <LinesEditor
            kind={kind}
            lines={lines}
            errors={errs}
            shortage={null}
            balances={balances.data}
            editable
            onChange={setLines}
          />
          <Stack gap="sm">
            <Totals kind={kind} lines={lines} />
            {message !== null && <Notice tone="err">{message}</Notice>}
            <div className="savebar is-sticky">
              <Button variant="secondary" disabled={saving || wh === undefined} onClick={() => void save()}>
                {saving ? "Đang lưu…" : "Lưu nháp"}
              </Button>
            </div>
          </Stack>
        </Stack>
      </div>
    </Stack>
  );
}

/** Đường dẫn trên thanh trên (thay dòng "← Phiếu kho" cũ; trên điện thoại là nút quay lại). */
function docCrumbs(last: string) {
  return [{ label: "Phiếu kho", to: DOCS_PATH }, { label: last }];
}

// ---------------------------------------------------------------------------------------------------------------
// Phiếu đã có

function ExistingDocument({ id }: { id: string }) {
  const doc = useQuery({ queryKey: docKey(id), queryFn: () => unwrap(getStockDocument({ path: { id } })) });
  // Đã có phiếu thì giữ trình soạn kể cả khi lần tải lại sau (báo hiệu realtime) lỗi: không mất phần đang soạn.
  if (doc.data === undefined) {
    if (doc.isError) {
      return (
        <Stack gap="lg">
          <PageHeader title="Phiếu kho" crumbs={docCrumbs("Phiếu")} />
          <Notice tone="err">{errorMessage(doc.error)}</Notice>
        </Stack>
      );
    }
    return <LoadingState active label="Đang tải phiếu kho" kind="lines" delayMs={0} />;
  }
  // Tải lại lỗi: trả lỗi để trình soạn báo, không lấy bản cũ trong bộ đệm.
  const reload = () =>
    doc
      .refetch()
      .then((r): StockDocument | Error =>
        r.data !== undefined && !r.isError ? r.data : (r.error ?? new Error("không tải được phiếu")),
      );
  return <Editor initial={doc.data} reload={reload} />;
}

interface Shortage {
  variantId: string;
  text: string;
}

function Editor({ initial, reload }: { initial: StockDocument; reload: () => Promise<StockDocument | Error> }) {
  const qc = useQueryClient();
  const { canEditAt, canPostAt } = useGrants();
  const warehouses = useWarehouses();
  const balances = useBalances(initial.warehouseId);
  const [pending] = useState(() => qc.getQueryData<Pending>(pendingKey(initial.id)));
  const [doc, setDoc] = useState(initial);
  const [base, setBase] = useState(() => fromApiLines(initial.lines));
  const [lines, setLines] = useState(() => pending?.lines ?? fromApiLines(initial.lines));
  const [checked, setChecked] = useState(false);
  const [message, setMessage] = useState<string | null>(pending?.notice ?? null);
  const [info, setInfo] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [shortage, setShortage] = useState<Shortage | null>(null);
  const [dialog, setDialog] = useState<"post" | "cancel" | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    if (pending !== undefined) qc.removeQueries({ queryKey: pendingKey(initial.id), exact: true });
  }, [pending, qc, initial.id]);

  const replace = useReplaceLines();
  const post = useWriteAction((key, b: { id: string; body: StockDocumentVersion }) =>
    unwrap(postStockDocument({ path: { id: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
  );
  const cancel = useWriteAction((key, b: { id: string; body: StockDocumentVersion }) =>
    unwrap(cancelStockDocument({ path: { id: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
  );

  const draft = doc.status === "draft";
  // Kho, loại của phiếu không đổi sau lần lưu đầu (API không sửa đầu phiếu), nên quyền tính theo doc.
  const editable = draft && canEditAt(doc.warehouseId, doc.kind);
  const canPost = canPostAt(doc.warehouseId);
  const dirty = !sameLines(lines, base);
  const errs = checked ? checkLines(lines, doc.kind) : {};
  const whName = (warehouses.data ?? []).find((w) => w.id === doc.warehouseId)?.name ?? "";

  const accept = (d: StockDocument) => {
    qc.setQueryData(docKey(d.id), d);
    setDoc(d);
    const ls = fromApiLines(d.lines);
    setBase(ls);
    setLines(ls);
  };

  const fail = (err: unknown) => {
    const code = err instanceof ApiError ? err.code : "";
    if (code === "version_conflict") {
      setConflict(true);
      return;
    }
    if (code === "insufficient_stock") {
      const v = err instanceof ApiError ? err.details.variantId : undefined;
      setShortage({ variantId: typeof v === "string" ? v : "", text: errorMessage(err) });
      void qc.invalidateQueries({ queryKey: [TOPICS.balance, "documentLines", doc.warehouseId] });
      return;
    }
    setMessage(errorMessage(err));
  };

  /** Lưu dòng nếu đã đổi; trả phiếu sau khi lưu, null khi lỗi (đã báo). */
  const saveLines = async (): Promise<StockDocument | null> => {
    setChecked(true);
    if (Object.keys(checkLines(lines, doc.kind)).length > 0) {
      setMessage(TEXT_FIX_LINES);
      return null;
    }
    if (!dirty) return doc;
    const r = await replace.run({ id: doc.id, body: { version: doc.version, lines: toApiLines(lines, doc.kind) } });
    if (!r.ok) {
      fail(r.error);
      return null;
    }
    accept(r.data);
    return r.data;
  };

  const begin = () => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    setInfo(null);
    setConflict(false);
    setShortage(null);
    return true;
  };
  const end = () => {
    busyRef.current = false;
    setBusy(false);
  };

  const onSave = async () => {
    if (!begin()) return;
    try {
      const d = await saveLines();
      if (d !== null) {
        setInfo(TEXT_SAVED);
        void qc.invalidateQueries({ queryKey: [TOPICS.balance, "documents"] });
      }
    } finally {
      end();
    }
  };

  const onPost = async () => {
    if (!begin()) return;
    try {
      const d = await saveLines();
      if (d === null) {
        setDialog(null);
        return;
      }
      const r = await post.run({ id: d.id, body: { version: d.version } });
      setDialog(null);
      if (!r.ok) {
        fail(r.error);
        return;
      }
      accept(r.data);
      void qc.invalidateQueries({ queryKey: [TOPICS.balance] });
    } finally {
      end();
    }
  };

  const onCancel = async () => {
    if (!begin()) return;
    try {
      const r = await cancel.run({ id: doc.id, body: { version: doc.version } });
      setDialog(null);
      if (!r.ok) {
        fail(r.error);
        return;
      }
      accept(r.data);
      void qc.invalidateQueries({ queryKey: [TOPICS.balance, "documents"] });
    } finally {
      end();
    }
  };

  const onReload = async () => {
    const d = await reload();
    if (d instanceof Error) {
      setMessage(errorMessage(d));
      return;
    }
    accept(d);
    setConflict(false);
    setMessage(null);
    setChecked(false);
  };

  const t = totals(lines);
  // Trạng thái đã ở chip cạnh tiêu đề; dòng mô tả chỉ còn kho và giờ.
  const sub =
    doc.status === "posted" && doc.postedAt !== undefined
      ? `${whName} · ghi sổ lúc ${formatTime(doc.postedAt)}`
      : `${whName} · tạo lúc ${formatTime(doc.createdAt)}`;

  return (
    <Stack gap="lg">
      <PageHeader
        title={`${KIND_TITLE[doc.kind]} ${doc.code}`}
        crumbs={docCrumbs(doc.code)}
        status={<StatusChip tone={statusTone("stockDocument", doc.status)}>{STATUS_LABEL[doc.status]}</StatusChip>}
        meta={<span className="wrap-any">{sub}</span>}
      />
      <div className="card">
        <Stack gap="lg">
          <dl className="grid-f doc-info">
            {hasSupplier(doc.kind) && (
              <div className="field">
                <dt className="label">Nhà cung cấp</dt>
                <dd className="wrap-any">{doc.supplierName === "" ? "—" : doc.supplierName}</dd>
              </div>
            )}
            <div className="field">
              <dt className="label">Loại phiếu</dt>
              <dd>{KIND_LABEL[doc.kind]}</dd>
            </div>
            <div className="field">
              <dt className="label">Kho</dt>
              <dd className="wrap-any">{whName}</dd>
            </div>
            {doc.note !== "" && (
              <div className="field">
                <dt className="label">Ghi chú</dt>
                <dd className="wrap-any">{doc.note}</dd>
              </div>
            )}
          </dl>

          {shortage !== null && <ShortageBox s={shortage} balances={balances.data} />}
          {conflict && (
            <Notice
              tone="err"
              action={{
                label: "Tải lại",
                onClick: () => {
                  void onReload();
                },
              }}
            >
              {errorMessage(new ApiError({ status: 409, code: "version_conflict", details: {} }))}
            </Notice>
          )}

          <LinesEditor
            kind={doc.kind}
            lines={lines}
            errors={errs}
            shortage={shortage}
            balances={balances.data}
            editable={editable}
            onChange={(ls) => {
              setLines(ls);
              setInfo(null);
            }}
          />
          <Stack gap="sm">
            <Totals kind={doc.kind} lines={lines} />

            {message !== null && <Notice tone="err">{message}</Notice>}
            {info !== null && (
              <p className="small muted" role="status">
                {info}
              </p>
            )}
            {editable && (
              <>
                <div className="savebar is-sticky">
                  <Button
                    variant="text"
                    disabled={busy}
                    onClick={() => {
                      setDialog("cancel");
                    }}
                  >
                    Hủy phiếu
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={() => void onSave()}>
                    Lưu nháp
                  </Button>
                  <Button
                    variant={canPost ? "primary" : "secondary"}
                    disabled={!canPost || busy || lines.length === 0}
                    onClick={() => {
                      setDialog("post");
                    }}
                  >
                    Ghi sổ…
                  </Button>
                </div>
                {!canPost && <p className="reason doc-reason">{TEXT_NO_POST_RIGHT}</p>}
              </>
            )}
            {doc.status === "posted" && (
              <p className="small muted">Phiếu đã ghi sổ không sửa được. Sửa sai bằng phiếu điều chỉnh.</p>
            )}
          </Stack>
        </Stack>
      </div>

      {dialog === "post" && (
        <ConfirmDialog
          title={`Ghi sổ phiếu ${doc.code}?`}
          confirm="Ghi sổ"
          working="Đang ghi sổ…"
          variant="primary"
          busy={busy}
          onConfirm={() => void onPost()}
          onClose={() => {
            setDialog(null);
          }}
        >
          <p>
            <PostEffect kind={doc.kind} warehouse={whName} units={t.units} skus={t.skus} />
            {hasSupplier(doc.kind) && doc.supplierName !== "" && ` Nhà cung cấp: ${doc.supplierName}.`}
          </p>
          <p className="small muted">
            Sau khi ghi sổ phiếu không sửa, không hủy được. Muốn sửa sai thì tạo phiếu điều chỉnh.
          </p>
        </ConfirmDialog>
      )}
      {dialog === "cancel" && (
        <ConfirmDialog
          title={`Hủy phiếu ${doc.code}?`}
          confirm="Hủy phiếu"
          working="Đang hủy…"
          variant="danger"
          busy={busy}
          onConfirm={() => void onCancel()}
          onClose={() => {
            setDialog(null);
          }}
        >
          <p>Phiếu nháp bị hủy, tồn không đổi. Phiếu đã hủy không mở lại được.</p>
        </ConfirmDialog>
      )}
    </Stack>
  );
}

/** Hộp xác nhận lần hai: "Quay lại" và nút làm; khi đang chạy cả hai khóa, Esc không đóng. */
function ConfirmDialog(p: {
  title: string;
  confirm: string;
  working: string;
  variant: "primary" | "danger";
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const close = () => {
    if (!p.busy) p.onClose();
  };
  return (
    <Dialog
      open
      title={p.title}
      onClose={close}
      footer={
        <>
          <Button variant="secondary" disabled={p.busy} onClick={close}>
            Quay lại
          </Button>
          <Button variant={p.variant} disabled={p.busy} onClick={p.onConfirm}>
            {p.busy ? p.working : p.confirm}
          </Button>
        </>
      }
    >
      {p.children}
    </Dialog>
  );
}

function PostEffect(p: { kind: StockDocumentKind; warehouse: string; units: number; skus: number }) {
  const n = <b className="num">{formatUnits(Math.abs(p.units))}</b>;
  const w = <b>{p.warehouse}</b>;
  const m = ` cái (${String(p.skus)} mã).`;
  switch (p.kind) {
    case "import":
      return (
        <>
          Tồn ở {w} tăng {n}
          {m}
        </>
      );
    case "export":
      return (
        <>
          Tồn ở {w} giảm {n}
          {m}
        </>
      );
    case "damage":
      return (
        <>
          Ở {w}, {n}
          {` cái (${String(p.skus)} mã) chuyển sang hàng lỗi; có thể bán giảm theo.`}
        </>
      );
    case "damage_export":
      return (
        <>
          Hàng lỗi và tồn ở {w} cùng giảm {n}
          {m}
        </>
      );
    case "adjust":
      return (
        <>
          Tồn ở {w} {p.units < 0 ? "giảm" : "tăng"} tổng {n}
          {m}
        </>
      );
  }
}

function ShortageBox(p: { s: Shortage; balances: readonly Balance[] | undefined }) {
  const b = p.balances?.find((x) => x.variantId === p.s.variantId);
  return (
    <Notice tone="err" title={`${p.s.text}.`}>
      {b !== undefined &&
        `Mã ${b.sku} chỉ còn ${String(Math.max(b.available, 0))} có thể bán${b.held > 0 ? ` (${String(b.held)} cái đang giữ cho đơn)` : ""}. `}
      Phiếu vẫn là nháp, tồn chưa đổi. Giảm số lượng rồi ghi sổ lại.
    </Notice>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Bảng dòng và ô quét

function LinesEditor(p: {
  kind: StockDocumentKind;
  lines: EditLine[];
  errors: Record<string, string>;
  shortage: Shortage | null;
  balances: readonly Balance[] | undefined;
  editable: boolean;
  onChange: (ls: EditLine[]) => void;
}) {
  const hits = useHits();
  const isImport = p.kind === "import";
  const infoOf = (id: string): VariantInfo | undefined => hits?.[id] ?? p.balances?.find((b) => b.variantId === id);
  const availableOf = (id: string): string => {
    const b = p.balances?.find((x) => x.variantId === id);
    if (b !== undefined) return formatUnits(b.available);
    return p.balances === undefined ? "…" : "0";
  };
  const set = (variantId: string, patch: Partial<EditLine>) => {
    p.onChange(p.lines.map((l) => (l.variantId === variantId ? { ...l, ...patch } : l)));
  };

  const errOf = (l: EditLine): string | null => {
    const short = p.shortage !== null && p.shortage.variantId === l.variantId ? p.shortage.text : null;
    return p.errors[l.variantId] ?? short;
  };
  const skuOf = (l: EditLine) => infoOf(l.variantId)?.sku ?? "Mã hàng chưa tải được tên";
  const qtyCell = (l: EditLine) => {
    if (!p.editable) return <span className="num">{l.qty}</span>;
    const err = errOf(l);
    return (
      <span className="stepper">
        <ShadButton
          variant="outline"
          size="icon"
          type="button"
          className="ibtn size-tap rounded-r border-rule bg-paper"
          aria-label="Bớt 1"
          onClick={() => {
            p.onChange(stepQty(p.lines, l.variantId, -1, p.kind));
          }}
        >
          −
        </ShadButton>
        <Input
          className={err !== null ? "input is-err" : "input"}
          inputMode="numeric"
          placeholder="VD: 5"
          aria-label="Số lượng"
          value={l.qty}
          onChange={(e) => {
            set(l.variantId, { qty: e.target.value });
          }}
        />
        <ShadButton
          variant="outline"
          size="icon"
          type="button"
          className="ibtn size-tap rounded-r border-rule bg-paper"
          aria-label="Thêm 1"
          onClick={() => {
            p.onChange(stepQty(p.lines, l.variantId, 1, p.kind));
          }}
        >
          +
        </ShadButton>
      </span>
    );
  };
  const columns: DataColumn<EditLine>[] = [
    {
      key: "sku",
      header: "Mã hàng",
      phone: "title",
      cell: (l) => {
        const v = infoOf(l.variantId);
        const err = errOf(l);
        return (
          <span className="doc-line">
            <span className="doc-line-sku">{skuOf(l)}</span>
            {v !== undefined && <span className="doc-line-name">{`${v.productName} · ${v.color} · ${v.size}`}</span>}
            {err !== null && <span className="field-err">{err}</span>}
          </span>
        );
      },
    },
    { key: "qty", header: "Số lượng", cell: qtyCell },
    ...(isImport
      ? [
          {
            key: "cost",
            header: "Giá nhập (₫)",
            cell: (l: EditLine) =>
              p.editable ? (
                <Input
                  className="input num"
                  inputMode="numeric"
                  aria-label="Giá nhập"
                  placeholder="Không bắt buộc"
                  value={l.cost}
                  onChange={(e) => {
                    set(l.variantId, { cost: e.target.value });
                  }}
                />
              ) : (
                <span className="money">{l.cost === "" ? "—" : `${l.cost} ₫`}</span>
              ),
          },
          {
            key: "amount",
            header: "Thành tiền",
            kind: "money" as const,
            cell: (l: EditLine) => {
              const cost = lineCost(l);
              return cost === null ? (
                <span className="muted">—</span>
              ) : (
                <span className="money">{formatMoney(cost)}</span>
              );
            },
          },
        ]
      : [
          {
            key: "available",
            header: "Có thể bán",
            kind: "number" as const,
            cell: (l: EditLine) => <span className="num">{availableOf(l.variantId)}</span>,
          },
        ]),
    ...(p.editable
      ? [
          {
            key: "remove",
            header: <span className="sr-only">Xóa</span>,
            phone: "badge" as const,
            cell: (l: EditLine) => (
              <ShadButton
                variant="outline"
                size="icon"
                type="button"
                className="ibtn size-tap rounded-r border-rule bg-paper"
                aria-label={`Xóa dòng ${skuOf(l)}`}
                onClick={() => {
                  p.onChange(p.lines.filter((x) => x.variantId !== l.variantId));
                }}
              >
                ×
              </ShadButton>
            ),
          },
        ]
      : []),
  ];
  return (
    <Stack gap="md">
      {p.editable && (
        <ScanField
          full={p.lines.length >= MAX_LINES}
          onPick={(variantId) => {
            p.onChange(addScanned(p.lines, variantId));
          }}
        />
      )}
      {p.lines.length > 0 && (
        <DataTable
          caption="Dòng hàng của phiếu"
          columns={columns}
          rows={p.lines}
          rowKey={(l) => l.variantId}
          rowClass={(l) => (errOf(l) !== null ? "is-err" : undefined)}
        />
      )}
      {p.editable && !isImport && (
        <p className="hint">
          Phiếu xuất, chuyển hàng lỗi, xuất hàng lỗi không có nhà cung cấp. Phiếu điều chỉnh nhận số âm (bớt) và số
          dương (thêm).
        </p>
      )}
    </Stack>
  );
}

function Totals({ kind, lines }: { kind: StockDocumentKind; lines: readonly EditLine[] }) {
  if (lines.length === 0) return null;
  const t = totals(lines);
  return (
    <div className="totals">
      <span>
        {`${String(t.skus)} mã · `}
        <b className="num">{formatUnits(t.units)}</b> cái
      </span>
      {kind === "import" && (
        <span>
          Tổng giá nhập: <b className="money">{t.cost === null ? "—" : formatMoney(t.cost)}</b>
        </span>
      )}
    </div>
  );
}

/** Ô "Thêm dòng": máy quét dạng bàn phím gõ mã rồi Enter. Khớp đúng barcode hay SKU (hoặc chỉ một kết quả) → thêm;
 * nhiều kết quả → danh sách để chọn. */
function ScanField({ full, onPick }: { full: boolean; onPick: (variantId: string) => void }) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [options, setOptions] = useState<VariantSearchHit[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const pick = (h: VariantSearchHit) => {
    rememberHit(qc, h);
    onPick(h.variantId);
    setQ("");
    setOptions([]);
    setHint(null);
  };

  const onKey = async (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const term = q.trim();
    if (term === "" || searching) return;
    if (full) {
      setHint(TEXT_TOO_MANY);
      return;
    }
    setSearching(true);
    try {
      const hits = await unwrap(searchVariants({ query: { q: term, limit: 20 } }));
      const up = term.toUpperCase();
      const exact = hits.find((h) => h.barcode === term || h.sku.toUpperCase() === up);
      const one = exact ?? (hits.length === 1 ? hits[0] : undefined);
      if (one !== undefined) pick(one);
      else if (hits.length === 0) {
        setOptions([]);
        setHint(TEXT_NO_MATCH);
      } else {
        setOptions(hits);
        setHint(null);
      }
    } catch (err) {
      setHint(errorMessage(err));
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="field combo">
      <label htmlFor="scan">Thêm dòng</label>
      <Input
        id="scan"
        className="input is-search num"
        placeholder="Quét barcode hoặc gõ SKU, tên mẫu"
        maxLength={100}
        autoComplete="off"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOptions([]);
          setHint(null);
        }}
        onKeyDown={(e) => void onKey(e)}
      />
      {options.length > 0 && (
        <div className="combo-list" role="listbox" aria-label="Mã hàng khớp">
          {options.map((h) => (
            <ShadButton
              variant="ghost"
              key={h.variantId}
              type="button"
              className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent combo-opt"
              role="option"
              aria-selected={false}
              onClick={() => {
                pick(h);
              }}
            >
              {`${h.sku} · ${h.productName} · ${h.color} · ${h.size}`}
            </ShadButton>
          ))}
        </div>
      )}
      <span className={hint === null ? "hint" : "field-err"}>
        {hint ?? "Gõ xong bấm Enter. Máy quét dạng bàn phím: quét cùng mã nhiều lần thì số lượng cộng thêm 1."}
      </span>
    </div>
  );
}
