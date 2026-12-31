// Tìm tỉnh, xã trong tin khách: thà để trống chứ không đoán sai.
import { describe, expect, it } from "vitest";
import { findProvince, findWard, phoneAdvice, readAddress, wardQueries, type Unit } from "./addressMatch";

const units = (...names: string[]): Unit[] => names.map((name, i) => ({ code: String(i), name }));
const PROVINCES = units(
  "Thành phố Hồ Chí Minh",
  "Thành phố Hà Nội",
  "Thành phố Huế",
  "Tỉnh Hưng Yên",
  "Tỉnh Khánh Hòa",
);
const name = (u: Unit | undefined) => u?.name;

describe("findProvince", () => {
  it.each([
    ["12 ngõ 45 Trần Duy Hưng, phường Yên Hòa, Hà Nội", "Thành phố Hà Nội"],
    ["số 8 Lê Lợi, phường Bến Thành, TP HCM", "Thành phố Hồ Chí Minh"],
    ["so 8 le loi, phuong ben thanh, tp ho chi minh nhé shop", "Thành phố Hồ Chí Minh"],
    ["Thôn 3 xã Phù Cừ tỉnh Hưng Yên", "Tỉnh Hưng Yên"],
    ["5 Nguyễn Huệ, phường Sài Gòn, TP. Hồ Chí Minh", "Thành phố Hồ Chí Minh"],
    ["12 Lê Lợi\nPhường Thuận Hóa\nHuế", "Thành phố Huế"],
  ])("%s → %s", (text, want) => {
    expect(name(findProvince(text, PROVINCES))).toBe(want);
  });
  it.each([
    "12 Nguyễn Huệ phường Bến Nghé",
    "12 nguyen hue phuong ben nghe",
    "số 5 phố Hà Nội mới",
    "Ấp 2, thị trấn Củ Chi",
  ])("không chắc thì để trống: %s", (text) => {
    expect(findProvince(text, PROVINCES)).toBeUndefined();
  });
});

describe("findWard", () => {
  const HCM = units("Phường Bến Thành", "Phường Sài Gòn", "Xã Củ Chi", "Phường Tân Định");
  it.each([
    ["số 8 Lê Lợi, phường Bến Thành, TP HCM", "Phường Bến Thành"],
    ["so 8 le loi, p. ben thanh, q1, tp hcm", "Phường Bến Thành"],
    ["số 8 Lê Lợi phường Bến Thành quận 1 TP HCM", "Phường Bến Thành"],
    ["số 8 Lê Lợi, Bến Thành, TP HCM", "Phường Bến Thành"],
    ["Ấp 2 xã Củ Chi, TP HCM", "Xã Củ Chi"],
  ])("%s → %s", (text, want) => {
    expect(name(findWard(text, HCM))).toBe(want);
  });
  it.each([
    ["phường không có trong danh mục", "số 8 Lê Lợi, phường 12, TP HCM"],
    ["trùng tên nhưng khác loại", "xã Tân Định, TP HCM"],
    ["chữ có dấu khác danh mục", "phường Tấn Đinh, TP HCM"],
    ["tên đường trùng tên xã", "8 Sài Gòn cũ, TP HCM"],
  ])("%s thì để trống", (_, text) => {
    expect(findWard(text, HCM)).toBeUndefined();
  });
  it("hai xã cùng tên thì để trống", () => {
    expect(findWard("8 Lê Lợi, Tân Lập, Khánh Hòa", units("Xã Tân Lập", "Phường Tân Lập"))).toBeUndefined();
  });
  it("chữ đem tìm: tên sau phường, xã; cả đoạn không có số", () => {
    expect(wardQueries("số 8 Lê Lợi, phường Bến Thành quận 1, TP HCM")).toEqual(["Bến Thành"]);
    expect(wardQueries("số 8 Lê Lợi, Bến Thành, TP HCM")).toContain("Bến Thành");
  });
});

