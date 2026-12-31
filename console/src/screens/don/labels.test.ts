// Chữ của nhãn đơn, lý do hủy, lý do chờ, phiếu trả (kế hoạch M2 Task M2-28): mọi giá trị enum của hợp đồng
// (openapi.yaml, nguồn của client sinh) có chữ; 17 nhãn đúng thứ tự orderview.Labels() (Task M2-08; sending của M3 Task M3-28).
import { REASON_TEXT, STAFF_REASONS } from "./cancelReasons";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { OrderLabel } from "../../api";
import { COUPON_REASON_MESSAGES } from "../../app/errors";
import { cancelKindOf } from "./orderMenu";
import { QTY_TEXT } from "./receiveRules";
import {
  CANCEL_REASON_TEXT,
  LABEL_ORDER,
  LABEL_TEXT,
  CANCEL_KIND_TEXT,
  PENDING_REASON_TEXT,
  RETURN_KIND_TEXT,
  RETURN_STATUS_TEXT,
  STATUS_TEXT,
  historyReasonText,
  chipNote,
  chipText,
} from "./labels";

const yaml = readFileSync(join(import.meta.dirname, "../../../../openapi/openapi.yaml"), "utf8").split("\n");

/** Giá trị enum của schema `name` trong components (dạng [a, b] hoặc danh sách gạch đầu dòng). */
function schemaEnum(name: string): string[] {
  const start = yaml.findIndex((l) => l === `    ${name}:`);
  expect(start, `openapi.yaml thiếu schema ${name}`).toBeGreaterThan(0);
  for (let i = start + 1; i < yaml.length; i++) {
    const l = yaml[i] ?? "";
    const inline = /^\s+enum: \[(.*)\]\s*$/.exec(l);
    if (inline?.[1] !== undefined) return inline[1].split(",").map((s) => s.trim());
    if (/^\s+enum:\s*$/.test(l)) {
      const out: string[] = [];
      for (const x of yaml.slice(i + 1)) {
        const m = /^\s+- ([a-z_]+)\s*$/.exec(x);
        if (m?.[1] === undefined) break;
        out.push(m[1]);
      }
      return out;
    }
    if (/^ {4}\S/.test(l)) break;
  }
  throw new Error(`schema ${name} không có enum`);
}

// Thứ tự của orderview.Labels() (internal/queries/orderview/label.go).
const GO_LABELS: OrderLabel[] = [
  "draft",
  "new",
  "awaiting_payment",
  "awaiting_discount_approval",
  "awaiting_customer",
  "out_of_stock",
  "confirmed",
  "packing",
  "packed",
  "sending",
  "awaiting_pickup",
  "shipping",
  "delivery_failed",
  "returning",
  "cancel_requested",
  "cancelled",
  "delivered",
  "returned",
];

const filled = (m: Readonly<Record<string, string>>, keys: string[]) => keys.filter((k) => (m[k] ?? "").trim() === "");

