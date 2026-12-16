// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { PageHeader } from "./PageHeader";
import type { GuideContent } from "./Guide";

afterEach(cleanup);

const GUIDE: GuideContent = {
  screen: "Phiếu kho",
  tasks: [
    {
      label: "Nhập hàng",
      steps: ["Bấm **Tạo phiếu**, chọn kho.", "Bấm **Ghi sổ**."],
      tip: "Chưa chắc thì **Lưu nháp**.",
    },
    { label: "Chuyển kho", steps: ["Chọn kho đi và kho đến."] },
  ],
  note: "Phiếu đã ghi sổ không sửa được.",
};

const renderHeader = (guide?: GuideContent) =>
  render(
    <MemoryRouter>
      <PageHeader title="Phiếu kho" guide={guide} actions={<button type="button">Tạo phiếu</button>} />
    </MemoryRouter>,
  );

describe("Hướng dẫn sử dụng", () => {
  it("nút đứng trước các nút của trang; bấm mở khung với việc đầu, chữ đậm, mẹo và lưu ý", () => {
    renderHeader(GUIDE);
    const buttons = screen.getAllByRole("button").map((b) => b.textContent);
    expect(buttons).toEqual(["? Hướng dẫn", "Tạo phiếu"]);
    fireEvent.click(screen.getByRole("button", { name: "? Hướng dẫn" }));
    const panel = screen.getByRole("complementary", { name: "Hướng dẫn · Phiếu kho" });
    const steps = within(panel).getAllByRole("listitem");
    expect(steps.map((s) => s.textContent)).toEqual(["Bấm Tạo phiếu, chọn kho.", "Bấm Ghi sổ."]);
    expect(within(panel).getByText("Tạo phiếu").tagName).toBe("B");
    expect(within(panel).getByText(/Chưa chắc thì/u)).toBeTruthy();
    expect(within(panel).getByText("Phiếu đã ghi sổ không sửa được.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "? Hướng dẫn" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("chọn việc khác đổi các bước; việc không có mẹo thì không có ô mẹo", () => {
    renderHeader(GUIDE);
    fireEvent.click(screen.getByRole("button", { name: "? Hướng dẫn" }));
    fireEvent.click(screen.getByRole("radio", { name: "Chuyển kho" }));
    const panel = screen.getByRole("complementary");
    expect(
      within(panel)
        .getAllByRole("listitem")
        .map((s) => s.textContent),
    ).toEqual(["Chọn kho đi và kho đến."]);
    expect(within(panel).queryByText(/Chưa chắc thì/u)).toBeNull();
  });

  it("đóng bằng ✕, bằng Esc, bằng bấm lại nút; không phải hộp thoại; mở thì trang chừa chỗ (ui-guide-open)", () => {
    renderHeader(GUIDE);
    const open = screen.getByRole("button", { name: "? Hướng dẫn" });
    fireEvent.click(open);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.documentElement.classList.contains("ui-guide-open")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Đóng hướng dẫn" }));
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(document.documentElement.classList.contains("ui-guide-open")).toBe(false);
    fireEvent.click(open);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("complementary")).toBeNull();
    fireEvent.click(open);
    fireEvent.click(open);
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("một việc thì không có nút chọn việc; màn không có hướng dẫn thì không có nút", () => {
    renderHeader({ screen: "Kiểm kho", tasks: [{ label: "Kiểm", steps: ["Bắt đầu."] }] });
    fireEvent.click(screen.getByRole("button", { name: "? Hướng dẫn" }));
    expect(screen.queryByRole("radiogroup")).toBeNull();
    cleanup();
    renderHeader();
    expect(screen.queryByRole("button", { name: "? Hướng dẫn" })).toBeNull();
  });
});
