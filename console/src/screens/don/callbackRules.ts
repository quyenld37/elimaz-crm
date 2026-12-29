// Luật thuần của tab con Cần gọi lại (docs/plan/giao-hang.md việc 2): hạn gọi, kết quả cuộc gọi, thân gửi máy chủ.
import type { AddressChange, AddressInput, CallbackCall, CallbackTask, RecordCallbackOutcomeRequest } from "../../api";
import type { Area } from "../../shared/AddressArea";
import { isMasked } from "../../shared/phone";
import { fromVnLocal } from "../shipping/shipmentRules";

/** Chủ đề realtime (máy chủ: fulfillment.TopicCallbackTask). */
export const CALLBACK_TOPIC = "callback_task.changed";
export const NOTE_MAX = 1000;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** "Quá hạn 3 giờ", "Quá hạn 2 ngày"; chưa quá hạn → null. Dưới một giờ vẫn ghi 1 giờ (cờ overdue của máy chủ là gốc). */
export function overdueLabel(t: Pick<CallbackTask, "dueAt" | "overdue">, now: number): string | null {
  if (!t.overdue) return null;
  const late = Math.max(now - Date.parse(t.dueAt), 0);
  if (late >= DAY) return `Quá hạn ${String(Math.floor(late / DAY))} ngày`;
  return `Quá hạn ${String(Math.max(Math.floor(late / HOUR), 1))} giờ`;
}

export const isOpen = (t: Pick<CallbackTask, "status">) => t.status === "open" || t.status === "in_progress";

/** Tới giờ khách hẹn gọi lại. */
export const callNow = (t: Pick<CallbackTask, "status" | "nextCallAt">, now: number) =>
  isOpen(t) && t.nextCallAt !== undefined && Date.parse(t.nextCallAt) <= now;

/** Việc tới giờ hẹn nổi lên đầu trang, còn lại giữ thứ tự của máy chủ (hạn sớm nhất trước). */
export const dueFirst = (items: readonly CallbackTask[], now: number): CallbackTask[] => [
  ...items.filter((t) => callNow(t, now)),
  ...items.filter((t) => !callNow(t, now)),
];

export type OutcomeKey = RecordCallbackOutcomeRequest["outcome"];
/** Năm kết quả của plan; `then`: CRM làm gì sau khi lưu. */
export const OUTCOMES: readonly { key: OutcomeKey; text: string; then: string }[] = [
  { key: "no_answer", text: "Không nghe máy", then: "Giữ trong danh sách để gọi lại." },
  { key: "reschedule", text: "Hẹn gọi lại", then: "Giữ trong danh sách, tới giờ hẹn thì nổi lên đầu." },
  { key: "redeliver", text: "Giao lại", then: "Đóng việc và báo hãng giao lại." },
  {
    key: "redeliver_new_address",
    text: "Giao lại, địa chỉ mới",
    then: "Đóng việc và gửi yêu cầu đổi địa chỉ sang hãng. Địa chỉ trên đơn đổi khi hãng nhận.",
  },
  { key: "customer_cancel", text: "Khách không nhận", then: "Đóng việc. Hàng về shop thì nhận ở Xác nhận hoàn." },
];

const OUTCOME_TEXT: Readonly<Record<CallbackCall["outcome"], string>> = {
  no_answer: "Không nghe máy",
  reschedule: "Hẹn gọi lại",
  redeliver: "Giao lại",
  redeliver_new_address: "Giao lại, địa chỉ mới",
  customer_cancel: "Khách không nhận",
  carrier_returning: "Hãng đã chuyển hoàn",
  delivered: "Đã giao được",
};
/** Kết quả đã ghi; chuỗi lạ thì hiện nguyên. */
export const outcomeText = (key: string) => Object.entries(OUTCOME_TEXT).find(([k]) => k === key)?.[1] ?? key;

/** Máy chủ mở đầu ghi chú bằng câu này khi hãng không nhận lệnh giao lại từ CRM (callbacks.go, redeliverManualNote). */
const MANUAL_NOTE = "Nhân viên báo hãng giao lại";
export const mustTellCarrier = (c: Pick<CallbackCall, "outcome" | "note"> | undefined) =>
  c?.outcome === "redeliver" && c.note?.startsWith(MANUAL_NOTE) === true;
