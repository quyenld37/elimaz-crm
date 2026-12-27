// Chế độ dev dữ liệu giả: /api trả lời giả theo hồ sơ, đường khác đi tiếp, hồ sơ sai tên thì báo ngay.
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PROFILE, fakeApiMiddleware, profileFrom } from "./devGia.ts";
import { loadSpec } from "./fakeApi.ts";

const spec = loadSpec(fileURLToPath(new URL("../../openapi/openapi.yaml", import.meta.url)));

function call(profile: Parameters<typeof fakeApiMiddleware>[1], url: string, headers: IncomingMessage["headers"] = {}) {
  const out = { status: 0, body: "", ended: false };
  const res = {
    writeHead: (s: number) => {
      out.status = s;
      return res;
    },
    end: (b: string) => {
      out.body = b;
      out.ended = true;
    },
  };
  const next = vi.fn();
  // Chỉ dùng url, method của req và writeHead, end của res.
  fakeApiMiddleware(spec, profile)(
    { url, method: "GET", headers } as IncomingMessage,
    res as unknown as ServerResponse,
    next,
  );
  return { out, next };
}

describe("API giả của dev:gia", () => {
  it("/api/v1/orders hồ sơ tron: 200, 10 đơn; đường không phải API thì đi tiếp", () => {
    const { out, next } = call("tron", "/api/v1/orders?limit=50");
    expect(out.status).toBe(200);
    const body: unknown = JSON.parse(out.body);
    const items = typeof body === "object" && body !== null && "items" in body ? body.items : null;
    expect(Array.isArray(items) ? items.length : -1).toBe(10);
    expect(next).not.toHaveBeenCalled();
    expect(call("tron", "/src/main.tsx").next).toHaveBeenCalledOnce();
  });

  it("hồ sơ loi trả 500, hồ sơ tai không trả lời", () => {
    expect(call("loi", "/api/v1/orders").out.status).toBe(500);
    expect(call("tai", "/api/v1/orders").out.ended).toBe(false);
  });

  it("?thu=bo-<quyền>, la-thu-ha vẫn có tác dụng sau khi áp tài khoản giả", () => {
    const me = (thu: string) => call("thuong", "/api/v1/me", { referer: `http://gia/ctv?thu=${thu}` }).out.body;
    expect(me("")).toContain('"affiliate.adjust"');
    expect(me("bo-affiliate.adjust")).not.toContain('"affiliate.adjust"');
    expect(me("la-thu-ha")).toContain('"userId":"0195f3b2-0000-7000-8000-000000000002"');
  });

  it("hồ sơ: mặc định tron, tên sai thì báo kèm danh sách", () => {
    expect(profileFrom(undefined)).toBe(DEFAULT_PROFILE);
    expect(profileFrom("kho")).toBe("kho");
    expect(() => profileFrom("khong-co")).toThrow(/tron/);
  });
});
