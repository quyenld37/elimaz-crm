// Luật thuần của màn Khách: đơn vị của quy tắc nhãn, màu nhãn, câu lỗi nhập, đánh dấu đuôi SĐT, lần gộp từ dòng thời
// gian và hạn hoàn tác 30 ngày (Q14).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { TimelineItem } from "../../api";
import {
  IMPORT_ERROR_TEXT,
  SEGMENT_TABS,
  TAG_COLORS,
  TAG_FIELDS,
  daysLeft,
  importErrorText,
  isSegmentKey,
  markTail,
  segmentHint,
  mergeEntries,
  receiveReturnText,
  RETURNS_TAG,
  RETURN_WARN_BP,
  isReturnsRisk,
  segmentChips,
  tagTone,
  toDisplayValue,
  toServerValue,
  undoDeadline,
  undoState,
} from "./customerRules";

const goSource = (file: string) =>
  readFileSync(new URL(`../../../../internal/modules/customer/${file}`, import.meta.url), "utf8");

describe("quy tắc nhãn", () => {
  it("đủ 6 chỉ số máy chủ nhận, đúng tên trường của TagCondition", () => {
    expect(TAG_FIELDS.map((f) => f.field).sort()).toEqual(
      [
        "delivered_count",
        "days_since_last_order",
        "order_count",
        "return_rate_bp",
        "returned_count",
        "total_spent",
      ].sort(),
    );
  });

  it("tỷ lệ hoàn nhập theo %, máy chủ nhận phần vạn; chỉ số khác là số nguyên", () => {
    expect(toServerValue("return_rate_bp", "30")).toBe(3000);
    expect(toServerValue("return_rate_bp", "12,5")).toBe(1250);
    expect(toServerValue("return_rate_bp", "12.34")).toBe(1234);
    expect(toServerValue("return_rate_bp", "100")).toBe(10000);
    expect(toServerValue("return_rate_bp", "101")).toBeNull();
    expect(toServerValue("return_rate_bp", "1,234")).toBeNull();
    expect(toServerValue("total_spent", "5.000.000")).toBe(5_000_000);
    expect(toServerValue("order_count", "2")).toBe(2);
    expect(toServerValue("order_count", "2,5")).toBeNull();
    expect(toServerValue("order_count", "-1")).toBeNull();
    expect(toServerValue("order_count", "")).toBeNull();
    expect(toServerValue("total_spent", "9007199254740992")).toBeNull();
    expect(toDisplayValue("return_rate_bp", 3000)).toBe("30");
    expect(toDisplayValue("return_rate_bp", 1250)).toBe("12,5");
    expect(toDisplayValue("total_spent", 5_000_000)).toBe("5.000.000");
    expect(toDisplayValue("order_count", 2)).toBe("2");
  });

  it("10 khóa màu đúng TagColors() của máy chủ; mỗi màu ra một tông chip, không tông đỏ", () => {
    const m = /TagColors\(\) \[\]string \{\s*return \[\]string\{([^}]*)\}/.exec(goSource("tags.go"));
    const server = [...(m?.[1] ?? "").matchAll(/"([a-z]+)"/g)].map((x) => x[1]);
    expect(TAG_COLORS.map((c) => c.key)).toEqual(server);
    for (const c of TAG_COLORS) expect(["gray", "amber", "green"]).toContain(tagTone(c.key));
    expect(tagTone("red")).toBe("amber");
    expect(tagTone("khong-co")).toBe("gray");
  });
});

describe("nhập khách", () => {
  it("mọi mã lỗi dòng và lỗi tệp của máy chủ có câu tiếng Việt", () => {
    const codes = [...goSource("importer_rows.go").matchAll(/row\w+\s*=\s*"([a-z_]+)"/g)].map((x) => x[1]);
    const fileCodes = [...goSource("importer.go").matchAll(/codeImport\w+\s*=\s*"([a-z_]+)"/g)].map((x) => x[1]);
    expect(codes.length).toBeGreaterThan(5);
    for (const c of [...codes, ...fileCodes]) {
      expect(c !== undefined && Object.hasOwn(IMPORT_ERROR_TEXT, c), `thiếu câu cho ${String(c)}`).toBe(true);
    }
    expect(importErrorText("invalid_phone")).toBe("SĐT không hợp lệ");
    expect(importErrorText("ma_moi")).toBe("Dòng không hợp lệ (ma_moi)");
  });
});

