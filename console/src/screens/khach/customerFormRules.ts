// Luật của form thêm, sửa khách: kiểm ô nhập, thân gửi máy chủ, ghép bản đang gõ với bản người khác vừa sửa.
import type { AddressInput, CreateCustomerRequest, OldArea, UpdateCustomerRequest } from "../../api";
import { VN_TIME_ZONE } from "../../app/time";
import { cleanPhone } from "../../shared/khung";
import { isMasked, phonePatch } from "../../shared/phone";
import type { AddressPatch } from "./pendingApi";

export interface ProfileDraft {
  fullName: string;
  /** Dạng gõ tay "ngày/tháng/năm"; rỗng là chưa có. */
  birthday: string;
}
export interface AreaDraft {
  line: string;
  provinceCode: string;
  wardCode: string;
  /** Địa chỉ cũ khách đọc; đang chọn dở thì chưa có tỉnh, xã mới. */
  oldArea?: OldArea | undefined;
}
export type CustomerDraft = ProfileDraft & AreaDraft & { phone: string };
/** Địa chỉ đang gõ; wardName chỉ để hiện trong ô chọn. */
export type AddressDraft = AreaDraft & { name: string; phone: string; wardName: string };

export const EMPTY_DRAFT: CustomerDraft = {
  fullName: "",
  phone: "",
  birthday: "",
  line: "",
  provinceCode: "",
  wardCode: "",
};

const TEXT_PHONE = "SĐT chưa đúng. VD: 0912 345 678";

/** Cùng luật với máy chủ (internal/modules/customer/phone.go): 0, 84 hay +84 rồi 9–10 chữ số. Sai dạng → null. */
export function normalizePhone(raw: string): string | null {
  const m = /^(?:\+84|84|0)([1-9]\d{8,9})$/u.exec(cleanPhone(raw));
  return m?.[1] === undefined ? null : `+84${m[1]}`;
}

/** "5/3/1990" → "1990-03-05"; không phải ngày có thật (từ 1900) → null. */
export function isoBirthday(text: string): string | null {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/u.exec(text.trim());
  if (m === null) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || d.getUTCDate() !== day || d.getUTCMonth() !== month - 1) return null;
  return d.toISOString().slice(0, 10);
}

/** "1990-03-05" của máy chủ → "05/03/1990" trong ô nhập. */
export const birthdayText = (iso: string | undefined) =>
  iso === undefined ? "" : iso.slice(0, 10).split("-").reverse().join("/");

const vnDay = new Intl.DateTimeFormat("en-CA", { timeZone: VN_TIME_ZONE });

export function validateBirthday(text: string, today: Date): string | undefined {
  if (text.trim() === "") return undefined;
  const iso = isoBirthday(text);
  if (iso === null) return "Nhập ngày/tháng/năm, VD: 20/10/1995";
  return iso > vnDay.format(today) ? "Ngày sinh không được ở tương lai" : undefined;
}

export function validatePhone(phone: string): string | undefined {
  if (phone.trim() === "") return "Nhập số điện thoại";
  return normalizePhone(phone) === null ? TEXT_PHONE : undefined;
}

const missingArea = (a: AreaDraft) =>
  [
    a.line.trim() === "" ? "số nhà, đường" : "",
    a.provinceCode === "" && a.oldArea === undefined ? "tỉnh, thành phố" : "",
    a.wardCode === "" ? "phường, xã" : "",
  ].filter((x) => x !== "");

const areaError = (missing: readonly string[]) =>
  missing.length === 0 ? undefined : `Còn thiếu ${missing.join(", ")}`;

type Errors<K extends string> = Partial<Record<K, string>>;

