import { describe, expect, it } from "vitest";
import type { OrderListItem } from "../../api";
import { ApiError } from "../../app/errors";
import { bulkHold, bulkReason, confirmable, paidOf, receivedText, sendable } from "./listRules";
import { DAY_MS, listTime, rangeQuery, thumbSrc, vnMidnight } from "../../shared/khung";

// 19/12/2026 14:30 giờ Việt Nam = 07:30 UTC.
const NOW = Date.UTC(2026, 11, 19, 7, 30);
const TODAY = vnMidnight(NOW, 0);

const row = (o: Partial<OrderListItem>): OrderListItem => ({
  id: "o1",
  code: "DH1",
  label: "new",
  status: "new",
  customerId: "c1",
  customerName: "A",
  grandTotal: 500_000,
  codAmount: 500_000,
  itemCount: 1,
  createdAt: "2026-12-19T07:00:00Z",
  duplicateSuspect: false,
  ...o,
});

it("đã trả: tiền đơn trừ tiền còn thu; đơn COD và đơn trả hàng là 0", () => {
  expect(paidOf(row({ codAmount: 0 }))).toBe(500_000);
  expect(paidOf(row({ codAmount: 400_000 }))).toBe(100_000);
  expect(paidOf(row({}))).toBe(0);
  expect(paidOf(row({ kind: "customer_return", codAmount: 0 }))).toBe(0);
});

describe("kỳ lọc theo giờ Việt Nam", () => {
  it("0 giờ hôm nay ở Việt Nam là 17:00 UTC hôm trước", () => {
    expect(new Date(TODAY).toISOString()).toBe("2026-12-18T17:00:00.000Z");
  });
  it("7 ngày gồm hôm nay; Hôm qua có cả hai mốc; Mọi ngày không lọc", () => {
    expect(rangeQuery("7d", TODAY)).toEqual({ createdFrom: "2026-12-12T17:00:00.000Z" });
    expect(rangeQuery("yesterday", TODAY)).toEqual({
      createdFrom: "2026-12-17T17:00:00.000Z",
      createdTo: "2026-12-18T17:00:00.000Z",
    });
    expect(rangeQuery("all", TODAY)).toEqual({});
  });
  it("giờ trên dòng: hôm nay ghi giờ, hôm qua ghi chữ, cũ hơn ghi ngày/tháng; chuỗi hỏng thì trống", () => {
    expect(listTime("2026-12-19T07:00:00Z", TODAY)).toBe("14:00");
    expect(listTime(new Date(TODAY - DAY_MS + 60_000).toISOString(), TODAY)).toBe("Hôm qua");
    expect(listTime("2026-12-10T03:00:00Z", TODAY)).toBe("10/12");
    expect(listTime("xyz", TODAY)).toBe("");
  });
});

describe("ô của dòng", () => {
  it("Nhận d/n chỉ khi khách đã có đơn kết thúc", () => {
    expect(receivedText({ customerDeliveredCount: 3, customerReturnedCount: 4 })).toBe("Nhận 3/7");
    expect(receivedText({})).toBe("");
  });
  it("ảnh nhỏ: bản jpeg nhỏ nhất; ảnh mất thì không có", () => {
    const v = (format: "jpeg" | "webp", width: number) => ({
      format,
      width,
      height: width,
      url: `${format}-${String(width)}`,
    });
    expect(thumbSrc({ imageId: "i", status: "ready", variants: [v("jpeg", 400), v("webp", 80), v("jpeg", 160)] })).toBe(
      "jpeg-160",
    );
    expect(thumbSrc({ imageId: "i", status: "lost" })).toBeUndefined();
  });
});

describe("thanh chọn nhiều", () => {
  it("đơn chờ duyệt giảm giá không xác nhận được", () => {
    expect(confirmable(row({}))).toBe(true);
    expect(confirmable(row({ pendingReason: "discount_approval" }))).toBe(false);
    expect(confirmable(row({ status: "confirmed" }))).toBe(false);
  });
  it("đơn chờ khách chuyển khoản: không xác nhận, không gửi hãng; có dòng báo bỏ qua, chờ hết thì báo lý do khóa", () => {
    const waiting = row({ label: "awaiting_payment", pendingReason: "awaiting_payment" });
    expect(confirmable(waiting)).toBe(false);
    expect(sendable(waiting)).toBe(false);
    expect(bulkHold([row({}), waiting])).toBe("Bỏ qua 1 đơn chờ khách chuyển khoản khi xác nhận, gửi hãng, in");
    expect(bulkHold([waiting])).toBe("1 đơn chờ khách chuyển khoản, chưa xác nhận, gửi hãng hay in được");
    expect(bulkHold([row({})])).toBeUndefined();
  });
  it("đơn vừa đổi ở chỗ khác có câu riêng", () => {
    expect(bulkReason(new ApiError({ status: 409, code: "version_conflict", details: {} }))).toBe(
      "Đơn vừa đổi ở chỗ khác. Mở đơn để xem bản mới.",
    );
  });
});