describe("đánh dấu đuôi SĐT khớp", () => {
  it("đánh dấu đúng n chữ số cuối, kể cả khoảng trắng xen giữa", () => {
    expect(markTail("0912 345 678", 4)).toEqual(["0912 34", "5 678"]);
    expect(markTail("0912 345 678", 3)).toEqual(["0912 345 ", "678"]);
    expect(markTail("0912 345 678", 10)).toEqual(["", "0912 345 678"]);
    expect(markTail("0912 345 678", 0)).toEqual(["0912 345 678", ""]);
  });
});

describe("lần gộp", () => {
  const items: TimelineItem[] = [
    {
      at: "2026-11-18T08:40:00Z",
      kind: "merge",
      refId: "m2",
      actor: { id: "u", name: "Lan" },
      summary: { survivor_id: "c2", merged_id: "c1", matched_by: "staff" },
    },
    { at: "2026-11-10T01:00:00Z", kind: "note", refId: "n1", note: "x" },
    { at: "2026-11-05T01:00:00Z", kind: "merge_undone", refId: "m0", summary: { survivor_id: "c1", merged_id: "c9" } },
    {
      at: "2026-11-01T08:00:00Z",
      kind: "merge",
      refId: "m1",
      actor: { id: "u", name: "Lan" },
      summary: { survivor_id: "c1", merged_id: "c3", matched_by: "phone" },
    },
    { at: "2026-10-01T08:00:00Z", kind: "merge", refId: "m0", summary: { survivor_id: "c1", merged_id: "c9" } },
  ];

  it("lấy mục merge, gắn lúc hoàn tác từ mục merge_undone cùng refId; mới nhất trước", () => {
    expect(mergeEntries(items)).toEqual([
      { id: "m2", at: "2026-11-18T08:40:00Z", survivorId: "c2", mergedId: "c1", actor: "Lan", undoneAt: undefined },
      { id: "m1", at: "2026-11-01T08:00:00Z", survivorId: "c1", mergedId: "c3", actor: "Lan", undoneAt: undefined },
      {
        id: "m0",
        at: "2026-10-01T08:00:00Z",
        survivorId: "c1",
        mergedId: "c9",
        actor: "",
        undoneAt: "2026-11-05T01:00:00Z",
      },
    ]);
  });

  it("hạn hoàn tác 30 ngày tính từ lúc gộp", () => {
    const now = Date.parse("2026-11-19T00:00:00Z");
    expect(undoDeadline("2026-11-18T08:40:00Z").toISOString()).toBe("2026-12-18T08:40:00.000Z");
    const [m2, m1, m0] = mergeEntries(items);
    expect(m2 && undoState(m2, now)).toBe("open");
    expect(m1 && undoState(m1, now)).toBe("open");
    expect(m0 && undoState(m0, now)).toBe("undone");
    expect(m1 && undoState(m1, Date.parse("2026-12-01T08:00:01Z"))).toBe("expired");
  });
});

describe("nhóm khách dựng sẵn (Task 573, HV19)", () => {
  const th = { frequentMinDelivered: 3, bigSpendMin: 5_000_000, lapsedDays: 90 };
  it("năm thẻ nhóm theo thứ tự Nhanh; isSegmentKey nhận đúng khóa", () => {
    expect(SEGMENT_TABS.map((s) => s.label)).toEqual([
      "Phổ thông",
      "Mua thường xuyên",
      "Mua nhiều",
      "Lâu không mua",
      "Tiềm năng",
    ]);
    expect(isSegmentKey("big_spender")).toBe(true);
    expect(isSegmentKey("regular")).toBe(false);
    expect(isSegmentKey("deleted")).toBe(false);
  });
  it("câu giải thích dùng ngưỡng của shop", () => {
    expect(segmentHint("lapsed", th)).toBe("Đã mua, đơn gần nhất cách đây hơn 90 ngày.");
    expect(segmentHint("big_spender", { ...th, bigSpendMin: 12_000_000 })).toContain("12.000.000 ₫");
    expect(segmentHint("frequent", { ...th, frequentMinDelivered: 5 })).toContain("từ 5 đơn");
    expect(segmentHint("frequent", undefined)).toBe("");
    expect(segmentHint("all", th)).toBe("");
    expect(segmentHint("deleted", th)).toContain("30 ngày");
  });
  it("daysLeft làm tròn lên, không âm", () => {
    const now = new Date("2026-11-29T00:00:00Z");
    expect(daysLeft("2026-12-29T00:00:00Z", now)).toBe(30);
    expect(daysLeft("2026-11-29T01:00:00Z", now)).toBe(1);
    expect(daysLeft("2026-11-01T00:00:00Z", now)).toBe(0);
  });
});

