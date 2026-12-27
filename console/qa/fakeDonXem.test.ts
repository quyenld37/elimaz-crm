// Đơn giả lọc theo phạm vi xem (PQ-5): danh sách, số đếm, chi tiết, lệnh ghi, phiếu trả, đơn đã xóa.
import { describe, expect, it } from "vitest";
import { donGia, type Viewer } from "./fakeDon.ts";
import { staffIdOf } from "./quyenGia.ts";
import { accountPerms } from "./taiKhoanGia.ts";

const keeper = staffIdOf(1);
const OWN: Viewer = { userId: keeper, view: { createdBy: keeper } };
const OPEN: Viewer = { userId: keeper, view: { createdBy: keeper, openOthers: true } };

interface Item {
  id: string;
  channel: string;
  careBy?: { id: string };
}
const call = (method: string, path: string, viewer?: Viewer, body: Record<string, unknown> = {}) =>
  donGia(method, new URL(`http://gia/api/v1${path}`), body, viewer);
const list = (viewer?: Viewer) => (call("GET", "/orders?limit=500", viewer)?.body as { items: Item[] }).items;
const detail = (id: string, viewer?: Viewer) =>
  call("GET", `/orders/${id}`, viewer)?.body as {
    createdBy?: { id: string };
    careBy?: { id: string };
    readOnly?: boolean;
  };

const all = list();
const mine = list(OWN);
const other = all.find((o) => !mine.some((m) => m.id === o.id))?.id ?? "";

describe("đơn giả theo phạm vi xem", () => {
  it("dữ liệu có nhiều người tạo, đơn website không người tạo, người bán hàng khác người tạo", () => {
    const rows = all.map((o) => ({ ...o, by: detail(o.id).createdBy?.id }));
    expect(new Set(rows.flatMap((r) => r.by ?? [])).size).toBeGreaterThanOrEqual(3);
    expect(rows.filter((r) => r.by === undefined).every((r) => r.channel === "web")).toBe(true);
    expect(rows.some((r) => r.by === undefined)).toBe(true);
    expect(rows.some((r) => r.careBy !== undefined && r.careBy.id !== r.by)).toBe(true);
  });

  it("danh sách và mọi số đếm cùng theo phạm vi", () => {
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.length).toBeLessThan(all.length);
    expect(mine.every((o) => detail(o.id).createdBy?.id === keeper)).toBe(true);
    const counts = call("GET", "/orders/counts", OWN)?.body as { total: number; groups: { count: number }[] };
    expect(counts.total).toBe(mine.length);
    expect(counts.groups.reduce((n, g) => n + g.count, 0)).toBe(mine.length);
  });

  it("đơn ngoài phạm vi: đọc và ghi đều 403", () => {
    expect(call("GET", `/orders/${other}`, OWN)?.status).toBe(403);
    expect(call("GET", `/orders/${other}/timeline`, OWN)?.status).toBe(403);
    expect(call("PATCH", `/orders/${other}`, OWN)?.status).toBe(403);
    expect(call("POST", "/orders/packing", OWN, { orderIds: [other], to: "picking" })?.status).toBe(403);
  });

  it("Chi tiết đơn hàng: đọc được kèm readOnly, ghi vẫn 403, danh sách không đổi", () => {
    expect(detail(other, OPEN).readOnly).toBe(true);
    expect(call("GET", `/orders/${other}/timeline`, OPEN)?.status).toBe(200);
    expect(call("POST", `/orders/${other}/notes`, OPEN, { body: "x" })?.status).toBe(403);
    expect(detail(mine[0]?.id ?? "", OPEN).readOnly).toBeUndefined();
    expect(list(OPEN)).toHaveLength(mine.length);
  });

  it("phiếu trả chỉ của đơn trong phạm vi", () => {
    const returns = (viewer?: Viewer) =>
      (call("GET", "/returns?limit=500", viewer)?.body as { items: { id: string; orderId: string }[] }).items;
    const shown = returns(OWN);
    expect(shown.length).toBeLessThan(returns().length);
    expect(shown.every((r) => mine.some((o) => o.id === r.orderId))).toBe(true);
    const hidden = returns().find((r) => !shown.some((s) => s.id === r.id));
    expect(call("GET", `/returns/${hidden?.id ?? ""}`, OWN)?.status).toBe(403);
  });

  it("đơn mới đứng tên người tạo, người đó thấy ngay", () => {
    const made = call("POST", "/orders", OWN, {
      customerId: (call("GET", "/customers", OWN)?.body as { items: { id: string }[] }).items[0]?.id,
      items: [],
    });
    expect(made?.status).toBe(201);
    expect(list(OWN)).toHaveLength(mine.length + 1);
  });
});

describe("tài khoản ?as=banhang", () => {
  it("thuộc nhóm bán hàng và vào được Danh sách đơn", () => {
    expect(accountPerms("banhang", [])).toContain("order.read");
  });
});
