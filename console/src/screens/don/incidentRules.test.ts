import { describe, expect, it } from "vitest";
import { groupCount, groupKinds, incidentOf, waitedText } from "./incidentRules";

const spx = { carrierKey: "spx" };

describe("incidentRules", () => {
  it("mất và hỏng có tên riêng, nút Ghi kết quả; vận đơn đã khép thì chỉ còn Đã xử lý", () => {
    const lost = { ...spx, kind: "lost_or_damaged", detail: { canonical: "lost" } };
    expect(incidentOf({ ...lost, shipmentStatus: "shipping" })).toMatchObject({
      title: "SPX báo mất hàng",
      act: "loss",
    });
    expect(incidentOf({ ...lost, detail: { canonical: "damaged" } }).title).toBe("SPX báo hỏng hàng");
    for (const shipmentStatus of ["delivered", "returned", "cancelled"] as const)
      expect(incidentOf({ ...lost, shipmentStatus }).act).toBe("done");
  });
  it("loại chưa khai vẫn hiện là Việc khác; hãng lạ viết hoa đầu câu", () => {
    expect(incidentOf({ ...spx, kind: "loai_moi" })).toMatchObject({ title: "Việc khác", act: "done" });
    expect(incidentOf({ kind: "constructor" }).title).toBe("Việc khác");
    expect(incidentOf({ kind: "carrier_ticket" }).title).toBe("Hãng đang giữ hàng");
  });
  it("đếm và lọc theo nhóm: loại lạ vào nhóm Khác, tổng các nhóm bằng tất cả", () => {
    const counts = { lost_or_damaged: 2, missing_items: 1, in_doubt_create: 3, loai_moi: 4, stock_short: 1 };
    expect(groupCount(counts)).toBe(11);
    expect(groupCount(counts, "mat")).toBe(3);
    expect(groupCount(counts, "khac")).toBe(5);
    expect(groupKinds("mat", counts)).toEqual(["lost_or_damaged", "missing_items"]);
    expect(groupKinds("khac", counts)).toContain("loai_moi");
    expect(groupKinds("chua-ro", {})).toEqual(["in_doubt_create", "in_doubt_cancel", "manual_cancel"]);
  });
  it("đã chờ: phút, giờ, ngày; đồng hồ lệch không ra số âm", () => {
    const now = Date.parse("2026-12-30T10:00:00Z");
    expect(waitedText("2026-12-30T09:20:00Z", now)).toBe("40 phút");
    expect(waitedText("2026-12-30T08:00:00Z", now)).toBe("2 giờ");
    expect(waitedText("2026-12-27T09:00:00Z", now)).toBe("3 ngày");
    expect(waitedText("2026-12-30T10:05:00Z", now)).toBe("0 phút");
  });
});
