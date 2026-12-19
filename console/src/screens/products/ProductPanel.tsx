// Form thêm / sửa mẫu trong khung phải của /san-pham (Task 723; mẫu src/mau1812/ProductScreen.tsx hướng C: thanh Lưu
// dính đầu, cột chính Thông tin chung · Biến thể · Giá · Ảnh, cột phải Bán ở đâu · Tóm tắt). Logic giữ của ProductEdit
// cũ (Task 324, 325, 326, 641, 16/12): ?mo=moi tạo mẫu bằng một createProduct kèm mọi biến thể, rồi phân loại; ?mo=<id>
// là bản nháp giữ version lúc mở, Lưu chia thành các bước theo editRules.savePlan, mỗi bước một khóa chống trùng
// (useWriteAction). Người khác vừa lưu → hộp "Ở lại / Tải lại mẫu". Chọn Ngừng bán thì hỏi lại (S4). Xóa mẫu (xóa mềm,
// khôi phục 30 ngày ở thẻ Đã xóa) trong ⋯ của thanh Lưu. Bài viết soạn trong ngăn bên phải (Sheet).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import {
  addVariant,
  createProduct,
  deleteProduct,
  getProduct,
  getProductClassification,
  listAttributes,
  listBalances,
  listCategories,
  listTags,
  listWarehouses,
  reorderProductVariants,
  setProductClassification,
  updateProduct,
  updateVariant,
  type AddVariantRequest,
  type Attribute,
  type Category,
  type CreateProductRequest,
  type Product,
  type ProductClassification,
  type ProductImage,
  type ProductStatus,
  type ReorderProductVariantsRequest,
  type SetClassificationRequest,
  type Tag,
  type UpdateProductRequest,
  type UpdateVariantRequest,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  ConfirmDialog,
  ErrorBlock,
  ErrorSummary,
  FormBar,
  LoadingLines,
  NEW_ID,
  OneLine,
  Section,
  StatusBadge,
  formatCount,
  type FormError,
} from "../../shared/khung";
import { ArticleEditor } from "./ArticleEditor";
import { articleSummary, BLOCK_LABEL, locateInvalid, type EditBlock } from "./articleRules";
import {
  applyClassification,
  applyOrder,
  applyProduct,
  applyVariant,
  changeSummary,
  charCount,
  classificationBody,
  classificationChanged,
  createBody,
  draftFromProduct,
  emptyDraft,
  orderIds,
  MAX_DESCRIPTION,
  MAX_NAME,
  MEASURE_KEYS,
  savePlan,
  setCode,
  validate,
  type Draft,
  type MeasureKey,
  type Pair,
  type RowErrors,
  type SaveStep,
  type Validation,
} from "./editRules";
import { ImageManager } from "./ImageManager";
import { categoryOptions, STATUS_CHIP, STATUSES } from "./productRules";
import { usePerms } from "../don/orderData";
import { useUploads, type Uploads } from "./useUpload";
import { PriceBulk, StockLinks, VariantGrid, variantCountText } from "./VariantGrid";

export const TEXT_CONFLICT = "Mẫu đã thay đổi, tải lại.";
export const TEXT_CONFLICT_MORE = "Có người vừa lưu mẫu này. Thay đổi của bạn chưa được lưu.";
export const TEXT_SKU_TAKEN = "Mã hàng đã có";
const TEXT_SKU_TAKEN_CREATE = "Mã hàng đã có: một SKU trong bảng đã dùng cho mẫu khác. Sửa SKU rồi lưu lại.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS_OPTION: Readonly<Record<ProductStatus, string>> = {
  active: "Đang bán",
  draft: "Nháp",
  discontinued: "Ngừng bán",
};
const MEASURE_LABEL: Record<MeasureKey, string> = { length: "Dài (cm)", width: "Rộng (cm)", height: "Cao (cm)" };
const NO_CATEGORY = "chua-chon";

export interface ProductPanelProps {
  /** Mã mẫu, hay NEW_ID (form thêm mới). */
  id: string;
  onDirty: (dirty: boolean) => void;
  /** Tạo xong: mở mẫu vừa tạo. */
  onCreated: (id: string) => void;
  /** Xóa xong: đóng khung. */
  onDeleted?: () => void;
}

export function ProductPanel({ id, onDirty, onCreated, onDeleted }: ProductPanelProps) {
  if (id === NEW_ID)
    return <EditForm mode="create" initial={emptyDraft()} onReload={null} onDirty={onDirty} onCreated={onCreated} />;
  if (!UUID.test(id)) return <NotFound />;
  return <ExistingProduct id={id} onDirty={onDirty} onCreated={onCreated} onDeleted={onDeleted} />;
}

function NotFound() {
  return (
    <div className="p-6">
      <Alert>
        <AlertTitle>Không có mẫu này</AlertTitle>
        <AlertDescription>Mẫu có thể đã bị xóa. Xem ở thẻ Đã xóa của Sản phẩm.</AlertDescription>
      </Alert>
    </div>
  );
}

