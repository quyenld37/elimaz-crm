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

// Task 562 (C1): màn mới chỉ lắp từ src/ui; <dialog>, <table>, lớp `btn` viết tay bị chặn ngoài src/ui
// (danh sách ngoại lệ đã xóa ở Task 617: luật áp cho mọi màn).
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

  it("không còn danh sách ngoại lệ: tệp json bỏ, eslint.config không đọc nó (Task 617)", () => {
    expect(existsSync(join(root, "eslint-legacy-ui.json"))).toBe(false);
    expect(readFileSync(join(root, "eslint.config.js"), "utf8")).not.toContain("legacy");
  });

  it("CSS chết của bảng cũ đã bỏ, dòng đang mở/lỗi/mờ của DataTable có luật trong DataTable.tsx (Task 617, 704)", () => {
    const css = (f: string) => readFileSync(join(import.meta.dirname, f), "utf8");
    expect(css("styles.css")).not.toMatch(/\.tbl tr\.is-(err|muted)/u);
    expect(css("screens/feedback/feedback.css")).not.toContain(".fb td");
    expect(css("screens/products/article.css")).not.toContain(".block-gap");
    expect(css("screens/order-requests/order-requests.css")).not.toContain("tr.is-muted");
    const ui = css("ui/DataTable.tsx");
    for (const k of ["is-err", "is-muted", "is-open"]) expect(ui, k).toContain(`[&_tr.${k}_td]:`);
  });

  it("hộp ghi dữ liệu khóa đóng khi đang ghi: Dialog có busy (Task 617)", () => {
    for (const f of [
      "service-keys/ServiceKeys",
      "inbox/conversation/SendStatus",
      "roles/RoleEdit",
      "khach/CreateCustomerDialog",
      "carriers/CarrierAccountForm",
      "carriers/CredentialsDialog",
      "carriers/CarrierAccountDetail",
      "staff/StaffList",
    ]) {
      const src = readFileSync(join(import.meta.dirname, "screens", `${f}.tsx`), "utf8");
      expect(src, f).toMatch(/<Dialog\s+busy=\{/u);
    }
  });
});

// ux-0312 (apps/crm/DESIGN.md): khoảng cách viết tay trong `style` của màn bị chặn; dùng ui/Stack hay CSS var(--space-*).
describe("lint chặn khoảng cách viết tay (Task 663)", () => {
  it("style margin/padding/gap trong màn → đỏ; style khác (width động) → được", { timeout: 60_000 }, async () => {
    for (const prop of ["marginTop: 8", "margin: 0", "paddingInline: 4", "gap: 12", "rowGap: 4"]) {
      const rules = await lintSample(`export const A = () => <div style={{ ${prop} }} />;\n`, "screens", "tsx");
      expect(rules, prop).toContain("no-restricted-syntax");
    }
    const ok = await lintSample(
      "export const A = ({ w }: { w: number }) => <div style={{ width: `${String(w)}%` }} />;\n",
      "screens",
      "tsx",
    );
    expect(ok).toEqual([]);
  });
});
