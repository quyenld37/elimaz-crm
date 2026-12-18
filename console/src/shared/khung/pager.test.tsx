// @vitest-environment jsdom
// Thanh phân trang chung (Task 716): chữ vị trí, luôn hiện, số dòng 25/50/100 nhớ theo màn.
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Pager, rangeText, usePageSize, type PagerProps } from "./pager";

const base: PagerProps = {
  page: 0,
  pageSize: 50,
  rowsOnPage: 50,
  hasNext: true,
  noun: "đơn",
  onPage: () => undefined,
  onPageSize: () => undefined,
};

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(cleanup);

describe("rangeText", () => {
  it("có tổng: 1–50 / 1.284 đơn; trang 3 cỡ 25: 51–75", () => {
    expect(rangeText({ ...base, total: 1284 })).toBe("1–50 / 1.284 đơn");
    expect(rangeText({ ...base, page: 2, pageSize: 25, rowsOnPage: 25, total: 1284 })).toBe("51–75 / 1.284 đơn");
  });

  it("chưa biết tổng: còn trang sau / trang cuối; trống: 0 đơn; một dòng", () => {
    expect(rangeText(base)).toBe("1–50 đơn · còn trang sau");
    expect(rangeText({ ...base, page: 1, rowsOnPage: 7, hasNext: false })).toBe("51–57 đơn");
    expect(rangeText({ ...base, rowsOnPage: 0, hasNext: false, total: 0 })).toBe("0 đơn");
    expect(rangeText({ ...base, rowsOnPage: 1, hasNext: false, total: 1 })).toBe("1–1 / 1 đơn");
  });
});

describe("rangeText: trang sau mà chưa có dòng (reviewer Task 716)", () => {
  it("trang 2 rỗng: không ra '51–50', nói rõ trang; có tổng thì giữ tổng", () => {
    expect(rangeText({ ...base, page: 1, rowsOnPage: 0, hasNext: false })).toBe("Trang 2 · 0 đơn");
    expect(rangeText({ ...base, page: 1, rowsOnPage: 0, hasNext: false, total: 1284 })).toBe("Trang 2 · 0 / 1.284 đơn");
  });

  it("đang tải: hiện 'Đang tải…', không hiện như danh sách rỗng", () => {
    render(<Pager {...base} page={1} rowsOnPage={0} busy />);
    expect(screen.getByText("Đang tải…")).toBeTruthy();
    expect(screen.queryByText(/0 đơn/u)).toBeNull();
  });
});

describe("Pager", () => {
  it("luôn hiện cả khi chỉ một trang; ‹ khóa ở trang đầu, › khóa khi hết trang", () => {
    render(<Pager {...base} rowsOnPage={3} hasNext={false} total={3} />);
    expect(screen.getByText("1–3 / 3 đơn")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Trang trước" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Trang sau" }).hasAttribute("disabled")).toBe(true);
  });

  it("bấm › gọi trang kế; đang tải thì khóa cả hai nút", () => {
    const onPage = vi.fn();
    const { rerender } = render(<Pager {...base} page={1} onPage={onPage} />);
    act(() => {
      screen.getByRole("button", { name: "Trang sau" }).click();
    });
    expect(onPage).toHaveBeenCalledWith(2);
    rerender(<Pager {...base} page={1} busy />);
    expect(screen.getByRole("button", { name: "Trang trước" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Trang sau" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("usePageSize", () => {
  it("mặc định 50; đổi thì nhớ theo từng màn, màn khác không ảnh hưởng", () => {
    const a = renderHook(() => usePageSize("don"));
    expect(a.result.current[0]).toBe(50);
    act(() => {
      a.result.current[1](100);
    });
    expect(a.result.current[0]).toBe(100);
    expect(renderHook(() => usePageSize("don")).result.current[0]).toBe(100);
    expect(renderHook(() => usePageSize("khach")).result.current[0]).toBe(50);
  });

  it("giá trị lạ trong máy (vd. 37) về 50", () => {
    window.localStorage.setItem("crm.soDong.don", "37");
    expect(renderHook(() => usePageSize("don")).result.current[0]).toBe(50);
  });
});
