// Lịch trình của đơn như Nhanh: mỗi mục của máy chủ → người thao tác, hành động, trạng thái trước → sau.
import type { ShipmentEvent, TimelineItem } from "../../api";
import { formatMoney } from "../../shared/khung";
import { ignoredText, STATUS_TEXT as SHIPMENT_TEXT } from "../shipping/shipmentRules";
import {
  FIELD_TEXT,
  PENDING_REASON_TEXT,
  RETURN_KIND_TEXT,
  RETURN_STATUS_TEXT,
  STATUS_TEXT,
  historyReasonText,
} from "./labels";

// Màn Đơn chỉ dùng tên trạng thái của Nhanh (chủ shop 23/12): Nhanh ghi "Đã hoàn", không có "về kho".
const SHIP_TEXT: typeof SHIPMENT_TEXT = { ...SHIPMENT_TEXT, returned: "Đã hoàn" };

const textOf = (m: Readonly<Record<string, string>>, k: string | undefined) =>
  k !== undefined && Object.hasOwn(m, k) ? (m[k] ?? "") : "";

export interface HistoryRow {
  item: TimelineItem;
  /** Ai làm. */
  who: string;
  /** Cột Hành động. */
  action: string;
  /** Cột Trạng thái: trước → sau, hoặc nội dung của mục. */
  change: string | null;
  /** Lý do, câu nói thêm. */
  detail: string | null;
}
type Said = Omit<HistoryRow, "item" | "who">;

function statusRow(s: Readonly<Record<string, string>>, reason: string | null): Said {
  const pending = textOf(PENDING_REASON_TEXT, s.toPending);
  const wait = pending === "" ? null : pending;
  if (s.from === undefined) return { action: "Tạo đơn hàng", change: textOf(STATUS_TEXT, s.to), detail: wait };
  if (s.from === s.to) {
    return { action: "Đổi trạng thái", change: wait === null ? "Hết chờ" : `Chờ: ${wait}`, detail: reason };
  }
  const change = `${textOf(STATUS_TEXT, s.from)} → ${textOf(STATUS_TEXT, s.to)}`;
  return { action: "Đổi trạng thái", change: wait === null ? change : `${change} · ${wait}`, detail: reason };
}

/** Một mục; `before`: trạng thái trước đó của cùng vận đơn. Loại lạ (máy chủ thêm sau) → null, không vẽ. */
function rowOf(t: TimelineItem, before: string | undefined, manyShipments: boolean): Said | null {
  const s = t.summary ?? {};
  if (t.kind === "status") return statusRow(s, historyReasonText(s.reason));
  if (t.kind === "edit") {
    const fields = Object.keys(FIELD_TEXT).filter((k) => s[k] !== undefined);
    return {
      action: "Sửa đơn hàng",
      change: fields.length === 0 ? null : fields.map((k) => FIELD_TEXT[k] ?? k).join(", "),
      detail: null,
    };
  }
  if (t.kind === "note") return { action: "Ghi chú", change: t.note ?? null, detail: null };
  if (t.kind === "shipment") {
    const status = textOf(SHIP_TEXT, s.status);
    if (status === "") return null;
    const from = textOf(SHIP_TEXT, before);
    return {
      action:
        t.actorType === "carrier"
          ? "HVC cập nhật trạng thái"
          : from === ""
            ? "Gửi đơn sang HVC"
            : "Đổi trạng thái vận đơn",
      change: from === "" || from === status ? status : `${from} → ${status}`,
      detail:
        ignoredText(s.ignoredReason) ??
        (manyShipments && s.shipmentCode !== undefined ? `Vận đơn ${s.shipmentCode}` : null),
    };
  }
  if (t.kind === "return") {
    const kind = textOf(RETURN_KIND_TEXT, s.kind);
    return {
      action: `${s.step === "received" ? "Nhận hàng" : "Tạo"} phiếu ${s.code ?? ""}`,
      change: textOf(RETURN_STATUS_TEXT, s.status),
      detail: kind === "" ? null : kind,
    };
  }
  if (t.kind === "claim") return { action: "Nhận đơn", change: null, detail: null };
  if (t.kind === "payment") {
    // Tiền trả trước: ghi số trước, số sau; phiếu giảm (số âm) không hiện thành một lần thu.
    const prepaid = s.method === "deposit" ? "Tiền đặt cọc" : s.method === "bank_transfer" ? "Tiền chuyển khoản" : null;
    if (prepaid !== null && s.to !== undefined) {
      const from = Number(s.from ?? 0);
      const to = formatMoney(Number(s.to));
      return { action: prepaid, change: from === 0 ? to : `${formatMoney(from)} → ${to}`, detail: null };
    }
    const amount = Number(s.amount ?? 0);
    // Đơn đã từng chi hoàn: máy chủ không gửi số trước, số sau.
    if (prepaid !== null && amount < 0)
      return { action: prepaid, change: `Giảm ${formatMoney(-amount)}`, detail: null };
    return { action: "Thu tiền", change: formatMoney(amount), detail: null };
  }
  return null;
}

/** Cả lịch trình của đơn, mới nhất trước (đúng thứ tự máy chủ trả). */
export function historyRows(items: readonly TimelineItem[]): HistoryRow[] {
  // Đơn gửi lại nhiều lần mới cần nói là vận đơn nào.
  const many = new Set(items.flatMap((t) => t.summary?.shipmentCode ?? [])).size > 1;
  const last = new Map<string, string>();
  const out: HistoryRow[] = [];
  for (const t of [...items].reverse()) {
    const code = t.summary?.shipmentCode ?? "";
    const said = rowOf(t, last.get(code), many);
    // Tin đến muộn bị bỏ qua thì không phải trạng thái trước của tin sau.
    if (t.kind === "shipment" && t.summary?.status !== undefined && t.summary.ignoredReason === undefined) {
      last.set(code, t.summary.status);
    }
    if (said === null) continue;
    out.push({ item: t, who: t.actor?.name ?? (t.actorType === "carrier" ? "HVC" : "Hệ thống"), ...said });
  }
  return out.reverse();
}

export interface JourneyStep {
  key: string;
  at: string;
  text: string;
}

/** Các chặng hãng báo của một vận đơn, mới nhất trước; bỏ tin có ignoredReason và tin không có status. */
export function journeySteps(events: readonly ShipmentEvent[]): JourneyStep[] {
  return events
    .flatMap((e) =>
      e.status === undefined || e.ignoredReason !== undefined
        ? []
        : [{ key: e.id ?? `${e.occurredAt}-${e.status}`, at: e.occurredAt, text: SHIP_TEXT[e.status] }],
    )
    .sort((x, y) => y.at.localeCompare(x.at));
}
