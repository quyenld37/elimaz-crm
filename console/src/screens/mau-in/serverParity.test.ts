// @vitest-environment node
// Màn và máy chủ phải cùng một luật mẫu in: thẻ, kiểu chữ, giới hạn, từ khóa, mẫu gốc. Đọc thẳng tệp của máy chủ.
// Mẫu gốc: test này giữ testdata bằng đúng mẫu của màn, TestValidateBody_Accepts (Go) cho testdata qua bộ kiểm.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { printKeywords } from "../../../qa/mauInKeywords.ts";
import { BILL_KIND_PRINT, ORDER_KINDS, RETURN_KIND_PRINT } from "../../shared/in/printTemplates";
import { sampleValues } from "../../shared/in/sample";
import { BILL_KEYWORDS } from "../../shared/in/shopTemplates";
import { MAX_BYTES, MAX_IMAGE_BYTES, STYLES, TAGS } from "./templateCheck";

const server = (file: string) =>
  readFileSync(new URL(`../../../../internal/modules/fulfillment/${file}`, import.meta.url), "utf8");
const GO = server("print_validate.go");
const KINDS = [...ORDER_KINDS, RETURN_KIND_PRINT];

/** Các chuỗi trong dòng `case` của một hàm Go. */
const cases = (fn: string) => {
  const list = new RegExp(`func ${fn}\\([^)]*\\) bool \\{\\s*switch \\w+ \\{\\s*case ([^:]*):`, "u").exec(GO)?.[1];
  return new Set([...(list ?? "").matchAll(/"([^"]+)"/gu)].map((m) => m[1]));
};

it("thẻ và kiểu chữ được phép giống máy chủ", () => {
  expect(cases("templateTagAllowed")).toEqual(TAGS);
  expect(cases("templateStyleAllowed")).toEqual(STYLES);
});

it("giới hạn độ dài giống máy chủ", () => {
  const kb = (name: string) => Number(new RegExp(`${name}\\s*=\\s*(\\d+) \\* 1024`, "u").exec(GO)?.[1]) * 1024;
  expect(kb("maxTemplateBytes")).toBe(MAX_BYTES);
  expect(kb("maxImageBytes")).toBe(MAX_IMAGE_BYTES);
});

it.each([...KINDS, BILL_KIND_PRINT].map((k) => [k.key, k] as const))(
  "%s: mẫu gốc đúng bản máy chủ đang kiểm",
  (key, kind) => {
    expect(server(`testdata/print/${key}.html`)).toBe(kind.body);
  },
);

it.each(KINDS.map((k) => k.key))("%s: từ khóa máy chủ cho dùng đúng bằng dữ liệu màn điền được", (key) => {
  const values = sampleValues(key, undefined);
  const rows = typeof values.sanPham === "object" ? values.sanPham : [];
  const words = printKeywords(key);
  for (const k of words) {
    const has = k.list === undefined ? values : rows[0];
    expect(has, k.key).toHaveProperty(k.key);
  }
});

it("hoadon: từ khóa máy chủ cho dùng đúng bằng danh sách màn đang khai", () => {
  expect(printKeywords("hoadon")).toEqual(BILL_KEYWORDS);
});
