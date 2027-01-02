// Thương hiệu: danh sách dùng chung cho màn Thương hiệu, chi tiết và form sản phẩm; luật thuần của màn Thương hiệu.
import { useQuery } from "@tanstack/react-query";
import { deleteBrand, listBrands, type Brand, type BrandInput } from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { foldText } from "../../shared/foldText";
import type { Hue } from "../../shared/khung";
import type { Versioned } from "./attributeQuery";
import { usedText } from "./attributeRules";

export const brandsKey = queryKey(TOPICS.product, "brands");
export const brandsQuery = { queryKey: brandsKey, queryFn: () => unwrap(listBrands()) };
export const useBrands = () => useQuery(brandsQuery);

export const removeBrand = (key: string, { id, version }: Versioned) =>
  unwrap(deleteBrand({ path: { id }, body: { version }, headers: { "Idempotency-Key": key } }));

export const BRAND_STATUS: Readonly<Record<Brand["status"], { label: string; hue: Hue }>> = {
  active: { label: "Hoạt động", hue: "green" },
  hidden: { label: "Ẩn", hue: "gray" },
};

export interface BrandFilter {
  name: string;
  code: string;
  /** "" là mọi trạng thái. */
  status: string;
}

export function filterBrands(rows: readonly Brand[], f: BrandFilter): Brand[] {
  const name = foldText(f.name);
  const code = foldText(f.code);
  return rows.filter(
    (b) =>
      foldText(b.name).includes(name) && foldText(b.code).includes(code) && (f.status === "" || b.status === f.status),
  );
}

export interface BrandDraft {
  name: string;
  code: string;
  note: string;
  position: string;
  status: Brand["status"];
}

export const draftOfBrand = (b?: Brand): BrandDraft => ({
  name: b?.name ?? "",
  code: b?.code ?? "",
  note: b?.note ?? "",
  position: b === undefined ? "" : String(b.position),
  status: b?.status ?? "active",
});

export function brandErrors(d: BrandDraft): Partial<Record<keyof BrandDraft, string>> {
  const out: Partial<Record<keyof BrandDraft, string>> = {};
  if (d.name.trim() === "") out.name = "Nhập tên thương hiệu";
  if (!/^\d*$/u.test(d.position.trim())) out.position = "Nhập số, VD: 1";
  return out;
}

/** Cả phần nhập: máy chủ thay toàn bộ, nên luôn gửi đủ. */
export const brandBody = (d: BrandDraft): BrandInput => ({
  name: d.name.trim(),
  code: d.code.trim(),
  note: d.note.trim(),
  position: d.position.trim() === "" ? 0 : Number(d.position),
  status: d.status,
});

export function brandErrorText(error: unknown): string {
  if (error instanceof ApiError && error.code === "already_exists") return "Đã có thương hiệu cùng tên hoặc cùng mã";
  if (error instanceof ApiError && error.code === "brand_in_use") {
    const n = error.details.products;
    return typeof n === "number" ? usedText(n) : "Đang có sản phẩm gắn, chưa xóa được";
  }
  return errorMessage(error);
}
