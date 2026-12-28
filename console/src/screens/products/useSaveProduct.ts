// Lưu form sản phẩm: tạo (hoặc sửa) sản phẩm, rồi phân loại, sản phẩm con, ảnh, rồi phiếu tồn đầu. Mỗi vòng làm đúng việc
// đầu tiên còn lại so với bản máy chủ đang có (đổi sang Đang bán đi sau cùng), nên lỗi giữa chừng thì bấm Lưu lần nữa chỉ làm tiếp, không tạo lần hai.
import { useRef, useState } from "react";
import {
  addVariant,
  attachProductImage,
  createProduct,
  createStockDocument,
  deleteProductImage,
  postStockDocument,
  reorderProductImages,
  reorderProductVariants,
  replaceStockDocumentLines,
  setProductClassification,
  setProductImageColor,
  updateProduct,
  updateVariant,
  type AddVariantRequest,
  type CreateProductRequest,
  type CreateStockDocumentRequest,
  type ReorderProductImagesRequest,
  type ReorderProductVariantsRequest,
  type Product,
  type ProductStatus,
  type ReplaceStockDocumentLinesRequest,
  type UpdateProductRequest,
  type UpdateVariantRequest,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction, type WriteAction } from "../../app/idempotency";
import { parseMoney } from "../../shared/khung";
import {
  applyClassification,
  applyOrder,
  applyProduct,
  applyVariant,
  createBody,
  draftFromProduct,
  launching,
  orderIds,
  savePlan,
  type ClassificationBody,
  type Draft,
  type Pair,
  type SaveStep,
} from "./editRules";
import { imageStep, nextStep, type FormImage, type ImageStep, type SaveProgress } from "./saveSteps";

export const OPENING_NOTE = "Nhập tồn đầu khi thêm sản phẩm mới có thuộc tính";

export interface SaveInput {
  draft: Draft;
  images: readonly FormImage[];
  warehouseId: string;
  supplierId: string;
  canCost: boolean;
}

export type StepName = "product" | "classification" | "variant" | "image" | "document" | "lines" | "post" | "launch";
export interface SaveFail {
  step: StepName;
  error: unknown;
  /** Dòng màu, size hay ảnh bị lỗi. */
  rowKey?: string;
  imageKey?: string;
}
export type SaveResult = {
  draft: Draft;
  images: FormImage[];
  /** Trạng thái đang có ở máy chủ; vắng: chưa tạo được sản phẩm. */
  saved?: ProductStatus | undefined;
} & ({ ok: true } | { ok: false; fail: SaveFail });

/** Bản máy chủ đang có: mốc để tính phần còn lại. */
export interface ServerState {
  productId: string;
  base: Draft;
  images: FormImage[];
}

export const imagesOf = (p: Product): FormImage[] =>
  p.images.map((i) => ({ key: i.id, id: i.id, fileId: i.fileId, color: i.color ?? "" }));

const same = (a: string, b: string) => a.trim().toLocaleLowerCase("vi") === b.trim().toLocaleLowerCase("vi");

const hdr = (key: string) => ({ "Idempotency-Key": key });

export const hasOpening = (d: Draft) => d.rows.some((r) => Number(r.opening.replace(/\./gu, "")) > 0);