describe("labels", () => {
  it("18 nhãn, đúng thứ tự orderview.Labels() và đúng enum OrderLabel của hợp đồng; nhãn nào cũng có chữ", () => {
    expect(LABEL_ORDER).toEqual(GO_LABELS);
    expect(schemaEnum("OrderLabel")).toEqual(GO_LABELS);
    expect(filled(LABEL_TEXT, GO_LABELS)).toEqual([]);
    expect(Object.keys(LABEL_TEXT).sort()).toEqual([...GO_LABELS].sort());
  });

  it("chữ nhãn theo Nhanh (plan, Bảng trạng thái, bản 24/12)", () => {
    expect(LABEL_TEXT.draft).toBe("Mới");
    expect(LABEL_TEXT.awaiting_discount_approval).toBe("Mới");
    expect(LABEL_TEXT.awaiting_customer).toBe("Chờ xác nhận");
    expect(LABEL_TEXT.out_of_stock).toBe("Hết hàng");
    expect(LABEL_TEXT.delivery_failed).toBe("Thất bại");
    expect(LABEL_TEXT.returning).toBe("Đang hoàn");
    expect(LABEL_TEXT.delivered).toBe("Thành công");
    expect(LABEL_TEXT.returned).toBe("Đã hoàn");
    const shown = Object.values(LABEL_TEXT).join(" ");
    for (const old of ["Nháp", "Chờ duyệt giảm giá", "Chờ khách xác nhận", "Đang xác nhận"]) {
      expect(shown).not.toContain(old);
    }
  });

  it("chip theo loại hủy của máy chủ (cancelKind), không suy lại ở danh sách", () => {
    expect(chipText({ label: "cancelled", cancelKind: "customer" })).toBe("Khách hủy");
    expect(chipText({ label: "cancelled", cancelKind: "out_of_stock" })).toBe("Hết hàng");
    expect(chipText({ label: "cancelled", cancelKind: "system" })).toBe("Hệ thống hủy");
    expect(chipText({ label: "cancelled", cancelKind: "carrier" })).toBe("HVC hủy");
    // Máy chủ đã quyết: cancelKind thắng lý do và cờ hãng.
    expect(chipText({ label: "cancelled", cancelKind: "customer", cancelReason: "out_of_stock" })).toBe("Khách hủy");
    // Chi tiết đơn chưa có cancelKind: suy như máy chủ (QĐ-635-2) — hãng đè lý do, hết hàng, hệ thống, còn lại khách.
    expect(chipText({ label: "cancelled", cancelReason: "unreachable", cancelledViaCarrier: true })).toBe("HVC hủy");
    expect(chipText({ label: "cancelled", cancelReason: "out_of_stock" })).toBe("Hết hàng");
    expect(chipText({ label: "cancelled", cancelReason: "duplicate" })).toBe("Hệ thống hủy");
    expect(chipText({ label: "cancelled", cancelReason: "other" })).toBe("Khách hủy");
    expect(cancelKindOf({ cancelReason: "payment_timeout" })).toBe("system");
    expect(historyReasonText("payment_timeout")).toBe("Quá hạn thanh toán");
    expect(chipText({ label: "cancelled" })).toBe("Khách hủy");
    expect(Object.keys(CANCEL_KIND_TEXT).sort()).toEqual(schemaEnum("OrderCancelKind").sort());
  });

  it("chip dòng đơn: chỉ tên của Nhanh; đơn chờ hãng giữ nhãn trước đó kèm dòng chữ nhỏ", () => {
    expect(chipText({ label: "confirmed", cancelledViaCarrier: true })).toBe("Đã xác nhận");
    expect(chipText({ label: "new" })).toBe("Mới");
    expect(chipText({ label: "draft" })).toBe("Mới");
    expect(chipText({ label: "awaiting_payment" })).toBe("Mới");
    expect(chipText({ label: "awaiting_discount_approval" })).toBe("Mới");
    expect(chipText({ label: "awaiting_customer" })).toBe("Chờ xác nhận");
    expect(chipText({ label: "out_of_stock" })).toBe("Hết hàng");
    expect(chipText({ label: "returning" })).toBe("Đang hoàn");
    expect(chipText({ label: "returning", backAtShop: true })).toBe("Xác nhận hoàn");
    expect(chipText({ label: "sending", labelBefore: "packed" })).toBe("Đã đóng gói");
    expect(chipText({ label: "sending" })).toBe("Đã xác nhận");
    expect(chipText({ label: "cancel_requested", labelBefore: "awaiting_pickup" })).toBe("Chờ thu gom");
    expect(chipText({ label: "cancel_requested", cancelReason: "other" })).toBe("Đang chuyển");
    expect(chipNote({ label: "sending" })).toBe("Đang gửi hãng");
    expect(chipNote({ label: "sending", createState: "unknown" })).toBe("Chưa rõ hãng đã nhận");
    expect(chipNote({ label: "sending", createState: "not_sent" })).toBe("Chưa gửi được hãng");
    expect(chipNote({ label: "cancel_requested" })).toBe("Đã báo hãng hủy");
    expect(chipNote({ label: "shipping" })).toBeNull();
    expect(chipNote({ label: "new", payNote: "Chờ chuyển khoản, còn 24 phút" })).toBe("Chờ chuyển khoản, còn 24 phút");
    expect(chipNote({ label: "sending", payNote: "Đã chuyển khoản 450.000đ" })).toBe("Đang gửi hãng");
  });

  it("mọi giá trị của OrderStatus, PendingReason, CancelReason, ReturnKind, ReturnStatus, tình trạng nhận có chữ", () => {
    expect(filled(STATUS_TEXT, schemaEnum("OrderStatus"))).toEqual([]);
    expect(filled(PENDING_REASON_TEXT, schemaEnum("PendingReason"))).toEqual([]);
    expect(filled(CANCEL_REASON_TEXT, schemaEnum("CancelReason"))).toEqual([]);
    expect(filled(RETURN_KIND_TEXT, schemaEnum("ReturnKind"))).toEqual([]);
    expect(filled(RETURN_STATUS_TEXT, schemaEnum("ReturnStatus"))).toEqual([]);
    // Task 136: ba ô Tốt / Hỏng / Thiếu thay ô chọn một tình trạng (CONDITION_TEXT đã xóa).
    expect(filled(QTY_TEXT, ["sellable", "damaged", "missing"])).toEqual([]);
  });

  it("mọi lý do từ chối mã (CouponRejectReason) có chữ", () => {
    expect(filled(COUPON_REASON_MESSAGES, schemaEnum("CouponRejectReason"))).toEqual([]);
  });

  it("lý do nhân viên chọn khi hủy: đúng danh sách và thứ tự của Nhanh theo từng kiểu", () => {
    expect(STAFF_REASONS.customer.map((r) => REASON_TEXT[r])).toEqual([
      "Đặt nhầm sản phẩm",
      "Phí vận chuyển cao",
      "Không muốn chuyển khoản",
      "Đơn trùng",
      "Không gọi được khách",
      "Khách không mua nữa",
      "Thời gian giao hàng lâu",
      "Đã mua tại quầy",
      "Lý do khác",
    ]);
    expect(STAFF_REASONS.out_of_stock.map((r) => REASON_TEXT[r])).toEqual(["Hết hàng", "Lý do khác"]);
  });

  it("lý do trong lịch sử trạng thái: lý do hủy, lý do của máy chủ; lạ → không chữ", () => {
    expect(historyReasonText("manual_discount_over_threshold")).toBe("Giảm tay vượt mức duyệt");
    expect(historyReasonText("duplicate")).toBe("Đơn trùng");
    expect(historyReasonText("bought_in_store")).toBe("Đã mua tại quầy");
    expect(historyReasonText("discount_approved")).toBe("Đã duyệt giảm giá");
    expect(historyReasonText("carrier_corrected")).toBe("Hãng sửa trạng thái từ Thành công sang Đang hoàn");
    expect(historyReasonText("staff_corrected")).toBe("Nhân viên đổi Thành công sang Đang hoàn");
    expect(historyReasonText("la_qua")).toBeNull();
    expect(historyReasonText(undefined)).toBeNull();
  });
});
