// Dữ liệu thuần của màn Tự gửi hãng (Task 580): chuyển cài đặt máy chủ ↔ ô nhập, kiểm khoảng, nhãn tiếng Việt cho
// nhật ký đổi cài đặt. Không React, không gọi mạng.
import type {
  AutoDispatchFieldChange,
  AutoDispatchRuleDef,
  AutoDispatchSettings,
  UpdateAutoDispatchSettingsRequest,
} from "../../api";

export const SETTINGS_KEY = "fulfillment.auto_dispatch.settings";
export const CHANGES_KEY = "fulfillment.auto_dispatch.changes";
export const BREAKERS_KEY = "fulfillment.auto_dispatch.breakers";

/** Hãng và kênh máy chủ cho phép tự gửi (nhãn hiện). */
export const CARRIER_LABELS: Readonly<Record<string, string>> = { viettelpost: "Viettel Post" };
export const CHANNEL_LABELS: Readonly<Record<string, string>> = { web: "Website" };

export interface RuleForm {
  enabled: boolean;
  params: Record<string, string>;
}

/** Trạng thái các ô nhập: số và giờ giữ dạng chữ để người dùng gõ dở vẫn thấy. */
export interface Form {
  enabled: boolean;
  shadow: boolean;
  carriers: Record<string, boolean>;
  channels: Record<string, boolean>;
  holdMinutes: string;
  prepaidHoldMinutes: string;
  batchEveryMinutes: string;
  workStart: string;
  workEnd: string;
  workOnSunday: boolean;
  cutoffOn: boolean;
  cutoff: string;
  blockTags: string;
  trustTags: string;
  rules: Record<string, RuleForm>;
}

export const minutesToTime = (m: number): string =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** "HH:MM" → phút từ 00:00; "24:00" hợp lệ (cuối ngày); sai dạng → null. */
export function timeToMinutes(t: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(t);
  if (m === null) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  if (mm > 59 || h > 24 || (h === 24 && mm !== 0)) return null;
  return h * 60 + mm;
}

/** Tham số "bp" (phần vạn) nhập theo %: 2500 ↔ "25", 1250 ↔ "12.5". */
const paramToText = (unit: string, v: number): string => (unit === "bp" ? String(v / 100) : String(v));

function textToParam(unit: string, text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (unit === "bp") {
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
    return Math.round(Number(t) * 100);
  }
  return /^\d+$/.test(t) ? Number(t) : null;
}

export const unitText = (u: string): string => (u === "bp" ? "%" : u);

export const tagsToText = (tags: readonly string[]): string => tags.join(", ");
export const textToTags = (t: string): string[] =>
  t
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x !== "");

export function toForm(s: AutoDispatchSettings): Form {
  const rules: Record<string, RuleForm> = {};
  for (const d of s.catalog) {
    const r = s.rules[d.code];
    rules[d.code] = {
      enabled: r?.enabled ?? true,
      params: Object.fromEntries(d.params.map((p) => [p.key, paramToText(p.unit, r?.params[p.key] ?? p.default)])),
    };
  }
  return {
    enabled: s.enabled,
    shadow: s.shadow,
    carriers: { ...s.carriers },
    channels: { ...s.channels },
    holdMinutes: String(s.holdMinutes),
    prepaidHoldMinutes: String(s.prepaidHoldMinutes),
    batchEveryMinutes: String(s.batchEveryMinutes),
    workStart: minutesToTime(s.workStartMinute),
    workEnd: minutesToTime(s.workEndMinute),
    workOnSunday: s.workOnSunday,
    cutoffOn: s.cutoffMinute !== null,
    cutoff: minutesToTime(s.cutoffMinute ?? 14 * 60),
    blockTags: tagsToText(s.blockTags),
    trustTags: tagsToText(s.trustTags),
    rules,
  };
}

const intIn = (text: string, lo: number, hi: number): number | null => {
  if (!/^\d+$/.test(text.trim())) return null;
  const v = Number(text);
  return v >= lo && v <= hi ? v : null;
};

/** Lỗi theo ô (khóa: holdMinutes, prepaidHoldMinutes, batchEveryMinutes, workEnd, cutoff, tags, rule.<mã>.<khóa>). */
export function validate(f: Form, catalog: readonly AutoDispatchRuleDef[]): Record<string, string> {
  const err: Record<string, string> = {};
  const hold = intIn(f.holdMinutes, 30, 60);
  if (hold === null) err.holdMinutes = "Nhập từ 30 đến 60 phút";
  const prepaid = intIn(f.prepaidHoldMinutes, 5, hold ?? 60);
  if (prepaid === null) err.prepaidHoldMinutes = `Nhập từ 5 đến ${String(hold ?? 60)} phút (không quá thời gian giữ)`;
  if (intIn(f.batchEveryMinutes, 10, 120) === null) err.batchEveryMinutes = "Nhập từ 10 đến 120 phút";
  const start = timeToMinutes(f.workStart);
  const end = timeToMinutes(f.workEnd);
  if (start === null || start >= 24 * 60) err.workStart = "Nhập giờ bắt đầu";
  if (end === null || (start !== null && end <= start)) err.workEnd = "Giờ kết thúc phải sau giờ bắt đầu";
  if (f.cutoffOn) {
    const c = timeToMinutes(f.cutoff);
    if (c === null || (start !== null && c < start) || (end !== null && c > end)) {
      err.cutoff = "Giờ chốt phải nằm trong khung giờ làm";
    }
  }
  for (const key of ["blockTags", "trustTags"] as const) {
    const tags = textToTags(f[key]);
    const lower = tags.map((t) => t.toLowerCase());
    if (tags.length > 20 || tags.some((t) => Array.from(t).length > 50) || new Set(lower).size !== lower.length) {
      err[key] = "Tối đa 20 thẻ, mỗi thẻ không quá 50 ký tự, không trùng";
    }
  }
  const block = textToTags(f.blockTags).map((t) => t.toLowerCase());
  if (err.trustTags === undefined && textToTags(f.trustTags).some((t) => block.includes(t.toLowerCase()))) {
    err.trustTags = "Một thẻ không thể vừa chặn vừa ưu tiên";
  }
  for (const d of catalog) {
    for (const p of d.params) {
      const v = textToParam(p.unit, f.rules[d.code]?.params[p.key] ?? "");
      if (v === null || v < p.min || v > p.max) {
        err[`rule.${d.code}.${p.key}`] =
          p.unit === "bp"
            ? `Nhập từ ${String(p.min / 100)}% đến ${String(p.max / 100)}%`
            : `Nhập số từ ${p.min.toLocaleString("vi-VN")} đến ${p.max.toLocaleString("vi-VN")}`;
      }
    }
  }
  return err;
}

