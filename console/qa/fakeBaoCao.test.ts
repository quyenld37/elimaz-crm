// Số ở một ô của báo cáo trạng thái, kênh bán phải bằng số đơn danh sách Đơn mở ra từ ô đó (màn giả).
import { describe, expect, it } from "vitest";
import type { PendingReports } from "../src/screens/reports/pendingApi.ts";
import { reportListQuery } from "../src/screens/don/pendingApi.ts";
import {
  NO_STAFF,
  readOrderReport,
  orderReportLink,
  STATUS_COLS,
  type OrderReportFilter,
} from "../src/shared/orderReport.ts";
import { baoCaoGia } from "./fakeBaoCao.ts";
import { CATEGORIES, donGia } from "./fakeDon.ts";

const day = (back: number) => new Date(Date.now() + 7 * 3_600_000 - back * 86_400_000).toISOString().slice(0, 10);
const period = { from: day(40), to: day(0) };

function get<K extends keyof PendingReports>(kind: K, q: Record<string, string>): PendingReports[K] {
  const url = new URL(`http://gia/api/v1/gia/bao-cao/${kind}?${new URLSearchParams({ ...period, ...q }).toString()}`);
  return baoCaoGia("GET", url, {}).body as PendingReports[K];
}

/** Đi đúng đường màn đi: ô → đường link → bộ lọc đọc lại → tham số listOrders. */
function listed(f: OrderReportFilter): number {
  const read = readOrderReport(new URL(orderReportLink(f), "http://gia").searchParams);
  if (read === undefined) throw new Error("đường link không đọc lại được");
  const sp = new URLSearchParams({ limit: "1000" });
  for (const [k, v] of Object.entries(reportListQuery(read))) for (const x of [v].flat()) sp.append(k, String(x));
  const counts = donGia("GET", new URL(`http://gia/api/v1/orders/counts?${sp.toString()}`), {})?.body as {
    total: number;
  };
  const page = donGia("GET", new URL(`http://gia/api/v1/orders?${sp.toString()}`), {})?.body as { items: unknown[] };
  expect(counts.total).toBe(page.items.length);
  return page.items.length;
}

describe("số của báo cáo bằng danh sách đơn mở ra", () => {
  const link = { warehouse: "warehouseId", staff: "careBy", channel: "sourceId" } as const;

  for (const basis of ["created", "handed_over", "delivered"] as const) {
    it(`trạng thái, mọi tab, ${basis}`, () => {
      let seen = 0;
      for (const tab of ["time", "warehouse", "staff", "channel"] as const) {
        const d = get("status", { tab, basis });
        for (const row of d.rows) {
          for (const col of STATUS_COLS) {
            const cell = row.cells[col];
            if (cell.orders === 0) continue;
            seen += cell.orders;
            const own = tab === "time" ? { from: row.key, to: row.key } : { ...period, [link[tab]]: row.key };
            expect(listed({ cols: [col], basis, ...period, ...own }), `${tab} ${row.label} ${col}`).toBe(cell.orders);
          }
        }
        const all = d.rows.flatMap((r) => STATUS_COLS.map((c) => r.cells[c].orders)).reduce((a, b) => a + b, 0);
        expect(listed({ cols: STATUS_COLS, basis, ...period })).toBe(all);
      }
      expect(seen).toBeGreaterThan(0);
    });
  }

  it("kênh bán: dòng Tổng, dòng kênh, dòng nguồn, lọc Fanpage", () => {
    for (const pageId of ["", "trang-1"]) {
      const d = get("sources", pageId === "" ? {} : { pageId });
      expect(d.total.created.orders).toBeGreaterThan(0);
      for (const row of [d.total, ...d.rows]) {
        const f = {
          basis: "created" as const,
          ...period,
          pageId,
          channel: row.channel,
          sourceId: row.sourceId,
        };
        expect(listed({ ...f, cols: STATUS_COLS })).toBe(row.created.orders);
        expect(listed({ ...f, cols: ["delivered"] })).toBe(row.delivered.orders);
      }
    }
  });

  it("đơn chưa gán nhân viên mở được", () => {
    const d = get("status", { tab: "staff", basis: "created" });
    const row = d.rows.find((r) => r.key === NO_STAFF);
    expect(row).toBeDefined();
  });
});

describe("Bán chạy: máy chủ giả sắp, lọc cả kỳ rồi mới cắt trang", () => {
  const net = (r: { sold: number; returned: number }) => r.sold - r.returned;
  const all = (q: Record<string, string> = {}) => get("sellers", { size: "1000", ...q });

  it("Doanh thu = Tổng bán − Tổng trả − Chiết khấu ở mọi dòng và dòng Tổng", () => {
    for (const parent of ["", "1"]) {
      const d = all({ parent });
      for (const r of [...d.rows, d.total]) expect(r.revenue).toBe(r.soldAmount - r.returnedAmount - r.discount);
      expect(d.total.revenue).toBe(d.rows.reduce((n, r) => n + r.revenue, 0));
    }
  });

  it("trang 2 nối tiếp trang 1, dòng Tổng không đổi", () => {
    for (const sort of ["sold", "discount", "revenue", "profit"]) {
      const whole = all({ sort, dir: "asc" });
      const pages = [1, 2, 3].map((p) => get("sellers", { sort, dir: "asc", size: "20", page: String(p) }));
      expect(whole.count).toBeGreaterThan(20);
      expect(pages.flatMap((p) => p.rows).map((r) => r.key)).toEqual(whole.rows.slice(0, 60).map((r) => r.key));
      expect(pages[1]?.total).toEqual(whole.total);
    }
    expect(net(all().rows[0] ?? { sold: 0, returned: 0 })).toBeGreaterThan(0);
    expect(net(all({ dir: "asc" }).rows[0] ?? { sold: 0, returned: 0 })).toBeLessThan(0);
    expect(all().rows[0]?.onHand).toBe(0);
  });

  it("mọi ô lọc đều đổi số", () => {
    const d = all();
    const first = d.rows[0];
    expect(all({ q: first?.sku ?? "" }).rows.map((r) => r.sku)).toEqual([first?.sku]);
    expect(all({ categoryId: CATEGORIES[0]?.id ?? "" }).count).toBeGreaterThan(0);
    expect(all({ categoryId: CATEGORIES[0]?.id ?? "" }).count).toBeLessThan(d.count);
    expect(all({ parent: "1" }).count).toBeLessThan(d.count);
    expect(all({ warehouseId: "kho-khac" }).count).toBe(0);
    expect(all({ to: day(1) }).total.sold).not.toBe(d.total.sold);
  });
});
