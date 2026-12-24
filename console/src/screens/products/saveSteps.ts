// Luật thuần của việc lưu sản phẩm (plan việc 2): bước kế tiếp khi một lần lưu dở dang, việc còn lại của khối Ảnh, và tìm
// giá trị thuộc tính đã có để không tạo trùng.

/** Phần đã xong của lần lưu; giữ lại để bấm Lưu lần nữa chỉ làm tiếp. */
export interface SaveProgress {
  productId?: string;
  documentId?: string;
  linesSaved?: boolean;
  posted?: boolean;
}
export type NextStep = "product" | "document" | "lines" | "post" | "done";

export function nextStep(p: SaveProgress, hasOpeningStock: boolean): NextStep {
  if (p.productId === undefined) return "product";
  if (!hasOpeningStock || p.posted === true) return "done";
  if (p.documentId === undefined) return "document";
  return p.linesSaved === true ? "post" : "lines";
}

const lower = (s: string) => s.trim().replace(/\s+/gu, " ").normalize("NFC").toLocaleLowerCase("vi");
export const foldText = (s: string) =>
  lower(s)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/gu, "d");

/** Cùng một chữ: không kể hoa thường, khoảng trắng thừa, CÓ kể dấu. */
export const sameValue = (a: string, b: string) => lower(a) === lower(b);

/**
 * Giá trị đã có trùng với chữ gõ (máy chủ theo cùng luật): cùng chữ, có kể dấu; riêng chữ gõ hoàn toàn không dấu thì
 * còn trùng với giá trị bỏ dấu ra bằng nhau ("den" là "Đen", còn "Đô" không phải "Đỏ"). Trùng đúng dấu được ưu tiên.
 */
export function findValue(
  values: readonly { id: string; value: string }[],
  text: string,
): { id: string; value: string } | null {
  const want = lower(text);
  if (want === "") return null;
  const exact = values.find((v) => lower(v.value) === want);
  if (exact !== undefined || foldText(text) !== want) return exact ?? null;
  return values.find((v) => foldText(v.value) === want) ?? null;
}

export interface FormImage {
  /** Khóa trên màn: mã ảnh đã lưu, hay khóa của dòng đang tải lên. */
  key: string;
  /** Ảnh đã gắn vào sản phẩm. */
  id?: string;
  /** Vắng: đang tải lên, chưa gắn được. */
  fileId?: string;
  /** "": ảnh chung. */
  color: string;
}

export type ImageStep =
  | { kind: "delete"; imageId: string }
  | { kind: "attach"; fileId: string; color: string }
  | { kind: "color"; imageId: string; color: string }
  | { kind: "reorder"; imageIds: string[] };

/** Việc đầu tiên còn phải làm để ảnh đã lưu (base) thành như trên màn (edit): xóa, gắn mới, đổi màu, sắp lại. */
export function imageStep(base: readonly FormImage[], edit: readonly FormImage[]): ImageStep | null {
  const gone = base.find((b) => !edit.some((e) => e.id === b.id));
  if (gone?.id !== undefined) return { kind: "delete", imageId: gone.id };
  for (const e of edit) {
    if (e.id === undefined && e.fileId !== undefined) return { kind: "attach", fileId: e.fileId, color: e.color };
  }
  for (const e of edit) {
    const b = base.find((x) => x.id === e.id);
    if (e.id !== undefined && b !== undefined && b.color !== e.color)
      return { kind: "color", imageId: e.id, color: e.color };
  }
  const want = edit.flatMap((e) => (e.id === undefined ? [] : [e.id]));
  const have = base.flatMap((b) => (b.id === undefined ? [] : [b.id]));
  return want.join() === have.join() ? null : { kind: "reorder", imageIds: want };
}
