// @vitest-environment jsdom
// Tham số màn gửi máy chủ, kết quả chạy nền của Doanh thu, ghép trang tồn với tổng mọi trang.
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_SOURCE } from "../../shared/orderReport";
import { reportListQuery } from "../don/pendingApi";
import { clientWrapper, newClient } from "./reportsTestkit";
import { parseRevenue, useSellersReport, useSourceReport, useStockReport } from "./reportsApi";

let urls: URL[] = [];
let replies: Record<string, { status: number; body: unknown }> = {};

beforeEach(() => {
  urls = [];
  replies = {};
  vi.stubGlobal("fetch", (input: Request) => {
    const url = new URL(input.url, "http://test");
    urls.push(url);
    const r = replies[url.pathname] ?? { status: 200, body: {} };
    return Promise.resolve(
      new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } }),
    );
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sent = (path: string) => urls.filter((u) => u.pathname === path).map((u) => u.searchParams.toString());
const mount = <T,>(hook: () => T) => renderHook(hook, { wrapper: clientWrapper(newClient()) });
const period = { from: "2026-12-01", to: "2026-12-07", warehouseId: "" };

describe("tham số gửi máy chủ", () => {
  it("Bán chạy: gộp cha là level=product, SL bán là sort=quantity, trang là limit và offset", async () => {
    mount(() =>
      useSellersReport(
        { ...period, parent: true, categoryId: "", q: "", sort: "sold", dir: "desc", limit: 20, offset: 40 },
        true,
      ),
    );
    await waitFor(() => {
      expect(sent("/api/v1/reports/sales/top-sellers")).toEqual([
        "from=2026-12-01&to=2026-12-07&level=product&sort=quantity&dir=desc&limit=20&offset=40",
      ]);
    });
  });

  it("Kênh bán: ô lọc để trống thì không gửi", async () => {
    mount(() =>
      useSourceReport(
        { ...period, warehouseId: "k1", basis: "created", channel: "", pageId: "p1", sourceId: "" },
        true,
      ),
    );
    await waitFor(() => {
      expect(sent("/api/v1/reports/sales/source-funnel")).toEqual([
        "from=2026-12-01&to=2026-12-07&warehouseIds=k1&basis=created&pageId=p1",
      ]);
    });
  });

  it("mở đơn không rõ nguồn gửi noTrafficSource, không gửi mã nguồn", () => {
    const f = { cols: ["new"], basis: "created", from: "2026-12-01", to: "2026-12-07" } as const;
    const none = reportListQuery({ ...f, sourceId: NO_SOURCE });
    expect(none.noTrafficSource).toBe(true);
    expect(none.trafficSourceId).toBeUndefined();
    expect(reportListQuery({ ...f, sourceId: "s1" }).trafficSourceId).toEqual(["s1"]);
  });
});

describe("parseRevenue", () => {
  const row = { key: "2026-12-01", placed: 5, delivered: 4, discount: 1, revenue: 3, returnFee: 0 };
  const ok = { status: "ready", period: { from: "2026-12-01", to: "2026-12-07" }, rows: [row], total: row };
  it("đọc đúng kết quả, có hay không có giá vốn", () => {
    expect(parseRevenue(ok)).toEqual(ok);
    const full = { ...ok, rows: [{ ...row, cost: 2, profit: -1, missingCost: 0 }] };
    expect(parseRevenue(full)).toEqual(full);
  });
  it("sai dạng thì null", () => {
    expect(parseRevenue({ ...ok, rows: [{ ...row, revenue: "3" }] })).toBeNull();
    expect(parseRevenue({ ...ok, rows: [{ ...row, returnFee: undefined }] })).toBeNull();
    expect(parseRevenue({ ...ok, total: undefined })).toBeNull();
    expect(parseRevenue({ ...ok, period: undefined })).toBeNull();
    expect(parseRevenue(null)).toBeNull();
  });
});

describe("useStockReport", () => {
  const STOCK = "/api/v1/reports/inventory/stock";
  const page = { status: "ready", date: "2026-12-26", source: "live", rows: [], nextCursor: "abc" };
  const q = { warehouseId: "k1", stockLevel: "all", search: "", limit: 100, cursor: "" } as const;

  it("đổi trang chỉ tải trang mới, không tính lại tổng", async () => {
    replies[STOCK] = { status: 200, body: page };
    replies[`${STOCK}/totals`] = { status: 200, body: { quantity: 7, rowCount: 101 } };
    const h = renderHook(({ cursor }: { cursor: string }) => useStockReport({ ...q, cursor }, true), {
      wrapper: clientWrapper(newClient()),
      initialProps: { cursor: "" },
    });
    await waitFor(() => {
      expect(h.result.current.phase).toBe("ready");
    });
    expect(h.result.current.data?.totals.quantity).toBe(7);
    h.rerender({ cursor: "abc" });
    expect(h.result.current.phase).toBe("loading");
    await waitFor(() => {
      expect(h.result.current.phase).toBe("ready");
    });
    expect(sent(STOCK)).toEqual([
      "stockLevel=all&warehouseId=k1&limit=100",
      "stockLevel=all&warehouseId=k1&limit=100&cursor=abc",
    ]);
    expect(sent(`${STOCK}/totals`)).toEqual(["stockLevel=all&warehouseIds=k1"]);
  });

  it("tổng lỗi thì báo lỗi, không hiện bảng thiếu tổng", async () => {
    replies[STOCK] = { status: 200, body: page };
    replies[`${STOCK}/totals`] = { status: 500, body: { error: "internal", request_id: "r1" } };
    const h = mount(() => useStockReport(q, true));
    await waitFor(() => {
      expect(h.result.current.phase).toBe("error");
    });
    expect(h.result.current.data).toBeNull();
  });
});
