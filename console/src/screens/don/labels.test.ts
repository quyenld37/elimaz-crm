// Chữ của nhãn đơn, lý do hủy, lý do chờ, phiếu trả (kế hoạch M2 Task M2-28): mọi giá trị enum của hợp đồng
// (openapi.yaml, nguồn của client sinh) có chữ; 17 nhãn đúng thứ tự orderview.Labels() (Task M2-08; sending của M3 Task M3-28).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { OrderLabel } from "../../api";
import { COUPON_REASON_MESSAGES } from "../../app/errors";
import { QTY_TEXT } from "./receiveRules";
import {
  CANCEL_REASON_TEXT,
  LABEL_ORDER,
  LABEL_TEXT,
  CANCEL_KIND_TEXT,
  GROUP_KEYS,
  GROUP_TEXT,
  findGroup,
  groupParam,
  PENDING_REASON_TEXT,
  RETURN_KIND_TEXT,
  RETURN_STATUS_TEXT,
  STAFF_CANCEL_REASONS,
  STATUS_TEXT,
  historyReasonText,
  isAttention,
  PACK_STEP_TEXT,
  rowChip,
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
  it("17 nhãn, đúng thứ tự orderview.Labels() và đúng enum OrderLabel của hợp đồng; nhãn nào cũng có chữ", () => {
    expect(LABEL_ORDER).toEqual(GO_LABELS);
    expect(schemaEnum("OrderLabel")).toEqual(GO_LABELS);
    expect(filled(LABEL_TEXT, GO_LABELS)).toEqual([]);
    expect(Object.keys(LABEL_TEXT).sort()).toEqual([...GO_LABELS].sort());
  });

  it('chữ nhãn theo Nhanh (Task 564, N1): đơn chờ hàng là "Chờ hàng", hoàn một tên "Đang hoàn / Đã hoàn"', () => {
    expect(LABEL_TEXT.awaiting_discount_approval).toBe("Chờ duyệt giảm giá");
    expect(LABEL_TEXT.awaiting_customer).toBe("Chờ khách xác nhận");
    expect(LABEL_TEXT.out_of_stock).toBe("Chờ hàng");
    expect(LABEL_TEXT.delivery_failed).toBe("Thất bại");
    expect(LABEL_TEXT.returning).toBe("Đang hoàn");
    expect(LABEL_TEXT.delivered).toBe("Thành công");
    expect(LABEL_TEXT.returned).toBe("Đã hoàn");
    expect(LABEL_TEXT.sending).toBe("Đang gửi hãng");
    expect(Object.values(LABEL_TEXT)).not.toContain("Hết hàng");
  });

  it("6 nhóm Nhanh: đủ tên theo thứ tự Xác nhận → Hủy; nhóm lấy từ máy chủ, nhãn cần xử lý đúng 4 nhãn", () => {
    expect(GROUP_KEYS.map((k) => GROUP_TEXT[k])).toEqual([
      "Xác nhận",
      "Đóng gói",
      "Đang chuyển",
      "Thành công",
      "Chuyển hoàn",
      "Hủy",
    ]);
    const counts = {
      total: 3,
      labels: [],
      cancelKinds: [],
      groups: [{ group: "ship" as const, count: 3, attention: 1, labels: ["shipping" as const] }],
    };
    expect(findGroup(counts, "ship")?.attention).toBe(1);
    expect(findGroup(counts, "pack")).toBeUndefined();
    expect(findGroup(undefined, "ship")).toBeUndefined();
    expect(GO_LABELS.filter(isAttention)).toEqual([
      "awaiting_discount_approval",
      "out_of_stock",
      "delivery_failed",
      "cancel_requested",
    ]);
  });

  it("chip theo loại hủy của máy chủ (cancelKind), không suy lại ở danh sách", () => {
    expect(rowChip({ label: "cancelled", cancelKind: "customer" }).text).toBe("Khách hủy");
    expect(rowChip({ label: "cancelled", cancelKind: "out_of_stock" }).text).toBe("Hết hàng");
    expect(rowChip({ label: "cancelled", cancelKind: "system" }).text).toBe("Hệ thống hủy");
    expect(rowChip({ label: "cancelled", cancelKind: "carrier" }).text).toBe("HVC hủy");
    // Máy chủ đã quyết: cancelKind thắng lý do và cờ hãng.
    expect(rowChip({ label: "cancelled", cancelKind: "customer", cancelReason: "out_of_stock" }).text).toBe(
      "Khách hủy",
    );
    // Chi tiết đơn chưa có cancelKind: suy như máy chủ (QĐ-635-2) — hãng đè lý do, hết hàng, hệ thống, còn lại khách.
    expect(rowChip({ label: "cancelled", cancelReason: "unreachable", cancelledViaCarrier: true }).text).toBe(
      "HVC hủy",
    );
    expect(rowChip({ label: "cancelled", cancelReason: "out_of_stock" }).text).toBe("Hết hàng");
    expect(rowChip({ label: "cancelled", cancelReason: "duplicate" }).text).toBe("Hệ thống hủy");
    expect(rowChip({ label: "cancelled", cancelReason: "other" }).text).toBe("Khách hủy");
    expect(rowChip({ label: "cancelled" }).text).toBe("Khách hủy");
    expect(Object.keys(CANCEL_KIND_TEXT).sort()).toEqual(schemaEnum("OrderCancelKind").sort());
  });

  it("chip dòng đơn: Đang xác nhận suy ra từ người phụ trách, nhãn khác giữ nhãn", () => {
    const by = { id: "u1", name: "Lan" };
    expect(rowChip({ label: "confirmed", cancelledViaCarrier: true }).text).toBe("Đã xác nhận");
    expect(rowChip({ label: "new", careBy: by }).text).toBe("Đang xác nhận");
    expect(rowChip({ label: "new" }).text).toBe("Mới");
    // Không đổi dữ liệu, chỉ suy ra: chờ duyệt / chờ hàng có người nhận vẫn giữ nhãn của chúng.
    expect(rowChip({ label: "awaiting_discount_approval", careBy: by }).text).toBe("Chờ duyệt giảm giá");
    expect(rowChip({ label: "out_of_stock", careBy: by }).text).toBe("Chờ hàng");
    expect(rowChip({ label: "cancel_requested", cancelReason: "other" }).text).toBe("Đang yêu cầu hủy");
    expect(rowChip({ label: "delivered" }).tone).toBe("success");
    expect(rowChip({ label: "cancelled", cancelReason: "other" }).tone).toBe("off");
    expect(rowChip({ label: "awaiting_discount_approval" }).tone).toBe("danger");
  });

  it("Task 693: chip theo việc của ô con Đóng gói — Cần gửi lại, Chưa in nhãn, Đã in nhãn, Đã đóng gói", () => {
    expect(rowChip({ label: "confirmed", resendNeeded: true })).toEqual({ text: "Cần gửi lại", tone: "attention" });
    expect(rowChip({ label: "packed", resendNeeded: true }).text).toBe("Cần gửi lại");
    expect(rowChip({ label: "confirmed", resendNeeded: false }).text).toBe("Đã xác nhận");
    expect(rowChip({ label: "awaiting_pickup", labelPrinted: false })).toEqual({
      text: "Chưa in nhãn",
      tone: "attention",
    });
    expect(rowChip({ label: "awaiting_pickup", labelPrinted: true }).text).toBe("Đã in nhãn");
    expect(rowChip({ label: "awaiting_pickup", packingStatus: "packed", labelPrinted: false }).text).toBe(
      "Đã đóng gói",
    );
    expect(rowChip({ label: "awaiting_pickup" }).text).toBe("Chờ đóng gói");
    expect(rowChip({ label: "confirmed", cancelPending: true })).toEqual({ text: "Chờ hãng hủy", tone: "attention" });
    expect(rowChip({ label: "cancel_requested", cancelPending: true }).text).toBe("Đang yêu cầu hủy");
    expect(Object.keys(PACK_STEP_TEXT)).toEqual(schemaEnum("OrderPackStep"));
    expect(PACK_STEP_TEXT).toEqual({ to_send: "Chưa gửi hãng", to_pack: "Chờ đóng gói", to_pickup: "Chờ SPX lấy" });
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

  it("5 lý do nhân viên chọn khi hủy theo đúng thứ tự mockup; draft_expired, duplicate chỉ hệ thống đặt", () => {
    expect(STAFF_CANCEL_REASONS).toEqual([
      "customer_changed_mind",
      "out_of_stock",
      "unreachable",
      "wrong_info",
      "other",
    ]);
    expect(STAFF_CANCEL_REASONS.map((r) => CANCEL_REASON_TEXT[r])).toEqual([
      "Khách đổi ý",
      "Hết hàng",
      "Không liên lạc được",
      "Sai thông tin",
      "Lý do khác",
    ]);
  });

  it("lý do trong lịch sử trạng thái: lý do hủy, lý do của máy chủ; lạ → không chữ", () => {
    expect(historyReasonText("manual_discount_over_threshold")).toBe("Giảm tay vượt mức duyệt");
    expect(historyReasonText("duplicate")).toBe("Đơn trùng");
    expect(historyReasonText("discount_approved")).toBe("Đã duyệt giảm giá");
    expect(historyReasonText("carrier_corrected")).toBe("Hãng sửa trạng thái từ Thành công sang Đang hoàn");
    expect(historyReasonText("staff_corrected")).toBe("Nhân viên đổi Thành công sang Đang hoàn");
    expect(historyReasonText("la_qua")).toBeNull();
    expect(historyReasonText(undefined)).toBeNull();
  });
});

describe("groupParam (Task 700: ?nhom= của danh sách đơn)", () => {
  it("nhóm có thật và all giữ nguyên; sai hay không có → Chờ xác nhận", () => {
    expect(groupParam("pack")).toBe("pack");
    expect(groupParam("all")).toBe("all");
    expect(groupParam("la")).toBe("confirm");
    expect(groupParam(null)).toBe("confirm");
  });
});
