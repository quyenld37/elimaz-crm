import { expect, it } from "vitest";
import { NO_CHOICE, parseChoice, resolveColumns, type ColumnSpec } from "./columnRules";

const specs: ColumnSpec[] = [
  { id: "pick", label: "", width: 40, fixed: true },
  { id: "code", label: "ID", width: 100, locked: true, pin: "start" },
  { id: "ship", label: "Vận chuyển", width: 100 },
  { id: "note", label: "Ghi chú", width: 100, optional: true },
  { id: "status", label: "Trạng thái", width: 100, pin: "end" },
];

it("mặc định của màn, màn hẹp tự ẩn cột", () => {
  expect(resolveColumns(specs, NO_CHOICE, ["ship"])).toEqual({
    visibility: { pick: true, code: true, ship: false, note: false, status: true },
    start: ["pick", "code"],
    end: ["status"],
  });
});

it("điều nhân viên chỉnh thắng mặc định; cột khóa vẫn hiện, ô tích luôn đứng đầu", () => {
  const got = resolveColumns(
    specs,
    { show: { ship: true, note: true, code: false, status: false }, pin: { code: "none", pick: "end", note: "start" } },
    ["ship"],
  );
  expect(got).toEqual({
    visibility: { pick: true, code: true, ship: true, note: true, status: false },
    start: ["pick", "note"],
    end: ["status"],
  });
});

it("bản lưu hỏng hoặc lạ: bỏ phần sai, giữ phần đúng", () => {
  for (const raw of [null, "", "{", "null", "3", "[]"]) expect(parseChoice(raw)).toEqual(NO_CHOICE);
  expect(parseChoice('{"show":{"a":true,"b":"x"},"pin":{"a":"left","b":"end"}}')).toEqual({
    show: { a: true },
    pin: { b: "end" },
  });
});
