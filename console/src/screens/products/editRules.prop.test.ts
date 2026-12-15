// Quy luật (property) của bảng "Giá và tồn" (16/12) và luật giá nhập bắt buộc (15/12), kiểm trên nhiều bản nháp sinh
// ngẫu nhiên có hạt giống cố định (không thêm thư viện ngoài ADR-44): nhóm màu, dời trong màu, đặt cùng lúc, lãi gộp.
import { describe, expect, it } from "vitest";
import {
  addOption,
  bulkSet,
  colorGroups,
  emptyDraft,
  marginPct,
  moveInGroup,
  setCode,
  setRow,
  validate,
  type Draft,
} from "./editRules";

/** Bộ sinh số giả ngẫu nhiên có hạt giống (mulberry32): lỗi tìm ra chạy lại được đúng như cũ. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const COLORS = ["Đen", "đen", "Be", "XANH THAN", "Xanh than", "Đỏ đô", "Kem", "Hồng phấn nhạt pha ánh kim"];
const SIZES = ["S", "M", "L", "XL", "XXL", "Free size", "38", "40"];
const RUNS = 300;

function randomDraft(r: () => number): Draft {
  let d = setCode(emptyDraft(), "DAM0123");
  const pick = <T,>(l: readonly T[]) => l[Math.floor(r() * l.length)] as T;
  for (let i = 0, n = 1 + Math.floor(r() * 5); i < n; i++) d = addOption(d, "color", pick(COLORS));
  for (let i = 0, n = 1 + Math.floor(r() * 5); i < n; i++) d = addOption(d, "size", pick(SIZES));
  // Xáo thứ tự dòng (bảng đã lưu có thể xen kẽ màu) và đặt giá ngẫu nhiên.
  const rows = [...d.rows].sort(() => r() - 0.5);
  d = { ...d, rows };
  for (const row of d.rows)
    d = setRow(d, row.key, {
      price: r() < 0.9 ? String(100_000 + Math.floor(r() * 900) * 1000) : "",
      costPrice: r() < 0.6 ? String(Math.floor(r() * 500) * 1000) : "",
    });
  return d;
}
const norm = (s: string) => s.trim().toLocaleLowerCase("vi");
const keys = (d: Draft) => d.rows.map((x) => x.key);

describe("quy luật bảng Giá và tồn (300 bản nháp ngẫu nhiên)", () => {
  it("nhóm màu: đủ mọi dòng, mỗi dòng đúng một nhóm, mỗi màu một nhóm, giữ thứ tự bảng trong nhóm", () => {
    const r = rng(16_12);
    for (let i = 0; i < RUNS; i++) {
      const d = randomDraft(r);
      const g = colorGroups(d);
      expect(g.flatMap((x) => x.rows.map((y) => y.key)).sort()).toEqual(keys(d).sort());
      expect(new Set(g.map((x) => norm(x.color))).size).toBe(g.length);
      for (const x of g) {
        expect(x.rows.every((y) => norm(y.color) === norm(x.color))).toBe(true);
        const at = x.rows.map((y) => d.rows.indexOf(y));
        expect(at).toEqual([...at].sort((a, b) => a - b));
      }
    }
  });

  it("dời trong màu: không mất, không thêm dòng; dòng không đổi màu; các màu khác giữ thứ tự; vị trí bị kẹp trong màu", () => {
    const r = rng(1612);
    for (let i = 0; i < RUNS; i++) {
      const d = randomDraft(r);
      const row = d.rows[Math.floor(r() * d.rows.length)];
      if (row === undefined) continue;
      const to = Math.floor(r() * 12) - 3; // cả số âm và quá cuối nhóm
      const e = moveInGroup(d, row.key, to);
      expect(keys(e).sort()).toEqual(keys(d).sort());
      const before = colorGroups(d);
      const after = colorGroups(e);
      expect(after.map((x) => norm(x.color))).toEqual(before.map((x) => norm(x.color)));
      for (const [k, x] of after.entries()) {
        const old = before[k]?.rows.map((y) => y.key) ?? [];
        const now = x.rows.map((y) => y.key);
        if (!old.includes(row.key)) expect(now).toEqual(old);
        else {
          expect(now.filter((y) => y !== row.key)).toEqual(old.filter((y) => y !== row.key));
          expect(now.indexOf(row.key)).toBe(Math.min(Math.max(to, 0), old.length - 1));
        }
      }
      if (e !== d) expect(e.moved).toContain(row.key);
    }
  });

  it("đặt cùng lúc: chỉ đổi dòng trong phạm vi, chỉ ô có nhập; ô trống giữ giá cũ", () => {
    const r = rng(42);
    for (let i = 0; i < RUNS; i++) {
      const d = randomDraft(r);
      const groups = colorGroups(d);
      const scope = r() < 0.4 ? null : (groups[Math.floor(r() * groups.length)]?.color ?? null);
      const price = r() < 0.5 ? "450.000" : "";
      const costPrice = r() < 0.5 ? "200.000" : "";
      const e = bulkSet(d, scope, { price, costPrice });
      for (const [k, a] of d.rows.entries()) {
        const b = e.rows[k];
        const inScope = scope === null || norm(a.color) === norm(scope);
        expect(b?.price).toBe(inScope && price !== "" ? price : a.price);
        expect(b?.costPrice).toBe(inScope && costPrice !== "" ? costPrice : a.costPrice);
        expect(b?.key).toBe(a.key);
      }
    }
  });

  it("lãi gộp: thiếu giá nhập → null; giá nhập ≤ giá bán → 0–100%; không bao giờ quá 100%", () => {
    const r = rng(7);
    for (let i = 0; i < RUNS; i++) {
      const price = 1000 + Math.floor(r() * 5_000_000);
      const cost = Math.floor(r() * 6_000_000);
      expect(marginPct(String(price), "")).toBeNull();
      const m = marginPct(String(price), String(cost));
      expect(m).not.toBeNull();
      expect(m ?? 0).toBeLessThanOrEqual(100);
      if (cost <= price) expect(m ?? -1).toBeGreaterThanOrEqual(0);
      else expect(m ?? 1).toBeLessThan(0);
    }
  });

  it("giá nhập bắt buộc (15/12): mọi dòng mới thiếu giá nhập đều bị chặn, dòng mới có giá nhập hợp lệ thì không", () => {
    const r = rng(1512);
    for (let i = 0; i < RUNS; i++) {
      const d = randomDraft(r);
      const v = validate(d, "create");
      for (const row of d.rows) {
        const err = v.rows[row.key]?.costPrice;
        if (row.costPrice.trim() === "") expect(err).toBe("Nhập giá nhập");
        else expect(err).toBeUndefined();
      }
    }
  });
});