describe("readAddress", () => {
  const load = (p: string | undefined) =>
    Promise.resolve(p === undefined ? PROVINCES : p === "0" ? units("Phường Bến Thành") : []);

  it("đủ tỉnh, xã: bỏ hai phần đó khỏi số nhà", async () => {
    expect(await readAddress("số 8 Lê Lợi, phường Bến Thành, TP HCM", load)).toEqual({
      line: "số 8 Lê Lợi",
      provinceCode: "0",
      wardCode: "0",
      wardName: "Phường Bến Thành",
      missing: null,
    });
  });
  it.each([
    ["số 8 Lê Lợi, phường Bến Thành, TP HCM, 0900000123", "0900000123"],
    ["số 8 Lê Lợi, 0900 000 123, phường Bến Thành, TP HCM", "0900000123"],
    ["sđt: 0900.000.123\nsố 8 Lê Lợi phường Bến Thành TP HCM", "0900000123"],
    ["số 8 Lê Lợi, phường Bến Thành, TP HCM +84900000123", "0900000123"],
  ])("tách SĐT khỏi địa chỉ: %s", async (text, phone) => {
    const got = await readAddress(text, load);
    expect(got).toMatchObject({ phone, provinceCode: "0", wardCode: "0" });
    expect(got.line).toMatch(/^số 8 Lê Lợi/u);
    expect(got.line).not.toMatch(/900|sđt/u);
  });
  it("hai SĐT khác nhau: không tự chọn", async () => {
    const got = await readAddress("số 8 Lê Lợi, phường Bến Thành, TP HCM, 0900000123, 0900000456", load);
    expect(got).toEqual({
      line: "số 8 Lê Lợi",
      provinceCode: "0",
      wardCode: "0",
      wardName: "Phường Bến Thành",
      missing: null,
      manyPhones: true,
    });
  });
  it.each([
    ["số 8 Lê Lợi, phường Bến Thành, TP HCM 0900000123 hoặc 0900000456", "số 8 Lê Lợi"],
    ["số 8 Lê Lợi, phường Bến Thành, TP HCM. Sđt 0900000123 nhé shop", "số 8 Lê Lợi"],
    ["Chị ơi ship cho em về số 8 Lê Lợi, phường Bến Thành, TP HCM nhé, sđt em 0900000123 ạ", "số 8 Lê Lợi"],
    ["số 8 Lê Lợi, phường Bến Thành, TP HCM, sđt của em là: 0900000123", "số 8 Lê Lợi"],
    ["số 8 Lê Lợi, phường Bến Thành, TP HCM, số đt mình 0900000123", "số 8 Lê Lợi"],
    ["so 8 Le Loi, phuong Ben Thanh, TP HCM, sdt cua e 0900000123", "so 8 Le Loi"],
    ["số 8 Lê Lợi, phường Bến Thành, TP HCM, gọi em số 0900000123 nha", "số 8 Lê Lợi"],
    ["số 8 Lê Lợi, phường Bến Thành, TP HCM, lh 0900000123", "số 8 Lê Lợi"],
    ["số 8 đường Điện Biên Phủ 0900000123, phường Bến Thành, TP HCM", "số 8 đường Điện Biên Phủ"],
    ["Chị ơi ship cho em về số 8 Lê Lợi, phường Bến Thành, TP HCM, số điện thoại 0900.000.123 ạ", "số 8 Lê Lợi"],
    ["Dạ, địa chỉ của em là: số 8 Lê Lợi, phường Bến Thành, TP HCM", "số 8 Lê Lợi"],
    ["ship cho em ve so 8 le loi, phuong ben thanh, tp hcm", "so 8 le loi"],
    ["Giao Thủy 3, phường Bến Thành, TP HCM", "Giao Thủy 3"],
    ["den lu 2 lo a, phuong ben thanh, tp hcm", "den lu 2 lo a"],
    ["shop Hoa Em 8 Lê Lợi, phường Bến Thành, TP HCM", "shop Hoa Em 8 Lê Lợi"],
  ])("bỏ lời nhắn quanh địa chỉ, giữ tên đường: %s", async (text, line) => {
    expect(await readAddress(text, load)).toMatchObject({ line, provinceCode: "0", wardCode: "0" });
  });
  it("sai xã: giữ nguyên chữ của khách, xã trống", async () => {
    expect(await readAddress("số 8 Lê Lợi, phường 12, TP HCM", load)).toEqual({
      line: "số 8 Lê Lợi, phường 12",
      provinceCode: "0",
      wardCode: "",
      missing: "ward",
    });
  });
  it("không thấy tỉnh: cả hai ô trống", async () => {
    expect(await readAddress("số 8 Lê Lợi phường Bến Thành", load)).toMatchObject({
      line: "số 8 Lê Lợi phường Bến Thành",
      provinceCode: "",
      wardCode: "",
      missing: "province",
    });
  });
  it("chưa tải được danh mục: vẫn lấy chữ của khách", async () => {
    const got = await readAddress("số 8 Lê Lợi, TP HCM", () => Promise.reject(new Error("mất mạng")));
    expect(got).toEqual({ line: "số 8 Lê Lợi, TP HCM", provinceCode: "", wardCode: "", missing: "units" });
  });
});

describe("phoneAdvice", () => {
  it.each([
    ["", "0900000123", "fill"],
    ["0900 000 123", "0900000123", null],
    ["+84900000123", "0900000123", null],
    ["0900000456", "0900000123", "differ"],
    ["******0456", "0900000123", null],
    ["", undefined, null],
  ])("đơn %s, tin %s → %s", (inOrder, inMessage, want) => {
    expect(phoneAdvice(inOrder, inMessage)).toBe(want);
  });
});
