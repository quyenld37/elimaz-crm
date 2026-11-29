// @vitest-environment jsdom
// Tổng quan, phần thêm của Task 591 (mockup ux-2911/man-chinh.html mục 2): biểu đồ doanh số theo giờ (hôm nay so hôm qua),
// khối "Bán chạy hôm nay" có ảnh, số còn bán được và còn bán theo size. API Task 587.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  BEST_TODAY,
  DASH,
  DASH_HOURS,
  INVENTORY_OWNER,
  LONG_PRODUCT,
  WH_ID,
  fakeReports,
  hoursOf,
  installFakeNow,
  renderDashboard,
} from "./reportsTestkit";

installFakeNow();

const chart = async () => screen.findByRole("img", { name: /^Biểu đồ doanh số theo giờ/ });
const pointsOf = (svg: HTMLElement, series: string) =>
  (svg.querySelector(`[data-series="${series}"]`)?.getAttribute("points") ?? "").split(" ").filter((p) => p !== "");
const bestGets = (f: { gets: string[] }) => f.gets.filter((g) => g.startsWith("/api/v1/reports/sales/best-sellers"));
const asQuery = (get: string | undefined) => new URLSearchParams((get ?? "").split("?")[1] ?? "");

describe("Dashboard — biểu đồ doanh số theo giờ", () => {
  it("hôm nay: đường hôm nay dừng ở giờ hiện tại (14h → 15 điểm), đường hôm qua đủ 24 điểm, chú thích và tổng hai ngày", async () => {
    renderDashboard(fakeReports({ dashboard: DASH_HOURS }));
    const svg = await chart();
    expect(svg.getAttribute("aria-label")).toBe(
      "Biểu đồ doanh số theo giờ: hôm nay 1.910.000 ₫ (đến 14h), hôm qua 1.618.000 ₫; giờ cao nhất hôm nay 10h",
    );
    expect(pointsOf(svg, "today")).toHaveLength(15);
    expect(pointsOf(svg, "previous")).toHaveLength(24);
    expect(screen.getByText(/— hôm nay/)).toBeTruthy();
    expect(screen.getByText(/┄ hôm qua/)).toBeTruthy();
  });

  it("xem ngày hôm qua: đường ngày đó đủ 24 giờ, chú thích ngày này và ngày trước", async () => {
    renderDashboard(fakeReports({ dashboard: DASH_HOURS }), "/bao-cao/tong-quan?ky=yesterday");
    const svg = await chart();
    expect(pointsOf(svg, "today")).toHaveLength(24);
    expect(svg.getAttribute("aria-label")).toContain("ngày này");
    expect(screen.getByText(/┄ ngày trước/)).toBeTruthy();
  });

  it("thiếu previous: chỉ một đường; không phát sinh số NaN", async () => {
    renderDashboard(fakeReports({ dashboard: { ...DASH_HOURS, previous: undefined } }));
    const svg = await chart();
    expect(svg.querySelector('[data-series="previous"]')).toBeNull();
    expect(svg.innerHTML).not.toContain("NaN");
  });

  it("cả ngày không có đơn: vẽ trục, đường phẳng ở 0, không NaN", async () => {
    renderDashboard(fakeReports({ dashboard: { ...DASH_HOURS, byHour: hoursOf({}), previous: undefined } }));
    const svg = await chart();
    expect(pointsOf(svg, "today")).toHaveLength(15);
    expect(svg.innerHTML).not.toContain("NaN");
  });

  it("kỳ 7 ngày: không có biểu đồ giờ (máy chủ không trả byHour), vẫn có bảng Theo ngày", async () => {
    const f = fakeReports({
      dashboard: {
        ...DASH,
        byDay: [
          {
            day: "2026-11-27",
            active: { orders: 7, goodsAmount: 1910000, shippingFeeCharged: 0 },
            delivered: { orders: 0, goodsAmount: 0, shippingFeeCharged: 0 },
          },
        ],
      },
    });
    renderDashboard(f, "/bao-cao/tong-quan?ky=7d");
    await screen.findByRole("table", { name: "Theo ngày" });
    expect(screen.queryByRole("img", { name: /^Biểu đồ doanh số theo giờ/ })).toBeNull();
  });
});

