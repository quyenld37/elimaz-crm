// Luật của form Thêm, Sửa coupon: đọc ô nhập, báo lỗi, dựng yêu cầu gửi máy chủ, câu ví dụ.
import { formatCount, formatMoney, moneyInput, parseMoney } from "../../shared/khung";
import type { DiscountKind } from "../../api";
import type { CreateBody, ProgramDetail, ProgramPatch, Terms } from "./programApi";
import { discountOf } from "./programRules";

export const MAX_QUANTITY = 20_000;
export const MAX_CODES = 10_000;
const MAX_USES = 1_000_000;
/** Dạng mã máy chủ nhận (internal/modules/promotion/manage.go). */
const CODE = /^[A-Za-z0-9-]{3,32}$/u;
const PREFIX = /^[A-Z0-9]{0,8}$/u;
const DAY = 86_400_000;

/** random: máy sinh mã; typed: tự nhập mã. */
export type Mode = "random" | "typed";
export interface FormDraft {
  active: boolean;
  name: string;
  /** Ngày dạng 2026-12-25, giờ Việt Nam; "" là chưa chọn. */
  from: string;
  to: string;
  minSubtotal: string;
  mode: Mode;
  prefix: string;
  quantity: string;
  codes: string;
  maxUses: string;
  kind: DiscountKind;
  value: string;
  maxDiscount: string;
}
export type FormField = keyof FormDraft;
export type FormErrors = Partial<Record<FormField, string>>;

export const EMPTY_FORM: FormDraft = {
  active: true,
  name: "",
  from: "",
  to: "",
  minSubtotal: "",
  mode: "random",
  prefix: "",
  quantity: "",
  codes: "",
  maxUses: "1",
  kind: "fixed",
  value: "",
  maxDiscount: "",
};

// ---- Ngày, giờ Việt Nam (UTC+7, không đổi giờ mùa)
export const startOfDayVN = (day: string) => new Date(Date.parse(`${day}T00:00:00+07:00`)).toISOString();
/** Mốc hết hạn: 0 giờ ngày hôm sau, vì máy chủ coi đúng mốc là đã hết hạn. */
export const endOfDayVN = (day: string) => new Date(Date.parse(`${day}T00:00:00+07:00`) + DAY).toISOString();
export const dayVN = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);

// ---- Đọc ô nhập
/** "10" → 1000, "12,5" → 1250 (phần vạn); ngoài 1 đến 100 hoặc quá hai số lẻ → null. */
export function parsePercent(s: string): number | null {
  const t = s.replace(/%/gu, "").trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/u.test(t)) return null;
  const bp = Math.round(Number(t) * 100);
  return bp >= 100 && bp <= 10_000 ? bp : null;
}
const valueOf = (d: Pick<FormDraft, "kind" | "value">) =>
  d.kind === "percent" ? parsePercent(d.value) : positive(d.value);
const positive = (s: string) => {
  const n = parseMoney(s);
  return n !== null && n > 0 ? n : null;
};

export function parseCodes(text: string): { codes: string[]; error: string | null } {
  const codes: string[] = [];
  const seen = new Set<string>();
  const bad: number[] = [];
  const twice: string[] = [];
  text.split("\n").forEach((line, i) => {
    const code = line.trim();
    if (code === "") return;
    if (!CODE.test(code)) bad.push(i + 1);
    else if (seen.has(code.toUpperCase())) twice.push(code);
    seen.add(code.toUpperCase());
    codes.push(code);
  });
  const some = (l: readonly (string | number)[]) => l.slice(0, 5).join(", ") + (l.length > 5 ? "…" : "");
  const error =
    codes.length > MAX_CODES
      ? `Tối đa ${formatCount(MAX_CODES)} mã, đang có ${formatCount(codes.length)}`
      : bad.length > 0
        ? `Dòng ${some(bad)} sai: mã dài 3 đến 32 ký tự, chỉ gồm chữ không dấu, số, gạch ngang`
        : twice.length > 0
          ? `Mã bị trùng: ${some(twice)}`
          : null;
  return { codes, error };
}

