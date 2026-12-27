// Luật thuần của mẫu trả lời trong ô soạn: khi nào "/" mở danh sách, lọc mẫu, chèn chữ, thiếu dữ liệu.
import { describe, expect, it } from "vitest";
import type { ReplyTemplate } from "../../../api";
import {
  exposesPrivate,
  fillAt,
  matchTemplates,
  missingText,
  pickerEnter,
  readableBody,
  slashQuery,
} from "./templateRules";

const tpl = (shortcut: string, title: string, pageId?: string): ReplyTemplate => ({
  id: shortcut,
  shortcut,
  title,
  body: "Chào {ten_khach}",
  quickReplies: [],
  version: 1,
  createdAt: "2026-12-01T00:00:00Z",
  ...(pageId === undefined ? {} : { pageId }),
});

describe('khi nào "/" mở danh sách', () => {
  const at = (text: string, caret = text.length) => slashQuery(text, caret);

  it("đầu ô và sau dấu cách, xuống dòng", () => {
    expect(at("/")).toEqual({ start: 0, end: 1, query: "" });
    expect(at("/gia")).toEqual({ start: 0, end: 4, query: "gia" });
    expect(at("Dạ /sz")).toEqual({ start: 3, end: 6, query: "sz" });
    expect(at("Dạ chị\n/sz")).toEqual({ start: 7, end: 10, query: "sz" });
  });
  it("ngày tháng, đường link, hai dấu gạch thì không", () => {
    expect(at("24/12")).toBeNull();
    expect(at("hẹn 24/")).toBeNull();
    expect(at("https://shop.example/ao")).toBeNull();
    expect(at("xem https://")).toBeNull();
    expect(at("//ghi")).toBeNull();
    expect(at("và/hoặc")).toBeNull();
  });
  it("đã gõ dấu cách sau từ, hay con trỏ đứng trước dấu /, thì đóng", () => {
    expect(at("/gia ")).toBeNull();
    expect(at("/gia", 0)).toBeNull();
    expect(at("a /gia xong", 6)).toEqual({ start: 2, end: 6, query: "gia" });
  });
});

describe("lọc mẫu", () => {
  const all = [tpl("size", "Bảng size"), tpl("gia", "Báo giá"), tpl("ship", "Phí ship"), tpl("p2", "Riêng", "page-2")];
  const names = (q: string, page = "page-1") => matchTemplates(all, q, page).map((t) => t.shortcut);

  it("mẫu của trang khác không hiện, mẫu chung luôn hiện", () => {
    expect(names("")).toEqual(["size", "gia", "ship"]);
    expect(names("", "page-2")).toEqual(["size", "gia", "ship", "p2"]);
  });
  it("gõ không dấu vẫn ra; tên gọi tắt khớp đầu đứng trước", () => {
    expect(names("bao gia")).toEqual(["gia"]);
    expect(names("S")).toEqual(["size", "ship"]);
    expect(names("hi")).toEqual(["ship"]);
    expect(names("khong co")).toEqual([]);
  });
});

describe("Enter khi danh sách đang mở", () => {
  const e = { key: "Enter", shiftKey: false, isComposing: false, keyCode: 13 };
  it("chọn mẫu, không để lọt xuống gửi", () => {
    expect(pickerEnter(e, { loading: false, matches: 2, query: "" })).toBe("pick");
  });
  it("Enter của bộ gõ tiếng Việt không chọn, không gửi", () => {
    expect(pickerEnter({ ...e, isComposing: true }, { loading: false, matches: 2, query: "g" })).toBe("pass");
    expect(pickerEnter({ ...e, keyCode: 229 }, { loading: false, matches: 2, query: "g" })).toBe("pass");
  });
  it("đang tải, hay gõ tên không khớp mẫu nào: giữ lại, không gửi chữ /… cho khách", () => {
    expect(pickerEnter(e, { loading: true, matches: 0, query: "" })).toBe("block");
    expect(pickerEnter(e, { loading: false, matches: 0, query: "gai" })).toBe("block");
  });
  it("chỉ có dấu / mà không có mẫu nào, hay Shift + Enter: để như thường", () => {
    expect(pickerEnter(e, { loading: false, matches: 0, query: "" })).toBe("pass");
    expect(pickerEnter({ ...e, shiftKey: true }, { loading: false, matches: 2, query: "" })).toBe("pass");
  });
});

describe("chèn chữ", () => {
  it('thay đúng đoạn "/…", giữ chữ trước và sau, kể cả chữ gõ thêm trong lúc chờ', () => {
    expect(fillAt("Dạ /gi nhé", { start: 3, end: 6, token: "/gi" }, "350k ạ")).toEqual({
      text: "Dạ 350k ạ nhé",
      caret: 9,
    });
    expect(fillAt("/gi thêm", { start: 0, end: 3, token: "/gi" }, "Chào chị")?.text).toBe("Chào chị thêm");
  });
  it('đoạn "/…" đã đổi (xóa, đã gửi) thì bỏ, không chèn nhầm chỗ', () => {
    expect(fillAt("", { start: 3, end: 6, token: "/gi" }, "x")).toBeNull();
    expect(fillAt("Dạ /xx", { start: 3, end: 6, token: "/gi" }, "x")).toBeNull();
  });
  it("nút Mẫu: chèn tại con trỏ, thêm dấu cách hai bên khi cần, không mất chữ", () => {
    expect(fillAt("Dạ", { start: 2, end: 2, token: "" }, "chào chị")?.text).toBe("Dạ chào chị");
    expect(fillAt("", { start: 0, end: 0, token: "" }, "chào")).toEqual({ text: "chào", caret: 4 });
    expect(fillAt("ab cd", { start: 3, end: 3, token: "" }, "X")?.text).toBe("ab X cd");
    // Chữ ngắn đi trong lúc chờ: nối vào cuối.
    expect(fillAt("a", { start: 9, end: 9, token: "" }, "X")?.text).toBe("a X");
  });
});

describe("thiếu dữ liệu và dữ liệu riêng", () => {
  it("nói rõ thiếu gì", () => {
    expect(missingText("ma_don")).toBe("Khách chưa có đơn nên chưa điền được mã đơn. Chưa chèn gì.");
    expect(missingText("ma_van_don")).toBe("Đơn của khách chưa có mã vận đơn. Chưa chèn gì.");
    expect(missingText("abc")).toBe("Mẫu thiếu thông tin để điền. Chưa chèn gì.");
  });
  it("mã đơn, mã vận đơn là dữ liệu riêng; tên khách thì không", () => {
    expect(exposesPrivate("Đơn {ma_don}")).toBe(true);
    expect(exposesPrivate("Vận đơn {ma_van_don}")).toBe(true);
    expect(exposesPrivate("Chào {ten_khach}")).toBe(false);
  });
  it("danh sách hiện chỗ điền bằng chữ dễ hiểu", () => {
    expect(readableBody("Chào {ten_khach}, đơn {ma_don} {la}")).toBe("Chào [tên khách], đơn [mã đơn] {la}");
  });
});
