// Màn Xác nhận thanh toán tự đăng ký đúng đường, quyền, chỗ trên menu; không còn là mục khóa.
import { expect, it } from "vitest";
import { buildMenu } from "../../app/menu";
import { routeRows } from "../../app/routeTestkit";
import { screens as don } from "../don/route";
import { screens } from "./route";

const PATH = "/don/xac-nhan-thanh-toan";
const LABEL = "Xác nhận thanh toán";
const OTHERS = ["Đơn trùng", "Đóng gói", "Biên bản bàn giao", "Chờ gửi vận chuyển", "Chờ duyệt gửi", "Khiếu nại"];
const grant = (permission: string) => ({ permission, scope: { type: "all" as const, id: "" } });
const orders = (...perms: string[]) =>
  buildMenu([...don, ...screens], perms.map(grant))
    .flatMap((s) => s.items)
    .find((i) => i.key === "orders");
const OLD = ["/refund-obligations", "Nghĩa vụ hoàn", "Tiền", "cash.cod.read", true, [], 40];

it("đúng đường, quyền, thứ tự không trùng màn khác của Đơn hàng; giữ đường cũ", () => {
  expect(routeRows(screens)).toEqual([[PATH, LABEL, "Đơn hàng", "cash.payments.record", false, [], 27], OLD]);
  // 25: Yêu cầu về đơn hàng.
  expect([25, ...routeRows(don).map((r) => r[6])]).not.toContain(27);
});

it("có quyền thì mục mở, có số đếm; không có quyền thì mất mục đó, các mục khóa còn lại vẫn đủ", () => {
  const mine = orders("order.read", "cash.payments.record");
  expect(mine?.children.find((c) => c.label === LABEL)?.badge).toBeDefined();
  expect(mine?.locked.flatMap((g) => g.items)).toEqual(OTHERS);
  const other = orders("order.read");
  expect(other?.children.map((c) => c.label)).not.toContain(LABEL);
  expect(other?.locked.flatMap((g) => g.items)).toEqual(OTHERS);
});
