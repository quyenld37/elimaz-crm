// Màn Xác nhận thanh toán tự đăng ký đúng đường, quyền, chỗ trên menu. API chưa có nên màn chỉ mở ở `npm run dev:gia`;
// bản thật giữ mục khóa.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const PATH = "/don/xac-nhan-thanh-toan";
const LABEL = "Xác nhận thanh toán";
const OTHERS = ["Đơn trùng", "Đóng gói", "Biên bản bàn giao", "Chờ gửi vận chuyển", "Chờ duyệt gửi", "Khiếu nại"];
const grant = (permission: string) => ({ permission, scope: { type: "all" as const, id: "" } });

beforeEach(() => {
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

async function load(mode: string) {
  vi.stubEnv("MODE", mode);
  const [{ screens }, { screens: don }, { buildMenu }, { routeRows }] = await Promise.all([
    import("./route"),
    import("../don/route"),
    import("../../app/menu"),
    import("../../app/routeTestkit"),
  ]);
  const orders = (...perms: string[]) =>
    buildMenu([...don, ...screens], perms.map(grant))
      .flatMap((s) => s.items)
      .find((i) => i.key === "orders");
  return { rows: routeRows(screens), donRows: routeRows(don), orders };
}
const OLD = ["/refund-obligations", "Nghĩa vụ hoàn", "Tiền", "cash.cod.read", true, [], 40];

it("bản giả: đúng đường, quyền, thứ tự không trùng màn khác của Đơn hàng; giữ đường cũ", async () => {
  const { rows, donRows } = await load("gia");
  expect(rows).toEqual([[PATH, LABEL, "Đơn hàng", "cash.payments.record", false, [], 27], OLD]);
  // 25: Yêu cầu về đơn hàng.
  expect([25, ...donRows.map((r) => r[6])]).not.toContain(27);
});

it("bản giả: có quyền thì mục mở, có số đếm; không có quyền thì mất mục đó, các mục khóa còn lại vẫn đủ", async () => {
  const { orders } = await load("gia");
  const mine = orders("order.read", "cash.payments.record");
  expect(mine?.children.find((c) => c.label === LABEL)?.badge).toBeDefined();
  expect(mine?.locked.flatMap((g) => g.items)).toEqual(OTHERS);
  const other = orders("order.read");
  expect(other?.children.map((c) => c.label)).not.toContain(LABEL);
  expect(other?.locked.flatMap((g) => g.items)).toEqual(OTHERS);
});

it("bản thật: trang ẩn, menu vẫn đủ bảy mục khóa kể cả với người có quyền", async () => {
  const { rows, orders } = await load("production");
  expect(rows).toEqual([[PATH, LABEL, "Đơn hàng", "cash.payments.record", true, [], 27], OLD]);
  for (const perms of [["order.read"], ["order.read", "cash.payments.record"]]) {
    expect(orders(...perms)?.locked.flatMap((g) => g.items)).toEqual([...OTHERS, LABEL]);
  }
});
