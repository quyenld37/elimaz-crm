// Màn Sản phẩm — thêm và sửa mẫu (kế hoạch M1 Task 324; mockup docs/mockups/m1/san-pham-sua.html, trạng thái A, C).
// "/san-pham/moi": tạo mẫu bằng một createProduct kèm mọi biến thể. "/san-pham/<id>": bản nháp giữ version lúc mở; Lưu
// chia thành các bước theo editRules.savePlan, mỗi bước một khóa chống trùng (useWriteAction). Người khác vừa lưu →
// "Mẫu đã thay đổi, tải lại." Báo hiệu realtime tải lại dữ liệu nền nhưng không đè bản nháp.
// Khối Ảnh (Task 325, ImageManager) nằm ở cột phải trên thẻ Phân loại: ảnh tải lên (useUploads) sống ở ExistingProduct
// nên lưu mẫu hay tải lại mẫu không làm mất; thao tác ảnh tăng version mẫu, bản nháp nhận version mới.
// Trình soạn bài viết (Task 326, ArticleEditor) ở cột trái dưới thẻ Thông tin; bài viết đi trong bước sửa mẫu. Máy chủ
// trả invalid_article (thân lỗi không nói khối nào) → locateInvalid tìm khối sai để tô đỏ; không tìm ra → câu chung.
// Task 641 (mockup nhom-san-pham-kho mục 2): đầu trang PageHeader, một thanh Lưu dính đáy (SaveBar: "N thay đổi chưa lưu",
// "Còn N ô cần sửa", cuộn tới ô sai đầu tiên), hộp hỏi khi rời trang chưa lưu (useUnsavedGuard, HV24), chọn Ngừng bán thì
// hỏi (S4), "có người vừa sửa" là hộp hỏi Ở lại / Tải lại (S19), bài viết thu một dòng và soạn trong khung bên phải (S20),
// điện thoại chia thẻ Biến thể / Phân loại / Bài viết (S17).
// 16/12 (mockup docs/mockups/ux-1612/san-pham.html): thẻ "Giá và tồn" đầu cột chính, cột phải 380px (Ảnh, Phân loại);
// trạng thái chỉ một chỗ (chip + menu "Trạng thái ▾" ở đầu trang); tồn đọc từ Kho (listBalances theo mã mẫu, cộng các kho
// được xem); thuộc tính chưa chọn thu vào một dòng.

import { ChevronDownIcon } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import {
  addVariant,
  createProduct,
  getMe,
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
import { ArticleEditor } from "./ArticleEditor";
import { articleSummary, BLOCK_LABEL, locateInvalid, type EditBlock } from "./articleRules";
import { useWriteAction } from "../../app/idempotency";
import { hasPermission } from "../../app/nav";
import { TOPICS, queryKey } from "../../app/queryClient";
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
  type Pair,
  type RowErrors,
  type SaveStep,
  type MeasureKey,
  type Validation,
} from "./editRules";
import { ImageManager } from "./ImageManager";
import { categoryOptions, STATUS_CHIP, STATUSES } from "./productRules";
import { useUploads, type Uploads } from "./useUpload";
import { VariantGrid } from "./VariantGrid";
import "./products.css";
import {
  ask,
  Button,
  Drawer,
  ErrorState,
  LoadingState,
  MultiSelect,
  NotFoundState,
  Notice,
  ActionMenu,
  PageHeader,
  SaveBar,
  Select,
  Stack,
  StatusChip,
  Tabs,
  TextField,
  useUnsavedGuard,
} from "../../ui";

