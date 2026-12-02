import { describe, expect, it } from "vitest";
import {
  agedState,
  clock,
  dueText,
  kindCounts,
  needsCallTime,
  openOrderOnly,
  orderActionLabel,
  overdueLabel,
  phoneText,
  reviewKindLabel,
  riskChip,
  statsText,
  statusText,
  telHref,
} from "./opsRules";

const NOW = Date.parse("2026-11-22T06:00:00Z"); // 13:00 giờ VN

describe("opsRules", () => {
  it("giờ và hạn theo giờ Việt Nam", () => {
    expect(clock("2026-11-22T03:00:00Z")).toBe("10:00");
    expect(dueText("2026-11-22T03:00:00Z")).toBe("hạn 10:00 · 22/11");
    expect(dueText("2026-11-22T20:30:00Z")).toBe("hạn 03:30 · 23/11");
  });
  it("nhãn quá hạn: giờ, ngày, ít nhất 1 giờ, chưa quá hạn thì không có", () => {
    expect(overdueLabel({ dueAt: "2026-11-22T03:00:00Z", overdue: true }, NOW)).toBe("Quá hạn 3 giờ");
    expect(overdueLabel({ dueAt: "2026-11-22T05:50:00Z", overdue: true }, NOW)).toBe("Quá hạn 1 giờ");
    expect(overdueLabel({ dueAt: "2026-11-19T06:00:00Z", overdue: true }, NOW)).toBe("Quá hạn 3 ngày");
    expect(overdueLabel({ dueAt: "2026-11-22T03:00:00Z", overdue: false }, NOW)).toBeNull();
  });
  it("trạng thái đang xử lý kèm giờ gọi lại", () => {
    expect(statusText({ status: "in_progress", nextCallAt: "2026-11-22T08:00:00Z" })).toBe(
      "Đang xử lý · gọi lại 15:00",
    );
    expect(statusText({ status: "in_progress" })).toBe("Đang xử lý");
    expect(statusText({ status: "open" })).toBe("");
  });
  it("kết quả cần giờ gọi lại; thống kê; nhãn rủi ro", () => {
    expect(needsCallTime("no_answer")).toBe(true);
    expect(needsCallTime("reschedule")).toBe(true);
    expect(needsCallTime("redeliver")).toBe(false);
    expect(statsText({ delivered: 3, returned: 2, returnRateBp: 4000 })).toBe("Nhận 3 · Hoàn 2 (40%)");
    expect(riskChip("high")).toBe("Hay hoàn");
    expect(riskChip("watch")).toBe("Có hoàn");
    expect(riskChip("none")).toBeNull();
  });
  it("liên kết gọi: chỉ chữ số, giữ + đầu, số rỗng không có", () => {
    expect(telHref("0912 888 000")).toBe("tel:0912888000");
    expect(telHref("+84 912-888-000")).toBe("tel:+84912888000");
    expect(telHref("  ")).toBeNull();
    expect(phoneText("0912888000")).toBe("0912 888 000");
    expect(phoneText("+84912888000")).toBe("+84912888000");
  });
  it("Task 630: nhắc nhắn nhóm hãng chỉ xử lý ở đơn (không Đã xử lý), nút mở đơn có chữ riêng", () => {
    expect(openOrderOnly("return_message")).toBe(true);
    expect(openOrderOnly("delivered_after_return")).toBe(false);
    expect(orderActionLabel("return_message")).toBe("Mở đơn để nhắn hãng");
    expect(orderActionLabel("partial_reported")).toBe("Ghi giao một phần");
    expect(orderActionLabel("carrier_ticket")).toBe("Mở đơn");
  });
  it("Task 632: loại giao một phần của máy chủ là partial_reported; loại máy chủ có đều có nhãn", () => {
    expect(openOrderOnly("partial_reported")).toBe(true);
    expect(openOrderOnly("partial_delivery")).toBe(false);
    expect(reviewKindLabel("partial_reported")).toBe("Giao một phần");
    expect(reviewKindLabel("invalid_edge")).toBe("Trạng thái hãng không đi tiếp được");
    expect(reviewKindLabel("unmapped_status")).toBe("Hãng báo trạng thái lạ");
    expect(reviewKindLabel("cancel_conflict")).toBe("Đã yêu cầu hủy nhưng hãng vẫn giao");
    expect(reviewKindLabel("lost_or_damaged")).toBe("Hãng báo mất hoặc hỏng hàng");
    expect(reviewKindLabel("not_current_moved")).toBe("Vận đơn cũ vẫn có hàng đi");
  });
  it("loại Cần xem: tên, loại lạ giữ mã, đếm theo loại", () => {
    expect(reviewKindLabel("in_doubt_create")).toBe("Không rõ đã tạo");
    expect(reviewKindLabel("carrier_ticket")).toBe("Hãng đang giữ hàng");
    expect(reviewKindLabel("return_request_failed")).toBe("Hãng không nhận yêu cầu hoàn");
    expect(reviewKindLabel("return_message")).toBe("Nhắn nhóm hãng yêu cầu hoàn");
    expect(reviewKindLabel("delivered_after_return")).toBe("Hãng giao dù đã yêu cầu hoàn");
    expect(reviewKindLabel("loai_la")).toBe("loai_la");
    expect(kindCounts([{ kind: "a" }, { kind: "b" }, { kind: "a" }])).toEqual([
      { kind: "a", n: 2 },
      { kind: "b", n: 1 },
    ]);
  });
  it("hàng giữ quá hạn", () => {
    expect(agedState({ state: "held", ageDays: 23 })).toBe("Đang giữ · 23 ngày");
    expect(agedState({ state: "in_transit", ageDays: 184 })).toBe("Đang giao · 184 ngày");
  });
});
