// Form thêm, sửa sản phẩm (plan việc 2): popup lớn trên danh sách, điện thoại là ngăn kéo. Lưu gồm nhiều lệnh
// (useSaveProduct); lỗi giữa chừng thì bấm Lưu làm tiếp.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ListPlus, Lock, Plus, Save, X } from "lucide-react";
import { toast } from "sonner";
import {
  getProduct,
  getProductClassification,
  listSuppliers,
  listTags,
  listWarehouses,
  type Attribute,
  type Product,
  type ProductClassification,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ErrorBlock,
  FullDialog,
  LoadingLines,
  Popup,
  PopupFooter,
  failToast,
  isConflict,
  moneyInput,
  thumbSrc,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
} from "../../shared/khung";
import { addValue, attributesKey, useAttributes } from "./attributeQuery";
import { useBrands } from "./brandQuery";
import { useCategories } from "./categoryQuery";
import { draftFromProduct, emptyDraft, validate, type Draft } from "./editRules";
import { commonOf, fillNew, setAll, type Bulk, type BulkKey, type Change } from "./formBlocks";
import { ArticleEditor } from "./ArticleEditor";
import { srcsOf, useArticleSrcs } from "./articleImages";
import { locateInvalid, sameArticle, withUploads } from "./articleRules";
import { FormImages, type ImageTile } from "./FormImages";
import { FormInfo } from "./FormInfo";
import { FormPrice } from "./FormPrice";
import { FormAttributes, FormVariants } from "./FormVariants";
import { Gate } from "./formFields";
import { OpeningStock } from "./OpeningStock";
import { productRights } from "./productRights";
import type { FormImage } from "./saveSteps";
import { missingOf } from "./shelfRules";
import { WebsiteTab } from "./WebsiteTab";
import { useUploads } from "../../shared/useUpload";
import { hasOpening, imagesOf, useSaveProduct, type SaveFail, type StepName } from "./useSaveProduct";
import type { Choice } from "./ValuePicker";

type FormTab = "basic" | "website";
/** Chữ của tab Website giữ lại khi tải bản mới: chỉ phần đã sửa. */
type Kept = Partial<Pick<Draft, "description" | "article">>;

interface Loaded {
  product: Product;
  classification: ProductClassification;
}

