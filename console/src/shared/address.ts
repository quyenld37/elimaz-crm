// Địa chỉ viết trên một dòng. Khách đọc địa chỉ trước sáp nhập (oldArea) thì hiện đúng như khách đọc.
import type { Address } from "../api";

type Parts = Partial<Pick<Address, "line" | "wardName" | "provinceName" | "oldArea">>;

const join = (parts: (string | undefined)[]) => parts.filter((x) => x !== undefined && x !== "").join(", ");

/** Địa chỉ như khách đọc; chưa có thì rỗng. */
export function addressText(a: Parts | undefined): string {
  const o = a?.oldArea;
  return o === undefined
    ? join([a?.line, a?.wardName, a?.provinceName])
    : join([a?.line, o.wardName, o.districtName, o.provinceName]);
}

/** Nơi theo địa giới hiện hành, để hiện thêm khi khách đọc địa chỉ cũ; không có địa chỉ cũ thì rỗng. */
export const newAreaText = (a: Parts | undefined): string =>
  a?.oldArea === undefined ? "" : join([a.wardName, a.provinceName]);
