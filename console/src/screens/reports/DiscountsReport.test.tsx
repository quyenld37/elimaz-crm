import { findTip } from "../../ui/tipTestkit";
// @vitest-environment jsdom
// Báo cáo chiết khấu /bao-cao/chiet-khau (Task 578): số do máy chủ trả (tỷ lệ làm tròn xuống), chiến dịch đã xóa, tên
// dài, kỳ rỗng, dạng kết quả lạ, lỗi máy chủ, xuất Excel.
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { isDiscountsReport } from "./salesTables";
import { DISCOUNTS, exportExcel, fakeSales, installFakeNow, renderSales } from "./salesTablesTestkit";

installFakeNow();

const PATH = "/bao-cao/chiet-khau?ky=7d";
const gets = (f: { gets: string[] }) => f.gets.filter((g) => g.startsWith("/api/v1/reports/sales/discounts?"));
const table = () => within(screen.getByRole("table", { name: "Chiết khấu" }));
const rowOf = (text: string): HTMLElement => {
  const cell = table().getByText(text);
  return cell.closest("tr") ?? cell;
};

describe("DiscountsReport", () => {
  it("gọi đúng kỳ; mã Tết 10% 10,00%; chiến dịch; giảm tay; dòng Tổng 11,81%", async () => {
    const f = fakeSales();
    renderSales(f, PATH);
    await screen.findByRole("table", { name: "Chiết khấu" });
    expect(gets(f)).toEqual(["/api/v1/reports/sales/discounts?from=2026-11-21&to=2026-11-27"]);
    const tet = rowOf("TET10");
    expect(within(tet).getByText("Tết 10%")).toBeTruthy();
    expect(within(tet).getByText("10,00%")).toBeTruthy();
    expect(within(tet).getByText("50.000 ₫")).toBeTruthy();
    expect(within(rowOf("Cuối tuần")).getByText("8,00%")).toBeTruthy();
    expect(within(rowOf("Giảm tay và giảm khác")).getByText("3,33%")).toBeTruthy();
    const total = rowOf("Tổng cả kỳ");
    expect(within(total).getByText("11,81%")).toBeTruthy();
    expect(within(total).getByText("130.000 ₫")).toBeTruthy();
    expect(within(total).getByText("1.100.000 ₫")).toBeTruthy();
    expect(screen.getByText(/trên 5 đơn có giảm/)).toBeTruthy();
  });

  it("chiến dịch đã xóa hiện 'Chiến dịch đã xóa'; tên mã dài có title đủ tên", async () => {
    const long = "Mã ưu đãi tri ân khách hàng thân thiết dịp cuối năm cho mọi đơn từ hai triệu đồng";
    const rows = DISCOUNTS.rows.map((r) => (r.key === "TET10" ? { ...r, name: long } : r));
    renderSales(fakeSales({ discounts: { ...DISCOUNTS, rows } }), PATH);
    await screen.findByRole("table", { name: "Chiết khấu" });
    expect(table().getByText("Chiến dịch đã xóa")).toBeTruthy();
    const nm = findTip(long, screen.getByRole("table", { name: "Chiết khấu" }));
    expect(nm.className).toContain("nm");
    expect(nm.closest(".ui-dt-scroll")).not.toBeNull();
  });

  it("kỳ không có đơn giảm: thông báo rỗng, không bảng", async () => {
    const empty = {
      ...DISCOUNTS,
      rows: [],
      totals: { orders: 0, discountedOrders: 0, goods: 0, discount: 0, rateBp: null, avgDiscount: null },
    };
    renderSales(fakeSales({ discounts: empty }), PATH);
    await screen.findByText("Chưa có đơn nào giảm giá trong kỳ");
    expect(screen.queryByRole("table", { name: "Chiết khấu" })).toBeNull();
  });

  it("tỷ lệ null hiện '—'", async () => {
    const rows = DISCOUNTS.rows.map((r) => (r.kind === "manual" ? { ...r, rateBp: null, avgDiscount: null } : r));
    renderSales(fakeSales({ discounts: { ...DISCOUNTS, rows } }), PATH);
    await screen.findByRole("table", { name: "Chiết khấu" });
    expect(within(rowOf("Giảm tay và giảm khác")).getAllByText("—").length).toBeGreaterThan(0);
  });

  it("kết quả của lần chạy nền sai dạng bị từ chối (không vẽ số sai)", () => {
    expect(isDiscountsReport(DISCOUNTS)).toBe(true);
    expect(isDiscountsReport({ status: "ready", rows: "x" })).toBe(false);
    expect(isDiscountsReport({ ...DISCOUNTS, rows: [{ ...DISCOUNTS.rows[0], kind: "khac" }] })).toBe(false);
    expect(isDiscountsReport({ ...DISCOUNTS, totals: { ...DISCOUNTS.totals, discount: 1.5 } })).toBe(false);
    expect(isDiscountsReport({ ...DISCOUNTS, totals: undefined })).toBe(false);
  });

  it("Xuất Excel gửi báo cáo discounts cùng kỳ", async () => {
    const f = fakeSales();
    renderSales(f, PATH);
    await screen.findByRole("table", { name: "Chiết khấu" });
    const body = await exportExcel(f);
    expect(body).toMatchObject({
      report: "discounts",
      format: "xlsx",
      params: { from: "2026-11-21", to: "2026-11-27" },
    });
  });
});