function termsOf(d: FormDraft): Terms | null {
  const value = valueOf(d);
  if (value === null) return null;
  const max = d.kind === "percent" ? positive(d.maxDiscount) : null;
  return {
    discountKind: d.kind,
    value,
    ...(max === null ? {} : { maxDiscount: max }),
    minSubtotal: parseMoney(d.minSubtotal) ?? 0,
  };
}

// ---- Lỗi từng ô
/** `old`: đang sửa chương trình này; không có thì đang thêm. */
export function formErrors(d: FormDraft, old?: ProgramDetail): FormErrors {
  const e: FormErrors = {};
  if (d.name.trim() === "") e.name = "Nhập tên chương trình";
  if (d.from === "") e.from = "Chọn ngày bắt đầu";
  if (d.to === "") e.to = "Chọn ngày kết thúc";
  else if (d.from !== "" && d.to < d.from) e.to = "Ngày kết thúc phải từ ngày bắt đầu trở đi";
  if (d.minSubtotal.trim() !== "" && parseMoney(d.minSubtotal) === null) e.minSubtotal = "Nhập số tiền, VD: 300.000";
  if (valueOf(d) === null) {
    e.value = d.kind === "percent" ? "Nhập từ 1 đến 100, VD: 10" : "Nhập số tiền giảm, VD: 50.000";
  }
  if (d.kind === "percent" && d.maxDiscount.trim() !== "" && positive(d.maxDiscount) === null) {
    e.maxDiscount = "Nhập số tiền, hoặc bỏ trống nếu không giới hạn";
  }
  const uses = positive(d.maxUses);
  // Mã cũ không giới hạn lượt: để trống là giữ nguyên.
  if (!(old !== undefined && old.maxUses === undefined && d.maxUses.trim() === "")) {
    if (uses === null || uses > MAX_USES) e.maxUses = `Nhập từ 1 đến ${formatCount(MAX_USES)}`;
    else if (old?.kind === "coupon" && uses < old.usedCount) {
      e.maxUses = `Mã đã dùng ${formatCount(old.usedCount)} lần, nhập từ số đó trở lên`;
    }
  }
  if (old !== undefined) return e;
  if (d.mode === "typed") {
    const { codes, error } = parseCodes(d.codes);
    if (error !== null) e.codes = error;
    else if (codes.length === 0) e.codes = "Nhập ít nhất một mã, mỗi mã một dòng";
    return e;
  }
  const quantity = positive(d.quantity);
  if (quantity === null || quantity > MAX_QUANTITY) e.quantity = `Nhập từ 1 đến ${formatCount(MAX_QUANTITY)}`;
  if (!PREFIX.test(d.prefix.trim().toUpperCase())) e.prefix = "Tối đa 8 ký tự, chỉ gồm chữ không dấu và số";
  return e;
}

// ---- Dựng yêu cầu gửi; chỉ gọi khi formErrors rỗng
export function toRequest(d: FormDraft): CreateBody {
  const terms = termsOf(d);
  if (terms === null) throw new Error("form coupon còn lỗi");
  const template = {
    ...terms,
    name: d.name.trim(),
    validFrom: startOfDayVN(d.from),
    validTo: endOfDayVN(d.to),
    maxUses: positive(d.maxUses) ?? 1,
  };
  const status = d.active ? {} : { status: "disabled" as const };
  const codes = d.mode === "typed" ? parseCodes(d.codes).codes : [];
  const [only] = codes;
  if (codes.length === 1 && only !== undefined) {
    return { kind: "coupon", body: { ...template, ...status, code: only } };
  }
  const prefix = d.prefix.trim().toUpperCase();
  return {
    kind: "batch",
    body: {
      name: template.name,
      template,
      ...status,
      ...(d.mode === "typed"
        ? { codes }
        : { quantity: positive(d.quantity) ?? 1, ...(prefix === "" ? {} : { prefix }) }),
    },
  };
}