/** Thân PUT từ ô nhập (đã qua validate không lỗi). */
export function toRequest(f: Form, s: AutoDispatchSettings): UpdateAutoDispatchSettingsRequest {
  const rules: UpdateAutoDispatchSettingsRequest["rules"] = {};
  for (const d of s.catalog) {
    const r = f.rules[d.code];
    rules[d.code] = {
      enabled: r?.enabled ?? true,
      params: Object.fromEntries(
        d.params.map((p) => [p.key, textToParam(p.unit, r?.params[p.key] ?? "") ?? p.default]),
      ),
    };
  }
  return {
    enabled: f.enabled,
    shadow: f.shadow,
    carriers: f.carriers,
    channels: f.channels,
    holdMinutes: Number(f.holdMinutes),
    prepaidHoldMinutes: Number(f.prepaidHoldMinutes),
    batchEveryMinutes: Number(f.batchEveryMinutes),
    workStartMinute: timeToMinutes(f.workStart) ?? s.workStartMinute,
    workEndMinute: timeToMinutes(f.workEnd) ?? s.workEndMinute,
    workOnSunday: f.workOnSunday,
    cutoffMinute: f.cutoffOn ? timeToMinutes(f.cutoff) : null,
    blockTags: textToTags(f.blockTags),
    trustTags: textToTags(f.trustTags),
    rules,
    version: s.version,
  };
}

const TOP_LABELS: Readonly<Record<string, string>> = {
  enabled: "Tự gửi toàn shop",
  shadow: "Chạy thử bóng",
  holdMinutes: "Thời gian giữ đơn (phút)",
  prepaidHoldMinutes: "Giữ đơn đã trả trước (phút)",
  batchEveryMinutes: "Chu kỳ lô gửi (phút)",
  workStartMinute: "Giờ bắt đầu làm",
  workEndMinute: "Giờ kết thúc làm",
  workOnSunday: "Gửi Chủ nhật",
  cutoffMinute: "Giờ chốt",
  blockTags: "Thẻ chặn",
  trustTags: "Thẻ ưu tiên",
};
const MINUTE_FIELDS = new Set(["workStartMinute", "workEndMinute", "cutoffMinute"]);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function showValue(field: string, raw: string, unit: string): string {
  const v = parseJson(raw);
  if (v === null) return field === "cutoffMinute" ? "tắt" : "chưa đặt";
  if (typeof v === "boolean") return v ? "bật" : "tắt";
  if (typeof v === "number") {
    if (MINUTE_FIELDS.has(field)) return minutesToTime(v);
    return unit === "bp" ? `${String(v / 100)}%` : `${v.toLocaleString("vi-VN")}${unit === "" ? "" : ` ${unit}`}`;
  }
  if (Array.isArray(v))
    return v.length === 0 ? "(trống)" : v.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(", ");
  return JSON.stringify(v);
}

/** Một dòng đổi của nhật ký: "Tên trường: cũ → mới" bằng tiếng Việt. */
export function describeChange(c: AutoDispatchFieldChange, catalog: readonly AutoDispatchRuleDef[]): string {
  const parts = c.field.split(".");
  let label = TOP_LABELS[c.field];
  let unit = "";
  const [head, a, b, d] = parts;
  if (head === "rules" && a !== undefined) {
    const def = catalog.find((x) => x.code === a);
    if (b === "enabled") label = `Luật ${a}${def === undefined ? "" : ` (${def.title})`}`;
    else if (b === "params" && d !== undefined) {
      const p = def?.params.find((x) => x.key === d);
      label = `Luật ${a} — ${p?.label ?? d}`;
      unit = p?.unit ?? "";
    }
  } else if (head === "carriers" && a !== undefined) label = `Hãng ${CARRIER_LABELS[a] ?? a}`;
  else if (head === "channels" && a !== undefined) label = `Kênh ${CHANNEL_LABELS[a] ?? a}`;
  return `${label ?? c.field}: ${showValue(c.field, c.old, unit)} → ${showValue(c.field, c.new, unit)}`;
}