function ExistingProduct({ id, onDirty, onCreated, onDeleted }: ProductPanelProps) {
  const product = useQuery({
    queryKey: queryKey(TOPICS.product, "detail", id),
    queryFn: () => unwrap(getProduct({ path: { id } })),
  });
  const cls = useQuery({
    queryKey: queryKey(TOPICS.product, "classification", id),
    queryFn: () => unwrap(getProductClassification({ path: { id } })),
  });
  // Mỗi lần tải lại (bấm "Tải lại mẫu" hay lưu xong) dựng bản nháp mới từ dữ liệu vừa đọc.
  const [generation, setGeneration] = useState(0);
  // Ảnh đang tải lên sống ở đây: lưu mẫu hay tải lại mẫu không làm mất.
  const uploads = useUploads();
  const [snapshot, setSnapshot] = useState<{ p: Product; c: ProductClassification } | null>(null);
  if (snapshot === null && product.data !== undefined && cls.data !== undefined) {
    setSnapshot({ p: product.data, c: cls.data });
  }
  // Đọc lỗi thì refetch vẫn trả dữ liệu cũ: không dựng lại bản nháp từ đó, trả câu lỗi cho biểu mẫu báo.
  const reload = async (): Promise<string | null> => {
    const [p, c] = await Promise.all([product.refetch(), cls.refetch()]);
    const err = p.error ?? c.error;
    if (err !== null) return errorMessage(err);
    if (p.data === undefined || c.data === undefined) return errorMessage(null);
    setSnapshot({ p: p.data, c: c.data });
    setGeneration((g) => g + 1);
    return null;
  };
  if (snapshot === null) {
    const err = product.error ?? cls.error;
    if (err instanceof ApiError && err.status === 404) return <NotFound />;
    if (err !== null)
      return (
        <div className="p-4">
          <ErrorBlock
            what="mẫu"
            requestId={err instanceof ApiError ? err.requestId : undefined}
            onRetry={() => {
              void product.refetch();
              void cls.refetch();
            }}
          />
        </div>
      );
    return (
      <div className="flex flex-col gap-4 p-4 md:p-5">
        <LoadingLines rows={10} />
      </div>
    );
  }
  return (
    <EditForm
      key={generation}
      mode="edit"
      productId={id}
      initialImages={snapshot.p.images}
      uploads={uploads}
      initial={draftFromProduct(snapshot.p, snapshot.c)}
      onReload={reload}
      onDirty={onDirty}
      onCreated={onCreated}
      onDeleted={onDeleted}
    />
  );
}

interface EditFormProps {
  mode: "create" | "edit";
  productId?: string;
  initialImages?: readonly ProductImage[];
  uploads?: Uploads;
  initial: Draft;
  /** Đọc lại mẫu và dựng bản nháp mới (chỉ trang sửa); đọc lỗi → câu lỗi, bản nháp giữ nguyên. */
  onReload: (() => Promise<string | null>) | null;
  onDirty: (dirty: boolean) => void;
  onCreated: (id: string) => void;
  onDeleted?: () => void;
}

type StepResult = { ok: true; pair: Pair } | { ok: false; error: unknown };
const NO_IMAGES: readonly ProductImage[] = [];

/** Lỗi của lần bấm Lưu thành danh sách cho khối "Chưa lưu được: N lỗi cần sửa". */
function formErrors(v: Validation, draft: Draft, articleErrors: Readonly<Record<string, string>>): FormError[] {
  const out: FormError[] = [];
  const f = v.fields;
  if (f.code !== undefined) out.push({ field: "sp-ma", label: "Mã sản phẩm:", text: f.code });
  if (f.name !== undefined) out.push({ field: "sp-ten", label: "Tên sản phẩm:", text: f.name });
  if (f.description !== undefined) out.push({ field: "sp-mota", label: "Mô tả ngắn:", text: f.description });
  for (const k of MEASURE_KEYS) {
    const e = f[k];
    if (e !== undefined) out.push({ field: `sp-${k}`, label: `${MEASURE_LABEL[k]}:`, text: e });
  }
  if (f.variants !== undefined) out.push({ label: "Biến thể:", text: f.variants });
  for (const r of draft.rows) {
    const e = v.rows[r.key];
    if (e === undefined) continue;
    for (const text of [e.sku, e.barcode, e.price, e.costPrice])
      if (text !== undefined) out.push({ label: `${r.color} · ${r.size}:`, text });
  }
  const blocks = Object.keys(articleErrors).length;
  if (f.article !== undefined) out.push({ label: "Bài viết:", text: f.article });
  else if (blocks > 0) out.push({ label: "Bài viết:", text: `${formatCount(blocks)} khối cần sửa` });
  return out;
}

