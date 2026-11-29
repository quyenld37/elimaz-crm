// Route của danh sách vận hành (kế hoạch M3 Task 135): đường dẫn, quyền, nhóm menu "Vận chuyển" và số đếm cạnh mục.
import { describe, expect, it } from "vitest";
import { screens } from "./route";

describe("route danh sách vận hành", () => {
  it("năm đường (bốn của kế hoạch và HVC hủy đơn, Task 571), nhóm Vận chuyển, quyền theo danh sách; ba mục đầu có số đếm, hai mục còn lại không", () => {
    expect(screens.map((s) => [s.path, s.group, s.permission, s.badge !== undefined])).toEqual([
      ["/ops/callbacks", "Vận chuyển", "fulfillment.callbacks.work", true],
      ["/ops/stuck", "Vận chuyển", "fulfillment.read", true],
      ["/ops/review", "Vận chuyển", "fulfillment.read", true],
      ["/ops/carrier-cancelled", "Vận chuyển", "fulfillment.read", false],
      ["/ops/aged-holds", "Vận chuyển", "inventory.aged.read", false],
    ]);
  });
});
