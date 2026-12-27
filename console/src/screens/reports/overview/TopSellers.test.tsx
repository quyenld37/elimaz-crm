// @vitest-environment jsdom
// Thiếu quyền "Báo cáo doanh thu": bảng bán chạy vẫn có, không có số tiền nào.
import { cleanup, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderScreens, reply } from "../../../app/screenTestkit";
import { TopSellers } from "./TopSellers";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sums = { sold: 5, returned: 1, soldAmount: 0, returnedAmount: 0, discount: 0, revenue: 1_234_000 };

it.each([
  ["có quyền thì có cột Doanh thu", true],
  ["không có quyền thì ẩn cả cột lẫn số", false],
])("%s", async (_, revenue) => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(reply({ rows: [{ productId: "p1", sku: "A-1", name: "Áo", sums }] }))),
  );
  renderScreens([], "/x", [{ path: "/x", element: <TopSellers canOpen={false} revenue={revenue} /> }]);
  // Bảng máy tính và danh sách điện thoại cùng nằm trong trang, CSS chọn một.
  expect(await screen.findAllByText("Áo")).toHaveLength(2);
  expect(screen.queryByRole("columnheader", { name: "Doanh thu" }) !== null).toBe(revenue);
  expect(screen.queryAllByText(/1\.234\.000/u)).toHaveLength(revenue ? 2 : 0);
});
