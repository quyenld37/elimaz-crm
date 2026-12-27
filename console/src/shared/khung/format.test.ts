// Định dạng của khung mới: tiền 0 / âm / rất lớn, số đếm, ngày giờ theo múi Việt Nam, SĐT che.
import { describe, expect, it } from "vitest";
import { formatCount, formatDate, formatDateTime, formatMoney, maskPhone } from "./format";

describe("formatMoney, formatCount", () => {
  it("tiền 0, âm (dấu trừ thật), rất lớn; số đếm có chấm nghìn", () => {
    expect(formatMoney(0)).toBe("0đ");
    expect(formatMoney(-489_000)).toBe("−489.000đ");
    expect(formatMoney(1_234_567_890)).toBe("1.234.567.890đ");
    expect(formatCount(99_999)).toBe("99.999");
    expect(formatCount(0)).toBe("0");
  });
});

describe("formatDate, formatDateTime theo giờ Việt Nam", () => {
  const now = new Date("2026-12-18T07:30:00Z"); // 14:30 ngày 18/12 giờ Việt Nam

  it("cùng ngày: giờ + hôm nay; cùng năm: ngày/tháng giờ; khác năm có năm", () => {
    expect(formatDateTime("2026-12-18T07:02:00Z", now)).toBe("14:02 hôm nay");
    expect(formatDateTime("2026-12-17T02:15:00Z", now)).toBe("17/12 09:15");
    expect(formatDateTime("2025-11-02T02:15:00Z", now)).toBe("02/11/2025 09:15");
  });

  it("qua nửa đêm theo giờ Việt Nam là ngày mới (17:30 UTC = 00:30 hôm sau)", () => {
    expect(formatDate("2026-12-17T17:30:00Z")).toBe("18/12/2026");
    expect(formatDateTime("2026-12-17T17:30:00Z", now)).toBe("00:30 hôm nay");
  });
});

describe("maskPhone", () => {
  it("che giữa, giữ 4 số đầu 3 số cuối; bỏ dấu cách, gạch; số ngắn chỉ giữ 3 số cuối", () => {
    expect(maskPhone("0912345678")).toBe("0912 ••• 678");
    expect(maskPhone("0912 345-678")).toBe("0912 ••• 678");
    // Đơn từ website, hộp chat lưu số dạng quốc tế: vẫn hiện như số nhân viên quen đọc.
    expect(maskPhone("+84912345678")).toBe("0912 ••• 678");
    expect(maskPhone("12345")).toBe("••• 345");
    expect(maskPhone("")).toBe("");
  });
});