export function ProductForm({
  id,
  onClose,
  onNew,
  onEdit,
  atVariants = false,
  atWebsite = false,
}: {
  /** Mở ra cuộn sẵn tới khối Sản phẩm con. */
  atVariants?: boolean;
  /** Mở ra ở tab Website. */
  atWebsite?: boolean;
  /** Sản phẩm đang sửa; không có: thêm mới. */
  id?: string;
  onClose: () => void;
  /** Lưu xong chọn "Thêm mới". */
  onNew: () => void;
  /** Tải lại để sửa bản mới nhất của sản phẩm. */
  onEdit: (id: string) => void;
}) {
  const leave = useLeaveGuard("Sản phẩm");
  const busy = useRef(false);
  const qc = useQueryClient();
  const [round, setRound] = useState(0);
  const [tab, setTab] = useState<FormTab>(atWebsite ? "website" : "basic");
  // Người khác vừa sửa: tải bản mới, mô tả và bài đang gõ đặt lại lên trên.
  const [kept, setKept] = useState<Kept>({});
  const { can, loaded } = usePerms();
  const loadKey = queryKey("catalog.edit", id, round);
  const data = useQuery({
    queryKey: loadKey,
    enabled: id !== undefined,
    // Bản đang sửa giữ nguyên; máy chủ báo người khác vừa sửa thì mới tải lại.
    staleTime: Infinity,
    gcTime: 0,
    queryFn: async (): Promise<Loaded> => {
      const [product, classification] = await Promise.all([
        unwrap(getProduct({ path: { id: id ?? "" } })),
        unwrap(getProductClassification({ path: { id: id ?? "" } })),
      ]);
      return { product, classification };
    },
  });
  const close = () => {
    if (!busy.current) leave.guard(onClose);
  };
  useLeaveBlock(leave);
  const title = id === undefined ? "Thêm sản phẩm" : "Sửa sản phẩm";
  const ready = loaded && (id === undefined || data.data !== undefined);
  // Đã tải được một lần thì giữ form: lần tự tải lại hỏng mà gỡ form là mất chữ đang gõ.
  const broken = data.isError && data.data === undefined;
  return (
    <FullDialog title={title} text="Thông tin, giá, ảnh và sản phẩm con" onClose={close}>
      <header className="flex shrink-0 items-center gap-3 border-b bg-card px-4 py-3 md:px-6">
        <h2 className="min-w-0 flex-1 truncate text-2xl font-bold tracking-tight">
          {title}
          {data.data !== undefined && (
            <span className="ml-2 text-sm font-normal text-foreground-mid">{data.data.product.code}</span>
          )}
        </h2>
        <Button variant="ghost" size="icon-lg" aria-label="Đóng" onClick={close}>
          <X />
        </Button>
      </header>
      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v === "website" ? "website" : "basic");
        }}
        className="shrink-0 border-b bg-card"
      >
        <TabsList
          variant="line"
          aria-label="Phần của form"
          className="no-scrollbar h-11 w-full justify-start overflow-x-auto px-2 group-data-horizontal/tabs:h-11 md:px-4"
        >
          <TabsTrigger value="basic" className="flex-none px-3 after:bg-primary data-active:text-primary-strong">
            Thông tin cơ bản
          </TabsTrigger>
          <TabsTrigger value="website" className="flex-none px-3 after:bg-primary data-active:text-primary-strong">
            Website
          </TabsTrigger>
          {["Bảo hành", "Giá chi nhánh"].map((t) => (
            <TabsTrigger key={t} value={t} disabled className="flex-none gap-1.5 px-3">
              {t} <Lock aria-label="Đang khóa" className="size-3.5" />
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {loaded && !(id === undefined ? productRights(can).create : productRights(can).edit) ? (
        <ErrorBlock
          error={new ApiError({ status: 403, code: "forbidden", details: {} })}
          what="form sản phẩm"
          onRetry={onClose}
        />
      ) : broken ? (
        <ErrorBlock error={data.error} what="sản phẩm" onRetry={() => void data.refetch()} />
      ) : !ready ? (
        <div className="p-6">
          <LoadingLines n={8} />
        </div>
      ) : (
        <Editor
          key={round}
          atVariants={atVariants}
          loaded={data.data}
          tab={tab}
          onTab={setTab}
          kept={kept}
          onDirty={leave.setDirty}
          onBusy={(v) => {
            busy.current = v;
          }}
          onCancel={close}
          onSaved={onClose}
          onNew={onNew}
          onReload={(productId, keep) => {
            setKept(keep);
            leave.setDirty(Object.keys(keep).length > 0);
            qc.removeQueries({ queryKey: loadKey });
            if (id === undefined) onEdit(productId);
            else setRound(round + 1);
          }}
        />
      )}
      {leave.ask}
    </FullDialog>
  );
}

const STEP_TEXT: Readonly<Record<StepName, string>> = {
  product: "lưu thông tin sản phẩm",
  classification: "lưu danh mục, nhãn, thuộc tính",
  variant: "lưu sản phẩm con",
  image: "lưu ảnh",
  document: "lập phiếu tồn đầu",
  lines: "ghi dòng tồn đầu",
  post: "ghi sổ phiếu tồn đầu",
  launch: "hiện lên website",
};

/** Bản nháp lúc mở form. */
function start(loaded: Loaded | undefined): { draft: Draft; images: FormImage[] } {
  if (loaded === undefined) return { draft: emptyDraft(), images: [] };
  return { draft: draftFromProduct(loaded.product, loaded.classification), images: imagesOf(loaded.product) };
}

const showBlock = (el: HTMLDivElement | null) => el?.scrollIntoView({ block: "start" });

function Editor({
  atVariants,
  loaded,
  tab,
  onTab,
  kept,
  onDirty,
  onBusy,
  onCancel,
  onSaved,
  onNew,
  onReload,
}: {
  atVariants: boolean;
  loaded: Loaded | undefined;
  tab: FormTab;
  onTab: (t: FormTab) => void;
  kept: Kept;
  onDirty: (v: boolean) => void;
  onBusy: (v: boolean) => void;
  onCancel: () => void;
  onSaved: () => void;
  onNew: () => void;
  onReload: (productId: string, keep: Kept) => void;
}) {
  const qc = useQueryClient();
  const { can } = usePerms();
  const canCost = can("catalog.cost.read");
  const canStock = can("inventory.read") && can("inventory.documents.create") && can("inventory.documents.post");
  const adding = loaded === undefined;
  const rights = productRights(can);
  // Lệnh tạo mang được tên, mã, số đo, giá, sản phẩm con; sửa thì cần catalog.update. Danh mục, nhãn, thuộc tính,
  // khối lượng ghi bằng lệnh sau khi tạo nên luôn cần catalog.update: khóa sẵn, không để tạo xong mới lỗi.
  const canEdit = adding || rights.update;
  const canSupplier = can("inventory.receipt.create");

  const [first] = useState(() => start(loaded));
  const [draft, setDraft] = useState<Draft>(() => ({ ...first.draft, ...kept }));
  const [images, setImages] = useState(first.images);
  const [bulk, setBulk] = useState<Bulk>(() => ({
    price: commonOf(first.draft, "price"),
    costPrice: commonOf(first.draft, "costPrice"),
    weight: commonOf(first.draft, "weight"),
  }));
  // Ô chung vừa gõ, chưa ghi xuống các dòng: rời ô mà không gõ thì không đè giá riêng của dòng.
  const typed = useRef(new Set<BulkKey>());
  const [warehouse, setWarehouse] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [tried, setTried] = useState(false);
  const [fail, setFail] = useState<SaveFail | null>(null);
  const [finished, setFinished] = useState(false);
  const [previews, setPreviews] = useState<Readonly<Record<string, string>>>(() =>
    Object.fromEntries(
      (loaded?.product.images ?? []).flatMap((i) => {
        const src = thumbSrc({ ...i, imageId: i.id });
        return src === undefined ? [] : [[i.id, src]];
      }),
    ),
  );
  const uploads = useUploads();
  const articleUploads = useUploads();
  /** Bản đang có ở máy chủ; chưa tạo thì vắng. */
  const [saved, setSaved] = useState<Pick<Product, "status" | "name" | "code"> | undefined>(loaded?.product);
  /** Chỗ cần cuộn tới sau khi đổi tab. */
  const [jump, setJump] = useState<{ to: string } | null>(null);
  const save = useSaveProduct(
    loaded === undefined ? undefined : { productId: loaded.product.id, base: first.draft, images: first.images },
  );
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (jump === null) return;
    const el = root.current?.querySelector<HTMLElement>(jump.to);
    el?.scrollIntoView({ block: "center" });
    const box = 'input:not([type="file"]), textarea, button';
    (el?.matches(box) === true ? el : el?.querySelector<HTMLElement>(box))?.focus({ preventScroll: true });
  }, [jump]);
  const { progress } = save;

  const categories = useCategories();
  const attributes = useAttributes();
  const brands = useBrands();
  const tags = useQuery({ queryKey: queryKey(TOPICS.product, "tags"), queryFn: () => unwrap(listTags()) });
  const withOpening = adding && canStock;
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    enabled: withOpening,
    queryFn: () => unwrap(listWarehouses()),
  });
  const suppliers = useQuery({
    queryKey: queryKey("inventory.suppliers"),
    enabled: can("inventory.read"),
    queryFn: () => unwrap(listSuppliers()),
  });
  const current = loaded?.product;
  // Nhà cung cấp đang gắn mà không nằm trong danh sách (máy chủ trả tối đa 200): vẫn hiện tên.
  const supplierChoices =
    current?.supplierId === undefined || suppliers.data?.some((s) => s.id === current.supplierId) !== false
      ? suppliers.data
      : [
          ...suppliers.data,
          { id: current.supplierId, name: current.supplierName ?? "Nhà cung cấp", status: "active" as const },
        ];
  const active = (warehouses.data ?? []).filter((w) => w.status === "active");
  // Shop chỉ có một cửa hàng thì chọn sẵn.
  const warehouseId = warehouse !== "" ? warehouse : active.length === 1 ? (active[0]?.id ?? "") : "";

  const change: Change = (next) => {
    onDirty(true);
    setDraft((d) => fillNew(d, typeof next === "function" ? next(d) : next, bulk));
  };

  const newValue = useWriteAction(addValue);
  const onAddValue = (attribute: { id: string }, text: string, then: (c: Choice) => void) => {
    void newValue.run({ id: attribute.id, value: text }).then((r) => {
      if (!r.ok) {
        failToast(`Chưa thêm được "${text}"`, r.error);
        return;
      }
      qc.setQueryData<Attribute[]>(attributesKey, (old) =>
        old?.map((a) => (a.id === attribute.id ? { ...a, values: [...a.values, r.data] } : a)),
      );
      then(r.data);
    });
  };
  // Ảnh: dòng đang tải lấy mã tệp khi máy chủ xử lý xong.
  const tiles: ImageTile[] = images.map((i) => {
    const up = uploads.items.find((u) => u.key === i.key);
    const fileId = i.fileId ?? (up?.phase === "ready" ? up.fileId : undefined);
    const failed = up?.phase === "failed" ? (up.message ?? "Tải ảnh không xong") : undefined;
    return {
      ...i,
      ...(fileId === undefined ? {} : { fileId }),
      src: previews[i.key],
      busy: up !== undefined && fileId === undefined && failed === undefined,
      error: failed ?? (fail?.imageKey === i.key ? errorMessage(fail.error) : undefined),
    };
  });
  const thumbOf = (color: string) => tiles.find((t) => t.color === color)?.src;

  // Bài viết: khối ảnh vừa tải xong lấy mã tệp như ảnh sản phẩm.
  const article = withUploads(draft.article, articleUploads.items);
  const articleUps = Object.fromEntries(
    articleUploads.items.map((u) => [
      u.key,
      {
        src: previews[u.key],
        busy: u.phase !== "ready" && u.phase !== "failed",
        error: u.phase === "failed" ? (u.message ?? "Tải ảnh không xong") : undefined,
      },
    ]),
  );
  const known: Record<string, string> = srcsOf(loaded?.product.images ?? []);
  for (const t of tiles) if (t.fileId !== undefined && t.src !== undefined) known[t.fileId] ??= t.src;
  for (const b of article) {
    const src = b.uploadKey === undefined ? undefined : previews[b.uploadKey];
    if (b.fileId !== "" && src !== undefined) known[b.fileId] ??= src;
  }
  const srcs = useArticleSrcs(article, known);
  const photos = tiles.flatMap((t, i) =>
    t.fileId === undefined || t.src === undefined
      ? []
      : [{ fileId: t.fileId, src: t.src, label: `Ảnh ${String(i + 1)}${t.color === "" ? "" : ` · ${t.color}`}` }],
  );

  const validation = validate({ ...draft, article }, progress.productId === undefined ? "create" : "edit", { canCost });
  const stockWanted = withOpening && progress.posted !== true && hasOpening(draft);
  const warehouseError =
    stockWanted && progress.documentId === undefined && warehouseId === "" ? "Chọn cửa hàng nhập tồn đầu" : undefined;
  const serverText = fail === null ? undefined : errorMessage(fail.error);
  const serverCode = fail?.error instanceof ApiError ? fail.error.code : "";
  const shown = {
    ...validation,
    fields: {
      ...(tried ? validation.fields : {}),
      ...(serverCode === "code_taken" && serverText !== undefined ? { code: serverText } : {}),
      // Lúc tạo, máy chủ không nói mã vạch nào trùng: chỉ chỉ vào ô này khi không dòng con nào có mã vạch gõ tay.
      ...(serverCode === "barcode_taken" &&
      serverText !== undefined &&
      fail?.step === "product" &&
      draft.barcode.trim() !== "" &&
      (progress.productId !== undefined || draft.rows.every((r) => r.barcode.trim() === ""))
        ? { barcode: serverText }
        : {}),
    },
    rows: {
      ...(tried ? validation.rows : {}),
      ...(fail?.rowKey !== undefined && (serverCode === "sku_taken" || serverCode === "barcode_taken")
        ? { [fail.rowKey]: serverCode === "sku_taken" ? { sku: serverText } : { barcode: serverText } }
        : {}),
    },
  };

  const articleErrors: Record<string, string> = {
    ...(tried ? validation.article : {}),
    ...(serverCode === "invalid_article" ? locateInvalid(article, new Set(Object.keys(srcs))) : {}),
  };
  for (const b of article) {
    const failed = b.fileId === "" && b.uploadKey !== undefined ? articleUps[b.uploadKey]?.error : undefined;
    if (failed !== undefined) articleErrors[b.key] = failed;
  }

  const goTo = (to: FormTab, block?: string) => {
    onTab(to);
    setJump({ to: `[data-tab="${to}"] ${block ?? '[aria-invalid="true"]'}` });
  };
  /** Ô sai đầu tiên; tab đang mở không có lỗi thì sang tab kia. */
  const showFirstError = (code = "") => {
    const { description, article: whole, ...basic } = validation.fields;
    const web =
      code === "invalid_article" ||
      description !== undefined ||
      whole !== undefined ||
      Object.keys(validation.article).length > 0;
    const info = warehouseError !== undefined || [basic, validation.rows].some((x) => Object.keys(x).length > 0);
    goTo(web && (tab === "website" || !info) ? "website" : info ? "basic" : tab);
  };

  /** `status`: nút Hiện, Ẩn ở tab Website đổi trạng thái rồi lưu luôn. */
  const submit = async (status: Draft["status"] = draft.status) => {
    setTried(true);
    setFail(null);
    if (
      tiles.some((t) => t.busy) ||
      article.some((b) => b.fileId === "" && articleUps[b.uploadKey ?? ""]?.busy === true)
    ) {
      toast.warning("Ảnh đang tải lên, đợi xong rồi bấm Lưu");
      return;
    }
    if (!validation.ok || warehouseError !== undefined) {
      failToast("Chưa lưu được", "Có ô chưa đúng, xem chỗ báo đỏ");
      showFirstError();
      return;
    }
    onBusy(true);
    // Ảnh tải hỏng không gửi đi, vẫn nằm trên form.
    const result = await save.save({
      draft: { ...draft, status, article },
      images: tiles.filter((t) => t.id !== undefined || t.fileId !== undefined),
      warehouseId,
      supplierId,
      canCost,
    });
    onBusy(false);
    const left = result.ok ? null : missingOf(result.fail.error, attributes.data);
    // Máy chủ chưa cho hiện: phần khác đã lưu, ô Trạng thái về đúng trạng thái đang có.
    setDraft(left === null ? result.draft : { ...result.draft, status: "draft" });
    const { code, name } = result.draft;
    if (result.saved !== undefined) setSaved({ code, name, status: result.saved });
    setImages((old) => old.map((i) => result.images.find((r) => r.key === i.key) ?? i));
    void qc.invalidateQueries({ queryKey: [TOPICS.product] });
    void qc.invalidateQueries({ queryKey: [TOPICS.balance] });
    if (!result.ok) {
      setFail(result.fail);
      if (left !== null) onDirty(false);
      failToast(
        result.fail.step === "launch"
          ? "Đã lưu, chưa hiện lên website được"
          : `Chưa ${STEP_TEXT[result.fail.step]} được`,
        result.fail.error,
      );
      if (result.fail.step !== "launch")
        showFirstError(result.fail.error instanceof ApiError ? result.fail.error.code : "");
      return;
    }
    onDirty(false);
    const hidden = status === "draft" && saved !== undefined && saved.status !== "draft";
    const shownNow = status === "active" && saved?.status !== "active";
    toast.success(
      shownNow
        ? "Sản phẩm đã hiện lên website"
        : hidden
          ? "Đã ẩn khỏi website"
          : adding
            ? "Đã thêm sản phẩm"
            : "Đã lưu sản phẩm",
    );
    if (adding) setFinished(true);
    // Vừa bấm Hiện, Ẩn ở tab Website: đứng lại để thấy tình trạng mới và mở xem trên website.
    else if (status === draft.status) onSaved();
  };

  const bulkDone = (key: BulkKey) => {
    if (!typed.current.delete(key)) return;
    // Ô giá vừa gõ còn là số trần lúc rời ô: xuống bảng phải cùng dạng "260.000".
    const raw = bulk[key];
    const value = key !== "weight" && /^\d+$/u.test(raw) ? moneyInput(Number(raw)) : raw;
    setDraft((d) => setAll(d, key, value));
  };
  const bulkChange = (key: BulkKey, v: string) => {
    typed.current.add(key);
    onDirty(true);
    setBulk((b) => ({ ...b, [key]: v }));
  };

  const conflict = fail !== null && isConflict(fail.error);
  const missing = missingOf(fail?.error, attributes.data);
  const half = adding && progress.productId !== undefined && fail !== null;

  return (
    <>
      {fail !== null && (
        // Băng báo đứng yên trên đầu: form dài, người bấm Lưu ở cuối vẫn thấy.
        <div className="max-h-40 shrink-0 overflow-y-auto border-b bg-card px-4 py-2 md:px-6">
          <Alert variant="destructive">
            {conflict && progress.productId !== undefined ? (
              <>
                <AlertTitle>Người khác vừa sửa sản phẩm này</AlertTitle>
                <AlertDescription className="flex flex-col items-start gap-2">
                  Chưa đè lên bản của họ. Tải lại để xem bản mới rồi sửa tiếp. Mô tả, bài viết đang gõ được giữ; ô khác
                  đang gõ sẽ mất.
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      onReload(progress.productId ?? "", {
                        ...(draft.description === first.draft.description ? {} : { description: draft.description }),
                        ...(sameArticle(first.draft.article, article) ? {} : { article }),
                      });
                    }}
                  >
                    Tải lại
                  </Button>
                </AlertDescription>
              </>
            ) : missing !== null ? (
              <>
                <AlertTitle>Đã lưu ở trạng thái Mới, chưa hiện lên website được</AlertTitle>
                <AlertDescription className="flex flex-col items-start gap-1">
                  Còn thiếu, bấm để tới chỗ sửa:
                  <span className="flex flex-wrap gap-2">
                    {missing.map((m) => (
                      <Button
                        key={m.text}
                        type="button"
                        variant="outline"
                        size="sm"
                        className="max-md:h-11"
                        onClick={() => {
                          goTo("basic", `[data-block="${m.at}"]`);
                        }}
                      >
                        {m.text}
                      </Button>
                    ))}
                  </span>
                </AlertDescription>
              </>
            ) : (
              <>
                <AlertTitle>
                  {half
                    ? `Đã tạo sản phẩm ${draft.code}, chưa ${STEP_TEXT[fail.step]} được`
                    : `Chưa ${STEP_TEXT[fail.step]} được`}
                </AlertTitle>
                <AlertDescription>
                  <p>{serverText}</p>
                  {half && <p>Bấm Lưu để làm tiếp phần còn lại, không tạo thêm sản phẩm.</p>}
                </AlertDescription>
              </>
            )}
          </Alert>
        </div>
      )}
      <div ref={root} className="contents">
        <div data-tab="basic" hidden={tab !== "basic"} className="min-h-0 flex-1 overflow-y-auto p-4 md:px-6">
          <fieldset disabled={save.pending} className="mx-auto flex max-w-[90rem] min-w-0 flex-col gap-4">
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <FormInfo
                canEdit={canEdit}
                canLater={rights.update}
                canStatus={rights.status}
                canAddCategory={rights.category}
                canAddBrand={rights.brand}
                draft={draft}
                onDraft={change}
                errors={shown.fields}
                codeLocked={progress.productId !== undefined}
                categories={categories.data ?? []}
                tags={tags.data ?? []}
                brands={brands.data ?? []}
                suppliers={can("inventory.read") ? (supplierChoices ?? []) : undefined}
                weight={bulk.weight}
                onWeight={(v) => {
                  bulkChange("weight", v);
                }}
                onWeightDone={() => {
                  bulkDone("weight");
                }}
              />
              <div className="flex min-w-0 flex-col gap-4">
                <Gate on={canEdit}>
                  <FormPrice
                    canCost={canCost}
                    price={bulk.price}
                    costPrice={bulk.costPrice}
                    wholesale={
                      rights.wholesale
                        ? {
                            value: draft.wholesale,
                            error: shown.fields.wholesale,
                            onChange: (wholesale) => {
                              change((d) => ({ ...d, wholesale }));
                            },
                          }
                        : undefined
                    }
                    onChange={bulkChange}
                    onDone={bulkDone}
                  />
                </Gate>
                <div data-block="images">
                  <FormImages
                    canUpload={rights.upload}
                    canDelete={rights.removeImage}
                    canArrange={rights.update}
                    tiles={tiles}
                    colors={draft.colors}
                    onAdd={(files) => {
                      onDirty(true);
                      const keys = uploads.add(files);
                      setImages((old) => [...old, ...keys.map((key) => ({ key, color: "" }))]);
                      setPreviews((old) => ({
                        ...old,
                        ...Object.fromEntries(keys.map((key, i) => [key, URL.createObjectURL(files[i] ?? new Blob())])),
                      }));
                    }}
                    onMove={(keys) => {
                      onDirty(true);
                      setImages((old) => keys.flatMap((k) => old.find((i) => i.key === k) ?? []));
                    }}
                    onColor={(key, color) => {
                      onDirty(true);
                      setImages((old) => old.map((i) => (i.key === key ? { ...i, color } : i)));
                    }}
                    onRemove={(key) => {
                      onDirty(true);
                      uploads.dismiss(key);
                      setImages((old) => old.filter((i) => i.key !== key));
                    }}
                  />
                </div>
              </div>
            </div>
            {attributes.isError && attributes.data === undefined ? (
              <ErrorBlock error={attributes.error} what="thuộc tính" onRetry={() => void attributes.refetch()} />
            ) : attributes.data === undefined ? (
              <LoadingLines />
            ) : (
              <>
                {withOpening && (
                  <OpeningStock
                    warehouses={warehouses.data ?? []}
                    suppliers={suppliers.data ?? []}
                    warehouseId={warehouseId}
                    supplierId={supplierId}
                    locked={progress.documentId !== undefined}
                    canSupplier={canSupplier}
                    canAddSupplier={canSupplier && can("inventory.suppliers.manage")}
                    error={tried ? warehouseError : undefined}
                    onWarehouse={(v) => {
                      onDirty(true);
                      setWarehouse(v);
                    }}
                    onSupplier={(v) => {
                      onDirty(true);
                      setSupplierId(v);
                    }}
                  />
                )}
                <div data-block="attributes">
                  <FormAttributes
                    attributes={attributes.data}
                    draft={draft}
                    onDraft={change}
                    adding={newValue.pending}
                    onAddValue={rights.value ? onAddValue : undefined}
                    canPick={rights.update}
                    canCreate={rights.attribute}
                  />
                </div>
                <div ref={atVariants ? showBlock : undefined} data-block="variants">
                  <Gate on={canEdit}>
                    <FormVariants
                      canLater={rights.update}
                      draft={draft}
                      onDraft={change}
                      attributes={attributes.data}
                      adding={newValue.pending}
                      onAddValue={rights.value ? onAddValue : undefined}
                      canCost={canCost}
                      withOpening={withOpening}
                      lockOpening={progress.linesSaved === true}
                      errors={shown}
                      thumbOf={thumbOf}
                    />
                  </Gate>
                </div>
              </>
            )}
          </fieldset>
        </div>
        <div data-tab="website" hidden={tab !== "website"} className="min-h-0 flex-1 overflow-y-auto p-4 md:px-6">
          <fieldset disabled={save.pending} className="mx-auto max-w-[90rem] min-w-0">
            <WebsiteTab
              draft={draft}
              saved={saved}
              error={tried ? validation.fields.description : undefined}
              canEdit={canEdit}
              canStatus={rights.status}
              busy={save.pending}
              onDescription={(description) => {
                change((d) => ({ ...d, description }));
              }}
              onStatus={(s) => void submit(s)}
            >
              <Gate on={canEdit}>
                <ArticleEditor
                  blocks={article}
                  srcs={srcs}
                  photos={photos}
                  uploads={articleUps}
                  errors={articleErrors}
                  articleError={tried ? validation.fields.article : undefined}
                  canEdit={canEdit}
                  onUpload={
                    can("files.upload")
                      ? (files) => {
                          const keys = articleUploads.add(files);
                          setPreviews((old) => ({
                            ...old,
                            ...Object.fromEntries(keys.map((k, i) => [k, URL.createObjectURL(files[i] ?? new Blob())])),
                          }));
                          return keys;
                        }
                      : undefined
                  }
                  onChange={(next) => {
                    change((d) => ({ ...d, article: next(d.article) }));
                  }}
                />
              </Gate>
            </WebsiteTab>
          </fieldset>
        </div>
      </div>
      <footer className="flex shrink-0 justify-end gap-2 border-t bg-card px-4 py-3 md:px-6">
        <Button variant="outline" className="h-10 px-4 max-md:h-11" disabled={save.pending} onClick={onCancel}>
          Hủy
        </Button>
        <Button
          className="h-10 min-w-32 px-4 max-md:h-11 max-md:flex-1"
          disabled={save.pending || attributes.data === undefined}
          onClick={() => void submit()}
        >
          {save.pending ? <Spinner /> : <Save />} Lưu
        </Button>
      </footer>
      {finished && (
        <Popup icon={ListPlus} title="Đã thêm sản phẩm" text={`${draft.code} · ${draft.name}`} onClose={onSaved}>
          <div className="flex flex-col gap-2 p-5">
            <Button className="h-11" onClick={onNew}>
              <Plus /> Thêm mới
            </Button>
            <Button variant="outline" className="h-11" onClick={onSaved}>
              Danh sách sản phẩm
            </Button>
            <Button variant="outline" className="h-11" disabled>
              <Lock /> In mã vạch
            </Button>
          </div>
          <PopupFooter cancel="Đóng" onCancel={onSaved} />
        </Popup>
      )}
    </>
  );
}
