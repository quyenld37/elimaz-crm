// API giả của máy dò vỡ, công cụ chụp ảnh: trả cho MỌI đường của openapi.yaml, dữ liệu theo hồ sơ khó.
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HARD_MONEY, HARD_NAME_120, HARD_TEXTS, HARD_TEXT_120 } from "./hardData.ts";
import { QA_HOST, fakeResponse, loadSpec } from "./fakeApi.ts";
import { SUA } from "./fakeSanPhamList.ts";

const QA_ID = "0195f3b2-0000-7000-8000-000000000a01";

const spec = loadSpec(fileURLToPath(new URL("../../openapi/openapi.yaml", import.meta.url)));

function body(r: { body: unknown }): Record<string, unknown> {
  const b = r.body;
  if (typeof b !== "object" || b === null || Array.isArray(b)) throw new Error("không phải đối tượng");
  return Object.fromEntries(Object.entries(b));
}

describe("fakeResponse", () => {
  it("/api/v1/me: đủ mọi quyền của hợp đồng, phạm vi toàn shop (kể cả lỗi); 'khong-quyen' thiếu quyền ghi Sản phẩm", () => {
    const permsOf = (p: "kho" | "loi" | "khong-quyen") => {
      const r = fakeResponse(spec, "GET", "/api/v1/me", p);
      expect(r.status).toBe(200);
      const grants = body(r).grants;
      expect(Array.isArray(grants)).toBe(true);
      return Array.isArray(grants) ? grants.map((g: { permission: string }) => g.permission) : [];
    };
    for (const p of ["kho", "loi"] as const) {
      const perms = permsOf(p);
      expect(perms).toContain("catalog.read");
      expect(perms).toContain("identity.users.manage");
      // Thêm order.delete (Xóa đơn), catalog.cost.read (xem giá nhập): chưa có trong hợp đồng, bản giả cấp sẵn để thử.
      expect(perms).toContain("order.delete");
      expect(perms).toContain("catalog.cost.read");
      expect(perms.length).toBe(spec.permissions.length + 2);
    }
    // Task 723 (điều phối 20/12): ca không quyền phải đúng nghĩa: nút Thêm, Nhập, Lưu của Sản phẩm ẩn hay khóa.
    const none = permsOf("khong-quyen");
    expect(none).toContain("catalog.read");
    expect(none).not.toContain("catalog.manage");
    expect(none).not.toContain("catalog.update");
    expect(none).not.toContain("catalog.import");
    expect(none.length).toBe(spec.permissions.filter((p) => ![...SUA, "catalog.import"].includes(p)).length);
  });

  it("danh sách: hồ sơ 'kho' trả 200 dòng, tên 120 ký tự không dấu cách, còn trang sau; 'rong' trả 0 dòng, hết trang", () => {
    const hard = body(fakeResponse(spec, "GET", "/api/v1/catalog/products", "kho"));
    const items = hard.items;
    if (!Array.isArray(items)) throw new Error("thiếu items");
    expect(items).toHaveLength(200);
    expect(JSON.stringify(items[0])).toContain(HARD_NAME_120);
    expect(hard.nextCursor).toBeTruthy();
    const empty = body(fakeResponse(spec, "GET", "/api/v1/catalog/products", "rong"));
    expect(empty.items).toEqual([]);
    expect(empty.nextCursor ?? null).toBeNull();
  });

  it("số đếm đơn khớp số dòng: không nhỏ hơn số dòng; lớn hơn chỉ khi còn trang sau", () => {
    const counts = (p: "thuong" | "rong" | "tron" | "200") => {
      const b = fakeResponse(spec, "GET", "/api/v1/orders/counts", p).body as {
        total: number;
        groups: { count: number }[];
      };
      return [b.total, ...b.groups.map((g) => g.count)];
    };
    expect(new Set(counts("thuong"))).toEqual(new Set([3]));
    expect(new Set(counts("rong"))).toEqual(new Set([0]));
    expect(Math.min(...counts("tron"))).toBeGreaterThanOrEqual(10);
    expect(counts("tron")).toContain(99_999);
    expect(Math.min(...counts("200"))).toBeGreaterThanOrEqual(200);
  });

  it("đường có tham số khớp mẫu {id}; uuid, ngày giờ (date-time) đúng định dạng", () => {
    const r = fakeResponse(spec, "GET", "/api/v1/catalog/products/0195f3b2-0000-7000-8000-000000000a01", "thuong");
    expect(r.status).toBe(200);
    const b = body(r);
    expect(String(b.id)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u);
    const log = JSON.stringify(fakeResponse(spec, "GET", "/api/v1/identity/audit-logs", "thuong").body);
    expect(log).toMatch(/"createdAt":"2026-\d\d-\d\dT\d\d:\d\d:\d\dZ"/u);
  });

  it("hồ sơ lỗi / không quyền: mã 500 / 403 kèm thân lỗi chuẩn; /health/live vẫn sống", () => {
    expect(fakeResponse(spec, "GET", "/api/v1/catalog/products", "loi")).toEqual({
      status: 500,
      body: { error: "internal", request_id: "qa-7f3a2c" },
    });
    expect(fakeResponse(spec, "GET", "/api/v1/catalog/products", "khong-quyen").status).toBe(403);
    expect(fakeResponse(spec, "GET", "/health/live", "loi").status).toBe(200);
  });

  it("hồ sơ 'tron' (Task 721): mỗi dòng một kiểu chữ khó (120 ký tự có dấu cách, 60 không dấu cách, emoji, nhiều dòng), tiền 0 / âm / 1.234.567.890, số lượng 0 / 99.999, còn trang sau", () => {
    const list = body(fakeResponse(spec, "GET", "/api/v1/orders", "tron"));
    const items = list.items;
    if (!Array.isArray(items)) throw new Error("thiếu items");
    expect(items.length).toBe(HARD_TEXTS.length * 2);
    const json = JSON.stringify(items);
    for (const t of HARD_TEXTS) expect(json).toContain(JSON.stringify(t).slice(1, -1));
    expect(Array.from(HARD_TEXT_120)).toHaveLength(120);
    expect(HARD_TEXT_120).toContain(" ");
    const nums = [
      ...json.matchAll(/"(?!collectAmount")[A-Za-z]*(?:[Tt]otal|[Aa]mount|[Cc]od)[A-Za-z]*":(-?\d+)/gu),
    ].map((m) => Number(m[1]));
    expect(nums).toContain(0);
    expect(nums).toContain(HARD_MONEY);
    // Trường có minimum 0 trong hợp đồng (tổng đơn) không âm, trừ collectAmount của đơn trả hàng; trường cho phép âm (khoản thu, hoàn) có dòng âm.
    expect(nums.every((n) => n >= 0)).toBe(true);
    const pays = JSON.stringify(fakeResponse(spec, "GET", `/api/v1/orders/${QA_ID}/payments`, "tron").body);
    expect(pays).toMatch(/"amount":-\d+/u);
    expect(list.nextCursor).toBeTruthy();
  });

  it("id không trùng giữa hai đường (màn ghép danh sách), mã ở hồ sơ 'tron' không trùng giữa các dòng (Task 722)", () => {
    const ids = (path: string) =>
      new Set(
        JSON.stringify(fakeResponse(spec, "GET", path, "thuong").body).match(
          /0195f3b2-0000-7000-8000-[0-9a-f]{12}/gu,
        ) ?? [],
      );
    const a = ids("/api/v1/orders");
    const b = ids(`/api/v1/orders/${QA_ID}/payments`);
    expect(a.size).toBeGreaterThan(0);
    expect(b.size).toBeGreaterThan(0);
    expect([...a].filter((x) => b.has(x))).toEqual([]);
    expect(ids("/api/v1/orders")).toEqual(a); // cùng đường: id ổn định
    // Cùng operation, khác tham số (mỗi phiếu trả một lần gọi): id khác nhau.
    const r1 = ids("/api/v1/returns/0195f3b2-0000-7000-8000-000000000b01");
    const r2 = ids("/api/v1/returns/0195f3b2-0000-7000-8000-000000000b02");
    expect(r1.size).toBeGreaterThan(0);
    expect([...r1].filter((x) => r2.has(x) && !x.endsWith("b01") && !x.endsWith("b02"))).toEqual([]);
    const items = body(fakeResponse(spec, "GET", "/api/v1/orders", "tron")).items;
    if (!Array.isArray(items)) throw new Error("thiếu items");
    const codes = items.map((o) => /"code":"([^"]*)"/u.exec(JSON.stringify(o))?.[1]);
    expect(codes.length).toBe(HARD_TEXTS.length * 2);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("hồ sơ 'tai' (Task 721): API giả không trả lời (màn đứng ở trạng thái đang tải); /me vẫn trả", () => {
    expect(fakeResponse(spec, "GET", "/api/v1/orders", "tai").hang).toBe(true);
    expect(fakeResponse(spec, "GET", "/api/v1/me", "tai").status).toBe(200);
  });

  it("đường không có trong hợp đồng: 404 và đánh dấu để báo cáo", () => {
    const r = fakeResponse(spec, "GET", "/api/v1/khong-co", "thuong");
    expect(r.status).toBe(404);
    expect(r.unknown).toBe(true);
  });

  it("mọi địa chỉ (ảnh, liên kết) API giả sinh ra đều ở tên miền dành riêng qa.invalid, không trỏ tới máy thật", () => {
    let urls = 0;
    for (const op of spec.ops) {
      if (op.method !== "GET") continue;
      const path = op.template.replace(/\{[^}]+\}/gu, "0195f3b2-0000-7000-8000-000000000a01");
      const json = JSON.stringify(fakeResponse(spec, "GET", path, "thuong").body);
      for (const m of json.matchAll(/https?:\/\/([^/"]+)/gu)) {
        urls++;
        expect(m[1]).toBe(QA_HOST);
      }
      expect(json).not.toContain("elimaz.vn");
    }
    expect(urls).toBeGreaterThan(0);
  });

  it("mọi operation GET của hợp đồng đều sinh được dữ liệu ở hồ sơ khó, không ném lỗi", () => {
    let n = 0;
    for (const op of spec.ops) {
      if (op.method !== "GET") continue;
      const path = op.template.replace(/\{[^}]+\}/gu, "0195f3b2-0000-7000-8000-000000000a01");
      expect(() => fakeResponse(spec, "GET", path, "kho")).not.toThrow();
      n++;
    }
    expect(n).toBeGreaterThan(100);
  });
});