function EditForm({
  mode,
  productId = "",
  initialImages = NO_IMAGES,
  uploads,
  initial,
  onReload,
  onDirty,
  onCreated,
  onDeleted,
}: EditFormProps) {
  const qc = useQueryClient();
  const perms = usePerms();
  const canManage = perms.can("catalog.manage");
  const canUpload = perms.can("files.upload");
  const cats = useQuery({ queryKey: queryKey("catalog.categories"), queryFn: () => unwrap(listCategories()) });
  const tags = useQuery({ queryKey: queryKey("catalog.tags"), queryFn: () => unwrap(listTags()) });
  const attrs = useQuery({ queryKey: queryKey("catalog.attributes"), queryFn: () => unwrap(listAttributes()) });
  const canReadStock = mode === "edit" && perms.can("inventory.read");
  const canStockDoc = perms.can("inventory.documents.create");
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
    enabled: canReadStock,
  });
  // Tồn của mẫu: số có thể bán theo biến thể, cộng mọi kho người xem đọc được (q = mã mẫu, tối đa 100 dòng mỗi kho).
  const stock = useQuery({
    queryKey: queryKey(TOPICS.product, "stock", productId, (warehouses.data ?? []).map((w) => w.id).join(",")),
    enabled: canReadStock && warehouses.data !== undefined && initial.code !== "",
    queryFn: async () => {
      const m = new Map<string, number>();
      for (const w of warehouses.data ?? []) {
        const page = await unwrap(listBalances({ query: { warehouseId: w.id, q: initial.code, limit: 100 } }));
        for (const b of page.items)
          if (b.productCode === initial.code) m.set(b.variantId, (m.get(b.variantId) ?? 0) + b.available);
      }
      return m;
    },
  });

  const [pair, setPair] = useState<Pair>({ base: initial, edit: initial });
  const { base, edit } = pair;
  const setEdit = (d: Draft) => {
    setPair((p) => ({ ...p, edit: d }));
  };
  const [checked, setChecked] = useState<Validation | null>(null);
  const [serverRows, setServerRows] = useState<Record<string, RowErrors>>({});
  const [codeError, setCodeError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [images, setImages] = useState(initialImages);
  const [imagePending, setImagePending] = useState(false);
  // Khối máy chủ báo sai (invalid_article): câu lỗi kèm đúng khối lúc gửi; sửa khối đó thì lỗi tắt.
  const [articleSrv, setArticleSrv] = useState<Record<string, { block: EditBlock; error: string }>>({});
  const [articleOpen, setArticleOpen] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [stopAsk, setStopAsk] = useState(false);
  const [deleteAsk, setDeleteAsk] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | undefined>(undefined);
  const asking = useRef(false);

  const headers = (key: string) => ({ "Idempotency-Key": key });
  const create = useWriteAction((key, body: CreateProductRequest) =>
    unwrap(createProduct({ body, headers: headers(key) })),
  );
  const upd = useWriteAction((key, b: { id: string; body: UpdateProductRequest }) =>
    unwrap(updateProduct({ path: { id: b.id }, body: b.body, headers: headers(key) })),
  );
  const classify = useWriteAction((key, b: { id: string; body: SetClassificationRequest }) =>
    unwrap(setProductClassification({ path: { id: b.id }, body: b.body, headers: headers(key) })),
  );
  const add = useWriteAction((key, b: { id: string; body: AddVariantRequest }) =>
    unwrap(addVariant({ path: { id: b.id }, body: b.body, headers: headers(key) })),
  );
  const reorder = useWriteAction((key, b: { id: string; body: ReorderProductVariantsRequest }) =>
    unwrap(reorderProductVariants({ path: { id: b.id }, body: b.body, headers: headers(key) })),
  );
  const updV = useWriteAction((key, b: { id: string; body: UpdateVariantRequest }) =>
    unwrap(updateVariant({ path: { id: b.id }, body: b.body, headers: headers(key) })),
  );
  const del = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(deleteProduct({ path: { id: b.id }, body: { version: b.version }, headers: headers(key) })),
  );

  const readOnly = !canManage;
  const lock = readOnly || saving;
  const plan = useMemo(() => (mode === "edit" ? savePlan(base, edit) : []), [mode, base, edit]);
  const changes = useMemo(() => changeSummary(plan), [plan]);
  // Trang tạo luôn lưu được (mẫu mới); "có thay đổi chưa lưu" để hỏi khi rời chỉ tính khi đã gõ gì đó.
  const changed = mode === "create" ? JSON.stringify(base) !== JSON.stringify(edit) : plan.length > 0;
  const dirty = !readOnly && (mode === "create" || plan.length > 0);
  useEffect(() => {
    onDirty(changed && !readOnly);
  }, [changed, readOnly, onDirty]);

  // Lỗi kiểm trước khi gửi chỉ hiện sau lần bấm Lưu đầu, và cập nhật theo bản nháp từ đó.
  const live = checked === null ? null : validate(edit, mode);
  const rowErrors: Record<string, RowErrors> = { ...(live?.rows ?? {}) };
  for (const [k, e] of Object.entries(serverRows)) rowErrors[k] = { ...e, ...rowErrors[k] };
  const fieldErr = live?.fields ?? {};
  const articleErrors: Record<string, string> = {};
  for (const [k, v] of Object.entries(articleSrv))
    if (edit.article.some((b) => b === v.block)) articleErrors[k] = v.error;
  Object.assign(articleErrors, live?.article ?? {});
  const articleBox = articleSummary(edit.article, articleErrors);
  const errors = live !== null && !live.ok ? formErrors(live, edit, articleErrors) : [];

  const runStep = async (p: Pair, step: SaveStep): Promise<StepResult> => {
    const v = p.edit.version;
    switch (step.kind) {
      case "product": {
        const r = await upd.run({ id: productId, body: { version: v, ...step.body } });
        return r.ok ? { ok: true, pair: applyProduct(p, r.data) } : r;
      }
      case "classification": {
        const r = await classify.run({ id: productId, body: { version: v, ...step.body } });
        return r.ok ? { ok: true, pair: applyClassification(p, r.data) } : r;
      }
      case "add": {
        const r = await add.run({ id: productId, body: { productVersion: v, ...step.body } });
        return r.ok ? { ok: true, pair: applyVariant(p, step.key, r.data) } : r;
      }
      case "order": {
        const r = await reorder.run({ id: productId, body: { productVersion: v, variantIds: orderIds(p.edit) } });
        return r.ok ? { ok: true, pair: applyOrder(p, r.data) } : r;
      }
      case "variant": {
        const r = await updV.run({ id: step.id, body: step.body });
        return r.ok ? { ok: true, pair: applyVariant(p, step.key, r.data) } : r;
      }
    }
  };

  const reloadForm = () => {
    if (onReload === null) return;
    void onReload().then((e) => {
      if (e !== null) setMessage(`Chưa tải lại được mẫu: ${e}`);
    });
  };

  // S19: người khác vừa lưu mẫu (409 version_conflict, hay ảnh nhảy version) → hộp hỏi Ở lại / Tải lại mẫu.
  const askConflict = () => {
    if (asking.current) return;
    asking.current = true;
    setConflictOpen(true);
  };

  const showError = (err: unknown, step: SaveStep | null) => {
    const code = err instanceof ApiError ? err.code : "";
    if (code === "version_conflict") {
      askConflict();
      return;
    }
    const rowKey = step !== null && (step.kind === "add" || step.kind === "variant") ? step.key : null;
    if (rowKey !== null && code === "sku_taken") {
      setServerRows({ [rowKey]: { sku: TEXT_SKU_TAKEN } });
      setMessage(`Chưa lưu xong: ${TEXT_SKU_TAKEN.toLowerCase()}, sửa dòng được tô đỏ.`);
      return;
    }
    if (rowKey !== null && code === "barcode_taken") {
      setServerRows({ [rowKey]: { barcode: errorMessage(err) } });
      setMessage("Chưa lưu xong: sửa dòng được tô đỏ.");
      return;
    }
    if (code === "invalid_article") {
      const found = locateInvalid(edit.article, images);
      const srv: Record<string, { block: EditBlock; error: string }> = {};
      for (const b of edit.article) {
        const e = found[b.key];
        if (e !== undefined) srv[b.key] = { block: b, error: e };
      }
      setArticleSrv(srv);
      if (Object.keys(srv).length === 0) setMessage(errorMessage(err));
      return;
    }
    if (mode === "create" && code === "sku_taken") {
      setMessage(TEXT_SKU_TAKEN_CREATE);
      return;
    }
    if (mode === "create" && code === "code_taken") {
      setCodeError(errorMessage(err));
      return;
    }
    setMessage(errorMessage(err));
  };

  const save = async () => {
    if (saving || imagePending) return;
    const v = validate(edit, mode);
    setChecked(v);
    setServerRows({});
    setArticleSrv({});
    setCodeError(null);
    if (!v.ok) {
      // Khối "Chưa lưu được: N lỗi cần sửa" (ErrorSummary) đã liệt kê lỗi: không thêm hộp báo thứ hai.
      setMessage(null);
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.scrollIntoView({ block: "center" });
      return;
    }
    setMessage(null);
    setSaving(true);
    try {
      if (mode === "create") {
        const r = await create.run(createBody(edit));
        if (!r.ok) {
          showError(r.error, null);
          return;
        }
        if (classificationChanged(base, edit)) {
          const c = await classify.run({
            id: r.data.id,
            body: { version: r.data.version, ...classificationBody(edit) },
          });
          if (!c.ok)
            setMessage(
              `Đã tạo mẫu ${r.data.code}, nhưng phân loại chưa lưu: ${errorMessage(c.error)} Chọn lại rồi bấm Lưu.`,
            );
        }
        await qc.invalidateQueries({ queryKey: queryKey(TOPICS.product) });
        // Bản đã lưu = bản nháp: "chưa lưu" tắt trước khi mở mẫu vừa tạo.
        setPair({ base: edit, edit });
        onDirty(false);
        onCreated(r.data.id);
        return;
      }
      let p: Pair = pair;
      for (const step of plan) {
        const r = await runStep(p, step);
        if (!r.ok) {
          setPair(p);
          showError(r.error, step);
          return;
        }
        p = r.pair;
      }
      setPair(p);
      await qc.invalidateQueries({ queryKey: queryKey(TOPICS.product, "list") });
      await qc.invalidateQueries({ queryKey: queryKey(TOPICS.product, "counts") });
      if (onReload !== null) {
        const e = await onReload();
        if (e !== null) setMessage(`Đã lưu, nhưng chưa tải lại được mẫu: ${e}`);
      }
    } finally {
      setSaving(false);
    }
  };

  // Thao tác ảnh xong: version chỉ tăng bởi thao tác đó → bản nháp nhận version (lần lưu sau không xung đột oan); nhảy
  // hơn (người khác vừa sửa) → giữ version cũ, hỏi tải lại (không đè thay đổi của người khác).
  const onImages = (p: Product, accepted: boolean) => {
    setImages(p.images);
    if (accepted)
      setPair((x) => ({ base: { ...x.base, version: p.version }, edit: { ...x.edit, version: p.version } }));
    else askConflict();
  };
  const savedColors = base.rows.filter((r) => r.id !== undefined).map((r) => r.color);

  const discard = () => {
    setPair((p) => ({ ...p, edit: p.base }));
    setChecked(null);
    setServerRows({});
    setArticleSrv({});
    setCodeError(null);
    setMessage(null);
  };

  const changeStatus = (next: string) => {
    const st = STATUSES.find((s) => s === next);
    if (st === undefined || st === edit.status) return;
    if (st === "discontinued") setStopAsk(true);
    else setEdit({ ...edit, status: st });
  };

  const remove = async () => {
    setDeleting(true);
    setDeleteError(undefined);
    const r = await del.run({ id: productId, version: edit.version });
    setDeleting(false);
    if (!r.ok) {
      if (r.error instanceof ApiError && r.error.code === "version_conflict") {
        setDeleteAsk(false);
        askConflict();
      } else setDeleteError(errorMessage(r.error));
      return;
    }
    setDeleteAsk(false);
    onDirty(false);
    await qc.invalidateQueries({ queryKey: queryKey(TOPICS.product) });
    onDeleted?.();
  };

  const stockTotal =
    stock.data === undefined ? null : Array.from(stock.data.values()).reduce((n, v) => n + Math.max(0, v), 0);
  const blockKinds = Array.from(new Set(edit.article.map((b) => BLOCK_LABEL[b.type])));
  const articleLine =
    edit.article.length === 0
      ? "Chưa có khối nào · website chỉ hiện mô tả ngắn"
      : `${formatCount(edit.article.length)} khối · ${blockKinds.join(", ")}`;
  const title = mode === "create" ? "Thêm sản phẩm" : base.name;
  const note = imagePending ? "Chờ ảnh tải xong rồi lưu" : mode === "create" ? "Mẫu mới, chưa lưu" : undefined;

  const codeErr = fieldErr.code ?? codeError ?? undefined;
  const general = (
    <FieldGroup className="gap-4">
      <Field data-invalid={fieldErr.name !== undefined || undefined}>
        <FieldLabel htmlFor="sp-ten">Tên sản phẩm</FieldLabel>
        <Input
          id="sp-ten"
          className="h-ctl"
          value={edit.name}
          placeholder="VD: Đầm suông công sở cổ vuông tay lỡ"
          disabled={lock}
          aria-invalid={fieldErr.name !== undefined || undefined}
          onChange={(e) => {
            setEdit({ ...edit, name: e.target.value });
          }}
        />
        {fieldErr.name !== undefined ? (
          <FieldError>{fieldErr.name}</FieldError>
        ) : (
          <FieldDescription>
            {formatCount(charCount(edit.name.trim()))} / {formatCount(MAX_NAME)} ký tự
          </FieldDescription>
        )}
      </Field>
      <div className="grid gap-4 md:grid-cols-2">
        <Field data-invalid={codeErr !== undefined || undefined}>
          <FieldLabel htmlFor="sp-ma">Mã sản phẩm</FieldLabel>
          <Input
            id="sp-ma"
            className="h-ctl font-mono"
            value={edit.code}
            placeholder="VD: DAM0123"
            maxLength={64}
            disabled={lock || mode === "edit"}
            aria-invalid={codeErr !== undefined || undefined}
            onChange={(e) => {
              setEdit(setCode(edit, e.target.value));
            }}
          />
          {codeErr !== undefined ? (
            <FieldError>{codeErr}</FieldError>
          ) : (
            mode === "edit" && <FieldDescription>Mẫu đã lưu không đổi mã.</FieldDescription>
          )}
        </Field>
        <CategoryField
          value={edit.categoryId}
          categories={cats.data ?? []}
          disabled={lock}
          onChange={(categoryId) => {
            setEdit({ ...edit, categoryId });
          }}
        />
      </div>
      <Field data-invalid={fieldErr.description !== undefined || undefined}>
        <FieldLabel htmlFor="sp-mota">Mô tả ngắn</FieldLabel>
        <Textarea
          id="sp-mota"
          rows={4}
          value={edit.description}
          placeholder="VD: Chất lụa Hàn mềm, không nhăn, đứng dáng. Hợp đi làm và dự tiệc nhẹ."
          disabled={lock}
          aria-invalid={fieldErr.description !== undefined || undefined}
          onChange={(e) => {
            setEdit({ ...edit, description: e.target.value });
          }}
        />
        {fieldErr.description !== undefined ? (
          <FieldError>{fieldErr.description}</FieldError>
        ) : (
          <FieldDescription>
            {formatCount(charCount(edit.description))} / {formatCount(MAX_DESCRIPTION)} ký tự · mỗi dòng thành một đoạn
            trên web
          </FieldDescription>
        )}
      </Field>
      {/* Số đo của mẫu (Task 516, 517): website hiện "Dài 72,5 cm · Rộng 20 cm", chỉ các số đã nhập. */}
      <div className="grid gap-4 md:grid-cols-3">
        {MEASURE_KEYS.map((k) => (
          <Field key={k} data-invalid={fieldErr[k] !== undefined || undefined}>
            <FieldLabel htmlFor={`sp-${k}`}>{MEASURE_LABEL[k]}</FieldLabel>
            <Input
              id={`sp-${k}`}
              className="h-ctl font-mono tabular-nums"
              inputMode="decimal"
              value={edit.measure[k]}
              placeholder="VD: 72,5"
              disabled={lock}
              aria-invalid={fieldErr[k] !== undefined || undefined}
              onChange={(e) => {
                setEdit({ ...edit, measure: { ...edit.measure, [k]: e.target.value } });
              }}
            />
            {fieldErr[k] !== undefined ? (
              <FieldError>{fieldErr[k]}</FieldError>
            ) : (
              k === "length" && <FieldDescription>Để trống nếu không có</FieldDescription>
            )}
          </Field>
        ))}
      </div>
    </FieldGroup>
  );

  const side = (
    <>
      <Section title="Bán ở đâu">
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel>Trạng thái</FieldLabel>
            <Select value={edit.status} onValueChange={changeStatus} disabled={lock}>
              <SelectTrigger className="h-ctl! w-full" aria-label="Trạng thái mẫu">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUSES.map((st) => (
                  <SelectItem key={st} value={st}>
                    {STATUS_OPTION[st]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {edit.status !== base.status && <FieldDescription>Đổi khi bấm Lưu.</FieldDescription>}
          </Field>
          <TagField
            value={edit.tagIds}
            tags={tags.data ?? []}
            disabled={lock}
            onChange={(tagIds) => {
              setEdit({ ...edit, tagIds });
            }}
          />
          <AttributeFields
            attributes={attrs.data ?? []}
            chosen={edit.attributeValueIds}
            disabled={lock}
            onChange={(attributeValueIds) => {
              setEdit({ ...edit, attributeValueIds });
            }}
          />
        </FieldGroup>
      </Section>
      {mode === "edit" && (
        <Section title="Tóm tắt">
          <dl className="grid grid-cols-2 gap-y-1.5 text-sm">
            {stockTotal !== null && (
              <>
                <dt className="text-muted-foreground">Tổng tồn</dt>
                <dd className="text-right font-mono tabular-nums">{formatCount(stockTotal)}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Biến thể</dt>
            <dd className="text-right font-mono tabular-nums">{formatCount(base.rows.length)}</dd>
            <dt className="text-muted-foreground">Ảnh</dt>
            <dd className="text-right font-mono tabular-nums">{formatCount(images.length)}</dd>
          </dl>
        </Section>
      )}
    </>
  );

  return (
    <>
      <FormBar
        title={title}
        note={note}
        dirty={dirty && !imagePending}
        saving={saving}
        errorCount={errors.length}
        onSave={() => void save()}
        onReset={mode === "edit" ? discard : undefined}
        extra={
          <>
            {mode === "edit" && (
              <StatusBadge hue={STATUS_CHIP[base.status].hue} className="max-lg:hidden">
                {STATUS_CHIP[base.status].label}
              </StatusBadge>
            )}
            {mode === "edit" && canManage && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" className="size-ctl" aria-label="Thêm thao tác với mẫu">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={saving}
                    onSelect={() => {
                      setDeleteError(undefined);
                      setDeleteAsk(true);
                    }}
                  >
                    Xóa mẫu…
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        }
        className="max-md:top-12"
      />
      <div className="grid gap-4 p-4 md:p-5 xl:grid-cols-[1fr_280px]">
        <div className="flex min-w-0 flex-col gap-4">
          {readOnly && perms.loaded && (
            <Alert>
              <AlertDescription>Bạn đang xem. Cần quyền sửa sản phẩm để đổi mẫu này.</AlertDescription>
            </Alert>
          )}
          <ErrorSummary errors={errors} />
          {message !== null && (
            <Alert variant="destructive">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}
          {mode === "edit" && changes.text !== "" && dirty && (
            <p className="text-xs text-muted-foreground">Chưa lưu: {changes.text}.</p>
          )}
          <Section title="Thông tin chung">{general}</Section>
          <Section title="Biến thể" aside={mode === "edit" && canStockDoc ? <StockLinks /> : undefined}>
            <p className="-mt-1 mb-3 text-xs text-muted-foreground">{variantCountText(edit)}</p>
            <VariantGrid
              draft={edit}
              errors={rowErrors}
              disabled={lock}
              {...(stock.data === undefined ? {} : { stock: stock.data })}
              onChange={setEdit}
            />
          </Section>
          {!readOnly && (
            <Section title="Giá">
              <p className="-mt-1 mb-3 text-xs text-muted-foreground">
                Đặt cùng lúc cho cả mẫu hay một màu; giá từng biến thể sửa ở lưới trên.
              </p>
              <PriceBulk draft={edit} disabled={lock} onChange={setEdit} />
            </Section>
          )}
          <Section
            title="Ảnh"
            aside={<span className="text-xs text-muted-foreground">{formatCount(images.length)} ảnh</span>}
          >
            {mode === "edit" && uploads !== undefined ? (
              <ImageManager
                productId={productId}
                images={images}
                version={edit.version}
                colors={savedColors}
                canManage={canManage}
                canUpload={canUpload}
                busy={saving}
                uploads={uploads}
                onProduct={onImages}
                onPending={setImagePending}
                onConflict={askConflict}
              />
            ) : (
              <p className="text-sm text-muted-foreground">Lưu mẫu lần đầu rồi thêm ảnh ở đây.</p>
            )}
          </Section>
          <Section
            title="Bài viết chi tiết"
            aside={
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setArticleOpen(true);
                }}
              >
                {readOnly ? "Xem" : "Mở"}
              </Button>
            }
          >
            <OneLine text={articleLine} className="text-sm text-muted-foreground" />
            {articleBox !== null && (
              <Alert variant="destructive" className="mt-3">
                <AlertTitle>{articleBox.title}</AlertTitle>
                <AlertDescription>{articleBox.detail}</AlertDescription>
              </Alert>
            )}
          </Section>
        </div>
        <div className="flex min-w-0 flex-col gap-4">{side}</div>
      </div>

      <Sheet open={articleOpen} onOpenChange={setArticleOpen}>
        <SheetContent side="right" className="w-full gap-0 sm:max-w-xl">
          <SheetHeader className="border-b">
            <SheetTitle>Bài viết chi tiết</SheetTitle>
            <SheetDescription>Lưu cùng nút Lưu của mẫu.</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <ArticleEditor
              blocks={edit.article}
              images={images}
              errors={articleErrors}
              {...(fieldErr.article === undefined ? {} : { articleError: fieldErr.article })}
              readOnly={lock}
              onChange={(article) => {
                setEdit({ ...edit, article });
              }}
            />
          </div>
          <SheetFooter className="border-t">
            <Button
              onClick={() => {
                setArticleOpen(false);
              }}
            >
              Xong
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <AlertDialog
        open={conflictOpen}
        onOpenChange={(o) => {
          setConflictOpen(o);
          if (!o) asking.current = false;
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{TEXT_CONFLICT}</AlertDialogTitle>
            <AlertDialogDescription>
              {TEXT_CONFLICT_MORE}
              {onReload !== null &&
                ` ${changes.count > 0 ? `Tải lại sẽ bỏ ${formatCount(changes.count)} thay đổi của bạn. ` : ""}Muốn giữ thì chép ra trước.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Ở lại</AlertDialogCancel>
            {onReload !== null && (
              <Button
                onClick={() => {
                  setConflictOpen(false);
                  asking.current = false;
                  reloadForm();
                }}
              >
                Tải lại mẫu
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ConfirmDialog
        open={stopAsk}
        onOpenChange={setStopAsk}
        title={`Ngừng bán cả mẫu ${edit.code === "" ? "này" : edit.code}?`}
        text={`${edit.rows.length > 0 ? `Cả ${formatCount(edit.rows.length)} biến thể` : "Mẫu"} không lên đơn mới được; đơn cũ vẫn tra được. Có hiệu lực khi bấm Lưu. Đổi lại "Đang bán" bất cứ lúc nào.`}
        confirmLabel="Chọn Ngừng bán"
        cancelLabel={`Giữ ${STATUS_OPTION[edit.status]}`}
        danger
        onConfirm={() => {
          setStopAsk(false);
          setPair((p) => ({ ...p, edit: { ...p.edit, status: "discontinued" } }));
        }}
      />

      <ConfirmDialog
        open={deleteAsk}
        onOpenChange={setDeleteAsk}
        title={`Xóa mẫu ${base.code}?`}
        text={`"${base.name}" chuyển vào Đã xóa, khôi phục được trong 30 ngày. Website gỡ mẫu này ngay; mã, SKU và barcode vẫn giữ chỗ.`}
        confirmLabel="Xóa mẫu"
        danger
        busy={deleting}
        error={deleteError}
        onConfirm={() => void remove()}
      />
    </>
  );
}

function CategoryField({
  value,
  categories,
  disabled,
  onChange,
}: {
  value: string;
  categories: readonly Category[];
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  const options = categoryOptions(categories);
  // Danh mục đang gán đã lưu trữ: vẫn hiện (không tự bỏ khi lưu phần khác).
  const archived = value !== "" && !options.some((o) => o.id === value);
  const archivedName = archived ? categories.find((c) => c.id === value)?.name : undefined;
  return (
    <Field>
      <FieldLabel>Danh mục</FieldLabel>
      <Select
        value={value === "" ? NO_CATEGORY : value}
        disabled={disabled}
        onValueChange={(v) => {
          onChange(v === NO_CATEGORY ? "" : v);
        }}
      >
        <SelectTrigger className="h-ctl! w-full" aria-label="Danh mục">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_CATEGORY}>Chưa chọn</SelectItem>
          {archived && (
            <SelectItem value={value}>
              {archivedName === undefined ? "Danh mục đang gán" : `${archivedName} (đã lưu trữ)`}
            </SelectItem>
          )}
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** Nhãn (điều khiển kệ hàng trên web): nhiều nhãn; chọn trong ô nổi có ô tích. */
function TagField({
  value,
  tags,
  disabled,
  onChange,
}: {
  value: readonly string[];
  tags: readonly Tag[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
}) {
  const chosen = tags.filter((t) => value.includes(t.id));
  return (
    <Field>
      <FieldLabel>Nhãn</FieldLabel>
      <div className="flex flex-wrap items-center gap-1.5">
        {chosen.map((t) => (
          <Badge key={t.id} variant="outline" className="max-w-full">
            <OneLine text={t.name} />
          </Badge>
        ))}
        {!disabled && (
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="xs">
                {chosen.length === 0 ? "Thêm nhãn" : "Đổi nhãn"}
                <ChevronDown />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="flex max-h-72 w-64 flex-col gap-2 overflow-y-auto">
              {tags.length === 0 && <p className="text-sm text-muted-foreground">Chưa có nhãn nào.</p>}
              {tags.map((t) => (
                <Field key={t.id} orientation="horizontal">
                  <Checkbox
                    id={`nhan-${t.id}`}
                    checked={value.includes(t.id)}
                    onCheckedChange={(on) => {
                      onChange(on === true ? [...value, t.id] : value.filter((x) => x !== t.id));
                    }}
                  />
                  <FieldLabel htmlFor={`nhan-${t.id}`} className="min-w-0 font-normal">
                    <OneLine text={t.name} />
                  </FieldLabel>
                </Field>
              ))}
            </PopoverContent>
          </Popover>
        )}
        {disabled && chosen.length === 0 && <span className="text-sm text-muted-foreground">Chưa có nhãn</span>}
      </div>
      <FieldDescription>Điều khiển kệ hàng trên web.</FieldDescription>
    </Field>
  );
}

/** Thuộc tính: đã chọn hiện ô chọn; chưa chọn thu vào một dòng "N thuộc tính chưa chọn" (mockup ux-1612 mục 6). */
function AttributeFields({
  attributes,
  chosen,
  disabled,
  onChange,
}: {
  attributes: readonly Attribute[];
  chosen: readonly string[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const has = (a: Attribute) => a.values.some((v) => chosen.includes(v.id));
  const shown = showAll ? attributes : attributes.filter(has);
  const hidden = showAll ? 0 : attributes.length - shown.length;
  const NONE = "chua-chon";
  return (
    <>
      {shown.map((a) => {
        const ids = new Set(a.values.map((v) => v.id));
        const cur = chosen.find((v) => ids.has(v)) ?? "";
        return (
          <Field key={a.id}>
            <FieldLabel className="min-w-0">
              <OneLine text={a.name} />
            </FieldLabel>
            <Select
              value={cur === "" ? NONE : cur}
              disabled={disabled}
              onValueChange={(v) => {
                const rest = chosen.filter((x) => !ids.has(x));
                onChange(v === NONE ? rest : [...rest, v]);
              }}
            >
              <SelectTrigger className="h-ctl! w-full" aria-label={a.name}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Chưa chọn</SelectItem>
                {a.values.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        );
      })}
      {hidden > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => {
            setShowAll(true);
          }}
        >
          {formatCount(hidden)} thuộc tính chưa chọn
          <ChevronDown />
        </Button>
      )}
    </>
  );
}
