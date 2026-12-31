// Luật tại chỗ của màn cài đặt hộp chat.
import { describe, expect, it } from "vitest";
import {
  charCount,
  hasOnPage,
  intInRange,
  isFacebookAuthorizeUrl,
  quickReplyError,
  slotErrors,
  canManageTemplate,
  nextSort,
  previewTemplate,
  shortcutError,
  tagNameError,
  tagPatch,
  templateBodyError,
  templatePatch,
  unknownVariables,
} from "./kenhRules";

describe("đếm và giới hạn", () => {
  it("đếm theo ký tự như máy chủ (rune), không theo đơn vị UTF-16", () => {
    expect(charCount("Tư vấn")).toBe(6);
    expect(charCount("😀a")).toBe(2);
  });
  it("nút trả lời nhanh: rỗng, 20 được, 21 lỗi", () => {
    expect(quickReplyError(" ")).toBe("Nhập chữ trên nút.");
    expect(quickReplyError("a".repeat(20))).toBeNull();
    expect(quickReplyError("Tư vấn size áo và váy")).toBe("Tối đa 20 ký tự (đang 21).");
  });
  it("số nguyên trong khoảng", () => {
    expect(intInRange("24", 1, 72)).toBe(24);
    expect(intInRange("0", 1, 72)).toBeNull();
    expect(intInRange("1.5", 1, 72)).toBeNull();
    expect(intInRange("", 1, 72)).toBeNull();
  });
});

it("biến lạ theo mẫu biến của máy chủ, không trùng, theo thứ tự", () => {
  expect(unknownVariables("Chào {ten_khach} {abc} {x_y} {abc} {Hoa}")).toEqual(["abc", "x_y"]);
  expect(unknownVariables("{ma_don}{ma_van_don}")).toEqual([]);
});

describe("khung giờ live (Task 160 quyết định 6)", () => {
  const s = (from: string, to: string, src = "s") => ({ from, to, trafficSourceId: src });
  it("chạm mép không chồng; chồng thì cả hai khung báo", () => {
    expect(slotErrors([s("11:00", "12:00"), s("12:00", "13:00")])).toEqual([undefined, undefined]);
    const e = slotErrors([s("19:00", "23:00"), s("22:00", "23:30")]);
    expect(e[0]).toBe("Chồng với khung 22:00–23:30.");
    expect(e[1]).toBe("Chồng với khung 19:00–23:00.");
  });
  it("giờ sai dạng, bắt đầu không trước kết thúc, thiếu nguồn", () => {
    expect(slotErrors([s("7:00", "08:00")])[0]).toBe("Giờ dạng HH:MM, ví dụ 19:00.");
    expect(slotErrors([s("23:00", "01:00")])[0]).toMatch(/trước giờ kết thúc/);
    expect(slotErrors([s("10:00", "11:00", "")])[0]).toBe("Chọn nguồn đơn.");
  });
});

it("quyền theo Page: cả shop hoặc đúng Page", () => {
  const g = [{ permission: "conversation.settings", scope: { type: "page" as const, id: "p1" } }];
  expect(hasOnPage(g, "conversation.settings", "p1")).toBe(true);
  expect(hasOnPage(g, "conversation.settings", "p2")).toBe(false);
  expect(
    hasOnPage([{ permission: "conversation.settings", scope: { type: "all", id: "" } }], "conversation.settings", "p2"),
  ).toBe(true);
});

it("địa chỉ đăng nhập chỉ là https://www.facebook.com", () => {
  expect(isFacebookAuthorizeUrl("https://www.facebook.com/v23.0/dialog/oauth?x=1")).toBe(true);
  expect(isFacebookAuthorizeUrl("http://www.facebook.com/dialog")).toBe(false);
  expect(isFacebookAuthorizeUrl("https://www.facebook.com.evil.example/")).toBe(false);
  expect(isFacebookAuthorizeUrl("javascript:alert(1)")).toBe(false);
});

