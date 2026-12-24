// Luật thuần của màn Thuộc tính (plan việc 9): lọc không dấu, kiểm tên, mã, phần sửa gửi đi, câu lỗi.
import { ApiError, errorMessage } from "../../app/errors";
import { formatCount } from "../../shared/khung";
import type { AttributeRow, UpdateAttributeBody } from "./pendingApi";
import { findValue, foldText } from "./saveSteps";

/** Màu sắc và Kích thước gắn với sản phẩm con: máy chủ không cho xóa. */
export const isProtected = (code: string) => code === "color" || code === "size";

/** CRM chưa có số ID như Nhanh: lấy 6 ký tự cuối của mã máy. */
export const shortId = (id: string) => id.slice(-6);

export interface AttributeFilter {
  id: string;
  name: string;
  code: string;
}

export function filterAttributes(rows: readonly AttributeRow[], f: AttributeFilter): AttributeRow[] {
  const id = f.id.trim().toLowerCase();
  const name = foldText(f.name);
  const code = foldText(f.code);
  return rows.filter(
    (a) => a.id.toLowerCase().includes(id) && foldText(a.name).includes(name) && foldText(a.code).includes(code),
  );
}

export function filterValues<T extends { value: string }>(values: readonly T[], text: string): T[] {
  const want = foldText(text);
  return values.filter((v) => foldText(v.value).includes(want));
}

/** Máy chủ giới hạn màu, size 50 ký tự vì chép xuống sản phẩm con; thuộc tính khác 100. */
export const maxValueLength = (code: string) => (isProtected(code) ? 50 : 100);

/** Lỗi của tên giá trị đang gõ; `self`: giá trị đang đổi tên. */
export function valueError(
  values: readonly { id: string; value: string }[],
  text: string,
  code: string,
  self = "",
): string | undefined {
  const typed = text.trim();
  if (typed === "") return "Nhập tên giá trị";
  const max = maxValueLength(code);
  if (typed.length > max) return `Tối đa ${String(max)} ký tự`;
  if (typed.includes(";")) return "Không dùng dấu chấm phẩy (;)";
  const same = findValue(
    values.filter((v) => v.id !== self),
    typed,
  );
  return same === null ? undefined : `Đã có giá trị "${same.value}"`;
}

export const renameNote = (products: number) =>
  products > 0 ? `Đổi tên ở ${formatCount(products)} sản phẩm đang dùng` : undefined;

export const usedText = (products: number) => `Đang dùng ở ${formatCount(products)} sản phẩm, chưa xóa được`;

/** Câu cho lỗi ghi; hai mã của xóa chưa có trong errors.ts của nhánh này. */
export function attributeErrorText(error: unknown): string {
  if (error instanceof ApiError && error.code === "attribute_in_use") {
    const n = error.details.products;
    return typeof n === "number" ? usedText(n) : "Đang có sản phẩm dùng, chưa xóa được";
  }
  if (error instanceof ApiError && error.code === "attribute_protected") {
    return "Không xóa được màu, size và thuộc tính bắt buộc khi lên kệ";
  }
  return errorMessage(error);
}

export interface AttributeDraft {
  name: string;
  code: string;
  position: string;
}

export const draftOfAttribute = (a?: AttributeRow): AttributeDraft => ({
  name: a?.name ?? "",
  code: a?.code ?? "",
  position: a === undefined ? "" : String(a.position),
});

export const cleanCode = (code: string) => code.trim().toLowerCase();

export function attributeErrors(
  d: AttributeDraft,
  taken: readonly string[],
  editing: boolean,
): Partial<Record<keyof AttributeDraft, string>> {
  const out: Partial<Record<keyof AttributeDraft, string>> = {};
  if (d.name.trim() === "") out.name = "Nhập tên thuộc tính";
  const code = cleanCode(d.code);
  if (!editing) {
    if (code === "") out.code = "Nhập mã thuộc tính";
    else if (!/^[a-z0-9][a-z0-9_-]{0,39}$/u.test(code)) out.code = "Viết liền không dấu: chữ, số, gạch nối";
    else if (taken.includes(code)) out.code = "Mã này đã có";
  }
  if (!/^\d*$/u.test(d.position.trim())) out.position = "Nhập số, VD: 1";
  return out;
}

/** Chỉ gửi trường người dùng đổi; không đổi gì thì null. */
export function attributePatch(base: AttributeRow, d: AttributeDraft): UpdateAttributeBody | null {
  const name = d.name.trim();
  const position = d.position.trim() === "" ? base.position : Number(d.position);
  const patch = {
    ...(name === base.name ? {} : { name }),
    ...(position === base.position ? {} : { position }),
  };
  return Object.keys(patch).length === 0 ? null : { version: base.version, ...patch };
}
