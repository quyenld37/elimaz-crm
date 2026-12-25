// Dòng màu, size vừa thêm lấy giá của các dòng đang có.
import { expect, it } from "vitest";
import { addOption, emptyDraft, setRow, type Draft } from "./editRules";
import { fillNew, type Bulk } from "./formBlocks";

const NONE: Bulk = { price: "", costPrice: "", weight: "" };
const PRICE: Readonly<Record<string, string>> = { S: "350.000", M: "350.000", L: "380.000" };

/** Đen, Be × S, M, L; size L đắt hơn. */
function bySize(): Draft {
  let d = emptyDraft();
  for (const c of ["Đen", "Be"]) d = addOption(d, "color", c);
  for (const s of ["S", "M", "L"]) d = addOption(d, "size", s);
  for (const r of d.rows) d = setRow(d, r.key, { price: PRICE[r.size] ?? "", costPrice: "100.000" });
  return d;
}
const add = (d: Draft, kind: "color" | "size", value: string, bulk = NONE) =>
  fillNew(d, addOption(d, kind, value), bulk);
const prices = (d: Draft, has: string) => d.rows.filter((r) => r.color === has || r.size === has).map((r) => r.price);

it("size khác giá: màu mới lấy giá theo từng size, kể cả khi ô chung còn giá cũ", () => {
  const d = add(bySize(), "color", "Đỏ", { ...NONE, price: "350.000" });
  expect(prices(d, "Đỏ")).toEqual(["350.000", "350.000", "380.000"]);
  expect(d.rows.every((r) => r.costPrice === "100.000")).toBe(true);
});

it("màu khác giá: size mới lấy giá theo từng màu", () => {
  let d = bySize();
  for (const r of d.rows) d = setRow(d, r.key, { price: r.color === "Đen" ? "400.000" : "350.000" });
  expect(prices(add(d, "size", "XL"), "XL")).toEqual(["400.000", "350.000"]);
});

it("không suy ra được một giá thì lấy ô chung, ô chung trống thì để trống", () => {
  expect(prices(add(bySize(), "size", "XL"), "XL")).toEqual(["", ""]);
  expect(prices(add(bySize(), "size", "XL", { ...NONE, price: "390.000" }), "XL")).toEqual(["390.000", "390.000"]);
});

it("dòng cũ vừa xóa giá vẫn để trống", () => {
  const d = bySize();
  const key = d.rows[0]?.key ?? "";
  expect(add(setRow(d, key, { price: "" }), "color", "Đỏ").rows.find((r) => r.key === key)?.price).toBe("");
});