describe("mẫu trả lời ở Cài đặt", () => {
  const saved = {
    shortcut: "gia",
    title: "Báo giá",
    body: "350k {ten_khach}",
    pageId: "",
    imageFileIds: ["f1"],
    version: 3,
  };

  it("tên gọi tắt: trống, sai dạng, trùng (không phân biệt hoa thường)", () => {
    expect(shortcutError("", [])).toBe("Nhập tên gọi tắt.");
    expect(shortcutError("giá áo", [])).toBe("Chỉ dùng chữ không dấu, số, gạch ngang, gạch dưới, tối đa 32.");
    expect(shortcutError("GIA", ["gia"])).toBe("Tên gọi tắt này đã có.");
    expect(shortcutError("gia2", ["gia"])).toBeNull();
  });
  it("nội dung: trống, quá 2.000, từ khóa lạ", () => {
    expect(templateBodyError("  ")).toBe("Nhập nội dung mẫu.");
    expect(templateBodyError("a".repeat(2001))).toBe("Tối đa 2000 ký tự (đang 2001).");
    expect(templateBodyError("Chào {ten_khach} {gia}")).toBe("Không có từ khóa {gia}.");
    expect(templateBodyError("Chào {ten_khach}")).toBeNull();
  });
  it("PATCH chỉ gửi trường đã đổi; không đổi gì thì null", () => {
    expect(templatePatch(saved, { ...saved, title: " Báo giá " })).toBeNull();
    expect(templatePatch(saved, { ...saved, title: "Giá" })).toEqual({ expectedVersion: 3, title: "Giá" });
    expect(templatePatch(saved, { ...saved, pageId: "p1" })).toEqual({ expectedVersion: 3, pageId: "p1" });
    expect(templatePatch({ ...saved, pageId: "p1" }, saved)).toEqual({ expectedVersion: 3, pageId: null });
    expect(templatePatch(saved, { ...saved, imageFileIds: ["f1", "f2"] })).toEqual({
      expectedVersion: 3,
      imageFileIds: ["f1", "f2"],
    });
    expect(templatePatch(saved, { ...saved, imageFileIds: [] })).toEqual({ expectedVersion: 3, imageFileIds: [] });
  });
  it("mẫu chung cần quyền cả shop, mẫu của trang cần quyền trang đó", () => {
    const page = [{ permission: "conversation.settings", scope: { type: "page" as const, id: "p1" } }];
    expect(canManageTemplate(page, undefined)).toBe(false);
    expect(canManageTemplate(page, "p1")).toBe(true);
    expect(canManageTemplate(page, "p2")).toBe(false);
  });
  it("xem trước điền dữ liệu mẫu", () => {
    expect(previewTemplate("{ten_khach}: đơn {ma_don}, {ma_van_don} ({ten_page}, {nhan_vien}) {la}", "Shop A")).toBe(
      "Chị Hoa: đơn DH000123, SPXVN000000123 (Shop A, An) {la}",
    );
  });
});

describe("nhãn hội thoại ở Cài đặt", () => {
  it("tên: trống, quá 40, trùng", () => {
    expect(tagNameError(" ", [])).toBe("Nhập tên nhãn.");
    expect(tagNameError("a".repeat(41), [])).toBe("Tối đa 40 ký tự (đang 41).");
    expect(tagNameError(" khách SỈ ", ["Khách sỉ"])).toBe("Tên nhãn này đã có.");
    expect(tagNameError("Khách lẻ", ["Khách sỉ"])).toBeNull();
  });
  it("PATCH chỉ gửi trường đã đổi", () => {
    const t = { name: "Đổi trả", color: "soft", version: 2 };
    expect(tagPatch(t, { name: "Đổi trả ", color: "soft" })).toBeNull();
    expect(tagPatch(t, { name: "Đổi trả", color: "success" })).toEqual({ expectedVersion: 2, color: "success" });
  });
  it("nhãn mới đứng cuối, không vượt 1000", () => {
    expect(nextSort([])).toBe(0);
    expect(nextSort([{ sort: 4 }, { sort: 1 }])).toBe(5);
    expect(nextSort([{ sort: 1000 }])).toBe(1000);
  });
});
