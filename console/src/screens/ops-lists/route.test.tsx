// Route của danh sách vận hành (kế hoạch M3 Task 135): đường dẫn, quyền, nhóm menu "Vận chuyển" và số đếm cạnh mục.
import { describe, expect, it } from "vitest";
import { screens } from "./route";

describe("route danh sách vận hành", () => {
  it("năm đường (bốn của kế hoạch và HVC hủy đơn, Task 571), nhóm Vận chuyển, quyền theo danh sách; chưa có số đếm (Task 719b: số đếm đi theo màn cũ đã xóa, có lại khi Task 727 làm lại module)", () => {
    expect(screens.map((s) => [s.path, s.group, s.permission, s.badge !== undefined])).toEqual([
      ["/ops/callbacks", "Vận chuyển", "fulfillment.callbacks.work", false],
      ["/ops/stuck", "Vận chuyển", "fulfillment.read", false],
      ["/ops/review", "Vận chuyển", "fulfillment.read", false],
      ["/ops/carrier-cancelled", "Vận chuyển", "fulfillment.read", false],
      ["/ops/aged-holds", "Vận chuyển", "inventory.aged.read", false],
    ]);
  });
});
