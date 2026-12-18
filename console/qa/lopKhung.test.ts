// Mọi lớp Tailwind trong khung mới và màn đã chuyển phải có trong theme mới (bước 3 làm lại giao diện, Task 718):
// theme xóa bảng màu mặc định của Tailwind (`--color-*: initial`), nên màu ngoài theme (`bg-red-500`) và lớp gõ sai
// không sinh CSS nào; test hỏi chính Tailwind (cùng bản, cùng theme.css với trang) xem từng lớp có sinh CSS không.
// Lớp lấy từ chữ trong className (thuộc tính JSX và khóa *className của đối tượng), trong cn()/cva(), và hằng chữ được
// dùng ở những chỗ đó. Luật cú pháp (giá trị tùy ý, màu viết tay, style): qa/khoaKhung.js.
import { __unstable__loadDesignSystem } from "@tailwindcss/node";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");
const FRAME = join(SRC, "shared", "khung");
const ZONE = [FRAME, join(SRC, "khung1812")];

async function loadTheme() {
  return __unstable__loadDesignSystem(readFileSync(join(FRAME, "theme.css"), "utf8"), { base: FRAME });
}

const isClassName = (name: string) => /className$/iu.test(name);
const isClassCall = (e: ts.Expression) => ts.isIdentifier(e) && (e.text === "cn" || e.text === "cva");

/** Lớp trong một tệp TSX/TS: mỗi phần tử là [lớp, dòng]. */
function classesIn(code: string, fileName = "x.tsx"): [string, number][] {
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const consts = new Map<string, ts.Expression>();
  const visitDecl = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer !== undefined) {
      consts.set(n.name.text, n.initializer);
    }
    ts.forEachChild(n, visitDecl);
  };
  visitDecl(sf);

  const out: [string, number][] = [];
  const seen = new Set<ts.Node>();
  const line = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
  /** Mảnh chữ sát `${…}` của chuỗi mẫu có thể là nửa lớp (`w-${n}`): bỏ mảnh đầu khi `${…}` đứng ngay trước, mảnh cuối
   *  khi `${…}` đứng ngay sau. */
  const push = (text: string, n: ts.Node, subBefore = false, subAfter = false) => {
    const tokens = text.split(/\s+/u);
    tokens.forEach((t, i) => {
      if (t === "" || (subBefore && i === 0) || (subAfter && i === tokens.length - 1)) return;
      out.push([t, line(n)]);
    });
  };
  /** Đọc mọi chữ có thể thành lớp trong một biểu thức nằm ở chỗ đặt lớp. Chế độ "cn": đối tượng là đối số của cn(), khóa
   *  là lớp, giá trị là điều kiện. Chế độ "values": bảng lớp (hằng `{ red: "…" }` tra bằng khóa, biến thể của cva),
   *  giá trị là lớp, khóa không phải lớp; `defaultVariants` của cva là tên biến thể, bỏ. */
  const collect = (n: ts.Node, mode: "cn" | "values" = "cn") => {
    if (seen.has(n)) return;
    seen.add(n);
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      push(n.text, n);
      return;
    }
    if (ts.isTemplateExpression(n)) {
      const spans = n.templateSpans;
      push(n.head.text, n, false, true);
      spans.forEach((span, i) => {
        collect(span.expression, mode);
        push(span.literal.text, span, true, i < spans.length - 1);
      });
      return;
    }
    if (ts.isIdentifier(n)) {
      const init = consts.get(n.text);
      if (init !== undefined) collect(init, "values");
      return;
    }
    if (ts.isPropertyAssignment(n)) {
      const name = n.name.getText(sf);
      if (mode === "values") {
        if (name !== "defaultVariants") collect(n.initializer, "values");
      } else if (ts.isStringLiteral(n.name)) push(n.name.text, n.name);
      else if (isClassName(name)) collect(n.initializer);
      return;
    }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      collect(n.right, mode);
      return;
    }
    if (ts.isConditionalExpression(n)) {
      collect(n.whenTrue, mode);
      collect(n.whenFalse, mode);
      return;
    }
    if (ts.isCallExpression(n) && !isClassCall(n.expression)) return;
    const isCva = ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "cva";
    const next = isCva ? "values" : ts.isCallExpression(n) ? "cn" : mode;
    ts.forEachChild(n, (c) => {
      collect(c, next);
    });
  };
  const visit = (n: ts.Node) => {
    if (ts.isJsxAttribute(n) && isClassName(n.name.getText(sf)) && n.initializer !== undefined) collect(n.initializer);
    else if (ts.isPropertyAssignment(n) && isClassName(n.name.getText(sf))) collect(n.initializer);
    else if (ts.isCallExpression(n) && isClassCall(n.expression)) collect(n);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

function zoneFiles(): string[] {
  return ZONE.flatMap((dir) =>
    readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/u.test(f) && !/\.test\.tsx?$/u.test(f))
      .map((f) => join(dir, f)),
  );
}

describe("lớp của khung có trong theme", () => {
  it("đọc lớp ở className, cn(), cva(), khóa *className, hằng chữ, nhánh điều kiện; bỏ chữ không phải lớp", () => {
    const code = `
      const PIN = "sticky z-1";
      const label = "Không phải lớp";
      const a = <div className={cn("p-2", ok && "bg-card", ok ? "text-small" : PIN, { "font-mono": ok })} title={label} />;
      const col = { cellClassName: "text-right", header: "Tên khách" };
      const b = <p className={\`px-2 \${ok ? "py-1" : ""} w-\${n}\`} />;
      const v = cva("inline-flex", { variants: { s: { sm: "h-8" } } });
    `;
    expect(classesIn(code).map(([c]) => c)).toEqual([
      "p-2",
      "bg-card",
      "text-small",
      "sticky",
      "z-1",
      "font-mono",
      "text-right",
      "px-2",
      "py-1",
      "inline-flex",
      "h-8",
    ]);
  });

  it("bảng lớp tra theo khóa (Record): đọc giá trị, bỏ khóa; cva bỏ defaultVariants", () => {
    const code = `
      const HUE = { red: "text-st-red-fg", "đã giao": "bg-card" };
      const a = <span className={cn("px-1", HUE[hue])} />;
      const v = cva("flex", { variants: { s: { sm: "h-8" } }, defaultVariants: { s: "sm" } });
    `;
    expect(classesIn(code).map(([c]) => c)).toEqual(["px-1", "text-st-red-fg", "bg-card", "flex", "h-8"]);
  });

  it("Tailwind với theme mới: màu ngoài theme, lớp gõ sai không sinh CSS; lớp của theme thì có", async () => {
    const ds = await loadTheme();
    const css = ds.candidatesToCss(["bg-red-500", "text-md", "bg-crad", "bg-card", "text-st-red-fg", "hover:bg-muted"]);
    expect(css.map((c) => c !== null)).toEqual([false, false, false, true, true, true]);
  });

  it("mọi lớp trong src/shared/khung và src/khung1812 có trong theme", async () => {
    const ds = await loadTheme();
    const bad: string[] = [];
    for (const file of zoneFiles()) {
      const found = classesIn(readFileSync(file, "utf8"), file);
      const css = ds.candidatesToCss(found.map(([c]) => c));
      found.forEach(([c, l], i) => {
        if (css[i] === null) bad.push(`${relative(SRC, file)}:${String(l)} ${c}`);
      });
    }
    expect(bad).toEqual([]);
  });
});