/** Chỉ trả các ô đang sai. */
function only<K extends string>(all: Record<K, string | undefined>): Errors<K> {
  const out: Errors<K> = {};
  for (const k in all) {
    const v = all[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export function validateCustomer(d: CustomerDraft, today: Date) {
  const hasAddress = d.line.trim() !== "" || d.provinceCode !== "" || d.oldArea !== undefined;
  return only({
    fullName: d.fullName.trim() === "" ? "Nhập họ tên" : undefined,
    phone: validatePhone(d.phone),
    birthday: validateBirthday(d.birthday, today),
    address: hasAddress ? areaError(missingArea(d)) : undefined,
  });
}

/** `old`: SĐT đang lưu của địa chỉ; đang bị che thì để trống ô là giữ số cũ. */
export function validateAddress(a: AddressDraft, old = "") {
  return only({
    name: a.name.trim() === "" ? "Nhập tên người nhận" : undefined,
    phone: isMasked(old) && a.phone.trim() === "" ? undefined : validatePhone(a.phone),
    address: areaError(missingArea(a)),
  });
}

export const addressInput = (a: AddressDraft): AddressInput => ({
  name: a.name.trim(),
  phone: cleanPhone(a.phone),
  line: a.line.trim(),
  provinceCode: a.provinceCode,
  wardCode: a.wardCode,
  ...(a.oldArea === undefined ? {} : { oldWardCode: a.oldArea.wardCode }),
});

/** Thân sửa địa chỉ: SĐT đang che mà chưa gõ lại thì không gửi. */
export function addressPatch(a: AddressDraft, old: string): AddressPatch {
  const { phone, ...rest } = addressInput(a);
  return { ...rest, ...phonePatch(old, phone) };
}

/** Gọi sau khi validateCustomer không còn lỗi. */
export function buildCreate(d: CustomerDraft): CreateCustomerRequest {
  const birthday = isoBirthday(d.birthday);
  const hasAddress = d.line.trim() !== "";
  return {
    fullName: d.fullName.trim(),
    phone: cleanPhone(d.phone),
    ...(birthday === null ? {} : { birthday }),
    ...(hasAddress ? { address: addressInput({ ...d, name: d.fullName, wardName: "" }) } : {}),
  };
}

/** Chỉ trường đã đổi so với bản đang mở; không đổi gì → null. */
export function buildUpdate(base: ProfileDraft, d: ProfileDraft, version: number): UpdateCustomerRequest | null {
  const name = d.fullName.trim();
  const birthday = isoBirthday(d.birthday);
  const patch: Omit<UpdateCustomerRequest, "version"> = {};
  if (name !== base.fullName.trim()) patch.fullName = name;
  if (birthday !== isoBirthday(base.birthday)) {
    if (birthday === null) patch.clearBirthday = true;
    else patch.birthday = birthday;
  }
  return Object.keys(patch).length === 0 ? null : { version, ...patch };
}

/**
 * Bản máy chủ vừa đổi từ `old` sang `next` trong lúc đang gõ `draft`. Ô máy chủ đổi thì lấy bản mới (không đè người
 * khác), ô khác giữ chữ đang gõ. `dropped`: ô đang sửa dở bị thay.
 */
export function mergeDraft<T extends { [K in keyof T]: string }>(draft: T, old: T, next: T) {
  const out = { ...draft };
  const dropped: (keyof T)[] = [];
  for (const k in next) {
    if (next[k] === old[k]) continue;
    if (draft[k] !== old[k] && draft[k] !== next[k]) dropped.push(k);
    out[k] = next[k];
  }
  return { draft: out, dropped };
}

/** Như mergeDraft cho địa chỉ: tỉnh, xã, địa chỉ cũ đi liền nhau, máy chủ đổi một thì lấy cả ba của máy chủ. */
export function mergeAddress(draft: AddressDraft, old: AddressDraft, next: AddressDraft): AddressDraft {
  const text = ({ name, phone, line }: AddressDraft) => ({ name, phone, line });
  const area = ({ provinceCode, wardCode, wardName, oldArea }: AddressDraft) => ({
    provinceCode,
    wardCode,
    wardName,
    oldArea,
  });
  const moved =
    old.provinceCode !== next.provinceCode ||
    old.wardCode !== next.wardCode ||
    old.oldArea?.wardCode !== next.oldArea?.wardCode;
  return { ...mergeDraft(text(draft), text(old), text(next)).draft, ...area(moved ? next : draft) };
}
