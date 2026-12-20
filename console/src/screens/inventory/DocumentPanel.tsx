// Khung phải của màn Phiếu kho (Task 729 làm lại trên khung; luồng ghi giữ đúng màn cũ 41cddb47, M1 Task 328):
// soạn, ghi sổ, hủy phiếu. ?mo=moi là phiếu mới (&kind=import chọn sẵn loại); ?mo=<id> là phiếu đã có.
//
// - API không có sửa đầu phiếu: loại, kho, nhà cung cấp, ghi chú chỉ chọn được trước lần lưu đầu.
// - Lưu nháp phiếu mới: createStockDocument rồi replaceStockDocumentLines (hai yêu cầu, mỗi cái một khóa chống trùng);
//   dòng chưa lưu được thì phiếu đã có nhận lại để người dùng lưu lại.
// - Ghi sổ: hộp xác nhận lần hai; dòng chưa lưu thì lưu trước rồi ghi sổ với version mới. Thiếu hàng (insufficient_stock)
//   → câu "Không đủ hàng" ở hộp lỗi và ở đúng dòng, phiếu vẫn nháp. Trùng phiên bản (409) → Tải lại.
// - Tên mã hàng của dòng: API phiếu chỉ trả variantId, nên lấy từ kết quả tìm khi thêm dòng và từ số dư của kho
//   (listBalances, cũng cho "Có thể bán").
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { AlertTriangle, Minus, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import {
  cancelStockDocument,
  createStockDocument,
  getStockDocument,
  listBalances,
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
import { TOPICS, queryKey } from "../../app/queryClient";
import { cn } from "cn";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Code,
  ConfirmDialog,
  EmptyBlock,
  ErrorBlock,
  ErrorLine,
  ForbiddenBlock,
  LoadingLines,
  Money,
  OneLine,
  Section,
  StatusBadge,
  formatMoney,
} from "../../shared/khung";
import {
  KINDS,
  KIND_LABEL,
  KIND_TITLE,
  MAX_LINES,
  STATUS_HUE,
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
import { useInventoryPerms, useWarehouses } from "./inventoryData";
import { SupplierPicker } from "./SupplierPicker";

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
const PERM_CREATE = "inventory.documents.create";
const PERM_POST = "inventory.documents.post";

interface VariantInfo {
  sku: string;
  productName: string;
  color: string;
  size: string;
}
const HITS_KEY = queryKey("inventory.documentHits");
const pendingKey = (id: string) => queryKey("inventory.documentPending", id);
export const docKey = (id: string) => queryKey(TOPICS.balance, "document", id);
const DOCS_KEY = [TOPICS.balance, "documents"];

/** Nhớ tên mã hàng vừa tìm thấy (sống qua lần chuyển từ phiếu mới sang phiếu đã lưu). */
function rememberHit(qc: QueryClient, h: VariantSearchHit) {
  qc.setQueryData<Record<string, VariantInfo>>(HITS_KEY, (prev) => ({
    ...prev,
    [h.variantId]: { sku: h.sku, productName: h.productName, color: h.color, size: h.size },
  }));
}

/** Dòng chưa lưu được của phiếu vừa tạo: phiếu đã có nhận lại để người dùng lưu lại. */
interface Pending {
  lines: EditLine[];
  notice: string;
}
const isKind = (v: string | null): v is StockDocumentKind => KINDS.some((k) => k === v);

/**
 * Quyền phiếu như máy chủ (handlers_inventory.go): soạn, hủy theo inventory.documents.create ở kho của phiếu; ghi sổ
 * theo inventory.documents.post ở kho đó; phiếu điều chỉnh đòi cả hai khi tạo và thay dòng.
 */
function useDocPerms() {
  const perms = useInventoryPerms();
  return {
    hasCreate: perms.can(PERM_CREATE),
    canEditAt: (warehouseId: string, kind: StockDocumentKind) =>
      perms.canAt(PERM_CREATE, warehouseId) && (kind !== "adjust" || perms.canAt(PERM_POST, warehouseId)),
    canPostAt: (warehouseId: string) => perms.canAt(PERM_POST, warehouseId),
    canSupplier: perms.can("inventory.suppliers.manage"),
  };
}

/** Số dư của kho (tối đa BALANCE_PAGES trang) để lấy tên mã hàng và "có thể bán" của dòng. */
function useLineBalances(warehouseId: string) {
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

function PanelHead(p: { title: string; status: ReactNode; sub: ReactNode }) {
  return (
    <header className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h2 className="min-w-0 text-xl font-semibold wrap-anywhere">{p.title}</h2>
        {p.status}
      </div>
      <span className="text-xs text-muted-foreground">{p.sub}</span>
    </header>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Phiếu mới

/** Form phiếu mới ở khung phải; lưu xong mở phiếu vừa tạo (onSaved). */
export function NewDocument({ onSaved }: { onSaved: (id: string) => void }) {
  const [sp] = useSearchParams();
  const k = sp.get("kind");
  return <NewDocumentForm key={k ?? ""} initialKind={isKind(k) ? k : "import"} onSaved={onSaved} />;
}

function NewDocumentForm({ initialKind, onSaved }: { initialKind: StockDocumentKind; onSaved: (id: string) => void }) {
  const qc = useQueryClient();
  const { hasCreate, canEditAt, canSupplier } = useDocPerms();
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
  const balances = useLineBalances(wh?.id ?? "");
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
      void qc.invalidateQueries({ queryKey: DOCS_KEY });
      onSaved(saved.id);
    } finally {
      setSaving(false);
    }
  };

  const title = `${KIND_TITLE[kind]} mới`;
  if (!hasCreate)
    return (
      <div className="p-5">
        <ForbiddenBlock what="soạn phiếu kho" />
      </div>
    );
  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:p-5">
      <PanelHead
        title={title}
        status={<StatusBadge hue={STATUS_HUE.draft}>Nháp</StatusBadge>}
        sub="Chưa lưu. Loại, kho, nhà cung cấp chọn được tới lần lưu đầu."
      />
      {warehouses.isError && <ErrorLine text={errorMessage(warehouses.error)} />}
      {noAdjustWarehouse && <ErrorLine text={TEXT_NO_ADJUST_WAREHOUSE} />}
      <Section title="Đầu phiếu">
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="doc-kind">Loại phiếu</Label>
            <Select
              value={kind}
              onValueChange={(v) => {
                if (isKind(v)) setKind(v);
              }}
            >
              <SelectTrigger id="doc-kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KINDS.map((x) => (
                  <SelectItem key={x} value={x}>
                    {KIND_LABEL[x]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="doc-wh">Kho</Label>
            <Select value={wh?.id ?? ""} onValueChange={setPicked} disabled={list.length === 0}>
              <SelectTrigger id="doc-wh" className="w-full">
                <SelectValue placeholder="Chưa có kho soạn được" />
              </SelectTrigger>
              <SelectContent>
                {list.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {hasSupplier(kind) && <SupplierPicker value={supplier} onChange={setSupplier} canCreate={canSupplier} />}
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="doc-note">Ghi chú</Label>
            <Input
              id="doc-note"
              maxLength={1000}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
              }}
            />
          </div>
        </div>
      </Section>
      <LinesEditor
        kind={kind}
        lines={lines}
        errors={errs}
        shortage={null}
        balances={balances.data}
        editable
        onChange={setLines}
      />
      <Totals kind={kind} lines={lines} />
      {message !== null && <ErrorLine text={message} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" disabled={saving || wh === undefined} onClick={() => void save()}>
          {saving ? "Đang lưu…" : "Lưu nháp"}
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Phiếu đã có

export function DocumentPanel({ id, onDirty }: { id: string; onDirty: (dirty: boolean) => void }) {
  const doc = useQuery({ queryKey: docKey(id), queryFn: () => unwrap(getStockDocument({ path: { id } })) });
  // Đã có phiếu thì giữ trình soạn kể cả khi lần tải lại sau (báo hiệu realtime) lỗi: không mất phần đang soạn.
  if (doc.data === undefined) {
    if (doc.isError) {
      const e = doc.error;
      return (
        <div className="p-5">
          {e instanceof ApiError && e.status === 404 ? (
            <EmptyBlock title="Không tìm thấy phiếu này" text="Phiếu có thể ở kho bạn chưa được xem." />
          ) : e instanceof ApiError && e.status === 403 ? (
            <ForbiddenBlock what="xem phiếu này" />
          ) : (
            <ErrorBlock
              what="phiếu kho"
              {...(e instanceof ApiError ? { requestId: e.requestId } : {})}
              onRetry={() => void doc.refetch()}
            />
          )}
        </div>
      );
    }
    return (
      <div className="p-5">
        <LoadingLines />
      </div>
    );
  }
  // Tải lại lỗi: trả lỗi để trình soạn báo, không lấy bản cũ trong bộ đệm.
  const reload = () =>
    doc
      .refetch()
      .then((r): StockDocument | Error =>
        r.data !== undefined && !r.isError ? r.data : (r.error ?? new Error("không tải được phiếu")),
      );
  return <Editor key={id} initial={doc.data} reload={reload} onDirty={onDirty} />;
}

interface Shortage {
  variantId: string;
  text: string;
}

function Editor({
  initial,
  reload,
  onDirty,
}: {
  initial: StockDocument;
  reload: () => Promise<StockDocument | Error>;
  onDirty: (dirty: boolean) => void;
}) {
  const qc = useQueryClient();
  const { canEditAt, canPostAt } = useDocPerms();
  const warehouses = useWarehouses();
  const balances = useLineBalances(initial.warehouseId);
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
  // Dòng sửa chưa lưu: khung hỏi Lưu · Bỏ · Ở lại khi đổi phiếu hay đóng.
  useEffect(() => {
    onDirty(dirty && editable);
  }, [dirty, editable, onDirty]);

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
        void qc.invalidateQueries({ queryKey: DOCS_KEY });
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
      void qc.invalidateQueries({ queryKey: DOCS_KEY });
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
  const sub =
    doc.status === "posted" && doc.postedAt !== undefined
      ? `${whName} · ghi sổ lúc ${formatTime(doc.postedAt)}`
      : `${whName} · tạo lúc ${formatTime(doc.createdAt)}${doc.createdBy === undefined ? "" : ` · ${doc.createdBy.name}`}`;
  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:p-5">
      <PanelHead
        title={`${KIND_TITLE[doc.kind]} ${doc.code}`}
        status={<StatusBadge hue={STATUS_HUE[doc.status]}>{STATUS_LABEL[doc.status]}</StatusBadge>}
        sub={sub}
      />
      <Section title="Đầu phiếu">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {(
            [
              ["Loại phiếu", KIND_LABEL[doc.kind]],
              ["Kho", whName],
              ...(hasSupplier(doc.kind)
                ? [["Nhà cung cấp", doc.supplierName === "" ? "—" : doc.supplierName] satisfies [string, string]]
                : []),
              ...(doc.note === "" ? [] : [["Ghi chú", doc.note] satisfies [string, string]]),
            ] satisfies [string, string][]
          ).map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="min-w-0 wrap-anywhere">{v}</dd>
            </div>
          ))}
        </dl>
      </Section>
      {shortage !== null && <ShortageBox s={shortage} balances={balances.data} />}
      {conflict && (
        <ErrorLine
          text={errorMessage(new ApiError({ status: 409, code: "version_conflict", details: {} }))}
          action={
            <Button size="sm" variant="outline" onClick={() => void onReload()}>
              Tải lại
            </Button>
          }
        />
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
      <Totals kind={doc.kind} lines={lines} />
      {message !== null && <ErrorLine text={message} />}
      {info !== null && (
        <p className="text-sm text-muted-foreground" role="status">
          {info}
        </p>
      )}
      {editable && (
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="ghost"
              className="text-destructive"
              disabled={busy}
              onClick={() => {
                setDialog("cancel");
              }}
            >
              Hủy phiếu
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => void onSave()}>
              Lưu nháp
            </Button>
            <Button
              disabled={!canPost || busy || lines.length === 0}
              onClick={() => {
                setDialog("post");
              }}
            >
              Ghi sổ…
            </Button>
          </div>
          {!canPost && <p className="text-xs text-muted-foreground">{TEXT_NO_POST_RIGHT}</p>}
        </div>
      )}
      {doc.status === "posted" && (
        <p className="text-sm text-muted-foreground">Phiếu đã ghi sổ không sửa được. Sửa sai bằng phiếu điều chỉnh.</p>
      )}
      <ConfirmDialog
        open={dialog === "post"}
        onOpenChange={(o) => {
          if (!o) setDialog(null);
        }}
        title={`Ghi sổ phiếu ${doc.code}?`}
        text={
          <>
            <PostEffect kind={doc.kind} warehouse={whName} units={t.units} skus={t.skus} />
            {hasSupplier(doc.kind) && doc.supplierName !== "" && ` Nhà cung cấp: ${doc.supplierName}.`} Sau khi ghi sổ
            phiếu không sửa, không hủy được. Muốn sửa sai thì tạo phiếu điều chỉnh.
          </>
        }
        confirmLabel={busy ? "Đang ghi sổ…" : "Ghi sổ"}
        cancelLabel="Quay lại"
        danger={false}
        busy={busy}
        onConfirm={() => void onPost()}
      />
      <ConfirmDialog
        open={dialog === "cancel"}
        onOpenChange={(o) => {
          if (!o) setDialog(null);
        }}
        title={`Hủy phiếu ${doc.code}?`}
        text="Phiếu nháp bị hủy, tồn không đổi. Phiếu đã hủy không mở lại được."
        confirmLabel={busy ? "Đang hủy…" : "Hủy phiếu"}
        cancelLabel="Quay lại"
        danger
        busy={busy}
        onConfirm={() => void onCancel()}
      />
    </div>
  );
}

function PostEffect(p: { kind: StockDocumentKind; warehouse: string; units: number; skus: number }) {
  const n = <b className="tabular-nums">{formatUnits(Math.abs(p.units))}</b>;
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
    <Alert variant="destructive" role="alert">
      <AlertTriangle />
      <AlertTitle className="line-clamp-none wrap-anywhere">{`${p.s.text}.`}</AlertTitle>
      <AlertDescription>
        {b !== undefined &&
          `Mã ${b.sku} chỉ còn ${String(Math.max(b.available, 0))} có thể bán${b.held > 0 ? ` (${String(b.held)} cái đang giữ cho đơn)` : ""}. `}
        Phiếu vẫn là nháp, tồn chưa đổi. Giảm số lượng rồi ghi sổ lại.
      </AlertDescription>
    </Alert>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Dòng hàng và ô quét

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
  return (
    <Section title={`Dòng hàng (${String(p.lines.length)})`}>
      <div className="flex min-w-0 flex-col gap-3">
        {p.editable && (
          <ScanField
            full={p.lines.length >= MAX_LINES}
            onPick={(variantId) => {
              p.onChange(addScanned(p.lines, variantId));
            }}
          />
        )}
        {p.lines.length > 0 && (
          <ul aria-label="Dòng hàng của phiếu" className="flex min-w-0 flex-col gap-2">
            {p.lines.map((l) => {
              const v = infoOf(l.variantId);
              const err = errOf(l);
              const cost = lineCost(l);
              return (
                <li
                  key={l.variantId}
                  aria-invalid={err !== null || undefined}
                  className="flex min-w-0 flex-col gap-2 rounded-md border p-2.5 text-sm aria-invalid:border-destructive"
                >
                  <div className="flex min-w-0 items-start gap-2">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <Code cut>{skuOf(l)}</Code>
                      {v !== undefined && (
                        <OneLine
                          text={`${v.productName} · ${v.color} · ${v.size}`}
                          className="text-xs text-muted-foreground"
                        />
                      )}
                    </span>
                    {p.editable && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Xóa dòng ${skuOf(l)}`}
                        onClick={() => {
                          p.onChange(p.lines.filter((x) => x.variantId !== l.variantId));
                        }}
                      >
                        <X />
                      </Button>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
                    {p.editable ? (
                      <span className="flex items-center gap-1">
                        <Button
                          variant="outline"
                          size="icon-sm"
                          aria-label="Bớt 1"
                          onClick={() => {
                            p.onChange(stepQty(p.lines, l.variantId, -1, p.kind));
                          }}
                        >
                          <Minus />
                        </Button>
                        <Input
                          className="h-8 w-20 text-right tabular-nums"
                          inputMode="numeric"
                          placeholder="VD: 5"
                          aria-label="Số lượng"
                          aria-invalid={err !== null || undefined}
                          value={l.qty}
                          onChange={(e) => {
                            set(l.variantId, { qty: e.target.value });
                          }}
                        />
                        <Button
                          variant="outline"
                          size="icon-sm"
                          aria-label="Thêm 1"
                          onClick={() => {
                            p.onChange(stepQty(p.lines, l.variantId, 1, p.kind));
                          }}
                        >
                          <Plus />
                        </Button>
                      </span>
                    ) : (
                      <span className="tabular-nums">{`Số lượng ${l.qty}`}</span>
                    )}
                    {isImport ? (
                      <>
                        {p.editable ? (
                          <Input
                            className="h-8 w-32 text-right tabular-nums"
                            inputMode="numeric"
                            aria-label="Giá nhập"
                            placeholder="Giá nhập (₫)"
                            value={l.cost}
                            onChange={(e) => {
                              set(l.variantId, { cost: e.target.value });
                            }}
                          />
                        ) : (
                          <span className="tabular-nums text-muted-foreground">
                            {l.cost === "" ? "Chưa có giá nhập" : `Giá nhập ${l.cost} ₫`}
                          </span>
                        )}
                        <span className="ml-auto text-muted-foreground">
                          {"Thành tiền "}
                          {cost === null ? "—" : <Money value={cost} className="text-foreground" />}
                        </span>
                      </>
                    ) : (
                      <span className="ml-auto text-muted-foreground tabular-nums">
                        {`Có thể bán ${availableOf(l.variantId)}`}
                      </span>
                    )}
                  </div>
                  {err !== null && <p className="text-xs text-destructive">{err}</p>}
                </li>
              );
            })}
          </ul>
        )}
        {p.editable && !isImport && (
          <p className="text-xs text-muted-foreground">
            Phiếu xuất, chuyển hàng lỗi, xuất hàng lỗi không có nhà cung cấp. Phiếu điều chỉnh nhận số âm (bớt) và số
            dương (thêm).
          </p>
        )}
      </div>
    </Section>
  );
}

function Totals({ kind, lines }: { kind: StockDocumentKind; lines: readonly EditLine[] }) {
  if (lines.length === 0) return null;
  const t = totals(lines);
  return (
    <div className="flex flex-wrap justify-end gap-x-4 gap-y-1 text-sm">
      <span>
        {`${String(t.skus)} mã · `}
        <b className="tabular-nums">{formatUnits(t.units)}</b> cái
      </span>
      {kind === "import" && (
        <span>
          Tổng giá nhập: <b className="tabular-nums">{t.cost === null ? "—" : formatMoney(t.cost)}</b>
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
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor="scan">Thêm dòng</Label>
      <Input
        id="scan"
        className="font-mono"
        placeholder="Quét barcode hoặc gõ SKU, tên mẫu"
        maxLength={100}
        autoComplete="off"
        aria-invalid={hint !== null || undefined}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOptions([]);
          setHint(null);
        }}
        onKeyDown={(e) => void onKey(e)}
      />
      {options.length > 0 && (
        <div role="listbox" aria-label="Mã hàng khớp" className="flex min-w-0 flex-col rounded-md border p-1">
          {options.map((h) => (
            <Button
              key={h.variantId}
              variant="ghost"
              role="option"
              aria-selected={false}
              className="h-auto justify-start py-1.5 text-left font-normal"
              onClick={() => {
                pick(h);
              }}
            >
              <OneLine text={`${h.sku} · ${h.productName} · ${h.color} · ${h.size}`} />
            </Button>
          ))}
        </div>
      )}
      <p className={cn("text-xs", hint === null ? "text-muted-foreground" : "text-destructive")}>
        {hint ?? "Gõ xong bấm Enter. Máy quét dạng bàn phím: quét cùng mã nhiều lần thì số lượng cộng thêm 1."}
      </p>
    </div>
  );
}
