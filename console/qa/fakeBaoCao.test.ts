// Số ở một ô của báo cáo trạng thái, kênh bán phải bằng số đơn danh sách Đơn mở ra từ ô đó (màn giả).
import { describe, expect, it } from "vitest";
import {
  NO_STAFF,
  readOrderReport,
  orderReportLink,
  STATUS_COLS,
  type OrderReportFilter,
  reportListQuery,
} from "../src/shared/orderReport.ts";
import { baoCaoGia, REPORTS, type ReportPath } from "./fakeBaoCao.ts";
import { CATEGORIES, donGia, WAREHOUSE } from "./fakeDon.ts";

const day = (back: number) => new Date(Date.now() + 7 * 3_600_000 - back * 86_400_000).toISOString().slice(0, 10);
const period = { from: day(40), to: day(0) };

type Reply<K extends ReportPath> = ReturnType<(typeof REPORTS)[K]>;
function get<K extends ReportPath>(path: K, q: Record<string, string>): Reply<K> {
  const url = new URL(`http://gia/api/v1/reports/${path}?${new URLSearchParams({ ...period, ...q }).toString()}`);
  return baoCaoGia("GET", url, {})?.body as Reply<K>;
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

/** Cột Tiêu điểm: trường chờ máy chủ (TD-6). */
const pointsOf = (r: object) => ("points" in r && typeof r.points === "number" ? r.points : 0);

describe("số của báo cáo bằng danh sách đơn mở ra", () => {
  const link = { warehouse: "warehouseId", staff: "careBy", channel: "sourceId" } as const;

  for (const basis of ["created", "handed_over", "delivered"] as const) {
    it(`trạng thái, mọi tab, ${basis}`, () => {
      let seen = 0;
      for (const tab of ["day", "warehouse", "staff", "channel"] as const) {
        const d = get("sales/status-matrix", { rowBy: tab, basis });
        for (const row of d.rows) {
          for (const col of STATUS_COLS) {
            const cell = row.cells[col];
            if (cell.orders === 0) continue;
            seen += cell.orders;
            const own = tab === "day" ? { from: row.key, to: row.key } : { ...period, [link[tab]]: row.key };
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
      const d = get("sales/source-funnel", pageId === "" ? {} : { pageId });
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

  it("doanh thu: tiền Đơn thành công của một ngày bằng các đơn mở ra, theo ngày và theo tháng", () => {
    const d = get("sales/revenue", { groupBy: "day" });
    const done = get("sales/status-matrix", { rowBy: "day", basis: "delivered" });
    const cells = new Map(done.rows.map((r) => [r.key, r.cells.delivered]));
    expect(d.total.revenue).toBeGreaterThan(0);
    for (const r of d.rows) {
      const cell = cells.get(r.key) ?? { orders: 0, amount: 0 };
      expect(r.revenue, r.key).toBe(cell.amount);
      expect(r.delivered - r.discount - pointsOf(r)).toBe(r.revenue);
      expect(r.profit).toBe(r.revenue - (r.cost ?? 0) + r.returnFee);
      const own = { from: r.key, to: r.key };
      expect(listed({ cols: ["delivered"], basis: "delivered", ...own }), r.key).toBe(cell.orders);
    }
    expect(get("sales/revenue", { groupBy: "month" }).total).toEqual(d.total);
  });

  it("kênh bán: thiếu quyền phần nào thì không có dòng của phần đó, lọc theo nó thì 403", () => {
    const ask = (key: string, q: Record<string, string> = {}) => {
      const sp = new URLSearchParams({ ...period, ...q }).toString();
      return baoCaoGia("GET", new URL(`http://gia/api/v1/reports/sales/source-funnel?${sp}`), {}, (p) => p === key);
    };
    const rows = (key: string) => (ask(key)?.body as Reply<"sales/source-funnel">).rows;
    expect(rows("report.source.read").every((r) => r.sourceId !== undefined)).toBe(true);
    expect(rows("report.channel.read").every((r) => r.sourceId === undefined)).toBe(true);
    expect(ask("report.source.read", { channel: "web" })?.status).toBe(403);
    expect(ask("report.channel.read", { sourceId: "x" })?.status).toBe(403);
    expect(ask("")?.status).toBe(403);
  });

  it("đơn chưa gán nhân viên mở được", () => {
    const d = get("sales/status-matrix", { rowBy: "staff", basis: "created" });
    const row = d.rows.find((r) => r.key === NO_STAFF);
    expect(row).toBeDefined();
  });
});

describe("Bán chạy: máy chủ giả sắp, lọc cả kỳ rồi mới cắt trang", () => {
  const net = (r?: { sums: { sold: number; returned: number } }) =>
    r === undefined ? 0 : r.sums.sold - r.sums.returned;
  const all = (q: Record<string, string> = {}) => get("sales/top-sellers", { limit: "1000", ...q });

  it("Doanh thu = Tổng bán − Tổng trả − Chiết khấu ở mọi dòng và dòng Tổng", () => {
    for (const level of ["sku", "product"]) {
      const d = all({ level });
      for (const r of [...d.rows.map((x) => x.sums), d.total])
        expect(r.revenue).toBe(r.soldAmount - r.returnedAmount - r.discount);
      expect(d.total.revenue).toBe(d.rows.reduce((n, r) => n + r.sums.revenue, 0));
    }
  });

  it("trang 2 nối tiếp trang 1, dòng Tổng không đổi", () => {
    for (const sort of ["quantity", "discount", "revenue", "profit"]) {
      const whole = all({ sort, dir: "asc" });
      const pages = ["0", "20", "40"].map((offset) =>
        get("sales/top-sellers", { sort, dir: "asc", limit: "20", offset }),
      );
      expect(whole.count).toBeGreaterThan(20);
      expect(pages.flatMap((p) => p.rows).map((r) => r.sku)).toEqual(whole.rows.slice(0, 60).map((r) => r.sku));
      expect(pages[1]?.total).toEqual(whole.total);
    }
    expect(net(all().rows[0])).toBeGreaterThan(0);
    expect(net(all({ dir: "asc" }).rows[0])).toBeLessThan(0);
    expect(all().rows[0]?.sums.onHand).toBe(0);
  });

  it("mọi ô lọc đều đổi số", () => {
    const d = all();
    const first = d.rows[0];
    expect(all({ q: first?.sku ?? "" }).rows.map((r) => r.sku)).toEqual([first?.sku]);
    expect(all({ categoryIds: CATEGORIES[0]?.id ?? "" }).count).toBeGreaterThan(0);
    expect(all({ categoryIds: CATEGORIES[0]?.id ?? "" }).count).toBeLessThan(d.count);
    expect(all({ level: "product" }).count).toBeLessThan(d.count);
    expect(all({ warehouseIds: "kho-khac" }).count).toBe(0);
    expect(all({ to: day(1) }).total.sold).not.toBe(d.total.sold);
  });
});

describe("tồn kho giả", () => {
  const page = (q: Record<string, string>) => get("inventory/stock", { stockLevel: "all", ...q });
  const totalsOf = (q: Record<string, string>) => get("inventory/stock/totals", { stockLevel: "all", ...q });
  const all = (q: Record<string, string> = {}) => page({ limit: "100000", ...q }).rows;
  const sums = (rows: ReturnType<typeof all>) =>
    (["onHand", "held", "inTransit", "available", "saleValue", "costValue"] as const).map((k) =>
      rows.reduce((n, r) => n + (r[k] ?? 0), 0),
    );
  const totals = (t: ReturnType<typeof totalsOf>) => [
    t.quantity,
    t.held,
    t.inTransit,
    t.available,
    t.saleValue,
    t.costValue,
  ];

  it("theo nextCursor đọc đủ mọi dòng; tổng bằng tổng mọi trang", () => {
    const rows: ReturnType<typeof all> = [];
    let cursor: string | undefined = "0";
    while (cursor !== undefined) {
      const p: ReturnType<typeof page> = page({ cursor });
      expect(p.rows.length).toBeLessThanOrEqual(100);
      rows.push(...p.rows);
      cursor = p.nextCursor;
    }
    expect(rows).toEqual(all());
    const t = totalsOf({});
    expect(t.rowCount).toBe(rows.length);
    expect(totals(t)).toEqual(sums(rows));
    expect(t.missingCostRows).toBe(rows.filter((r) => r.available > 0 && r.costValue === undefined).length);
  });

  it("Có thể bán bằng Tồn trừ Tạm giữ và Đang giao hàng; Có thể bán ≤ 0 thì không có giá trị, như Nhanh", () => {
    const rows = all();
    for (const r of rows) {
      expect(r.available).toBe(r.onHand - r.held - r.inTransit);
      expect(r.saleValue !== undefined).toBe(r.available > 0);
      if (r.available <= 0) expect(r.costValue).toBeUndefined();
    }
    expect(rows.some((r) => r.onHand < 0)).toBe(true);
    expect(rows.some((r) => r.available < 0)).toBe(true);
    expect(rows.some((r) => [r.onHand, r.held, r.inTransit].every((n) => n === 0))).toBe(true);
    expect(rows.some((r) => r.available > 0 && r.costValue === undefined)).toBe(true);
    expect(rows.some((r) => r.productName.length > 100)).toBe(true);
  });

  it("tìm theo tên không dấu, SKU, mã vạch", () => {
    const [row] = all();
    if (row === undefined) throw new Error("không có dòng");
    expect(all({ search: "so mi dai tay" }).length).toBeGreaterThan(0);
    expect(all({ search: "Sơ mi dài tay" })).toEqual(all({ search: "so mi dai tay" }));
    expect(all({ search: row.sku.toLowerCase() })[0]?.sku).toBe(row.sku);
    expect(all({ search: "8930000000017" }).map((r) => r.sku)).toEqual([row.sku]);
    expect(totalsOf({ search: "khongcomon" }).rowCount).toBe(0);
  });

  it("lọc Tồn kho như Nhanh: khác 0, kể cả số âm; và lọc Kho hàng", () => {
    for (const [stockLevel, key] of [
      ["on_hand", "onHand"],
      ["available", "available"],
    ] as const) {
      const rows = all({ stockLevel });
      expect(rows.length).toBe(all().filter((r) => r[key] !== 0).length);
      expect(rows.length).toBeLessThan(all().length);
      expect(rows.some((r) => r[key] < 0)).toBe(true);
      expect(totals(totalsOf({ stockLevel }))).toEqual(sums(rows));
    }
    expect(all({ warehouseId: WAREHOUSE.id })).toEqual(all());
    const other = "0195f3b2-0071-7000-8000-000000000001";
    expect(all({ warehouseId: other })).toEqual([]);
    expect(totalsOf({ warehouseIds: other }).rowCount).toBe(0);
  });
});
