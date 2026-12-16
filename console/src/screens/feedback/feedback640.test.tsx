// @vitest-environment jsdom
// Task 640 (UI-KH, mockup ux-2911 nhom-khach.html K12, K13): góp ý mở ở khung bên phải, "Tất cả" là thẻ đầu và mặc định.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { feedback, grantsOf, installFake, renderAt, type Fake } from "./feedbackTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  fake.rows = [
    feedback(),
    feedback({ id: "f2", body: "Vải lụa mát, form chuẩn.", state: "answered", topic: "product" }),
  ];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Góp ý (K12, K13)", () => {
  it("K13: thẻ đầu là Tất cả và đang chọn; theo sau là Mới, Đã xem, Đã phản hồi", async () => {
    renderAt("/khach/gop-y");
    await screen.findAllByRole("row", { name: /Shipper/ });
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent.replace(/\d+$/, "").trim())).toEqual([
      "Tất cả",
      "Mới",
      "Đã xem",
      "Đã phản hồi",
    ]);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("K12: bấm dòng mở khung bên (hộp trượt) có chi tiết, bảng vẫn còn; Đóng thì khung biến mất", async () => {
    fake.grants = grantsOf("customer.feedback.manage");
    renderAt("/khach/gop-y");
    fireEvent.click(await screen.findByRole("button", { name: /Shipper giao trễ/ }));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByRole("region", { name: "Chi tiết góp ý" })).toBeTruthy();
    expect(screen.getAllByRole("row", { hidden: true }).length).toBeGreaterThan(1);
    fireEvent.click(within(dlg).getByRole("button", { name: "Đóng" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