export const TEXT_CONFLICT = "Mẫu đã thay đổi, tải lại.";
export const TEXT_CONFLICT_MORE = "Có người vừa lưu mẫu này. Thay đổi của bạn chưa được lưu.";
export const TEXT_SKU_TAKEN = "Mã hàng đã có";
const TEXT_SKU_TAKEN_CREATE = "Mã hàng đã có: một SKU trong bảng đã dùng cho mẫu khác. Sửa SKU rồi lưu lại.";
const TEXT_FIX_FIELDS = "Chưa lưu: có ô chưa đúng, xem các ô được tô đỏ.";
const NEW_ID = "moi";
const LIST = "/san-pham";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Chữ của ô chọn trạng thái mẫu (mockup). */
const STATUS_OPTION: Readonly<Record<ProductStatus, string>> = {
  active: "Đang bán",
  draft: "Nháp (ẩn với khách)",
  discontinued: "Ngừng bán",
};

const NUM = new Intl.NumberFormat("vi-VN");

/** Câu báo mang theo khi chuyển từ trang tạo sang trang sửa (phân loại chưa lưu được). */
function noticeOf(state: unknown): string | null {
  if (typeof state !== "object" || state === null || !("notice" in state)) return null;
  return typeof state.notice === "string" ? state.notice : null;
}

const NOT_FOUND = (
  <NotFoundState
    title="Không có mẫu này"
    text="Mẫu có thể đã bị xóa. Xem ở thẻ Đã xóa của Sản phẩm."
    back={{ label: "Về danh sách sản phẩm", to: LIST }}
  />
);

export function ProductEdit() {
  const { id = "" } = useParams();
  if (id === NEW_ID) return <EditForm key={NEW_ID} mode="create" initial={emptyDraft()} onReload={null} />;
  if (!UUID.test(id)) return NOT_FOUND;
  return <ExistingProduct key={id} id={id} />;
}

function ExistingProduct({ id }: { id: string }) {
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
    if (err instanceof ApiError && err.status === 404) return NOT_FOUND;
    if (err !== null)
      return (
        <ErrorState
          error={err}
          title="Không tải được mẫu"
          retrying={product.isFetching || cls.isFetching}
          onRetry={() => {
            void product.refetch();
            void cls.refetch();
          }}
        />
      );
    return <LoadingState active label="Đang tải mẫu" kind="lines" />;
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
    />
  );
}

interface EditFormProps {
  mode: "create" | "edit";
  productId?: string;
  /** Ảnh đang hiện lúc đọc mẫu (trang sửa). */
  initialImages?: readonly ProductImage[];
  /** Ảnh đang tải lên của trang sửa (sống ngoài biểu mẫu). */
  uploads?: Uploads;
  initial: Draft;
  /** Đọc lại mẫu và dựng bản nháp mới (chỉ trang sửa); đọc lỗi → câu lỗi, bản nháp giữ nguyên. */
  onReload: (() => Promise<string | null>) | null;
}

type StepResult = { ok: true; pair: Pair } | { ok: false; error: unknown };
type Pane = "variants" | "classification" | "article";

const NO_IMAGES: readonly ProductImage[] = [];

/** Số ô sai (ô của biến thể, ô của biểu mẫu, khối bài viết) cho dòng "Còn N ô cần sửa" của thanh Lưu. */
function errorCount(v: Validation): number {
  const rows = Object.values(v.rows).reduce((n, r) => n + Object.keys(r).length, 0);
  return rows + Object.keys(v.fields).length + Object.keys(v.article).length;
}

