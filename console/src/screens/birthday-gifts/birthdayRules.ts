// Luật của màn Quà sinh nhật (plan docs/plan/khuyen-mai.md việc 8): chữ trạng thái, lời nhắn khách, kiểm form cài đặt.
import type {
  BirthdayCustomerState,
  BirthdayGift,
  BirthdayRun,
  BirthdaySettings,
  BirthdaySettingsFields,
} from "../../api";
import { formatDate, formatDateTime, formatMoney, moneyInput, parseMoney } from "../../shared/khung";

/** Thứ tự của ô lọc: việc phải làm đứng trước. */
export const STATES: readonly BirthdayCustomerState[] = [
  "manual",
  "due",
  "unconfirmed",
  "given",
  "waiting",
  "used",
  "expired",
  "stopped",
];
export const STATE_TEXT: Readonly<Record<BirthdayCustomerState, string>> = {
  manual: "Cần nhắn",
  due: "Sắp có mã",
  unconfirmed: "Chưa có đơn giao thành công",
  given: "Đã nhắn",
  waiting: "Chưa tới ngày",
  used: "Đã dùng",
  expired: "Hết hạn",
  stopped: "Khách không nhận tin",
};

export function birthdayInText(days: number): string {
  if (days === 0) return "Hôm nay";
  return days > 0 ? `Còn ${String(days)} ngày` : `Đã qua ${String(-days)} ngày`;
}
const two = (n: number) => String(n).padStart(2, "0");
export const dayMonth = (c: { day: number; month: number }) => `${two(c.day)}/${two(c.month)}`;
/** Ngày cuối còn dùng được: validTo là 0h của ngày hôm sau. */
export const lastDay = (validTo: string) => formatDate(new Date(Date.parse(validTo) - 1));
export const viaText = (c: { zalo: boolean; mail: boolean }) =>
  [c.zalo ? "Zalo" : "", c.mail ? "Email" : ""].filter((v) => v !== "").join(", ") || "Chưa đồng ý";

/** Lời chúc kèm mã, nhân viên đọc lại rồi tự gửi. */
export function giftMessage(g: Pick<BirthdayGift, "fullName" | "code" | "amount" | "minOrder" | "validTo">): string {
  const who = g.fullName.trim().split(/\s+/u).pop() ?? "";
  const min = g.minOrder > 0 ? ` cho đơn từ ${formatMoney(g.minOrder)}` : "";
  return [
    `Chúc mừng sinh nhật${who === "" ? "" : ` ${who}`}!`,
    `ELIMAZ tặng bạn mã ${g.code}, giảm ${formatMoney(g.amount)}${min}, dùng một lần tới hết ngày ${lastDay(g.validTo)}.`,
    "Bạn nhắn mã này cho shop khi đặt hàng, hoặc nhập mã trên website nhé.",
  ].join("\n");
}

export function runText(r: BirthdayRun | undefined): string {
  if (r === undefined) return "Chưa tạo mã lần nào";
  const at = `${formatDateTime(r.startedAt)}, ${r.trigger === "manual" ? "bấm tay" : "tự chạy"}`;
  if (r.finishedAt === undefined) return `${at}: đang chạy`;
  const failed = r.failed > 0 ? `, ${String(r.failed)} khách chưa tạo được, lượt sau tự làm lại` : "";
  return `${at}: ${String(r.given)} mã mới${failed}`;
}

export type NumberField = "amount" | "minOrder" | "daysBefore" | "validDays" | "minLeadDays";
export type SettingsDraft = Record<NumberField, string> & { enabled: boolean };
export type SettingsErrors = Partial<Record<NumberField, string>>;

export const settingsDraft = (s: BirthdaySettings): SettingsDraft => ({
  enabled: s.enabled,
  amount: moneyInput(s.amount),
  minOrder: moneyInput(s.minOrder),
  daysBefore: String(s.daysBefore),
  validDays: String(s.validDays),
  minLeadDays: String(s.minLeadDays),
});

/** Kiểm form theo giới hạn của máy chủ; sai ô nào thì `fields` là null. */
export function readSettings(d: SettingsDraft): { fields: BirthdaySettingsFields | null; errors: SettingsErrors } {
  const errors: SettingsErrors = {};
  const days = (key: NumberField, min: number, max: number) => {
    const n = /^\d{1,3}$/u.test(d[key].trim()) ? Number(d[key]) : NaN;
    if (!(n >= min && n <= max)) errors[key] = `Từ ${String(min)} đến ${String(max)} ngày`;
    return n;
  };
  const amount = parseMoney(d.amount) ?? NaN;
  if (!(amount >= 10_000 && amount <= 1_000_000)) errors.amount = "Từ 10.000đ đến 1.000.000đ";
  else if (amount % 1000 !== 0) errors.amount = "Số tiền chẵn nghìn đồng";
  const minOrder = d.minOrder.trim() === "" ? 0 : (parseMoney(d.minOrder) ?? NaN);
  if (!(minOrder <= 100_000_000)) errors.minOrder = "Từ 0đ đến 100.000.000đ";
  const fields = {
    enabled: d.enabled,
    amount,
    minOrder,
    daysBefore: days("daysBefore", 0, 30),
    validDays: days("validDays", 1, 60),
    minLeadDays: days("minLeadDays", 0, 120),
  };
  return { fields: Object.keys(errors).length === 0 ? fields : null, errors };
}
