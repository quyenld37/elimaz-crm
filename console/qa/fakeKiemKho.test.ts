// Sau Bù trừ, các đơn trong hộp "Đơn bị thiếu hàng" giữ tổng cộng đúng bằng số Tạm giữ của mã đó.
import { expect, it } from "vitest";
import { kiemKhoGia } from "./fakeKiemKho.ts";

interface Count {
  id: string;
  version: number;
  status: string;
  lines: { variantId: string; held: number; availableAfter: number }[];
}
const call = (method: string, path: string, body = {}) =>
  kiemKhoGia(method, new URL(`http://gia/api/v1/inventory/stocktakes${path}`), body, path)?.body;

it("đơn thiếu hàng: tổng giữ của các đơn bằng Tạm giữ", () => {
  const { items } = call("GET", "?limit=10") as { items: Count[] };
  const open = items.filter((c) => c.status === "open").map((c) => call("GET", `/${c.id}`) as Count);
  const c = open.find((x) => x.lines.some((l) => l.availableAfter < 0 && l.held > 1));
  const held = new Map(c?.lines.map((l) => [l.variantId, l.held]));
  const { shortages } = call("POST", `/${c?.id ?? ""}/apply`, { version: c?.version }) as {
    shortages: { variantId: string; orders: { quantity: number }[] }[];
  };
  expect(shortages.length).toBeGreaterThan(0);
  for (const s of shortages) expect(s.orders.reduce((n, o) => n + o.quantity, 0)).toBe(held.get(s.variantId));
});
