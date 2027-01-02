// Lịch trình của đơn như Nhanh: mỗi mục của máy chủ → người thao tác, hành động, trạng thái trước → sau.
import type { Order, Shipment, ShipmentEvent, TimelineItem } from "../../api";
import { formatMoney } from "../../shared/khung";
import { carrierName } from "../shipping/quoteRules";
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
  if (s.from === undefined) {
    // Nhân viên lưu đơn thẳng ở Đã xác nhận (mặc định của form): không có mục xác nhận riêng, nên nói luôn ở đây.
    const action = s.to === "confirmed" ? "Tạo và xác nhận đơn" : "Tạo đơn hàng";
    return { action, change: textOf(STATUS_TEXT, s.to), detail: wait };
  }
  // Đóng gói không đổi trạng thái đơn (vẫn "Đã xác nhận"): máy chủ ghi ở lý do, màn gọi bằng tên như danh sách đơn.
  if (s.reason === "packing_picking") {
    return { action: "Đổi trạng thái", change: "Đã xác nhận → Đang đóng gói", detail: null };
  }
  if (s.reason === "packing_packed") return { action: "Đổi trạng thái", change: "Đã đóng gói", detail: null };
  // Đang chờ thì tên lý do chờ thay cho tên trạng thái: "Mới → Chờ chuyển khoản → Mới".
  const waited = textOf(PENDING_REASON_TEXT, s.fromPending);
  const from = waited === "" ? textOf(STATUS_TEXT, s.from) : waited;
  if (s.from === s.to) {
    const to = wait ?? textOf(STATUS_TEXT, s.to);
    return { action: "Đổi trạng thái", change: from === to ? to : `${from} → ${to}`, detail: reason };
  }
  const change = `${from} → ${textOf(STATUS_TEXT, s.to)}`;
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
    if (s.step === "created") {
      const own = s.carrierKey === "self";
      const carrier = carrierName(s.carrierKey ?? "", "");
      const code = manyShipments && s.shipmentCode !== undefined ? `Vận đơn ${s.shipmentCode}` : "";
      return {
        action: own ? "Shop tự giao" : "Gửi đơn sang HVC",
        change: status === "" ? "Hãng chưa nhận" : status,
        detail: [own ? "" : carrier, code].filter((x) => x !== "").join(" · ") || null,
      };
    }
    if (status === "") return null;
    const from = textOf(SHIP_TEXT, before);
    return {
      action: t.actorType === "carrier" ? "HVC cập nhật trạng thái" : "Đổi trạng thái vận đơn",
      change: from === "" || from === status ? status : `${from} → ${status}`,
      detail:
        ignoredText(s.ignoredReason) ??
        (manyShipments && s.shipmentCode !== undefined ? `Vận đơn ${s.shipmentCode}` : null),
    };
  }
  if (t.kind === "return") {
    const kind = textOf(RETURN_KIND_TEXT, s.kind);
    // Máy chủ gửi trạng thái hiện tại của phiếu, không phải trạng thái lúc tạo: mục tạo chỉ nói loại phiếu.
    if (s.step !== "received") return { action: `Tạo phiếu ${s.code ?? ""}`, change: kind || null, detail: null };
    return {
      action: `Nhận hàng phiếu ${s.code ?? ""}`,
      change: textOf(RETURN_STATUS_TEXT, s.status),
      detail: kind === "" ? null : kind,
    };
  }
  if (t.kind === "claim") return { action: "Nhận đơn", change: null, detail: null };
  if (t.kind === "print") return { action: "In đơn hàng", change: null, detail: null };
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
    if (s.method === "refund")
      return { action: "Hoàn tiền khách", change: formatMoney(Math.abs(amount)), detail: null };
    return { action: "Thu tiền", change: formatMoney(amount), detail: null };
  }
  return null;
}

const ACTOR_TEXT: Readonly<Record<string, string>> = { carrier: "HVC", service: "Website", customer: "Khách" };

