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
import { donGia } from "./fakeDon.ts";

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
