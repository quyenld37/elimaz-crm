// Luật hiển thị của màn Danh sách sản phẩm (kế hoạch M1 Task 50; mockup docs/mockups/m1/san-pham-danh-sach.html).
import { describe, expect, it } from "vitest";
import type { Category, ProductListItem } from "../../api";
import {
  availableView,
  categoryOptions,
  coverPicture,
  coverUrl,
  DEFAULT_FILTERS,
  filterSummary,
  formatMoney,
  hasFilters,
  priceText,
  readFilters,
  readTab,
  readView,
  sizeChips,
  warehouseOptions,
  writeFilters,
} from "./productRules";

const item = (extra: Partial<ProductListItem> = {}): ProductListItem => ({
  id: "0195f3b2-0000-7000-8000-0000000000p1",
  code: "DAM0123",
  name: "Đầm suông",
  status: "active",
  categoryPath: [],
  variantCount: 3,
  updatedAt: "2026-11-18T08:00:00Z",
  ...extra,
});

const UUID_A = "0195f3b2-0000-7000-8000-00000000a001";
const UUID_B = "0195f3b2-0000-7000-8000-00000000a002";

describe("formatMoney, priceText", () => {
  it("định dạng đồng theo kiểu Việt Nam, không làm tròn", () => {
    expect(formatMoney(350000)).toBe("350.000 ₫");
    expect(formatMoney(0)).toBe("0 ₫");
    expect(formatMoney(1234567891)).toBe("1.234.567.891 ₫");
  });
  it("một giá hay khoảng giá; chưa có biến thể → gạch", () => {
    expect(priceText(item({ minPrice: 289000, maxPrice: 289000 }))).toBe("289.000 ₫");
    expect(priceText(item({ minPrice: 350000, maxPrice: 420000 }))).toBe("350.000 ₫ – 420.000 ₫");
    expect(priceText(item({ variantCount: 0 }))).toBe("—");
  });
});

describe("availableView", () => {
  it("không gửi kho → không có", () => {
    expect(availableView(item())).toBeNull();
  });
  it("âm → đỏ kèm câu thiếu so với phần giữ", () => {
    expect(availableView(item({ available: -2 }))).toEqual({
      text: "−2",
      tone: "short",
      note: "Thiếu 2 so với phần giữ",
    });
  });
  it("0 của mẫu đang bán → Hết hàng; mẫu đang nhập chỉ số 0", () => {
    expect(availableView(item({ available: 0 }))).toEqual({ text: "0", tone: "zero", note: "Hết hàng" });
    expect(availableView(item({ available: 0, status: "draft" }))).toEqual({ text: "0", tone: "normal" });
  });
  it("số dương có dấu chấm nghìn", () => {
    expect(availableView(item({ available: 1200 }))).toEqual({ text: "1.200", tone: "normal" });
  });
});

describe("categoryOptions", () => {
  const cat = (
    id: string,
    name: string,
    position: number,
    parentId?: string,
    status: Category["status"] = "active",
  ): Category => ({
    id,
    name,
    slug: id,
    depth: parentId === undefined ? 0 : 1,
    position,
    status,
    version: 1,
    ...(parentId === undefined ? {} : { parentId }),
  });
  it("theo cây, con ngay sau cha, nhãn từ gốc tới lá; bỏ danh mục lưu trữ", () => {
    const list = [
      cat("c2", "Áo", 2),
      cat("c1", "Váy", 1),
      cat("c11", "Váy dài", 2, "c1"),
      cat("c12", "Chân váy", 1, "c1"),
      cat("c21", "Áo sơ mi", 1, "c2"),
      cat("c3", "Cũ", 3, undefined, "archived"),
      cat("c31", "Con của cũ", 1, "c3"),
    ];
    expect(categoryOptions(list)).toEqual([
      { id: "c1", label: "Váy" },
      { id: "c12", label: "Váy > Chân váy" },
      { id: "c11", label: "Váy > Váy dài" },
      { id: "c2", label: "Áo" },
      { id: "c21", label: "Áo > Áo sơ mi" },
    ]);
  });
});

describe("warehouseOptions", () => {
  it("kho đang dùng mà listWarehouses trả, theo thứ tự API, nhãn là tên kho (E-07)", () => {
    expect(
      warehouseOptions([
        { id: UUID_B, code: "SUB", name: "Kho phụ", status: "active" },
        { id: "c", code: "OLD", name: "Kho cũ", status: "closed" },
        { id: UUID_A, code: "MAIN", name: "Kho chính", status: "active" },
      ]),
    ).toEqual([
      { id: UUID_B, label: "Kho phụ" },
      { id: UUID_A, label: "Kho chính" },
    ]);
    expect(warehouseOptions([])).toEqual([]);
  });
});