/** Tên người làm; đơn từ web do tài khoản dịch vụ tạo, máy chủ gửi tên rỗng. */
function whoOf(t: TimelineItem): string {
  const name = t.actor?.name ?? "";
  return name === "" ? (ACTOR_TEXT[t.actorType ?? ""] ?? "Hệ thống") : name;
}

/** Hãng báo giao xong thì đơn cũng sang Thành công: hai mục cùng một việc, chỉ giữ mục của vận đơn. */
const saidByShipment = (t: TimelineItem, items: readonly TimelineItem[]) =>
  t.kind === "status" &&
  t.actorType === "carrier" &&
  t.summary?.to === "delivered" &&
  items.some(
    (x) => x.kind === "shipment" && x.summary?.status === "delivered" && x.summary.ignoredReason === undefined,
  );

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
    if (said === null || saidByShipment(t, items)) continue;
    out.push({ item: t, who: whoOf(t), ...said });
  }
  return out.reverse();
}

export interface JourneyStep {
  key: string;
  at: string;
  text: string;
}

// Câu của trang hành trình bên Nhanh (đọc 01/01/2027): viết cho người nhận, khác tên trạng thái ở lịch trình.
const JOURNEY_TEXT: typeof SHIPMENT_TEXT = {
  ...SHIP_TEXT,
  shipping: "Đơn hàng đang được trung chuyển",
  delivery_failed: "Giao hàng không thành công",
  delivered: "Giao hàng thành công",
};

/** Chặng "đang chuyển": lần đầu là hãng lấy được hàng, ngay sau một lần giao hỏng là đi giao lại. */
function journeyText(status: ShipmentEvent["status"] & string, before: string | undefined, own: boolean): string {
  if (status !== "shipping") return JOURNEY_TEXT[status];
  if (own || before === "delivery_failed") return "Đang giao hàng";
  return before === undefined || before === "awaiting_pickup" || before === "creating"
    ? "Đơn vị vận chuyển lấy hàng thành công"
    : JOURNEY_TEXT.shipping;
}

/**
 * Hành trình như trang của Nhanh, mới nhất trước: các tin hãng báo, lúc gửi sang hãng (hãng đã nhận đơn), lúc tạo đơn.
 * Bỏ tin không có status và tin có ignoredReason, trừ chặng qua kho: hàng qua nhiều kho vẫn là "đang chuyển" nên máy chủ
 * ghi trùng trạng thái (duplicate_state) hay tới muộn (older).
 */
export function journeySteps(
  order: Pick<Order, "id" | "createdAt">,
  events: readonly ShipmentEvent[],
  shipment?: Pick<Shipment, "id" | "createdAt" | "createState" | "carrierKey">,
): JourneyStep[] {
  const own = shipment?.carrierKey === "self";
  const steps: JourneyStep[] = [{ key: order.id, at: order.createdAt, text: "Tạo đơn hàng" }];
  // Vận đơn nhập mã tay cũng là đã gửi hãng; shop tự giao thì không.
  if (shipment?.createState === "created" || (shipment?.createState === "manual" && !own)) {
    steps.push({ key: shipment.id, at: shipment.createdAt, text: "Người bán đang chuẩn bị hàng" });
  }
  let before: string | undefined;
  for (const e of [...events].sort((x, y) => x.occurredAt.localeCompare(y.occurredAt))) {
    if (e.status === undefined) continue;
    const ignored = e.ignoredReason !== undefined;
    if (ignored && (e.station === undefined || !["duplicate_state", "older"].includes(e.ignoredReason ?? ""))) continue;
    const text =
      e.station !== undefined && (ignored || e.status === "shipping")
        ? `${e.heading === true ? "Đơn hàng đang được trung chuyển tới" : "Đơn hàng đã đến kho"} ${e.station}`
        : journeyText(e.status, before, own);
    steps.push({ key: e.id ?? `${e.occurredAt}-${e.status}`, at: e.occurredAt, text });
    if (!ignored) before = e.status;
  }
  return steps.reverse();
}
