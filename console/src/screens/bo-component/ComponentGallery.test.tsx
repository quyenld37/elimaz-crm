// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { STATUS_TONE, ToastHost, clearToasts } from "../../ui";
import { ComponentGallery } from "./ComponentGallery";

afterEach(() => {
  act(() => {
    clearToasts();
  });
  cleanup();
});

describe("trang Bộ component", () => {
  it("vẽ đủ 7 mục và mọi trạng thái của bảng tông (mỗi lĩnh vực một tiêu đề)", () => {
    render(
      <MemoryRouter>
        <ComponentGallery />
      </MemoryRouter>,
    );
    for (const h of [
      "1. Nút",
      "2. Ô nhập",
      "3. Hiển thị",
      "4. Bảng",
      "5. Thông báo",
      "7. Trạng thái của cả trang",
      "8. Khung trang",
    ]) {
      expect(screen.getByRole("heading", { name: h })).toBeTruthy();
    }
    const total = Object.values(STATUS_TONE).reduce((n, t) => n + Object.keys(t).length, 0);
    expect(total).toBeGreaterThan(50);
    // "delivery_failed" có ở đơn và vận đơn, cùng tông danger.
    expect(screen.getAllByText("delivery_failed", { selector: ".ui-chip-danger" })).toHaveLength(2);
  });

  it("nút Toast Hoàn tác hiện thông báo có Hoàn tác, bấm thì ra thông báo mới", async () => {
    render(
      <MemoryRouter>
        <ComponentGallery />
        <ToastHost />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Toast Hoàn tác" }));
    // Toast là Sonner (Task 704): hiện sau một nhịp.
    fireEvent.click(await screen.findByRole("button", { name: "Hoàn tác" }));
    expect(await screen.findByText("Đã hoàn tác")).toBeTruthy();
  });

  it("mẫu Form (Task 634): bấm Lưu khi còn trống báo 'Còn 2 ô cần sửa', không gửi", () => {
    Element.prototype.scrollIntoView = () => undefined;
    render(
      <MemoryRouter>
        <ComponentGallery />
        <ToastHost />
      </MemoryRouter>,
    );
    const form = screen.getByRole("form", { name: "Mẫu form thêm nhà cung cấp" });
    fireEvent.submit(form);
    expect(screen.getByText("Còn 2 ô cần sửa. Đã cuộn tới ô đầu tiên.")).toBeTruthy();
    expect(screen.queryByText(/Đã thêm nhà cung cấp/u)).toBeNull();
  });
});

describe("trang Bộ component: phần Task 646", () => {
  it("bấm dòng bảng mẫu mở chi tiết; thanh lọc có ô chọn kỳ; có thanh nhận/hoàn; BulkBar có ⋯ cho điện thoại", async () => {
    render(
      <MemoryRouter>
        <ComponentGallery />
        <ToastHost />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText("Áo sơ mi lụa cổ đức tay dài"));
    expect(await screen.findByText("Mở AO0456")).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Kỳ" }).closest(".ui-fb-extra")).not.toBeNull();
    expect(screen.getByText("Nhận 9 · hoàn 2 (18,18%)")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Nhận 21 · hoàn 1 (4,54%)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Thao tác khác cho 2 mẫu" })).toBeTruthy();
  });
});

describe("trang Bộ component: phần Task 684 (ux-1212)", () => {
  it("BulkBar chỉ hiện việc làm được và ghi k/n; có khung báo kết quả; khung làm việc mở, đi tới, tự mở mục kế", () => {
    render(
      <MemoryRouter>
        <ComponentGallery />
        <ToastHost />
      </MemoryRouter>,
    );
    const bulk = screen.getByRole("region", { name: "Thao tác hàng loạt" });
    expect(within(bulk).getByRole("button", { name: "Ngừng bán 1/2" })).toBeTruthy();
    expect(screen.getByText("Đã gửi SPX 2 đơn. 1 đơn chưa rõ kết quả.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mở DH0000017" }));
    const panel = screen.getByRole("complementary", { name: "DH0000017" });
    expect(panel.textContent).toContain("2/3 trong Xác nhận");
    fireEvent.click(within(panel).getByRole("button", { name: "Xác nhận đơn" }));
    expect(screen.getByRole("complementary", { name: "DH0000016" })).toBeTruthy();
  });
});
