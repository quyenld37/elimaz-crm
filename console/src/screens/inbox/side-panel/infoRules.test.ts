// Tab Thông tin: thiếu quyền xem khách thì không có SĐT, số liệu; giờ nhắc, giờ hẹn gọi phải đúng; đơn hiện đúng nhãn.
import { describe, expect, it } from "vitest";
import type { ChatCustomerCardInfo, Reminder } from "../../../api";
import {
  callBody,
  callTimeError,
  customerPrivate,
  myReminders,
  orderChip,
  returnRateText,
  timeError,
} from "./infoRules";

const info: ChatCustomerCardInfo = {
  id: "kh",
  rootId: "kh",
  name: "Khách Thử",
  nameSource: "staff",
  doNotContact: false,
  phones: ["0900000001"],
  orderCount: 10,
  deliveredCount: 6,
  returnedCount: 4,
  returnRateBp: 4000,
  totalSpent: 2_472_000,
};

describe("customerPrivate", () => {
  it("không có customer.read: không SĐT, không số liệu, không số để gọi", () => {
    expect(customerPrivate(info, false)).toBeNull();
  });
  it("có quyền: SĐT, số liệu, hay hoàn", () => {
    expect(customerPrivate(info, true)).toEqual({
      phones: ["0900000001"],
      orderCount: 10,
      returnRate: "40%",
      totalSpent: 2_472_000,
      lastOrderAt: undefined,
      oftenReturns: true,
    });
  });
});

describe("returnRateText", () => {
  it("chưa đơn nào xong hay hoàn thì —", () => {
    expect(returnRateText({ deliveredCount: 0, returnedCount: 0, returnRateBp: 0 })).toBe("—");
  });
  it("có đơn thì phần trăm làm tròn xuống", () => {
    expect(returnRateText({ deliveredCount: 7, returnedCount: 1, returnRateBp: 1250 })).toBe("12%");
  });
});

// Giờ trong ô datetime-local là giờ của máy, nên lấy mốc cũng từ giờ máy.
const now = new Date("2026-12-25T10:00").getTime();

describe("giờ nhắc", () => {
  it("thiếu, đã qua, quá 90 ngày → câu lỗi; đúng thì null", () => {
    expect(timeError("", now)).toBe("Chọn ngày và giờ");
    expect(timeError("2026-12-25T09:59", now)).toBe("Giờ này đã qua, chọn giờ khác");
    expect(timeError("2026-12-25T10:00", now)).toBe("Giờ này đã qua, chọn giờ khác");
    expect(timeError("2027-06-01T10:00", now)).toBe("Chỉ đặt được trong 90 ngày tới");
    expect(timeError("2026-12-26T09:00", now)).toBeNull();
  });
});

describe("kết quả cuộc gọi", () => {
  it("Hẹn gọi lại thiếu giờ hay giờ đã qua → lỗi; kết quả khác không cần giờ", () => {
    expect(callTimeError("callback", "", now)).toBe("Chọn ngày và giờ");
    expect(callTimeError("callback", "2026-12-24T09:00", now)).toBe("Giờ này đã qua, chọn giờ khác");
    expect(callTimeError("no_answer", "", now)).toBeNull();
  });
  it("giờ còn sót khi đổi sang kết quả khác thì không gửi; ghi chú trống không gửi", () => {
    expect(callBody("no_answer", "   ", "2026-12-26T09:00", "c1")).toEqual({
      outcome: "no_answer",
      conversationId: "c1",
    });
    expect(callBody("callback", " gọi sau 6h ", "2026-12-26T09:00", "c1")).toEqual({
      outcome: "callback",
      conversationId: "c1",
      note: "gọi sau 6h",
      callbackAt: new Date("2026-12-26T09:00").toISOString(),
    });
  });
});

describe("myReminders", () => {
  const r = (id: string, conversationId: string, remindAt: string): Reminder => ({
    id,
    conversationId,
    userId: "u",
    remindAt,
    status: "pending",
    source: "manual",
    version: 1,
    createdAt: remindAt,
  });
  it("chỉ nhắc của hội thoại đang mở, sớm nhất trước", () => {
    const got = myReminders(
      [r("2", "a", "2026-12-27T00:00:00Z"), r("9", "b", "2026-12-26T00:00:00Z")],
      [r("1", "a", "2026-12-24T00:00:00Z")],
      "a",
    );
    expect(got.map((x) => x.id)).toEqual(["1", "2"]);
  });
});

describe("orderChip", () => {
  it("đơn chưa xác nhận theo nhãn, đơn khác theo trạng thái; đã hủy không đoán người hủy", () => {
    expect(orderChip({ status: "new", label: "out_of_stock" })).toEqual({ text: "Hết hàng", hue: "orange" });
    expect(orderChip({ status: "cancelled" })).toEqual({ text: "Đã hủy", hue: "gray" });
    expect(orderChip({ status: "delivered" })).toEqual({ text: "Thành công", hue: "green" });
  });
});
