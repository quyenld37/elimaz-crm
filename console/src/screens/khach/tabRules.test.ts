import { expect, it } from "vitest";
import { TAB_PRESET, readUrl, searchable, urlOf } from "./tabRules";

it("ba bộ số dựng sẵn đúng plan", () => {
  expect(TAB_PRESET.many).toEqual({ purchasesFrom: 4 });
  expect(TAB_PRESET.often).toEqual({ purchasesFrom: 4, cycleTo: 60 });
  expect(TAB_PRESET.lapsed).toEqual({ purchasesFrom: 4, cycleTo: 60, idleFrom: 60 });
});

it("số đã sửa nằm trên đường link của tab đó; sang tab khác là số dựng sẵn của tab mới", () => {
  const edited = urlOf({ tab: "often", ranges: { purchasesFrom: 9 }, page: 2 });
  expect(readUrl(edited)).toEqual({ tab: "often", ranges: { purchasesFrom: 9 }, page: 2 });
  const next = urlOf({ tab: "lapsed", ranges: TAB_PRESET.lapsed, page: 1 });
  expect(next.toString()).toBe("tab=lapsed");
  expect(readUrl(next).ranges).toEqual(TAB_PRESET.lapsed);
});

it("đường link không bao giờ có chữ tìm, kể cả khi gõ tay vào", () => {
  const view = readUrl(new URLSearchParams("tab=many&q=0987112233&muaTu=0987112233"));
  expect(urlOf(view).toString()).toBe("tab=many&muaTu=");
});

it("chữ tìm ngắn hơn mức máy chủ nhận thì không gửi", () => {
  for (const q of ["", "a", "098", "0 9-8", "+84"]) expect(searchable(q), q).toBe(false);
  for (const q of ["an", "KH1", "2233", "0987 112 233", "+84987112233"]) expect(searchable(q), q).toBe(true);
});
