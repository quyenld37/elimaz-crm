import { describe, expect, it } from "vitest";
import { SEED_ROWS } from "./matrixData.ts";
import { READY_WITHOUT_KEY, ROW_KEYS } from "./matrixKeys.ts";

const functions = SEED_ROWS.filter((r) => r.level === 3);
const nhanh = functions.filter((r) => !r.id.startsWith("crm/"));
const defaults = (role: string) => nhanh.filter((r) => r.defaultFor.includes(role)).length;

describe("dữ liệu bảng quyền giả", () => {
  it("đủ 438 dòng Nhanh; ô mặc định Giám đốc 177 (175 của Nhanh, 2 ô CRM tích thêm cho quầy), Thủ kho 103; không trùng ID", () => {
    expect(nhanh).toHaveLength(438);
    expect(defaults("director")).toBe(177);
    expect(defaults("stock_keeper")).toBe(103);
    expect(new Set(SEED_ROWS.map((r) => r.id)).size).toBe(SEED_ROWS.length);
    for (const r of SEED_ROWS) expect(r.id).toMatch(/^[a-z0-9-]+(\/[a-z0-9-]+)*$/u);
  });
  it("Kế toán có sẵn Danh sách đơn đặt hàng (chủ shop 26/12)", () => {
    expect(functions.find((r) => r.key === "order.read")?.defaultFor).toContain("accounting");
  });
  it("mỗi khóa đúng một dòng; dòng tách quyền, có sẵn quyền đều có khóa", () => {
    const keys = functions.flatMap((r) => (r.key === undefined ? [] : [r.key]));
    expect(new Set(keys).size).toBe(keys.length);
    for (const { key } of ROW_KEYS) expect(keys.filter((x) => x === key)).toHaveLength(1);
    expect(functions.filter((r) => r.needsKey === true && r.key === undefined)).toEqual([]);
    expect(functions.filter((r) => r.needsKey === true)).toHaveLength(62);
  });
  it("trạng thái: có khóa thì tích được; thiếu khóa mà tích được chỉ là 7 dòng phiếu của Kho", () => {
    expect(functions.filter((r) => r.key !== undefined && r.state !== "ready")).toEqual([]);
    const bare = functions.filter((r) => r.key === undefined && r.state === "ready");
    expect(bare).toHaveLength(READY_WITHOUT_KEY.length);
    expect(functions.filter((r) => r.state === "waiting")).toEqual([]);
    expect(functions.find((r) => r.name === "Xem toàn bộ khách hàng")?.state).toBe("locked");
    expect(functions.find((r) => r.name === "Vận hành phiên Live")?.state).toBe("locked");
  });
});