// ---- Sửa
export function draftOf(p: ProgramDetail): FormDraft {
  return {
    ...EMPTY_FORM,
    active: p.status === "active",
    name: p.name,
    from: dayVN(Date.parse(p.validFrom)),
    to: dayVN(Date.parse(p.validTo) - 1),
    minSubtotal: p.minSubtotal === 0 ? "" : moneyInput(p.minSubtotal),
    prefix: p.prefix,
    quantity: moneyInput(p.quantity),
    codes: p.code ?? "",
    maxUses: p.maxUses === undefined ? "" : moneyInput(p.maxUses),
    kind: p.discountKind,
    value: p.discountKind === "percent" ? String(p.value / 100).replace(".", ",") : moneyInput(p.value),
    maxDiscount: p.maxDiscount === undefined ? "" : moneyInput(p.maxDiscount),
  };
}

const AFTER_USE: readonly FormField[] = ["active", "name", "to", "maxUses"];
/** Ô sửa được. Mã đã có người dùng thì điều kiện giảm giá đứng yên, để đơn cũ và đơn mới cùng một mức. */
export function editableFields(p: Pick<ProgramDetail, "lockedAfterUse">): ReadonlySet<FormField> {
  return new Set(p.lockedAfterUse ? AFTER_USE : [...AFTER_USE, "from", "minSubtotal", "kind", "value", "maxDiscount"]);
}

/** Chỉ những ô đã đổi. */
export function toPatch(p: ProgramDetail, d: FormDraft): ProgramPatch {
  const was = draftOf(p);
  const can = editableFields(p);
  const changed = (...f: FormField[]) => f.some((x) => can.has(x) && was[x] !== d[x]);
  const out: ProgramPatch = {};
  if (changed("name") && d.name.trim() !== p.name) out.name = d.name.trim();
  if (changed("active")) out.status = d.active ? "active" : "disabled";
  if (changed("from")) out.validFrom = startOfDayVN(d.from);
  if (changed("to")) out.validTo = endOfDayVN(d.to);
  const uses = positive(d.maxUses);
  if (changed("maxUses") && uses !== null && uses !== p.maxUses) out.maxUses = uses;
  const terms = termsOf(d);
  if (terms !== null && changed("kind", "value", "maxDiscount", "minSubtotal")) {
    if (terms.discountKind !== p.discountKind) out.discountKind = terms.discountKind;
    if (terms.value !== p.value) out.value = terms.value;
    if (terms.maxDiscount !== p.maxDiscount) out.maxDiscount = terms.maxDiscount ?? null;
    if (terms.minSubtotal !== p.minSubtotal) out.minSubtotal = terms.minSubtotal;
  }
  return out;
}

// ---- Câu ví dụ bên phải form
const line = (t: Terms, base: number) => `Đơn ${formatMoney(base)} được giảm ${formatMoney(discountOf(t, base))}`;

/** Vài đơn mẫu và số tiền được giảm; rỗng khi chưa nhập giá trị. */
export function previewLines(d: FormDraft): string[] {
  const t = termsOf(d);
  if (t === null) return [];
  const usual = Math.max(500_000, t.minSubtotal);
  const small = Math.floor((t.value * 8) / 10);
  return [
    ...(t.minSubtotal > 0 ? [`Đơn dưới ${formatMoney(t.minSubtotal)} không được giảm`] : []),
    // Mã tiền mặt lớn hơn tiền hàng: chỉ giảm bằng tiền hàng.
    ...(t.discountKind === "fixed" && small >= t.minSubtotal && small > 0 && small < usual ? [line(t, small)] : []),
    line(t, usual),
    ...(t.discountKind === "percent" ? [line(t, usual * 2)] : []),
  ];
}