/** Hãng không nhận đổi địa chỉ từ CRM: nhân viên tự báo hãng rồi ghi kết quả ở khối Vận chuyển của đơn. */
export const mustTellAddress = (c: Pick<AddressChange, "mode" | "status"> | undefined) =>
  c?.mode === "manual" && c.status === "pending";

/** Không nghe máy: giờ gọi lại không bắt buộc. Hẹn gọi lại: bắt buộc. */
export const hasTime = (o: OutcomeKey | undefined) => o === "no_answer" || o === "reschedule";

export interface NewAddress extends Area {
  name: string;
  phone: string;
  line: string;
}
export interface CallForm {
  outcome: OutcomeKey | undefined;
  note: string;
  /** "2026-12-25T09:30" giờ Việt Nam; "": chưa chọn. */
  time: string;
  address: NewAddress;
}
export type CallErrors = Partial<Record<"outcome" | "time" | "name" | "phone" | "line" | "province" | "ward", string>>;

export function callErrors(f: CallForm, now: number): CallErrors {
  const e: CallErrors = {};
  if (f.outcome === undefined) e.outcome = "Chọn kết quả cuộc gọi";
  if (hasTime(f.outcome)) {
    const at = fromVnLocal(f.time);
    if (at === null) {
      if (f.outcome === "reschedule") e.time = "Chọn ngày và giờ gọi lại";
    } else if (Date.parse(at) <= now) e.time = "Giờ gọi lại phải sau bây giờ";
  }
  if (f.outcome === "redeliver_new_address") {
    const a = f.address;
    const digits = a.phone.replace(/\D/gu, "").length;
    if (a.name.trim() === "") e.name = "Nhập tên người nhận";
    if (isMasked(a.phone)) e.phone = "Số đang che, gõ lại đủ số của khách";
    else if (digits < 9 || digits > 12) e.phone = "SĐT chưa đúng";
    if (a.line.trim() === "") e.line = "Nhập số nhà, đường";
    if (a.provinceCode === "") e.province = "Chọn tỉnh, thành phố";
    if (a.wardCode === "") e.ward = "Chọn xã, phường";
  }
  return e;
}

/** Thân gửi máy chủ; chỉ mang ô thuộc kết quả đã chọn. Gọi sau khi callErrors rỗng. */
export function callBody(f: CallForm & { outcome: OutcomeKey }, version: number): RecordCallbackOutcomeRequest {
  const note = f.note.trim();
  const at = hasTime(f.outcome) ? fromVnLocal(f.time) : null;
  const a = f.address;
  const newAddress: AddressInput = {
    name: a.name.trim(),
    phone: a.phone.trim(),
    line: a.line.trim(),
    provinceCode: a.provinceCode,
    wardCode: a.wardCode,
    ...(a.oldArea === undefined || a.oldArea.wardCode === "" ? {} : { oldWardCode: a.oldArea.wardCode }),
  };
  return {
    outcome: f.outcome,
    version,
    ...(note === "" ? {} : { note }),
    ...(at === null ? {} : { nextCallAt: at }),
    ...(f.outcome === "redeliver_new_address" ? { newAddress } : {}),
  };
}

/** Liên kết gọi điện; số đang che hay rỗng → null. */
export function telHref(phone: string): string | null {
  const p = phone.trim().replace(/(?!^\+)[^0-9]/gu, "");
  return p === "" || isMasked(phone) ? null : `tel:${p}`;
}

/** "2 giờ", "3 ngày 5 giờ": vận đơn đứng yên bao lâu (tab con Chuyển chậm). */
export function silentText(hours: number): string {
  const h = Math.max(Math.floor(hours), 0);
  if (h < 24) return `${String(h)} giờ`;
  return h % 24 === 0 ? `${String(h / 24)} ngày` : `${String(Math.floor(h / 24))} ngày ${String(h % 24)} giờ`;
}
