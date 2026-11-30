// Cổng lint phải đỏ với `any`, ép kiểu `as` và fetch thẳng (kể cả globalThis.fetch, window.fetch) trong src/**
// (kế hoạch M0 Task 17, Step 4; M1 Task 48).
// Ghi một tệp mẫu tạm trong src/ (để projectService thấy nó qua tsconfig), lint, rồi xóa.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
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

// Task 562 (C1): màn mới chỉ lắp từ src/ui; <dialog>, <table>, lớp `btn` viết tay bị chặn ngoài src/ui và ngoài danh
// sách tệp chưa chuyển (eslint-legacy-ui.json, giảm dần theo M1–M7, xóa ở M7).
describe("lint chặn thành phần viết tay (Task 562)", () => {
  const BAD = "no-restricted-syntax";
  const dialog = "export const A = () => <dialog open>x</dialog>;\n";
  const table = "export const A = () => <table><tbody /></table>;\n";
  const btn = (cls: string) =>
    `export const A = ({ x }: { x: boolean }) => <button type="button" ${cls}>{String(x)}</button>;\n`;

  it("<dialog> và <table> ngoài src/ui → đỏ", { timeout: 60_000 }, async () => {
    expect(await lintSample(dialog, "", "tsx")).toContain(BAD);
    expect(await lintSample(table, "", "tsx")).toContain(BAD);
  });

  it("lớp btn viết tay (chuỗi, mẫu chuỗi, điều kiện) → đỏ", { timeout: 60_000 }, async () => {
    for (const cls of [
      'className="btn btn-dark"',
      'className="row btn-line"',
      "className={`btn ${String(x)}`}",
      'className={x ? "btn-quiet" : ""}',
    ]) {
      expect(await lintSample(btn(cls), "", "tsx"), cls).toContain(BAD);
    }
  });

  it("lớp ui-btn, chữ btn giữa từ, và mã trong src/ui → không đỏ", { timeout: 60_000 }, async () => {
    expect(await lintSample(btn('className="ui-btn ubtn"'), "", "tsx")).not.toContain(BAD);
    expect(await lintSample(dialog, "ui", "tsx")).not.toContain(BAD);
    expect(await lintSample(table, "ui", "tsx")).not.toContain(BAD);
    expect(await lintSample(btn('className="btn"'), "ui", "tsx")).not.toContain(BAD);
  });

  it("danh sách ngoại lệ chỉ chứa tệp còn tồn tại và còn vi phạm (chuyển màn xong thì xóa dòng)", () => {
    const parsed: unknown = JSON.parse(readFileSync(join(root, "eslint-legacy-ui.json"), "utf8"));
    // Danh sách được phép rỗng (mọi màn đã chuyển, Task 575 + 610); chỉ đòi tệp là mảng chuỗi.
    expect(Array.isArray(parsed)).toBe(true);
    const LEGACY_UI_FILES = Array.isArray(parsed) ? parsed.filter((f): f is string => typeof f === "string") : [];
    expect(LEGACY_UI_FILES).toHaveLength(Array.isArray(parsed) ? parsed.length : -1);
    const bad = /<dialog\b|<table\b|className=(?:"[^"]*|\{[^}]*)(?<![\w-])btn(?!\w)/u;
    for (const f of LEGACY_UI_FILES) {
      const abs = join(root, f);
      expect(existsSync(abs), `${f} không còn`).toBe(true);
      expect(bad.test(readFileSync(abs, "utf8")), `${f} không còn vi phạm: xóa khỏi eslint-legacy-ui.json`).toBe(true);
    }
  });
});
