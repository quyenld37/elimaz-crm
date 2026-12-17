import { tipOf } from "../../ui/tipTestkit";
// @vitest-environment jsdom
// Tổng quan, phần thêm của Task 591 và Task 700 (mockup ux-1612/src/tong-quan.html): biểu đồ cột doanh số theo giờ (hôm
// nay so hôm qua), ba thẻ dưới: Bán chạy hôm nay, Sắp hết đang bán chạy, Khách đáng chú ý. API Task 587.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  BEST_TODAY,
  DASH,
  DASH_HOURS,
  FULL_OWNER,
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
const barsOf = (svg: HTMLElement, series: string) => svg.querySelectorAll(`[data-series="${series}"] rect`);
const bestGets = (f: { gets: string[] }) => f.gets.filter((g) => g.startsWith("/api/v1/reports/sales/best-sellers"));
const asQuery = (get: string | undefined) => new URLSearchParams((get ?? "").split("?")[1] ?? "");

describe("Dashboard — biểu đồ doanh số theo giờ (cột, Task 700)", () => {
  it("hôm nay: cột hôm nay dừng ở giờ hiện tại (14h → 15 cột), hôm qua đủ 24 cột, chú thích, tổng và giờ cao điểm", async () => {
    renderDashboard(fakeReports({ dashboard: DASH_HOURS }));
    const svg = await chart();
    expect(svg.getAttribute("aria-label")).toBe(
      "Biểu đồ doanh số theo giờ: hôm nay 1.910.000 ₫ (đến 14h), hôm qua 1.618.000 ₫; giờ cao nhất hôm nay 10h",
    );
    expect(barsOf(svg, "today")).toHaveLength(15);
    expect(barsOf(svg, "previous")).toHaveLength(24);
    const box = owner(svg.parentElement);
    expect(within(box).getByText("hôm nay")).toBeTruthy();
    expect(within(box).getByText("hôm qua")).toBeTruthy();
    expect(within(box).getByText(/^Cao điểm 10–11h · \d+% doanh số hôm nay$/)).toBeTruthy();
  });

  it("xem ngày hôm qua: cột ngày đó đủ 24 giờ, chú thích ngày này và ngày trước", async () => {
    renderDashboard(fakeReports({ dashboard: DASH_HOURS }), "/bao-cao/tong-quan?ky=yesterday");
    const svg = await chart();
    expect(barsOf(svg, "today")).toHaveLength(24);
    expect(svg.getAttribute("aria-label")).toContain("ngày này");
    expect(screen.getByText("ngày trước")).toBeTruthy();
  });

  it("thiếu previous: chỉ một dãy cột; không phát sinh số NaN", async () => {
    renderDashboard(fakeReports({ dashboard: { ...DASH_HOURS, previous: undefined } }));
    const svg = await chart();
    expect(svg.querySelector('[data-series="previous"]')).toBeNull();
    expect(svg.innerHTML).not.toContain("NaN");
  });

  it("cả ngày không có đơn: vẽ trục, cột cao 0, không NaN, không dòng cao điểm", async () => {
    renderDashboard(fakeReports({ dashboard: { ...DASH_HOURS, byHour: hoursOf({}), previous: undefined } }));
    const svg = await chart();
    const bars = barsOf(svg, "today");
    expect(bars).toHaveLength(15);
    expect(Array.from(bars, (b) => b.getAttribute("height"))).toEqual(Array(15).fill("0.0"));
    expect(svg.innerHTML).not.toContain("NaN");
    expect(screen.queryByText(/^Cao điểm/)).toBeNull();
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

function owner(el: HTMLElement | null): HTMLElement {
  if (el === null) throw new Error("thiếu phần tử cha");
  return el;
}

describe("Dashboard — thẻ Bán chạy hôm nay (Task 700)", () => {
  const list = async () => screen.findByRole("list", { name: "Bán chạy hôm nay" });

  it("gọi bán chạy mức mẫu, 5 dòng, kỳ hôm nay, không cần kho; liên kết Xem báo cáo giữ ngày", async () => {
    const f = fakeReports({ dashboard: DASH_HOURS });
    renderDashboard(f);
    await list();
    expect(Object.fromEntries(asQuery(bestGets(f)[0]))).toEqual({
      from: "2026-11-27",
      to: "2026-11-27",
      level: "product",
      limit: "5",
    });
    expect(screen.getByRole("link", { name: "Xem báo cáo" }).getAttribute("href")).toBe(
      "/bao-cao/ban-chay?ky=custom&tu=2026-11-27&den=2026-11-27&xem=product",
    );
  });

  it("mỗi dòng: hạng (hạng 1 tô chàm), ảnh, tên cắt '…' có đủ tên ở title, số cái, doanh số gọn có số đủ ở title", async () => {
    renderDashboard(fakeReports({ dashboard: DASH_HOURS }));
    const ol = await list();
    const rows = within(ol).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    const first = owner(rows[0] ?? null);
    expect(first.querySelector(".dash-rank")?.className).toContain("is-first");
    expect(within(first).getByRole("img", { name: LONG_PRODUCT }).getAttribute("src")).toBe(
      "https://img.example.test/p1.jpg",
    );
    expect(tipOf(first.querySelector(".nm"))).toBe(LONG_PRODUCT);
    expect(within(first).getByText("4 cái")).toBeTruthy();
    expect(tipOf(within(first).getByText("1,5tr"))).toBe("1.520.000 ₫");
    // Ảnh bị mất: khung "chưa có ảnh", không ảnh vỡ.
    expect(within(owner(rows[2] ?? null)).getByRole("img", { name: "Quần ống rộng (chưa có ảnh)" })).toBeTruthy();
  });

  it("kỳ hôm qua: tiêu đề 'Bán chạy hôm qua'; kỳ 7 ngày: không có khối và không gọi bán chạy", async () => {
    const f = fakeReports({ dashboard: DASH_HOURS });
    renderDashboard(f, "/bao-cao/tong-quan?ky=yesterday");
    await screen.findByRole("list", { name: "Bán chạy hôm qua" });
    cleanup();
    const g = fakeReports();
    renderDashboard(g, "/bao-cao/tong-quan?ky=7d");
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(screen.queryByText(/^Bán chạy/)).toBeNull();
    expect(bestGets(g)).toHaveLength(0);
  });

  it("chưa bán mẫu nào: câu trống; lỗi 500: Thử lại, số tổng quan vẫn hiện; Thử lại tải được", async () => {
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
      expect(screen.getByRole("list", { name: "Bán chạy hôm nay" })).toBeTruthy();
    });
  });
});

/** Mã bán trong 7 ngày: tồn 2 bán 14 (1 ngày), tồn 0, tồn −1 (thiếu), tồn 30 bán 3 (đủ bán lâu). */
const SKU_WEEK = [
  { ...row(1, "Đầm suông cổ vuông", 14, 2), color: "Đen", size: "M" },
  { ...row(2, "Áo sơ mi lụa", 9, 0), color: "Trắng", size: "S" },
  { ...row(3, "Chân váy xếp ly", 3, -1), color: "Be", size: "L" },
  { ...row(4, "Quần ống rộng", 3, 30), color: "", size: "" },
];
function row(n: number, name: string, quantity: number, available: number) {
  return {
    productId: `p${String(n)}`,
    variantId: `v${String(n)}`,
    name,
    quantity,
    orders: quantity,
    goodsAmount: quantity * 100000,
    returnedQuantity: 0,
    available,
  };
}

describe("Dashboard — Sắp hết, đang bán chạy (Task 700)", () => {
  const list = async () => screen.findByRole("list", { name: "Sắp hết, đang bán chạy" });

  it("gọi bán chạy mức SKU 7 ngày tới hôm nay ở kho đang hoạt động đầu tiên; chỉ mã đủ bán dưới 3 ngày, ít ngày trước", async () => {
    const f = fakeReports({ grants: INVENTORY_OWNER, dashboard: DASH_HOURS, best: SKU_WEEK });
    renderDashboard(f);
    const ul = await list();
    const q = asQuery(bestGets(f).find((g) => asQuery(g).get("level") === "sku"));
    expect(Object.fromEntries(q)).toEqual({
      from: "2026-11-21",
      to: "2026-11-27",
      level: "sku",
      limit: "50",
      warehouseId: WH_ID,
    });
    const items = within(ul)
      .getAllByRole("listitem")
      .map((li) => [
        li.querySelector(".nm")?.textContent,
        li.querySelector(".ui-chip")?.textContent ?? li.lastElementChild?.textContent,
      ]);
    expect(items).toEqual([
      ["Áo sơ mi lụa · Trắng · S", "hết"],
      ["Chân váy xếp ly · Be · L", "thiếu 1"],
      ["Đầm suông cổ vuông · Đen · M", "còn 2"],
    ]);
    expect(within(ul).getByText("bán 14 cái / 7 ngày")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Tồn kho" }).getAttribute("href")).toBe("/kho/ton");
  });

  it("không có quyền đọc kho: không có khối, không gọi kho", async () => {
    const f = fakeReports({ dashboard: DASH_HOURS, best: SKU_WEEK });
    renderDashboard(f);
    await screen.findByRole("list", { name: "Bán chạy hôm nay" });
    expect(screen.queryByRole("region", { name: "Sắp hết, đang bán chạy" })).toBeNull();
    expect(bestGets(f).some((g) => asQuery(g).get("level") === "sku")).toBe(false);
  });

  it("không mã nào sắp hết: câu trống; xem hôm qua: không có khối (số hiện tại)", async () => {
    renderDashboard(
      fakeReports({ grants: INVENTORY_OWNER, dashboard: DASH_HOURS, best: [SKU_WEEK[3] ?? row(9, "x", 1, 99)] }),
    );
    expect(await screen.findByText("Không có mẫu bán chạy sắp hết")).toBeTruthy();
    cleanup();
    renderDashboard(fakeReports({ grants: INVENTORY_OWNER, dashboard: DASH_HOURS }), "/bao-cao/tong-quan?ky=yesterday");
    await screen.findByRole("list", { name: "Bán chạy hôm qua" });
    expect(screen.queryByRole("region", { name: "Sắp hết, đang bán chạy" })).toBeNull();
  });
});

describe("Dashboard — Khách đáng chú ý (Task 700)", () => {
  const LAPSED = {
    id: "c-lapsed",
    code: "KH0001",
    fullName: "Trần Minh Anh",
    phones: ["0912000111"],
    stats: {
      orderCount: 14,
      deliveredCount: 12,
      returnedCount: 1,
      totalSpent: 12_400_000,
      lastOrderAt: "2026-09-28T07:00:00Z",
      returnRateBp: 769,
    },
  };

  it("sinh nhật hôm nay (birthdayIn 0) có tờ lịch, khách Lâu không mua chi nhiều nhất; mỗi tên mở hồ sơ khách", async () => {
    const f = fakeReports({
      grants: FULL_OWNER,
      dashboard: DASH_HOURS,
      birthdays: [birthday("SN0412", 0, "Nguyễn Thu Hà"), birthday("SN0413", 1, "Phạm Yến Nhi")],
      lapsed: [LAPSED],
    });
    renderDashboard(f);
    const ul = await screen.findByRole("list", { name: "Khách đáng chú ý" });
    const items = within(ul).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(
      within(owner(items[0] ?? null))
        .getByRole("link", { name: "Nguyễn Thu Hà" })
        .getAttribute("href"),
    ).toBe("/khach/c-SN0412");
    expect(within(owner(items[0] ?? null)).getByText("sinh nhật hôm nay · mã SN0412")).toBeTruthy();
    expect(
      within(owner(items[1] ?? null)).getByText("lâu không mua · 60 ngày chưa mua · từng chi 12,4tr"),
    ).toBeTruthy();
    expect(asQuery(f.gets.find((g) => g.startsWith("/api/v1/customers")))).toEqual(
      new URLSearchParams({ segment: "lapsed", sort: "total_spent", limit: "1" }),
    );
  });

  it("lỗi tải khách (500): báo lỗi có Thử lại, không vẽ như 'Chưa có khách' (bẫy Task 48)", async () => {
    renderDashboard(fakeReports({ grants: FULL_OWNER, dashboard: DASH_HOURS, lapsed: null }));
    const box = await screen.findByRole("region", { name: "Khách đáng chú ý" });
    expect(await within(box).findByText("Không tải được khách đáng chú ý")).toBeTruthy();
    expect(within(box).queryByText("Chưa có khách cần chú ý")).toBeNull();
    expect(within(box).getByRole("button", { name: "Thử lại" })).toBeTruthy();
  });

  it("không ai: câu trống; không có quyền quà sinh nhật lẫn khách: không có khối", async () => {
    renderDashboard(fakeReports({ grants: FULL_OWNER, dashboard: DASH_HOURS }));
    expect(await screen.findByText("Chưa có khách cần chú ý")).toBeTruthy();
    cleanup();
    renderDashboard(fakeReports({ dashboard: DASH_HOURS }));
    await screen.findByRole("list", { name: "Bán chạy hôm nay" });
    expect(screen.queryByRole("region", { name: "Khách đáng chú ý" })).toBeNull();
  });
});

function birthday(code: string, birthdayIn: number, fullName: string) {
  return {
    customerId: `c-${code}`,
    code,
    fullName,
    phone: "0912345678",
    day: 27,
    month: 11,
    zalo: false,
    mail: false,
    amount: 50000,
    minOrder: 300000,
    validFrom: "2026-11-20T00:00:00Z",
    validTo: "2026-12-04T00:00:00Z",
    birthdayIn,
  };
}
