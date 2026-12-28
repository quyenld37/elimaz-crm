// Luật tiền của quà sinh nhật: số tiền, đơn tối thiểu gửi lên máy chủ, và lời nhắn đúng mã, đúng hạn.
import { expect, it } from "vitest";
import { giftMessage, lastDay, readSettings, type SettingsDraft } from "./birthdayRules";

const draft = (p: Partial<SettingsDraft> = {}): SettingsDraft => ({
  enabled: true,
  amount: "50.000",
  minOrder: "300.000",
  daysBefore: "7",
  validDays: "14",
  minLeadDays: "30",
  ...p,
});

it("form đúng thì gửi số nguyên đồng; đơn tối thiểu bỏ trống là 0", () => {
  expect(readSettings(draft()).fields).toEqual({
    enabled: true,
    amount: 50_000,
    minOrder: 300_000,
    daysBefore: 7,
    validDays: 14,
    minLeadDays: 30,
  });
  expect(readSettings(draft({ minOrder: "" })).fields?.minOrder).toBe(0);
});

it.each([
  ["amount", "9.000"],
  ["amount", "1.001.000"],
  ["amount", "50.500"],
  ["amount", ""],
  ["minOrder", "100.000.001"],
  ["minOrder", "abc"],
  ["daysBefore", "31"],
  ["validDays", "0"],
  ["validDays", "61"],
  ["minLeadDays", "121"],
  ["minLeadDays", "-1"],
] as const)("%s = %s: báo lỗi đúng ô, không gửi", (key, value) => {
  const r = readSettings(draft({ [key]: value }));
  expect(r.fields).toBeNull();
  expect(Object.keys(r.errors)).toEqual([key]);
});

it("lời nhắn có tên, mã, số tiền, ngày dùng cuối theo giờ Việt Nam", () => {
  const g = {
    fullName: "Nguyễn Thị Lan",
    code: "SN4E1C95",
    amount: 50_000,
    minOrder: 300_000,
    validTo: "2026-12-04T17:00:00Z",
  };
  expect(lastDay(g.validTo)).toBe("04/12/2026");
  const text = giftMessage(g);
  for (const part of ["Lan!", "SN4E1C95", "50.000", "300.000", "04/12/2026"]) expect(text).toContain(part);
  expect(giftMessage({ ...g, minOrder: 0 })).not.toContain("cho đơn từ");
});
