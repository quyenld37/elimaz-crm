import { describe, expect, it } from "vitest";
import type { OrderListItem } from "../../api";
import { ApiError } from "../../app/errors";
import {
  DAY_MS,
  bulkReason,
  collect,
  confirmable,
  listTime,
  rangeQuery,
  receivedText,
  skippedText,
  thumbSrc,
  vnMidnight,
} from "./listRules";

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
  it("Thu khách: COD và phần đã cọc; trả hết trước thì hiện tổng", () => {
    expect(collect({ grandTotal: 500_000, codAmount: 380_000 })).toEqual({ amount: 380_000, paid: 120_000 });
    expect(collect({ grandTotal: 500_000, codAmount: 0 })).toEqual({ amount: 500_000, paid: 500_000 });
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
  it("câu bỏ qua theo lý do", () => {
    const ship = { code: "V1", carrierKey: "spx", status: "awaiting_pickup" as const };
    expect(skippedText([])).toBeUndefined();
    expect(skippedText([row({ shipment: ship })])).toBe("1 đơn còn lại đã có vận đơn nên bỏ qua.");
    expect(skippedText([row({}), row({ shipment: ship })])).toBe(
      "2 đơn còn lại bỏ qua (1 đã có vận đơn, 1 chưa xác nhận).",
    );
  });
  it("đơn vừa đổi ở chỗ khác có câu riêng", () => {
    expect(bulkReason(new ApiError({ status: 409, code: "version_conflict", details: {} }))).toBe(
      "Đơn vừa đổi ở chỗ khác. Mở đơn để xem bản mới.",
    );
  });
});
