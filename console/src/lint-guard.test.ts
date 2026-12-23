// Cổng lint phải đỏ với `any`, ép kiểu `as`, fetch thẳng, thẻ viết tay và màu viết tay trong src/**.
// Ghi một tệp mẫu tạm trong src/ (để projectService thấy nó qua tsconfig), lint, rồi xóa.
import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");

async function lintSample(code: string, dir = "", ext = "ts"): Promise<string[]> {
  const file = join(import.meta.dirname, dir, `lint-guard-sample-${randomUUID()}.${ext}`);
  await writeFile(file, code);
  try {
    const [res] = await new ESLint({ cwd: root }).lintFiles([file]);
    return (res?.messages ?? []).map((m) => m.ruleId ?? m.message);
  } finally {
    await rm(file, { force: true });
  }
}

describe("lint của console", () => {
  it("any và ép kiểu as → đỏ", { timeout: 60_000 }, async () => {
    const rules = await lintSample("export function f(x: any): number {\n  return (x as number) + 1;\n}\n");
    expect(rules).toContain("@typescript-eslint/no-explicit-any");
    expect(rules).toContain("@typescript-eslint/consistent-type-assertions");
  });

  it("fetch thẳng ngoài src/realtime → đỏ", { timeout: 60_000 }, async () => {
    const rules = await lintSample('export const p: Promise<Response> = fetch("/api/v1/me");\n');
    expect(rules).toContain("no-restricted-globals");
  });

  it(
    "globalThis.fetch, window.fetch, self.fetch ngoài src/realtime → đỏ (ghi chú reviewer Task 17)",
    { timeout: 60_000 },
    async () => {
      for (const obj of ["globalThis", "window", "self"]) {
        const rules = await lintSample(`export const p: Promise<Response> = ${obj}.fetch("/api/v1/me");\n`);
        expect(rules, obj).toContain("no-restricted-properties");
      }
    },
  );

  it("mã sạch → không lỗi", { timeout: 60_000 }, async () => {
    const rules = await lintSample("export function f(x: number): number {\n  return x + 1;\n}\n");
    expect(rules).toEqual([]);
  });
});

// Thẻ và màu viết tay: DESIGN.md mục 6.
describe("lint giao diện", () => {
  const BAD = "no-restricted-syntax";
  const dialog = "export const A = () => <dialog open>x</dialog>;\n";
  const table = "export const A = () => <table><tbody /></table>;\n";

  it("<dialog> và <table> viết tay → đỏ", { timeout: 60_000 }, async () => {
    expect(await lintSample(dialog, "", "tsx")).toContain(BAD);
    expect(await lintSample(table, "", "tsx")).toContain(BAD);
  });

  it("màu viết tay trong className hay style → đỏ; tên màu của theme → được", { timeout: 60_000 }, async () => {
    const div = (attr: string) => `export const A = () => <div ${attr} />;\n`;
    for (const attr of ['className="bg-[#2563eb]"', 'className="text-[rgb(1,2,3)]"', 'style={{ color: "#fff" }}']) {
      expect(await lintSample(div(attr), "", "tsx"), attr).toContain(BAD);
    }
    expect(await lintSample(div('className="bg-primary p-4"'), "", "tsx")).toEqual([]);
  });

  it("nhập từ thư mục màn khác → đỏ; từ khung dùng chung → được", { timeout: 60_000 }, async () => {
    const from = (path: string) => `export { usePerms } from "${path}";\n`;
    expect(await lintSample(from("../don/orderData"), "screens/products")).toContain("no-restricted-imports");
    expect(await lintSample(from("../../shared/khung"), "screens/products")).toEqual([]);
  });
});