export function useSaveProduct(initial?: ServerState) {
  const [progress, setProgress] = useState<SaveProgress>(
    initial === undefined ? {} : { productId: initial.productId, posted: true },
  );
  const done = useRef(progress);
  const server = useRef(initial);
  const docVersion = useRef(0);
  const [pending, setPending] = useState(false);
  const running = useRef(false);

  const create = useWriteAction((k, body: CreateProductRequest) => unwrap(createProduct({ body, headers: hdr(k) })));
  const patch = useWriteAction((k, b: { id: string; body: UpdateProductRequest }) =>
    unwrap(updateProduct({ path: { id: b.id }, body: b.body, headers: hdr(k) })),
  );
  const classify = useWriteAction((k, b: { id: string; body: ClassificationBody & { version: number } }) =>
    unwrap(setProductClassification({ path: { id: b.id }, body: b.body, headers: hdr(k) })),
  );
  const add = useWriteAction((k, b: { id: string; body: AddVariantRequest }) =>
    unwrap(addVariant({ path: { id: b.id }, body: b.body, headers: hdr(k) })),
  );
  const order = useWriteAction((k, b: { id: string; body: ReorderProductVariantsRequest }) =>
    unwrap(reorderProductVariants({ path: { id: b.id }, body: b.body, headers: hdr(k) })),
  );
  const variant = useWriteAction((k, b: { id: string; body: UpdateVariantRequest }) =>
    unwrap(updateVariant({ path: { id: b.id }, body: b.body, headers: hdr(k) })),
  );
  const removeImage = useWriteAction((k, b: { id: string; imageId: string }) =>
    unwrap(deleteProductImage({ path: { id: b.id, imageId: b.imageId }, headers: hdr(k) })),
  );
  const attach = useWriteAction(
    (k, b: { id: string; body: { productVersion: number; fileId: string; color?: string } }) =>
      unwrap(attachProductImage({ path: { id: b.id }, body: b.body, headers: hdr(k) })),
  );
  const color = useWriteAction(
    (k, b: { id: string; imageId: string; body: { productVersion: number; color?: string } }) =>
      unwrap(setProductImageColor({ path: { id: b.id, imageId: b.imageId }, body: b.body, headers: hdr(k) })),
  );
  const reorder = useWriteAction((k, b: { id: string; body: ReorderProductImagesRequest }) =>
    unwrap(reorderProductImages({ path: { id: b.id }, body: b.body, headers: hdr(k) })),
  );
  const document = useWriteAction((k, body: CreateStockDocumentRequest) =>
    unwrap(createStockDocument({ body, headers: hdr(k) })),
  );
  const lines = useWriteAction((k, b: { id: string; body: ReplaceStockDocumentLinesRequest }) =>
    unwrap(replaceStockDocumentLines({ path: { id: b.id }, body: b.body, headers: hdr(k) })),
  );
  const post = useWriteAction((k, b: { id: string; version: number }) =>
    unwrap(postStockDocument({ path: { id: b.id }, body: { version: b.version }, headers: hdr(k) })),
  );

  const run = async (input: SaveInput): Promise<SaveResult> => {
    const { canCost } = input;
    let draft = input.draft;
    let images = [...input.images];
    const mark = (p: SaveProgress) => {
      done.current = { ...done.current, ...p };
      setProgress(done.current);
    };
    const stop = (fail: SaveFail): SaveResult => ({
      ok: false,
      fail,
      draft,
      images,
      saved: server.current?.base.status,
    });
    /** Gửi một việc; lỗi thì ném ra ngoài vòng lặp. */
    const send = async <B, R>(w: WriteAction<B, R>, body: B, at: Omit<SaveFail, "error">): Promise<R> => {
      const r = await w.run(body);
      if (!r.ok) throw new Stop({ ...at, error: r.error });
      return r.data;
    };

    try {
      if (server.current === undefined) {
        const made = await send(create, createBody(draft, { canCost }), { step: "product" });
        const base = draftFromProduct(made, {
          productId: made.id,
          version: made.version,
          attributeValueIds: [],
          tagIds: [],
        });
        // Lệnh tạo không mang khối lượng, tồn đầu, trạng thái từng dòng: giữ chữ đang gõ.
        const rows = base.rows.map((r) => {
          const mine = draft.rows.find((x) => same(x.color, r.color) && same(x.size, r.size));
          return mine === undefined ? r : { ...r, weight: mine.weight, opening: mine.opening, status: mine.status };
        });
        draft = { ...draft, code: base.code, version: made.version, rows };
        server.current = { productId: made.id, base, images: [] };
        mark({ productId: made.id });
      }
      const at = server.current;
      const id = at.productId;

      // Sản phẩm, phân loại, sản phẩm con.
      for (;;) {
        const step: SaveStep | undefined = savePlan(at.base, draft, { canCost })[0];
        if (step === undefined) break;
        let pair: Pair = { base: at.base, edit: draft };
        const version = at.base.version;
        switch (step.kind) {
          case "product":
            pair = applyProduct(pair, await send(patch, { id, body: { ...step.body, version } }, { step: "product" }));
            break;
          case "classification":
            pair = applyClassification(
              pair,
              await send(classify, { id, body: { ...step.body, version } }, { step: "classification" }),
            );
            break;
          case "add":
            pair = applyVariant(
              pair,
              step.key,
              await send(
                add,
                { id, body: { ...step.body, productVersion: version } },
                {
                  step: "variant",
                  rowKey: step.key,
                },
              ),
            );
            break;
          case "order":
            pair = applyOrder(
              pair,
              await send(
                order,
                { id, body: { productVersion: version, variantIds: orderIds(draft) } },
                {
                  step: "variant",
                },
              ),
            );
            break;
          case "variant": {
            const v = await send(variant, { id: step.id, body: step.body }, { step: "variant", rowKey: step.key });
            const mine = draft.rows.find((r) => r.key === step.key);
            pair = applyVariant(pair, step.key, v);
            // Chữ tồn đầu chỉ có ở màn, máy chủ không trả.
            pair = {
              base: pair.base,
              edit: {
                ...pair.edit,
                rows: pair.edit.rows.map((r) => (r.key === step.key ? { ...r, opening: mine?.opening ?? "" } : r)),
              },
            };
            break;
          }
        }
        at.base = pair.base;
        draft = pair.edit;
      }

      // Ảnh.
      for (;;) {
        const step: ImageStep | null = imageStep(at.images, images);
        if (step === null) break;
        const productVersion = at.base.version;
        const imageKey = images.find((i) =>
          step.kind === "attach" ? i.fileId === step.fileId : step.kind !== "reorder" && i.id === step.imageId,
        )?.key;
        const where = { step: "image" as const, ...(imageKey === undefined ? {} : { imageKey }) };
        const colorOf = (c: string) => (c === "" ? {} : { color: c });
        const product =
          step.kind === "delete"
            ? await send(removeImage, { id, imageId: step.imageId }, where)
            : step.kind === "attach"
              ? await send(attach, { id, body: { productVersion, fileId: step.fileId, ...colorOf(step.color) } }, where)
              : step.kind === "color"
                ? await send(
                    color,
                    { id, imageId: step.imageId, body: { productVersion, ...colorOf(step.color) } },
                    where,
                  )
                : await send(reorder, { id, body: { productVersion, imageIds: step.imageIds } }, where);
        at.images = imagesOf({ ...product, status: draft.status });
        images = images.map((i) => {
          const saved = at.images.find((s) => s.fileId === i.fileId);
          return saved?.id === undefined ? i : { ...i, id: saved.id };
        });
        at.base = { ...at.base, version: product.version };
        draft = { ...draft, version: product.version };
      }

      // Tồn đầu: phiếu nhập nhà cung cấp.
      for (;;) {
        const p = done.current;
        const step = nextStep(p, p.documentId !== undefined || hasOpening(draft));
        if (step === "done" || step === "product") break;
        if (step === "document") {
          const d = await send(
            document,
            {
              warehouseId: input.warehouseId,
              kind: "import",
              note: OPENING_NOTE,
              ...(input.supplierId === "" ? {} : { supplierId: input.supplierId }),
            },
            { step: "document" },
          );
          docVersion.current = d.version;
          mark({ documentId: d.id });
        } else if (step === "lines") {
          const body = draft.rows.flatMap((r) => {
            const quantity = Number(r.opening.replace(/\./gu, ""));
            const unitCost = canCost ? parseMoney(r.costPrice) : null;
            return r.id === undefined || quantity <= 0
              ? []
              : [{ variantId: r.id, quantity, ...(unitCost === null ? {} : { unitCost }) }];
          });
          const d = await send(
            lines,
            { id: p.documentId ?? "", body: { version: docVersion.current, lines: body } },
            { step: "lines" },
          );
          docVersion.current = d.version;
          mark({ linesSaved: true });
        } else {
          await send(post, { id: p.documentId ?? "", version: docVersion.current }, { step: "post" });
          mark({ posted: true });
        }
      }

      if (launching(at.base, draft)) {
        const body = { status: "active" as const, version: at.base.version };
        const pair = applyProduct({ base: at.base, edit: draft }, await send(patch, { id, body }, { step: "launch" }));
        at.base = pair.base;
        draft = pair.edit;
      }
    } catch (e) {
      if (e instanceof Stop) return stop(e.fail);
      throw e;
    }
    return { ok: true, draft, images, saved: draft.status };
  };

  const save = async (input: SaveInput): Promise<SaveResult> => {
    if (running.current)
      return { ok: false, fail: { step: "product", error: null }, draft: input.draft, images: [...input.images] };
    running.current = true;
    setPending(true);
    try {
      return await run(input);
    } finally {
      running.current = false;
      setPending(false);
    }
  };

  return { save, pending, progress };
}

class Stop extends Error {
  readonly fail: SaveFail;
  constructor(fail: SaveFail) {
    super("dừng lưu");
    this.fail = fail;
  }
}