function EditForm({ mode, productId = "", initialImages = NO_IMAGES, uploads, initial, onReload }: EditFormProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const canManage = hasPermission(me.data?.grants ?? [], "catalog.manage");
  const canUpload = hasPermission(me.data?.grants ?? [], "files.upload");
  const cats = useQuery({ queryKey: queryKey("catalog.categories"), queryFn: () => unwrap(listCategories()) });
  const tags = useQuery({ queryKey: queryKey("catalog.tags"), queryFn: () => unwrap(listTags()) });
  const attrs = useQuery({ queryKey: queryKey("catalog.attributes"), queryFn: () => unwrap(listAttributes()) });
  const grants = me.data?.grants ?? [];
  const canReadStock = mode === "edit" && hasPermission(grants, "inventory.read");
  const canStockDoc = hasPermission(grants, "inventory.documents.create");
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
  const [message, setMessage] = useState<string | null>(noticeOf(location.state));
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | undefined>(undefined);
  const [images, setImages] = useState(initialImages);
  const [imagePending, setImagePending] = useState(false);
  // Khối máy chủ báo sai (invalid_article): câu lỗi kèm đúng khối lúc gửi; sửa khối đó thì lỗi tắt.
  const [articleSrv, setArticleSrv] = useState<Record<string, { block: EditBlock; error: string }>>({});
  const [articleOpen, setArticleOpen] = useState(false);
  const [pane, setPane] = useState<Pane>("variants");
  // Tạo xong: rời trang tạo sau khi thanh "chưa lưu" đã tắt (không bị hộp hỏi khi rời trang chặn).
  const [created, setCreated] = useState<{ id: string; notice: string | null } | null>(null);
  const [scrollTick, setScrollTick] = useState(0);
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

  const readOnly = !canManage;
  const lock = readOnly || saving;
  const plan = useMemo(() => (mode === "edit" ? savePlan(base, edit) : []), [mode, base, edit]);
  const changes = useMemo(() => changeSummary(plan), [plan]);
  // Trang tạo luôn lưu được (mẫu mới); "có thay đổi chưa lưu" để hỏi khi rời trang chỉ tính khi đã gõ gì đó.
  const dirty = mode === "create" || plan.length > 0;
  const changed = mode === "create" ? JSON.stringify(base) !== JSON.stringify(edit) : plan.length > 0;
  useUnsavedGuard(changed && created === null && !readOnly, {
    count: mode === "edit" ? changes.count : undefined,
    detail: mode === "edit" ? `${changes.text.charAt(0).toUpperCase()}${changes.text.slice(1)}.` : undefined,
  });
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
  const wrong = live !== null && !live.ok ? errorCount(live) : 0;

  useEffect(() => {
    if (created !== null)
      void navigate(`${LIST}/${encodeURIComponent(created.id)}`, { replace: true, state: { notice: created.notice } });
  }, [created, navigate]);
  // Bấm Lưu mà còn ô sai: cuộn tới ô sai đầu tiên.
  useEffect(() => {
    if (scrollTick === 0) return;
    document.querySelector<HTMLElement>('[aria-invalid="true"]')?.scrollIntoView({ block: "center" });
  }, [scrollTick]);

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
  const askConflict = async () => {
    if (asking.current) return;
    asking.current = true;
    const lost = changes.count;
    const pick = await ask({
      title: TEXT_CONFLICT,
      body: (
        <>
          <p>{TEXT_CONFLICT_MORE}</p>
          {onReload !== null && (
            <p>{lost > 0 ? `Tải lại sẽ bỏ ${NUM.format(lost)} thay đổi của bạn. ` : ""}Muốn giữ thì chép ra trước.</p>
          )}
        </>
      ),
      tone: "warn",
      actions: [
        { value: "stay", label: "Ở lại", variant: "secondary" },
        ...(onReload !== null ? [{ value: "reload", label: "Tải lại mẫu", variant: "primary" as const }] : []),
      ],
      focusValue: "stay",
    });
    asking.current = false;
    if (pick === "reload") reloadForm();
  };

  const showError = (err: unknown, step: SaveStep | null) => {
    const code = err instanceof ApiError ? err.code : "";
    if (code === "version_conflict") {
      void askConflict();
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
    if (saving) return;
    const v = validate(edit, mode);
    setChecked(v);
    setServerRows({});
    setArticleSrv({});
    setCodeError(null);
    if (!v.ok) {
      // Chỉ bài viết sai: hộp lỗi bài viết (trạng thái C) đủ, không thêm câu chung.
      const onlyArticle = Object.keys(v.rows).length === 0 && Object.keys(v.fields).length === 0;
      setMessage(onlyArticle ? null : TEXT_FIX_FIELDS);
      setScrollTick((t) => t + 1);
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
        let notice: string | null = null;
        if (classificationChanged(base, edit)) {
          const c = await classify.run({
            id: r.data.id,
            body: { version: r.data.version, ...classificationBody(edit) },
          });
          if (!c.ok)
            notice = `Đã tạo mẫu ${r.data.code}, nhưng phân loại chưa lưu: ${errorMessage(c.error)} Chọn lại rồi bấm Lưu mẫu.`;
        }
        await qc.invalidateQueries({ queryKey: [TOPICS.product, "list"] });
        // Bản đã lưu = bản nháp: thanh "chưa lưu" tắt trước khi rời trang.
        setPair({ base: edit, edit });
        setCreated({ id: r.data.id, notice });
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
      setSavedAt(new Date());
      await qc.invalidateQueries({ queryKey: [TOPICS.product, "list"] });
      if (onReload !== null) {
        const e = await onReload();
        if (e !== null) setMessage(`Đã lưu, nhưng chưa tải lại được mẫu: ${e}`);
      }
    } finally {
      setSaving(false);
    }
  };

  // Thao tác ảnh xong: ảnh mới; version chỉ tăng bởi thao tác đó → bản nháp nhận version (lần lưu sau không xung đột
  // oan); nhảy hơn (người khác vừa sửa) → giữ version cũ, hỏi tải lại (không đè thay đổi của người khác).
  const onImages = (p: Product, accepted: boolean) => {
    setImages(p.images);
    if (accepted)
      setPair((x) => ({ base: { ...x.base, version: p.version }, edit: { ...x.edit, version: p.version } }));
    else void askConflict();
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

  // S4: chọn "Ngừng bán" cho cả mẫu thì hỏi lại; chỉ có hiệu lực khi bấm Lưu mẫu.
  const changeStatus = async (next: ProductStatus) => {
    if (next === edit.status) return;
    if (next !== "discontinued") {
      setEdit({ ...edit, status: next });
      return;
    }
    const variants = edit.rows.length;
    const pick = await ask({
      title: `Ngừng bán cả mẫu ${edit.code === "" ? "này" : edit.code}?`,
      body: (
        <>
          <p>
            {variants > 0 ? `Cả ${NUM.format(variants)} biến thể` : "Mẫu"} không lên đơn mới được; đơn cũ vẫn tra được.
          </p>
          <p>Có hiệu lực khi bấm Lưu mẫu. Đổi lại "Đang bán" bất cứ lúc nào.</p>
        </>
      ),
      tone: "warn",
      actions: [
        { value: "keep", label: `Giữ ${STATUS_OPTION[edit.status]}`, variant: "secondary" },
        { value: "pick", label: "Chọn Ngừng bán", variant: "danger" },
      ],
      focusValue: "keep",
    });
    if (pick === "pick") setPair((p) => ({ ...p, edit: { ...p.edit, status: next } }));
  };

  const title = mode === "create" ? "Thêm mẫu" : base.name;
  const stockTotal =
    stock.data === undefined ? null : Array.from(stock.data.values()).reduce((n, v) => n + Math.max(0, v), 0);
  const blocked = imagePending ? "Chờ ảnh tải xong" : wrong > 0 ? `Còn ${NUM.format(wrong)} ô cần sửa` : undefined;
  const blockKinds = Array.from(new Set(edit.article.map((b) => BLOCK_LABEL[b.type])));
  const articleLine =
    edit.article.length === 0
      ? "Chưa có khối nào · website chỉ hiện mô tả ngắn"
      : `${NUM.format(edit.article.length)} khối · ${blockKinds.join(", ")}`;

  return (
    <div className="p-edit">
      <Stack gap="lg">
        <PageHeader
          title={title}
          crumbs={[{ label: "Sản phẩm", to: LIST }, { label: mode === "create" ? "Thêm mẫu" : base.code }]}
          status={<StatusChip tone={STATUS_CHIP[base.status].tone}>{STATUS_CHIP[base.status].label}</StatusChip>}
          {...(mode === "edit"
            ? {
                meta: (
                  <span className="num">
                    {[
                      base.code,
                      (cats.data ?? []).find((c) => c.id === base.categoryId)?.name,
                      `${NUM.format(base.rows.length)} biến thể`,
                      `${NUM.format(images.length)} ảnh`,
                      stockTotal === null ? undefined : `Tồn ${NUM.format(stockTotal)}`,
                    ]
                      .filter((x) => x !== undefined && x !== "")
                      .join(" · ")}
                  </span>
                ),
              }
            : {})}
          {...(readOnly
            ? {}
            : {
                actions: (
                  <ActionMenu
                    label="Đổi trạng thái mẫu"
                    triggerText={`${STATUS_OPTION[edit.status]}${edit.status === base.status ? "" : " (chưa lưu)"}`}
                    disabled={lock}
                    items={STATUSES.map((st) => ({
                      label: STATUS_OPTION[st],
                      current: st === edit.status,
                      ...(st === "discontinued" ? { danger: true } : {}),
                      onSelect: () => {
                        void changeStatus(st);
                      },
                    }))}
                  />
                ),
              })}
        />

        <div className="p-notices">
          {readOnly && me.data !== undefined && (
            <Notice tone="info">Bạn đang xem. Cần quyền sửa sản phẩm để đổi mẫu này.</Notice>
          )}
          {articleBox !== null && (
            <Notice
              tone="err"
              title={articleBox.title}
              action={{
                label: "Mở bài viết",
                onClick: () => {
                  setArticleOpen(true);
                },
              }}
            >
              {articleBox.detail}
            </Notice>
          )}
          {message !== null && <Notice tone="err">{message}</Notice>}
        </div>

        <div className="p-sections">
          <div className="p-col p-col-main">
            <div className="p-s-variants p-pane" data-pane="variants" data-on={pane === "variants"}>
              <fieldset className="fs-plain" disabled={lock}>
                <VariantGrid
                  draft={edit}
                  errors={rowErrors}
                  readOnly={readOnly}
                  busy={saving}
                  {...(stock.data === undefined ? {} : { stock: stock.data })}
                  stockLinks={
                    mode === "edit" && canStockDoc
                      ? { importHref: "/kho/phieu/moi?kind=import", adjustHref: "/kho/phieu/moi?kind=adjust" }
                      : null
                  }
                  onChange={setEdit}
                />
                {fieldErr.variants !== undefined && <p className="field-err">{fieldErr.variants}</p>}
              </fieldset>
            </div>
            <div className="p-s-info">
              <InfoCard
                mode={mode}
                draft={edit}
                errors={fieldErr}
                codeError={codeError}
                disabled={lock}
                onChange={setEdit}
              />
            </div>

            <div className="p-s-article p-pane" data-pane="article" data-on={pane === "article"}>
              <div className="card p-card p-article-row">
                <div className="row-between">
                  <div className="p-article-h">
                    <h2>Bài viết chi tiết</h2>
                    <p className="small muted">{articleLine}</p>
                  </div>
                  <Button
                    onClick={() => {
                      setArticleOpen(true);
                    }}
                  >
                    {readOnly ? "Xem" : "Mở"}
                  </Button>
                </div>
                {fieldErr.article !== undefined && <p className="field-err">{fieldErr.article}</p>}
              </div>
            </div>
          </div>

          <div className="p-col p-col-side">
            <div className="p-s-images">
              {mode === "edit" && uploads !== undefined ? (
                <fieldset className="fs-plain" disabled={lock}>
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
                    onConflict={() => {
                      void askConflict();
                    }}
                  />
                </fieldset>
              ) : (
                <div className="card p-card p-images">
                  <h2>Ảnh</h2>
                  <p className="muted">Lưu mẫu lần đầu rồi thêm ảnh ở đây.</p>
                </div>
              )}
            </div>

            <div className="p-s-class p-pane" data-pane="classification" data-on={pane === "classification"}>
              <ClassificationCard
                draft={edit}
                categories={cats.data ?? []}
                tags={tags.data ?? []}
                attributes={attrs.data ?? []}
                disabled={lock}
                onChange={setEdit}
              />
            </div>
          </div>

          <div className="p-s-tabs">
            <Tabs
              label="Phần của mẫu"
              value={pane}
              onChange={(k) => {
                setPane(k === "classification" || k === "article" ? k : "variants");
              }}
              tabs={[
                { key: "variants", label: "Biến thể", count: edit.rows.length },
                { key: "classification", label: "Phân loại" },
                { key: "article", label: "Bài viết" },
              ]}
            />
          </div>
        </div>

        <Drawer
          open={articleOpen}
          title="Bài viết chi tiết"
          onClose={() => {
            setArticleOpen(false);
          }}
          footer={
            <Button
              variant="primary"
              onClick={() => {
                setArticleOpen(false);
              }}
            >
              Xong
            </Button>
          }
        >
          <ArticleEditor
            embedded
            blocks={edit.article}
            images={images}
            errors={articleErrors}
            {...(fieldErr.article === undefined ? {} : { articleError: fieldErr.article })}
            readOnly={lock}
            onChange={(article) => {
              setEdit({ ...edit, article });
            }}
          />
        </Drawer>
      </Stack>
      {!readOnly && (
        <SaveBar
          dirty={dirty}
          {...(mode === "edit" && changes.count > 0 ? { dirtyCount: changes.count } : {})}
          saving={saving}
          {...(savedAt === undefined ? {} : { savedAt })}
          saveLabel="Lưu mẫu"
          {...(blocked === undefined ? {} : { blockedReason: blocked })}
          onSave={() => {
            void save();
          }}
          onDiscard={discard}
          extra={
            mode === "edit" && changes.text !== "" ? (
              <span className="xs muted p-dirty-detail">{changes.text}</span>
            ) : undefined
          }
        />
      )}
    </div>
  );
}

function InfoCard({
  mode,
  draft,
  errors,
  codeError,
  disabled,
  onChange,
}: {
  mode: "create" | "edit";
  draft: Draft;
  errors: Validation["fields"];
  codeError: string | null;
  disabled: boolean;
  onChange: (d: Draft) => void;
}) {
  const codeErr = errors.code ?? codeError ?? undefined;
  return (
    <div className="card p-card">
      <h2>Thông tin trên web</h2>
      <div className="p-frow">
        <TextField
          label="Mã mẫu"
          required
          value={draft.code}
          placeholder="VD: DAM0123"
          maxLength={64}
          disabled={disabled || mode === "edit"}
          error={codeErr}
          hint={mode === "edit" ? "Mẫu đã lưu không đổi mã." : undefined}
          onChange={(v) => {
            onChange(setCode(draft, v));
          }}
        />
      </div>
      <TextField
        label="Tên mẫu"
        required
        value={draft.name}
        placeholder="VD: Đầm suông công sở cổ vuông tay lỡ"
        disabled={disabled}
        error={errors.name}
        hint={`${NUM.format(charCount(draft.name.trim()))} / ${NUM.format(MAX_NAME)} ký tự`}
        onChange={(v) => {
          onChange({ ...draft, name: v });
        }}
      />
      <TextField
        label="Mô tả ngắn"
        multiline
        rows={8}
        value={draft.description}
        placeholder="VD: Chất lụa Hàn mềm, không nhăn, đứng dáng. Hợp đi làm và dự tiệc nhẹ."
        disabled={disabled}
        error={errors.description}
        hint={`${NUM.format(charCount(draft.description))} / ${NUM.format(MAX_DESCRIPTION)} ký tự · chữ thường; mỗi dòng thành một đoạn trên web`}
        onChange={(v) => {
          onChange({ ...draft, description: v });
        }}
      />
      {/* Số đo của mẫu (Task 516, 517): website hiện "Dài 72,5 cm · Rộng 20 cm", chỉ các số đã nhập. */}
      <div className="p-frow p-frow-3">
        {MEASURE_KEYS.map((k) => (
          <TextField
            key={k}
            label={MEASURE_LABEL[k]}
            value={draft.measure[k]}
            placeholder="VD: 72,5"
            disabled={disabled}
            error={errors[k]}
            hint={k === "length" && errors[k] === undefined ? "Để trống nếu không có" : undefined}
            onChange={(v) => {
              onChange({ ...draft, measure: { ...draft.measure, [k]: v } });
            }}
          />
        ))}
      </div>
    </div>
  );
}

const MEASURE_LABEL: Record<MeasureKey, string> = { length: "Dài (cm)", width: "Rộng (cm)", height: "Cao (cm)" };

function ClassificationCard({
  draft,
  categories,
  tags,
  attributes,
  disabled,
  onChange,
}: {
  draft: Draft;
  categories: readonly Category[];
  tags: readonly Tag[];
  attributes: readonly Attribute[];
  disabled: boolean;
  onChange: (d: Draft) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const options = categoryOptions(categories);
  // Danh mục đang gán đã lưu trữ: vẫn hiện (không tự bỏ khi lưu phần khác).
  const current = draft.categoryId;
  const archived =
    current !== "" && !options.some((o) => o.id === current) ? categories.find((c) => c.id === current) : undefined;
  const categoryChoices = [
    ...(current !== "" && !options.some((o) => o.id === current)
      ? [{ value: current, label: archived === undefined ? "Danh mục đang gán" : `${archived.name} (đã lưu trữ)` }]
      : []),
    ...options.map((o) => ({ value: o.id, label: o.label })),
  ];
  return (
    <div className="card p-card">
      <h2>Phân loại</h2>
      <div className="p-fstack">
        <Select
          label="Danh mục"
          value={current}
          placeholder="Chưa chọn"
          disabled={disabled}
          options={categoryChoices}
          onChange={(v) => {
            onChange({ ...draft, categoryId: v });
          }}
        />
        <MultiSelect
          label="Nhãn (điều khiển kệ hàng trên web)"
          value={draft.tagIds}
          placeholder="Thêm nhãn"
          disabled={disabled}
          options={tags.map((t) => ({ value: t.id, label: t.name }))}
          onChange={(v) => {
            onChange({ ...draft, tagIds: v });
          }}
        />
        {/* Thuộc tính đã chọn hai cột; chưa chọn thu vào một dòng (mockup ux-1612 mục 6). */}
        {/* Mở hết: một lưới theo thứ tự gốc, chọn xong ô không nhảy chỗ. */}
        {[true, false].map((isChosen) => {
          const list = showAll
            ? isChosen
              ? attributes
              : []
            : attributes.filter((a) => a.values.some((v) => draft.attributeValueIds.includes(v.id)) === isChosen);
          if (list.length === 0) return null;
          if (!isChosen)
            return (
              <Button
                key="more"
                variant="text"
                onClick={() => {
                  setShowAll(true);
                }}
              >
                {NUM.format(list.length)} thuộc tính chưa chọn{" "}
                <ChevronDownIcon aria-hidden="true" className="inline size-4 align-[-3px]" />
              </Button>
            );
          return (
            <div className="p-kv" key={String(isChosen)}>
              {list.map((a) => {
                const ids = new Set(a.values.map((v) => v.id));
                const chosen = draft.attributeValueIds.find((v) => ids.has(v)) ?? "";
                return (
                  <Select
                    key={a.id}
                    label={a.name}
                    value={chosen}
                    placeholder="Chưa chọn"
                    disabled={disabled}
                    options={a.values.map((v) => ({ value: v.id, label: v.value }))}
                    onChange={(v) => {
                      const rest = draft.attributeValueIds.filter((x) => !ids.has(x));
                      onChange({ ...draft, attributeValueIds: v === "" ? rest : [...rest, v] });
                    }}
                  />
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