describe("cột Nhận / hoàn của danh sách (HV19)", () => {
  it("giao xong và hoàn: Nhận n · hoàn m (tỷ lệ); chưa có đơn nào xong thì Chưa có đơn", () => {
    expect(receiveReturnText({ deliveredCount: 9, returnedCount: 2, returnRateBp: 1818 })).toBe(
      "Nhận 9 · hoàn 2 (18,18%)",
    );
    expect(receiveReturnText({ deliveredCount: 21, returnedCount: 0, returnRateBp: 0 })).toBe("Nhận 21 · hoàn 0 (0%)");
    expect(receiveReturnText({ deliveredCount: 80000, returnedCount: 19999, returnRateBp: 2000 })).toBe(
      "Nhận 80.000 · hoàn 19.999 (20%)",
    );
    expect(receiveReturnText({ deliveredCount: 0, returnedCount: 0, returnRateBp: 0 })).toBe("Chưa có đơn");
  });
});

describe("segmentChips (cột Nhãn của danh sách, Task 600)", () => {
  const NOW = new Date("2026-11-29T00:00:00Z");
  const TH = { frequentMinDelivered: 3, bigSpendMin: 5_000_000, lapsedDays: 90 };
  const stats = (p: Partial<Parameters<typeof segmentChips>[0]> = {}) => ({
    orderCount: 5,
    deliveredCount: 5,
    returnedCount: 0,
    totalSpent: 1_000_000,
    lastOrderAt: "2026-11-20T00:00:00Z",
    returnRateBp: 0,
    ...p,
  });
  const labels = (s: ReturnType<typeof stats>, th: typeof TH | undefined) =>
    segmentChips(s, th, NOW).map((c) => c.label);

  it("chưa có đơn → Tiềm năng, không cần ngưỡng", () => {
    expect(labels(stats({ orderCount: 0, deliveredCount: 0, lastOrderAt: undefined }), undefined)).toEqual([
      "Tiềm năng",
    ]);
  });
  it("thứ tự ưu tiên như máy chủ: lâu không mua > mua nhiều > thường xuyên > phổ thông", () => {
    expect(labels(stats({ lastOrderAt: "2026-06-01T00:00:00Z", totalSpent: 9_000_000 }), TH)).toEqual([
      "Lâu không mua",
    ]);
    expect(labels(stats({ totalSpent: 9_000_000 }), TH)).toEqual(["Mua nhiều"]);
    expect(labels(stats(), TH)).toEqual(["Mua thường xuyên"]);
    expect(labels(stats({ deliveredCount: 1 }), TH)).toEqual(["Phổ thông"]);
  });
  it("chưa có ngưỡng: chỉ chip không cần ngưỡng", () => {
    expect(labels(stats(), undefined)).toEqual([]);
  });
  it("hoàn từ 20% trở lên thêm chip Hay hoàn màu đỏ; 19,99% thì không", () => {
    const hi = segmentChips(stats({ deliveredCount: 4, returnRateBp: 2000 }), TH, NOW);
    expect(hi.at(-1)).toEqual({ label: "Hay hoàn", tone: "amber" });
    expect(labels(stats({ returnRateBp: 1999 }), TH)).not.toContain("Hay hoàn");
  });
});

describe("Hay hoàn một nguồn (Task 603)", () => {
  it("chip dùng đúng tên của thẻ và đúng ngưỡng của isReturnsRisk (19,99% không, 20% có)", () => {
    const th = { frequentMinDelivered: 3, bigSpendMin: 5_000_000, lapsedDays: 90 };
    const at = (returnRateBp: number) =>
      segmentChips(
        { orderCount: 2, deliveredCount: 1, totalSpent: 100, lastOrderAt: "2026-11-20T00:00:00Z", returnRateBp },
        th,
        new Date("2026-11-30T00:00:00Z"),
      ).map((c) => c.label);
    expect(at(RETURN_WARN_BP - 1)).not.toContain(RETURNS_TAG);
    expect(at(RETURN_WARN_BP)).toContain(RETURNS_TAG);
    expect(isReturnsRisk(RETURN_WARN_BP - 1)).toBe(false);
    expect(isReturnsRisk(RETURN_WARN_BP)).toBe(true);
  });
});
