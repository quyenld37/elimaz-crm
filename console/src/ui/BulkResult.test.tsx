// @vitest-environment jsdom
// Khung báo kết quả làm nhiều mục (ux-1212 c-dong-goi; yêu cầu 2026-12-12 ca 2, 3, 11): một dòng tóm tắt, danh sách mục
// chưa được kèm lý do, mã mục bấm mở được; không có chữ "tải lại".
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BulkResult } from "./BulkResult";

afterEach(cleanup);

describe("BulkResult", () => {
  it("ca 2: làm xong hết: một dòng tóm tắt tông xanh, không có danh sách; Đóng gọi onClose", () => {
    const close = vi.fn();
    const { container } = render(<BulkResult done="Đã xác nhận 2 đơn." noun="đơn" problems={[]} onClose={close} />);
    const box = screen.getByRole("status");
    expect(box.textContent).toContain("Đã xác nhận 2 đơn.");
    expect(container.querySelector(".ui-bres-ok")).not.toBeNull();
    expect(within(box).queryByRole("list")).toBeNull();
    fireEvent.click(within(box).getByRole("button", { name: "Đóng" }));
    expect(close).toHaveBeenCalled();
  });

  it("ca 3, 11: có mục chưa được: tóm tắt + số mục chưa được; từng mục mã (bấm mở) + lý do; không có chữ 'tải lại'", () => {
    const open = vi.fn();
    render(
      <BulkResult
        done="Đã xác nhận 1 đơn."
        noun="đơn"
        problems={[
          { key: "o2", code: "DH0001235", reason: "Đơn vừa đổi ở chỗ khác." },
          { key: "o3", code: "DH0001237", reason: "SPX chưa trả lời.", pending: true },
        ]}
        onOpen={open}
        onClose={() => undefined}
      />,
    );
    const box = screen.getByRole("status");
    expect(box.textContent).toContain("Đã xác nhận 1 đơn.");
    expect(box.textContent).toContain("1 đơn chưa làm được.");
    expect(box.textContent).toContain("1 đơn chưa rõ kết quả.");
    const items = within(box).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain("Đơn vừa đổi ở chỗ khác.");
    expect(box.textContent.toLowerCase()).not.toContain("tải lại");
    fireEvent.click(within(box).getByRole("button", { name: "DH0001235" }));
    expect(open).toHaveBeenCalledWith("o2");
  });

  it("lỗi chung của cả lần làm (general): mã không thành nút bấm", () => {
    render(
      <BulkResult
        done={null}
        noun="đơn"
        problems={[{ key: "pack", code: "Đóng gói", reason: "Mất kết nối.", general: true }]}
        onOpen={() => undefined}
        onClose={() => undefined}
      />,
    );
    const box = screen.getByRole("status");
    expect(within(box).queryByRole("button", { name: "Đóng gói" })).toBeNull();
    expect(box.textContent).toContain("Mất kết nối.");
  });
});
