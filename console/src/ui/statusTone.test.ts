import { describe, expect, it } from "vitest";
import { STATUS_TONE, statusTone, type StatusDomain, type Tone } from "./statusTone";

const TONES: readonly Tone[] = ["new", "current", "attention", "success", "danger", "off"];

describe("bảng trạng thái → tông", () => {
  it("mọi dòng của mọi lĩnh vực là một trong 6 tông", () => {
    for (const [domain, table] of Object.entries(STATUS_TONE)) {
      for (const [status, tone] of Object.entries(table)) {
        expect(TONES, `${domain}.${status}`).toContain(tone);
      }
    }
  });

  it("đủ 17 nhãn đơn và 9 trạng thái vận đơn (bảng là Record theo kiểu máy chủ)", () => {
    expect(Object.keys(STATUS_TONE.order)).toHaveLength(17);
    expect(Object.keys(STATUS_TONE.shipment)).toHaveLength(9);
  });

  it("ví dụ chốt: mới = new, thành công = success, thất bại = danger, đã hủy = off, đang chuyển = current", () => {
    expect(statusTone("order", "new")).toBe("new");
    expect(statusTone("order", "delivered")).toBe("success");
    expect(statusTone("order", "delivery_failed")).toBe("danger");
    expect(statusTone("order", "cancelled")).toBe("off");
    expect(statusTone("shipment", "shipping")).toBe("current");
    expect(statusTone("coupon", "disabled")).toBe("off");
  });

  it("ux-0312: cần chú ý (vàng) cho việc chờ người khác hay đang lệch, không đỏ", () => {
    expect(statusTone("order", "awaiting_customer")).toBe("attention");
    expect(statusTone("order", "returning")).toBe("attention");
    expect(statusTone("order", "cancel_requested")).toBe("attention");
    expect(statusTone("shipment", "returning")).toBe("attention");
    expect(statusTone("channelAccount", "degraded")).toBe("attention");
    expect(statusTone("messageSend", "in_doubt")).toBe("attention");
    // Việc phải làm ngay vẫn đỏ.
    expect(statusTone("order", "awaiting_discount_approval")).toBe("danger");
    expect(statusTone("order", "out_of_stock")).toBe("danger");
  });

  it("cùng một chữ ở hai lĩnh vực có thể khác tông nhưng mỗi lĩnh vực cố định", () => {
    const domains: StatusDomain[] = ["order", "shipment", "coupon"];
    for (const d of domains) expect(Object.keys(STATUS_TONE[d]).length).toBeGreaterThan(0);
    expect(statusTone("flashSale", "open")).toBe("current");
    expect(statusTone("webCampaign", "active")).toBe("success"); // ux-1612: chủ shop chốt thêm màu cho chiến dịch
    expect(statusTone("webCampaign", "paused")).toBe("attention");
  });
});
