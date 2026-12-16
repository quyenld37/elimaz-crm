// @vitest-environment jsdom
// Báo cáo đơn, phần thêm của Task 591 (mockup ux-2911/man-chinh.html mục 10): ô tóm tắt có so kỳ trước (▲▼), biểu đồ
// cột doanh số theo dòng của bảng. Kỳ trước = kỳ liền trước cùng độ dài, gọi lại cùng API (QĐ-591-a).
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SalesOrdersReport } from "../../api";
import {
  BACKGROUND,
  CARE_BY,
  fakeSales,
  installFakeNow,
  renderSales,
  type SalesTablesFake,
} from "./salesTablesTestkit";

installFakeNow();

const PATH = "/bao-cao/don";
const ordersGets = (f: { gets: string[] }) => f.gets.filter((g) => g.startsWith("/api/v1/reports/sales/orders?"));
const asQuery = (get: string | undefined) => new URLSearchParams((get ?? "").split("?")[1] ?? "");

/** Kỳ trước: 5 đơn lên, doanh số 1.600.000, 1 hủy, 4 thành công, 0 hoàn. */
const PREVIOUS: SalesOrdersReport = {
  ...CARE_BY,
  groupBy: "channel",
  period: { from: "2026-11-26", to: "2026-11-26" },
  rows: [],
  totals: {
    ...CARE_BY.totals,
    orders: 5,
    placed: 5,
    active: 4,
    cancelled: 1,
    goodsAmount: 1600000,
    delivered: 4,
    returned: 0,
  },
};

const withPrevious = (extra: Partial<SalesTablesFake> = {}) =>
  fakeSales({
    orders: (q) => (q.get("groupBy") === "channel" ? PREVIOUS : { ...CARE_BY, groupBy: q.get("groupBy") }),
    ...extra,
  });
const summary = async () => screen.findByRole("region", { name: "Tóm tắt kỳ" });
const tile = (s: HTMLElement, label: string) => {
  const t = within(within(s).getByRole("group", { name: "Số của kỳ" }))
    .getByText(label)
    .closest(".ui-stat");
  if (!(t instanceof HTMLElement)) throw new Error(`thiếu ô ${label}`);
  return t;
};

describe("OrdersReport — ô tóm tắt so kỳ trước", () => {
  it("Đơn lên 8 ▲60%, Doanh số ▲19%, Thành công ▼50%, Hoàn kỳ trước 0 không phần trăm; không còn ô Hủy (ô thứ năm trùng ý, đã có cột Hủy ở bảng)", async () => {
    renderSales(withPrevious(), PATH);
    const s = await summary();
    await within(s).findByText("▲ 60% so kỳ trước");
    expect(within(tile(s, "Đơn lên")).getByText("8")).toBeTruthy();
    expect(within(tile(s, "Doanh số")).getByText("1.910.000 ₫")).toBeTruthy();
    expect(within(tile(s, "Doanh số")).getByText("▲ 19% so kỳ trước")).toBeTruthy();
    expect(within(tile(s, "Thành công")).getByText("2")).toBeTruthy();
    expect(within(tile(s, "Thành công")).getByText("▼ 50% so kỳ trước")).toBeTruthy();
    expect(within(tile(s, "Hoàn")).getByText("1")).toBeTruthy();
    expect(within(tile(s, "Hoàn")).queryByText(/so kỳ trước/)).toBeNull();
    expect(within(s).queryByText("Hủy")).toBeNull();
  });

  it("Đơn đi tới đâu: đơn lên → không hủy → giao xong / hoàn / chưa xong, % trên đơn không hủy; ô Hoàn tô vàng", async () => {
    renderSales(withPrevious(), PATH);
    const s = await summary();
    const flow = within(s).getByRole("region", { name: "Đơn đi tới đâu" });
    const steps = within(flow)
      .getAllByRole("listitem")
      .map((li) => li.querySelector("span")?.textContent);
    expect(steps).toEqual(["Đơn lên", "Không hủy", "Giao thành công", "Hoàn về shop", "Chưa xong"]);
    expect(tile(s, "Hoàn").className).toContain("ui-stat-attention");
  });

  it("ca 13 (Task 701): máy chủ có shipped → bước Đã gửi hãng sau Không hủy, giao xong / hoàn tính trên đơn đã gửi", async () => {
    const cur = { ...CARE_BY, totals: { ...CARE_BY.totals, shipped: 4 } };
    renderSales(
      withPrevious({
        orders: (q) => (q.get("groupBy") === "channel" ? PREVIOUS : { ...cur, groupBy: q.get("groupBy") }),
      }),
      PATH,
    );
    const flow = within(await summary()).getByRole("region", { name: "Đơn đi tới đâu" });
    const items = within(flow).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector("span")?.textContent)).toEqual([
      "Đơn lên",
      "Không hủy",
      "Đã gửi hãng",
      "Giao thành công",
      "Hoàn về shop",
      "Chưa xong",
    ]);
    expect(items[2]?.textContent).toBe("Đã gửi hãng450%");
    expect(items[3]?.textContent).toContain("50% đơn đã gửi");
  });

  it("gọi kỳ trước đúng: 7 ngày 21–27/11 → 14–20/11, cùng cơ sở, nhóm theo kênh, sau khi kỳ này xong", async () => {
    const f = withPrevious();
    renderSales(f, `${PATH}?ky=7d&tinh=placed`);
    await within(await summary()).findByText("▲ 60% so kỳ trước");
    const [main, prev] = ordersGets(f);
    expect(asQuery(main).get("from")).toBe("2026-11-21");
    const q = asQuery(prev);
    expect(q.get("from")).toBe("2026-11-14");
    expect(q.get("to")).toBe("2026-11-20");
    expect(q.get("basis")).toBe("placed");
    expect(q.get("groupBy")).toBe("channel");
    expect(ordersGets(f)).toHaveLength(2);
  });

  it("bấm Tải lại: kỳ này tải lại thì kỳ trước cũng tải lại (không giữ số cũ của kỳ trước)", async () => {
    const f = withPrevious();
    renderSales(f, PATH);
    await within(await summary()).findByText("▲ 60% so kỳ trước");
    expect(ordersGets(f)).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Tải lại" }));
    await waitFor(() => {
      expect(ordersGets(f)).toHaveLength(4);
    });
  });

  it("một ngày 27/11 → kỳ trước 26/11", async () => {
    const f = withPrevious();
    renderSales(f, PATH);
    await within(await summary()).findByText("▲ 60% so kỳ trước");
    expect(asQuery(ordersGets(f)[1]).get("from")).toBe("2026-11-26");
    expect(asQuery(ordersGets(f)[1]).get("to")).toBe("2026-11-26");
  });

  it("cơ sở ngày hoàn tất: Số đơn, Doanh số (đơn giao xong), Thành công, Hoàn; không có ô Đơn lên và Hủy", async () => {
    renderSales(fakeSales(), `${PATH}?tinh=completed`);
    const s = await summary();
    expect(within(s).getByText("Số đơn")).toBeTruthy();
    expect(within(s).getByText("Doanh số (đơn giao xong)")).toBeTruthy();
    expect(within(s).queryByText("Đơn lên")).toBeNull();
    expect(within(s).queryByText("Hủy")).toBeNull();
  });

  it("kỳ trước lỗi 500: ô vẫn hiện số kỳ này, không ▲▼, bảng không bị chặn", async () => {
    const f = fakeSales({
      steps: [
        { status: 200, body: CARE_BY },
        { status: 500, body: { error: "internal", request_id: "r" } },
      ],
    });
    renderSales(f, PATH);
    const s = await summary();
    await waitFor(() => {
      expect(ordersGets(f)).toHaveLength(2);
    });
    expect(within(tile(s, "Doanh số")).getByText("1.910.000 ₫")).toBeTruthy();
    expect(within(s).queryByText(/so kỳ trước/)).toBeNull();
    expect(screen.getByRole("table", { name: "Báo cáo đơn" })).toBeTruthy();
  });

  it("kỳ trước chạy nền: không ▲▼ và không lỗi", async () => {
    const f = fakeSales({ steps: [{ status: 200, body: CARE_BY }, BACKGROUND] });
    renderSales(f, PATH);
    const s = await summary();
    await waitFor(() => {
      expect(ordersGets(f)).toHaveLength(2);
    });
    expect(within(s).queryByText(/so kỳ trước/)).toBeNull();
  });
});