describe("Dashboard — Bán chạy hôm nay", () => {
  const table = async () => screen.findByRole("table", { name: "Bán chạy hôm nay" });
  const rowOf = (name: string | RegExp) => {
    const r = within(screen.getByRole("table", { name: "Bán chạy hôm nay" }))
      .getByText(name)
      .closest("tr");
    if (r === null) throw new Error("thiếu dòng");
    return r;
  };

  it("gọi bán chạy mức mẫu, 5 dòng, kỳ hôm nay, kho đang hoạt động đầu tiên; size từ listProducts cùng kho", async () => {
    const f = fakeReports({ grants: INVENTORY_OWNER, dashboard: DASH_HOURS });
    renderDashboard(f);
    await table();
    const q = asQuery(bestGets(f)[0]);
    expect(Object.fromEntries(q)).toEqual({
      from: "2026-11-27",
      to: "2026-11-27",
      level: "product",
      limit: "5",
      warehouseId: WH_ID,
    });
    const pq = asQuery(f.gets.find((g) => g.startsWith("/api/v1/catalog/products")));
    expect(pq.get("warehouseId")).toBe(WH_ID);
    expect(pq.get("limit")).toBe("200");
  });

  it("dòng có ảnh, đã bán, doanh số, còn bán được; còn ≤ 2 hoặc âm thì đỏ; tên 100+ ký tự cắt, đủ tên ở title", async () => {
    renderDashboard(fakeReports({ grants: INVENTORY_OWNER, dashboard: DASH_HOURS }));
    await table();
    const first = rowOf(LONG_PRODUCT);
    expect(within(first).getByRole("img", { name: LONG_PRODUCT }).getAttribute("src")).toBe(
      "https://img.example.test/p1.jpg",
    );
    expect(first.querySelector(".nm")?.getAttribute("title")).toBe(LONG_PRODUCT);
    expect(within(first).getByText("1.520.000 ₫")).toBeTruthy();
    const stock = first.querySelector("td:last-child .avail");
    expect(stock?.textContent).toBe("46");
    expect(stock?.className).not.toContain("is-low");
    const low = rowOf("Áo sơ mi lụa cổ đức tay dài").querySelector("td:last-child .avail");
    expect(low?.textContent).toBe("2");
    expect(low?.className).toContain("is-low");
    const neg = rowOf("Quần ống rộng");
    expect(neg.querySelector("td:last-child .avail")?.textContent).toBe("−3");
    expect(neg.querySelector("td:last-child .avail")?.className).toContain("is-low");
    // Ảnh bị mất: khung "chưa có ảnh", không ảnh vỡ.
    expect(within(neg).getByRole("img", { name: "Quần ống rộng (chưa có ảnh)" })).toBeTruthy();
  });

  it("cột Size còn bán được: mỗi size một chip; ≤ 2 viền đỏ, ≤ 0 gạch; mẫu không có trong danh sách size thì —", async () => {
    renderDashboard(fakeReports({ grants: INVENTORY_OWNER, dashboard: DASH_HOURS }));
    await table();
    expect(screen.getByRole("columnheader", { name: "Size còn bán được" })).toBeTruthy();
    const chips = (name: string) =>
      Array.from(rowOf(name).querySelectorAll(".top-size"), (c) => [c.textContent, c.className]);
    await waitFor(() => {
      expect(rowOf(LONG_PRODUCT).querySelectorAll(".top-size").length).toBe(3);
    });
    expect(chips(LONG_PRODUCT)).toEqual([
      ["S 10", "top-size"],
      ["M 30", "top-size"],
      ["L 6", "top-size"],
    ]);
    expect(chips("Áo sơ mi lụa cổ đức tay dài")).toEqual([
      ["S 0", "top-size is-out"],
      ["M 2", "top-size is-low"],
    ]);
    expect(rowOf("Quần ống rộng").querySelectorAll(".top-size").length).toBe(0);
    expect(within(rowOf("Quần ống rộng")).getByText("—", { selector: ".muted" })).toBeTruthy();
  });

  it("không có quyền đọc kho: không gọi kho, không gọi listProducts, không cột 'Còn bán được'", async () => {
    const f = fakeReports({ dashboard: DASH_HOURS });
    renderDashboard(f);
    await table();
    expect(screen.queryByRole("columnheader", { name: "Còn bán được" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Size còn bán được" })).toBeNull();
    expect(asQuery(bestGets(f)[0]).has("warehouseId")).toBe(false);
    expect(f.gets.some((g) => g.startsWith("/api/v1/catalog/products"))).toBe(false);
    expect(screen.getByRole("columnheader", { name: "Đã bán" })).toBeTruthy();
  });

  it("kỳ hôm qua: tiêu đề 'Bán chạy hôm qua'; kỳ 7 ngày: không có khối và không gọi bán chạy", async () => {
    const f = fakeReports({ dashboard: DASH_HOURS });
    renderDashboard(f, "/bao-cao/tong-quan?ky=yesterday");
    await screen.findByRole("table", { name: "Bán chạy hôm qua" });
    cleanup();
    const g = fakeReports();
    renderDashboard(g, "/bao-cao/tong-quan?ky=7d");
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(screen.queryByText(/^Bán chạy/)).toBeNull();
    expect(bestGets(g)).toHaveLength(0);
  });

  it("chưa bán mẫu nào: câu trống; lỗi 500: Notice có Thử lại, số tổng quan vẫn hiện; Thử lại tải được", async () => {
    const f = fakeReports({ best: [] });
    renderDashboard(f);
    expect(await screen.findByText("Chưa bán sản phẩm nào hôm nay")).toBeTruthy();
    cleanup();
    const g = fakeReports({ best: null });
    renderDashboard(g);
    await screen.findByText("Không tải được bán chạy");
    expect(screen.getByRole("link", { name: /^Đơn lên/ })).toBeTruthy();
    g.best = BEST_TODAY;
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() => {
      expect(screen.getByRole("table", { name: "Bán chạy hôm nay" })).toBeTruthy();
    });
  });

  it("kho chưa tải xong thì chưa gọi bán chạy (một lần gọi có kho, không phải hai lần)", async () => {
    const f = fakeReports({ grants: INVENTORY_OWNER, dashboard: DASH_HOURS });
    renderDashboard(f);
    await table();
    expect(bestGets(f)).toHaveLength(1);
  });
});