describe("readFilters, writeFilters", () => {
  it("mặc định: mọi trạng thái, kho đầu tiên có quyền", () => {
    expect(readFilters(new URLSearchParams(), [UUID_A, UUID_B])).toEqual({ ...DEFAULT_FILTERS, warehouseId: UUID_A });
    expect(readFilters(new URLSearchParams(), [])).toEqual(DEFAULT_FILTERS);
  });
  it("đọc lại đúng thứ đã ghi", () => {
    const f = { q: "đầm nhung", quick: "shortage", categoryId: UUID_A, tagId: UUID_B, warehouseId: UUID_B } as const;
    expect(readFilters(writeFilters(f), [UUID_A, UUID_B])).toEqual(f);
  });
  it("bỏ giá trị lạ trên URL (trạng thái lạ, mã không phải uuid, kho không có quyền, tìm quá 100 ký tự)", () => {
    const sp = new URLSearchParams({
      loc: "deleted",
      category: "x' or 1=1",
      tag: "abc",
      kho: UUID_B,
      q: "a".repeat(150),
    });
    expect(readFilters(sp, [UUID_A])).toEqual({ ...DEFAULT_FILTERS, q: "a".repeat(100), warehouseId: UUID_A });
  });
  it("S1: nhãn thiếu ảnh và trạng thái không cần kho; ba nhãn theo tồn bị bỏ khi không có kho", () => {
    const sp = (loc: string) => new URLSearchParams({ loc });
    expect(readFilters(sp("thieu-anh"), []).quick).toBe("noimage");
    expect(readFilters(sp("nhap"), []).quick).toBe("draft");
    expect(readFilters(sp("sap-het"), []).quick).toBe("");
    expect(readFilters(sp("sap-het"), [UUID_A]).quick).toBe("low");
    expect(writeFilters({ ...DEFAULT_FILTERS, quick: "out" }).get("loc")).toBe("het-hang");
  });
  it("hasFilters không tính kho", () => {
    expect(hasFilters({ ...DEFAULT_FILTERS, warehouseId: UUID_A })).toBe(false);
    expect(hasFilters({ ...DEFAULT_FILTERS, q: " " })).toBe(false);
    expect(hasFilters({ ...DEFAULT_FILTERS, tagId: UUID_A })).toBe(true);
  });
});

describe("filterSummary", () => {
  it("câu Đang lọc của trạng thái E", () => {
    const f = { ...DEFAULT_FILTERS, quick: "active", categoryId: "c1", tagId: "t1" } as const;
    const names = { category: new Map([["c1", "Váy"]]), tag: new Map([["t1", "Hàng mới"]]) };
    expect(filterSummary(f, names)).toBe("Đang bán, danh mục Váy, nhãn Hàng mới");
    expect(filterSummary(DEFAULT_FILTERS, names)).toBe("");
  });
});

describe("coverPicture", () => {
  const v = (width: number, format: "avif" | "webp" | "jpeg") => ({
    width,
    format,
    url: `/f/${String(width)}.${format}`,
  });
  it("chưa có ảnh, ảnh mất", () => {
    expect(coverPicture(undefined)).toEqual({ kind: "none" });
    expect(coverPicture({ imageId: "i", status: "lost" })).toEqual({ kind: "lost" });
    expect(coverPicture({ imageId: "i", status: "ready", variants: [] })).toEqual({ kind: "lost" });
  });
  it("ảnh sẵn: nguồn avif, webp theo bề rộng; ảnh dự phòng là jpeg nhỏ nhất", () => {
    expect(
      coverPicture({
        imageId: "i",
        status: "ready",
        variants: [v(640, "jpeg"), v(160, "jpeg"), v(160, "avif"), v(320, "avif"), v(160, "webp")],
      }),
    ).toEqual({
      kind: "ready",
      sources: [
        { type: "image/avif", srcSet: "/f/160.avif 160w, /f/320.avif 320w" },
        { type: "image/webp", srcSet: "/f/160.webp 160w" },
      ],
      src: "/f/160.jpeg",
      srcSet: "/f/160.jpeg 160w, /f/640.jpeg 640w",
    });
  });
});

describe("coverUrl (Task 572, lưới ảnh HV17)", () => {
  const cover = (widths: number[]): ProductListItem["cover"] => ({
    imageId: "i1",
    status: "ready",
    variants: widths.map((w) => ({ width: w, format: "jpeg", url: `/f/${String(w)}.jpeg` })),
  });
  it("lấy bản nhỏ nhất đủ rộng; không bản nào đủ thì lấy bản to nhất", () => {
    expect(coverUrl(cover([160, 480, 960]), 400)).toBe("/f/480.jpeg");
    expect(coverUrl(cover([160, 320]), 600)).toBe("/f/320.jpeg");
  });
  it("chưa có ảnh hoặc ảnh mất → undefined", () => {
    expect(coverUrl(undefined, 400)).toBeUndefined();
    expect(coverUrl({ imageId: "i", status: "lost" }, 400)).toBeUndefined();
  });
});

describe("sizeChips (Task 572, cột Size còn bán được)", () => {
  it("size hết (0) gạch, size ≤ 2 là sắp hết, âm là thiếu", () => {
    expect(
      sizeChips([
        { size: "S", available: 12 },
        { size: "M", available: 2 },
        { size: "L", available: 0 },
        { size: "XL", available: -2 },
      ]),
    ).toEqual([
      { size: "S", text: "S 12", tone: "ok" },
      { size: "M", text: "M 2", tone: "low" },
      { size: "L", text: "L 0", tone: "out" },
      { size: "XL", text: "XL −2", tone: "low" },
    ]);
  });
  it("thiếu mảng sizes → rỗng", () => {
    expect(sizeChips(undefined)).toEqual([]);
  });
});

describe("view và tab trên URL (Task 572)", () => {
  it("xem=luoi → lưới ảnh; không có hay lạ → bảng; tab=da-xoa → Đã xóa", () => {
    expect(readView(new URLSearchParams("xem=luoi"))).toBe("grid");
    expect(readView(new URLSearchParams("xem=x"))).toBe("table");
    expect(readView(new URLSearchParams(""))).toBe("table");
    expect(readTab(new URLSearchParams("tab=da-xoa"))).toBe("deleted");
    expect(readTab(new URLSearchParams(""))).toBe("list");
  });
  it("writeFilters giữ xem và tab", () => {
    const sp = writeFilters({ ...DEFAULT_FILTERS, q: "đầm" }, { view: "grid", tab: "deleted" });
    expect(sp.get("xem")).toBe("luoi");
    expect(sp.get("tab")).toBe("da-xoa");
    expect(writeFilters(DEFAULT_FILTERS).toString()).toBe("");
  });
});