describe("OrdersReport — biểu đồ cột", () => {
  const bars = (svg: HTMLElement) => [...svg.querySelectorAll("rect[data-bar]")];

  it("một cột mỗi dòng của bảng, cao tỷ lệ doanh số, nhãn đủ ở title, không NaN", async () => {
    renderSales(fakeSales(), PATH);
    const svg = await screen.findByRole("img", { name: /^Biểu đồ cột doanh số theo Nhân viên phụ trách/ });
    const b = bars(svg);
    expect(b).toHaveLength(3);
    const h = b.map((r) => Number(r.getAttribute("height")));
    expect(h[0]).toBeGreaterThan(h[1] ?? 0);
    expect(svg.innerHTML).not.toContain("NaN");
    expect(b[0]?.querySelector("title")?.textContent).toBe("Nguyễn Thị An: 1.150.000 ₫");
  });

  it("nhóm Ngày 7 dòng: 7 cột; dòng 0 đồng vẫn có cột mảnh", async () => {
    const base = CARE_BY.rows[0];
    if (base === undefined) throw new Error("thiếu dòng mẫu");
    const days = Array.from({ length: 7 }, (_, i) => ({
      ...base,
      key: `2026-11-${String(21 + i)}`,
      label: `${String(21 + i)}/11`,
      goodsAmount: i === 2 ? 0 : (i + 1) * 100000,
    }));
    renderSales(fakeSales({ orders: () => ({ ...CARE_BY, groupBy: "day", rows: days }) }), `${PATH}?nhom=day&ky=7d`);
    const svg = await screen.findByRole("img", { name: /^Biểu đồ cột doanh số theo Ngày/ });
    expect(bars(svg)).toHaveLength(7);
    expect(svg.innerHTML).not.toContain("NaN");
  });

  it("một dòng: không vẽ biểu đồ, bảng vẫn có", async () => {
    renderSales(fakeSales({ orders: () => ({ ...CARE_BY, rows: CARE_BY.rows.slice(0, 1) }) }), PATH);
    await screen.findByRole("table", { name: "Báo cáo đơn" });
    expect(screen.queryByRole("img", { name: /^Biểu đồ cột/ })).toBeNull();
  });

  it("không có đơn: câu trống, không biểu đồ, không ô tóm tắt", async () => {
    const empty: SalesOrdersReport = { ...CARE_BY, rows: [] };
    renderSales(fakeSales({ orders: () => empty }), PATH);
    expect(await screen.findByText("Không có đơn khớp bộ lọc")).toBeTruthy();
    expect(screen.queryByRole("img", { name: /^Biểu đồ cột/ })).toBeNull();
    expect(screen.queryByRole("region", { name: "Tóm tắt kỳ" })).toBeNull();
  });
});
