import { expect, it } from "vitest";
import {
  EMPTY_DRAFT,
  buildCreate,
  buildUpdate,
  mergeDraft,
  normalizePhone,
  validateCustomer,
} from "./customerFormRules";

// 10:00 ngày 25/12/2026 giờ Việt Nam.
const TODAY = new Date("2026-12-25T03:00:00Z");
const ok = { ...EMPTY_DRAFT, fullName: "Khách Thử", phone: "0900 000 001" };
const check = (patch: Partial<typeof ok>) => validateCustomer({ ...ok, ...patch }, TODAY);

it("thiếu tên, thiếu SĐT", () => {
  expect(check({ fullName: "  " }).fullName).toBeDefined();
  expect(check({ phone: "" }).phone).toBeDefined();
});

it("SĐT +84, 84, 0 hợp lệ và quy về cùng một số; 9 số bị chặn", () => {
  for (const phone of ["+84 900 000 001", "84900000001", "0900.000-001"]) {
    expect(check({ phone })).toEqual({});
    expect(normalizePhone(phone)).toBe("+84900000001");
  }
  expect(check({ phone: "090000001" }).phone).toBeDefined();
});

it("ngày sinh: hôm nay được, ngày mai và ngày không có thật bị chặn", () => {
  expect(check({ birthday: "25/12/2026" })).toEqual({});
  expect(check({ birthday: "26/12/2026" }).birthday).toBeDefined();
  expect(check({ birthday: "31/02/1990" }).birthday).toBeDefined();
});

it("có địa chỉ mà thiếu phường xã bị chặn; bỏ trống cả địa chỉ thì được", () => {
  expect(check({ line: "Số 1 đường Thử", provinceCode: "T1" }).address).toBeDefined();
  expect(check({ line: "Số 1 đường Thử", provinceCode: "T1", wardCode: "T1X0" })).toEqual({});
  expect(check({})).toEqual({});
});

it("thân tạo khách: bỏ trường trống, địa chỉ lấy tên và SĐT của khách, ngày sinh đổi sang dạng máy chủ", () => {
  expect(buildCreate(ok)).toEqual({ fullName: "Khách Thử", phone: "0900000001" });
  expect(buildCreate({ ...ok, birthday: "5/3/1990", line: "Số 1", provinceCode: "T1", wardCode: "T1X0" })).toEqual({
    fullName: "Khách Thử",
    phone: "0900000001",
    birthday: "1990-03-05",
    address: { name: "Khách Thử", phone: "0900000001", line: "Số 1", provinceCode: "T1", wardCode: "T1X0" },
  });
});

it("sửa: chỉ gửi trường đã đổi", () => {
  const base = { fullName: "Khách Thử", birthday: "05/03/1990" };
  expect(buildUpdate(base, { ...base, fullName: " Khách Thử " }, 3)).toBeNull();
  expect(buildUpdate(base, { ...base, fullName: "Khách Mới" }, 3)).toEqual({ version: 3, fullName: "Khách Mới" });
  expect(buildUpdate(base, { ...base, birthday: "" }, 3)).toEqual({ version: 3, clearBirthday: true });
  expect(buildUpdate(base, { ...base, birthday: "6/3/1990" }, 3)).toEqual({ version: 3, birthday: "1990-03-06" });
});

it("người khác vừa sửa: ô họ đổi lấy bản mới, ô chỉ mình đổi giữ nguyên", () => {
  const old = { fullName: "A", birthday: "" };
  const mine = { fullName: "B", birthday: "05/03/1990" };
  expect(mergeDraft(mine, old, { fullName: "C", birthday: "" })).toEqual({
    draft: { fullName: "C", birthday: "05/03/1990" },
    dropped: ["fullName"],
  });
  expect(mergeDraft(mine, old, old)).toEqual({ draft: mine, dropped: [] });
});
