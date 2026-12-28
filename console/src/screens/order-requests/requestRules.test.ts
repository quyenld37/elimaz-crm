import { describe, expect, it } from "vitest";
import type { OrderRequestKind, OrderRequestStatus } from "../../api";
import { actionsOf, noteBody, replyBody, shipBackErrors, statusBody, textError } from "./requestRules";

const texts = (kind: OrderRequestKind, status: OrderRequestStatus) => actionsOf(kind, status).map((a) => a.text);
const KINDS: readonly OrderRequestKind[] = ["cancel", "exchange", "return", "question"];

describe("actionsOf đúng bảng nút của plan", () => {
  it("Đổi hàng", () => {
    expect(texts("exchange", "received")).toEqual(["Nhận xử lý", "Cần bổ sung", "Đồng ý đổi", "Hoàn tất", "Từ chối"]);
    expect(texts("exchange", "in_review")).toEqual(["Cần bổ sung", "Đồng ý đổi", "Hoàn tất", "Từ chối"]);
  });

  it.each(KINDS)("%s: các trạng thái còn lại", (kind) => {
    expect(texts(kind, "needs_info")).toEqual(["Tiếp tục kiểm tra", "Từ chối"]);
    expect(texts(kind, "confirmed")).toEqual(["Đã nhận hàng gửi về", "Từ chối"]);
    expect(texts(kind, "items_received")).toEqual(["Hoàn tất", "Từ chối"]);
    for (const s of ["resolved", "rejected", "cancelled"] as const) expect(texts(kind, s)).toEqual([]);
  });

  it.each(KINDS.filter((k) => k !== "exchange"))("%s: không có Đồng ý đổi", (kind) => {
    expect(texts(kind, "received")).toEqual(["Nhận xử lý", "Cần bổ sung", "Hoàn tất", "Từ chối"]);
    expect(texts(kind, "in_review")).toEqual(["Cần bổ sung", "Hoàn tất", "Từ chối"]);
  });
});

describe("trả lời khách và ghi chú nội bộ là hai thân gửi khác nhau", () => {
  it("cùng một chữ, chỉ trả lời khách mới visibleToCustomer", () => {
    expect(replyBody("  Shop đã nhận ạ  ")).toEqual({ body: "Shop đã nhận ạ", visibleToCustomer: true });
    expect(noteBody("  Khách khó tính  ")).toEqual({ body: "Khách khó tính", visibleToCustomer: false });
  });
});

const EMPTY = { message: "", address: "", packageCode: "", deadline: "", tracking: "", reason: "" };
const TODAY = "2026-12-28";

describe("thân đổi trạng thái chỉ mang ô của nút đã bấm", () => {
  const form = {
    message: " Gửi thêm ảnh giúp shop ",
    address: " 25 Nguyễn Huệ, Sài Gòn ",
    packageCode: " YC148 ",
    deadline: "2026-12-30",
    tracking: " SPX123 ",
    reason: " Quá hạn đổi ",
  };
  it.each([
    ["in_review", {}],
    ["items_received", {}],
    ["needs_info", { message: "Gửi thêm ảnh giúp shop" }],
    ["confirmed", { shipBack: { address: "25 Nguyễn Huệ, Sài Gòn", packageCode: "YC148", deadline: "2026-12-30" } }],
    ["resolved", { outcome: { trackingCode: "SPX123" } }],
    ["rejected", { outcome: { reason: "Quá hạn đổi" } }],
  ] as const)("%s", (to, extra) => {
    expect(statusBody(to, 3, form)).toEqual({ status: to, version: 3, ...extra });
  });
  it("Hoàn tất không nhập mã vận đơn thì không gửi outcome", () => {
    expect(statusBody("resolved", 1, EMPTY)).toEqual({ status: "resolved", version: 1 });
  });
});

describe("giới hạn ô nhập", () => {
  it.each([
    ["abcd", false],
    ["abcde", true],
    ["    abcd    ", false],
    ["a".repeat(1000), true],
    ["a".repeat(1001), false],
  ])("lời nhắn %#", (text, ok) => {
    expect(textError(text, 5, 1000) === undefined).toBe(ok);
  });

  it("đếm theo ký tự như máy chủ, emoji là một", () => {
    expect(textError("😀😀😀😀😀", 5, 5)).toBeUndefined();
  });

  it("địa chỉ 10–300, mã gói 3–40, hạn từ hôm nay", () => {
    const ok = { ...EMPTY, address: "a".repeat(10), packageCode: "abc", deadline: TODAY };
    expect(shipBackErrors(ok, TODAY)).toEqual({});
    const bad = shipBackErrors({ ...ok, address: "a".repeat(301), packageCode: "ab", deadline: "2026-12-27" }, TODAY);
    expect(Object.keys(bad)).toEqual(["address", "packageCode", "deadline"]);
    expect(shipBackErrors({ ...ok, deadline: "" }, TODAY).deadline).toBeDefined();
  });
});
