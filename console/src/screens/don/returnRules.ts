// Luật của hộp thoại Trả/đổi (kế hoạch M2 Task M2-28; máy chủ: pricing.RefundFor và order.priceReturnLines của Task
// M2-22; dòng thiếu một phần và phiếu giao một phần theo M3 Task 138). Tiền hoàn ở đây chỉ để hiện trước; máy chủ tính
// lại và số của máy chủ là số cuối.
import type { OrderItem, OrderLabel, Return, TimelineItem } from "../../api";

// floor(a × b / c) không tràn: nhân bằng BigInt như mulDiv (128 bit) của Go.
const mulDiv = (a: number, b: number, c: number): number => Number((BigInt(a) * BigInt(b)) / BigInt(c));

/**
 * Bản TypeScript của pricing.RefundFor: tiền hoàn cho returnNow đơn vị của một dòng có net, qty, khi đã trả
 * returnedBefore đơn vị và đã hoàn refundedBefore. Đơn vị cuối của dòng nhận phần còn lại. Đầu vào sai → 0.
 */
export function refundFor(
  net: number,
  qty: number,
  returnedBefore: number,
  returnNow: number,
  refundedBefore: number,
): number {
  if (
    net < 0 ||
    qty <= 0 ||
    returnedBefore < 0 ||
    returnNow <= 0 ||
    returnNow > qty - returnedBefore ||
    refundedBefore < 0 ||
    refundedBefore > net
  ) {
    return 0;
  }
  const left = net - refundedBefore;
  if (returnedBefore + returnNow === qty) return left;
  return Math.min(mulDiv(net, returnNow, qty), left);
}

export interface ReturnableLine {
  item: OrderItem;
  /** Đã trả (mọi phiếu chưa hủy, kể cả phiếu đang mở). */
  returned: number;
  remaining: number;
  /** Mã các phiếu đang mở (chờ nhận hàng hoặc kho đang nhận) có dòng này. */
  openCodes: string[];
  /** Tiền hoàn dự kiến khi trả thêm n đơn vị. */
  refund(n: number): number;
}

/**
 * Số đã trả, còn trả được và tiền hoàn của từng dòng đơn, tính như priceReturnLines của máy chủ: dòng phiếu có món
 * thiếu và phiếu giao một phần (tiền hoàn 0) tính "đã hoàn"
 * là phần lẽ ra của cả dòng phiếu, để đơn vị cuối không nhận tiền của các đơn vị đó.
 */
export function returnableLines(items: readonly OrderItem[], returns: readonly Return[]): ReturnableLine[] {
  const prior = returns.filter((r) => r.status !== "cancelled").flatMap((r) => r.items.map((it) => ({ it, r })));
  return items.map((item) => {
    let returned = 0;
    let refunded = 0;
    const openCodes: string[] = [];
    for (const { it: p, r } of prior) {
      if (p.orderItemId !== item.id) continue;
      returned += p.qty;
      if ((r.status === "requested" || r.status === "received") && !openCodes.includes(r.code)) openCodes.push(r.code);
      const shortfall = (p.missing ?? 0) > 0 || p.condition === "missing" || r.kind === "partial_delivery";
      refunded += shortfall ? refundFor(item.netAmount, item.qty, 0, p.qty, 0) : p.refundAmount;
    }
    return {
      item,
      returned,
      remaining: Math.max(0, item.qty - returned),
      openCodes,
      refund: (n: number) => refundFor(item.netAmount, item.qty, returned, n, refunded),
    };
  });
}

/** Lúc đơn chuyển sang "Thành công" theo lịch sử thao tác (mục status, to = delivered); không có → null. */
export function deliveredAt(timeline: readonly TimelineItem[]): string | null {
  return timeline.find((t) => t.kind === "status" && t.summary?.to === "delivered")?.at ?? null;
}

const DAY_MS = 86_400_000;
/** Số ngày trọn đã qua từ iso tới now. */
export function daysSince(iso: string, now: Date): number {
  return Math.floor((now.getTime() - new Date(iso).getTime()) / DAY_MS);
}

/**
 * Phiếu có hủy được không theo loại: phiếu hoàn của hãng và phiếu
 * giao một phần chỉ đóng bằng kho nhận (hàng đang về kho chỉ đi qua chính phiếu đó). Trạng thái, quyền kiểm riêng.
 */
export function returnCancellable(r: Pick<Return, "kind">): boolean {
  return r.kind !== "carrier_return" && r.kind !== "partial_delivery";
}

/** Dòng nhắc trên phiếu trả: Nhanh cho tạo phiếu ở mọi trạng thái, đơn chưa Thành công thì chỉ nhắc, không chặn. */
export function returnNotice(label: OrderLabel): string | null {
  return label === "delivered" ? null : "Đơn gốc chưa giao xong";
}

/** Vì sao chưa lưu được phiếu trả; rỗng là lưu được. Máy chủ kiểm lại. */
export function returnErrors(lines: readonly { remaining: number; qty: number }[]): string[] {
  const errors = lines.filter((l) => l.qty > l.remaining).map((l) => `Chỉ còn trả được ${String(l.remaining)}`);
  if (!lines.some((l) => l.qty > 0)) errors.push("Chưa chọn sản phẩm trả");
  return errors;
}

/** Đơn trả sinh từ phiếu trả và đơn gốc của nó: trường tạm (pendingApi.ts), đọc an toàn từ dòng danh sách hay đơn đầy đủ. */
export interface ReturnLink {
  /** Đơn này là đơn khách trả lại hàng. */
  isReturn: boolean;
  sourceId?: string;
  sourceCode?: string;
  /** Các đơn trả sinh từ đơn này. */
  returnOrders: { id: string; code: string }[];
}
export function returnLinkOf(o: object): ReturnLink {
  const kind: unknown = "kind" in o ? o.kind : undefined;
  const sourceId: unknown = "sourceOrderId" in o ? o.sourceOrderId : undefined;
  const sourceCode: unknown = "sourceOrderCode" in o ? o.sourceOrderCode : undefined;
  const list: unknown = "returnOrders" in o ? o.returnOrders : undefined;
  const returnOrders = (Array.isArray(list) ? list : []).flatMap((x: unknown) =>
    typeof x === "object" &&
    x !== null &&
    "id" in x &&
    "code" in x &&
    typeof x.id === "string" &&
    typeof x.code === "string"
      ? [{ id: x.id, code: x.code }]
      : [],
  );
  return {
    isReturn: kind === "customer_return",
    ...(typeof sourceId === "string" ? { sourceId } : {}),
    ...(typeof sourceCode === "string" ? { sourceCode } : {}),
    returnOrders,
  };
}
