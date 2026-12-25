// Luật thuần của bảng phí ship báo khách: đọc form, câu Điều kiện. Máy chủ vẫn kiểm lại và là nơi chọn mức phí.
import type { FeeRule, FeeRuleRequest } from "../../api";
import { errorMessage } from "../../app/errors";
import { formatCount, formatMoney, parseMoney } from "../../shared/khung/format";
import { isConflict } from "../../shared/khung/failToast";

export { nextFee } from "../../shared/shippingFee";

/** Bảng đã được đọc lại sau lần bấm; hộp đang mở vẫn là bản cũ nên phải mở lại. */
export const ruleError = (e: unknown) =>
  isConflict(e)
    ? "Người khác vừa sửa hoặc xóa mức phí này. Đóng hộp rồi mở lại từ bảng để xem bản mới."
    : errorMessage(e);

export const MAX_FEE = 10_000_000;
/** Máy chủ nhận tên tối đa 100 ký tự. */
export const MAX_NAME = 100;
const COPY = " (copy)";
/** Tên của dòng copy, cắt cho vừa giới hạn. */
export const copyName = (name: string) => `${name.slice(0, MAX_NAME - COPY.length)}${COPY}`;
const MAX_COUNT = 2_000_000_000;

/** Chữ trong các ô của form. Công tắc điều kiện tắt thì ô của nó không được gửi. */
export interface FeeDraft {
  name: string;
  priority: string;
  active: boolean;
  startsOn: string;
  endsOn: string;
  useValue: boolean;
  valueFrom: string;
  valueTo: string;
  useQty: boolean;
  qtyFrom: string;
  qtyTo: string;
  useWeight: boolean;
  weightFrom: string;
  weightTo: string;
  useArea: boolean;
  provinceCodes: string[];
  wardCodes: string[];
  feeKind: "fixed" | "free";
  fee: string;
}

export type FeeField = "name" | "priority" | "startsOn" | "endsOn" | "value" | "qty" | "weight" | "area" | "fee";
export type FeeErrors = Partial<Record<FeeField, string>>;

const count = (s: string): number | null => (/^\d+$/u.test(s) && Number(s) <= MAX_COUNT ? Number(s) : null);

export function validateFeeRule(d: FeeDraft): { errors: FeeErrors; body: FeeRuleRequest | null } {
  const errors: FeeErrors = {};
  const name = d.name.trim();
  if (name === "") errors.name = "Nhập tên mức phí";
  const priority = count(d.priority.trim());
  if (priority === null || priority < 1 || priority > 30) errors.priority = "Nhập số từ 1 đến 30";
  if (d.startsOn === "") errors.startsOn = "Chọn ngày bắt đầu";
  else if (d.endsOn !== "" && d.endsOn < d.startsOn) errors.endsOn = "Ngày kết thúc phải từ ngày bắt đầu trở đi";

  const range = (field: "value" | "qty" | "weight", on: boolean, from: string, to: string) => {
    if (!on) return [null, null] as const;
    const read = field === "value" ? parseMoney : count;
    const [a, b] = [from, to].map((s) => (s.trim() === "" ? null : (read(s.trim()) ?? Number.NaN)));
    if (a == null && b == null) errors[field] = "Nhập ô Từ hoặc ô Đến";
    else if (Number.isNaN(a) || Number.isNaN(b)) errors[field] = "Chỉ nhập số từ 0 trở lên";
    else if (a != null && b != null && a > b) errors[field] = "Từ không được lớn hơn Đến";
    return [a ?? null, b ?? null] as const;
  };
  const [valueFrom, valueTo] = range("value", d.useValue, d.valueFrom, d.valueTo);
  const [qtyFrom, qtyTo] = range("qty", d.useQty, d.qtyFrom, d.qtyTo);
  const [weightFrom, weightTo] = range("weight", d.useWeight, d.weightFrom, d.weightTo);
  if (d.useArea && d.provinceCodes.length + d.wardCodes.length === 0) errors.area = "Chọn ít nhất một tỉnh hoặc xã";

  const fee = d.feeKind === "free" ? 0 : parseMoney(d.fee.trim());
  if (fee === null || fee > MAX_FEE) errors.fee = `Nhập số tiền từ 0 đến ${formatMoney(MAX_FEE)}`;

  if (Object.keys(errors).length > 0 || priority === null || fee === null) return { errors, body: null };
  return {
    errors,
    body: {
      name,
      priority,
      active: d.active,
      startsOn: d.startsOn,
      endsOn: d.endsOn === "" ? null : d.endsOn,
      valueFrom,
      valueTo,
      qtyFrom,
      qtyTo,
      weightFrom,
      weightTo,
      provinceCodes: d.useArea ? d.provinceCodes : [],
      wardCodes: d.useArea ? d.wardCodes : [],
      fee,
    },
  };
}

type Conditions = Pick<
  FeeRule,
  "valueFrom" | "valueTo" | "qtyFrom" | "qtyTo" | "weightFrom" | "weightTo" | "provinceCodes" | "wardCodes"
>;

/** "từ A đến B", "từ A", "đến B"; không nhập gì: null. */
function span(from: number | null, to: number | null, text: (n: number) => string): string | null {
  const parts = [from === null ? "" : `từ ${text(from)}`, to === null ? "" : `đến ${text(to)}`].filter((x) => x !== "");
  return parts.length === 0 ? null : parts.join(" ");
}

export function describeRule(r: Conditions): string {
  const value = span(r.valueFrom, r.valueTo, formatMoney);
  const qty = span(r.qtyFrom, r.qtyTo, (n) => `${formatCount(n)} sản phẩm`);
  const weight = span(r.weightFrom, r.weightTo, (n) => `${formatCount(n)} g`);
  const text = [
    value === null ? null : `Đơn ${value}`,
    qty,
    weight === null ? null : `nặng ${weight}`,
    r.provinceCodes.length === 0 ? null : `${formatCount(r.provinceCodes.length)} tỉnh`,
    r.wardCodes.length === 0 ? null : `${formatCount(r.wardCodes.length)} xã, phường`,
  ]
    .filter((x) => x !== null)
    .join(", ");
  return text === "" ? "Mọi đơn" : text.charAt(0).toUpperCase() + text.slice(1);
}
