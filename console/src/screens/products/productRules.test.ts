// Luật hiển thị của màn Danh sách sản phẩm.
import { describe, expect, it } from "vitest";
import type { Category, ProductListItem } from "../../api";
import {
  availableView,
  categoryOptions,
  coverPicture,
  priceRange,
  priceText,
  readTab,
  sumStock,
  warehouseOptions,
  turnPage,
  restoreExpired,
  stockLeft,
} from "./productRules";
import { formatMoney } from "../../shared/khung";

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
    expect(formatMoney(350000)).toBe("350.000đ");
    expect(formatMoney(0)).toBe("0đ");
    expect(formatMoney(1234567891)).toBe("1.234.567.891đ");
  });
  it("một giá hay khoảng giá; chưa có biến thể → gạch", () => {
    expect(priceText(item({ minPrice: 289000, maxPrice: 289000 }))).toBe("289.000đ");
    expect(priceText(item({ minPrice: 350000, maxPrice: 420000 }))).toBe("350.000đ – 420.000đ");
    expect(priceText(item({ variantCount: 0 }))).toBe("—");
  });
});

describe("availableView", () => {
  it("âm → đỏ kèm số thiếu", () => {
    expect(availableView(-3)).toEqual({ text: "−3", tone: "short", note: "Thiếu 3" });
  });
  it("0 → Hết hàng", () => {
    expect(availableView(0)).toEqual({ text: "Hết hàng", tone: "zero" });
  });
  it("số dương có dấu chấm nghìn", () => {
    expect(availableView(1200)).toEqual({ text: "1.200", tone: "normal" });
  });
});

describe("số của dòng cha", () => {
  it("tồn cộng các con; con không có số tồn thì bỏ qua", () => {
    const stock = { onHand: 5, inTransit: 1, onShelf: 4, held: 7, damaged: 0, available: -3 };
    expect(sumStock([{ stock }, { stock }, {}])).toEqual({
      onHand: 10,
      inTransit: 2,
      onShelf: 8,
      held: 14,
      damaged: 0,
      available: -6,
    });
  });
  it("giá là khoảng của các con có số", () => {
    expect(priceRange([200_000, undefined, 100_000])).toEqual({ minPrice: 100_000, maxPrice: 200_000 });
    expect(priceRange([undefined])).toEqual({});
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

describe("tab trên URL (Task 572)", () => {
  it("tab=da-xoa → Đã xóa; không có hay lạ → danh sách", () => {
    expect(readTab(new URLSearchParams("tab=da-xoa"))).toBe("deleted");
    expect(readTab(new URLSearchParams("tab=x"))).toBe("list");
    expect(readTab(new URLSearchParams(""))).toBe("list");
  });
});

describe("turnPage", () => {
  it("tới thì thêm con trỏ kế, lùi thì cắt, hết trang thì giữ", () => {
    expect(turnPage([""], 1, "c2")).toEqual(["", "c2"]);
    expect(turnPage(["", "c2", "c3"], 0, "c4")).toEqual([""]);
    expect(turnPage(["", "c2"], 2, undefined)).toEqual(["", "c2"]);
  });
});

describe("xóa sản phẩm", () => {
  const stock = (onHand: number) => ({ onHand, inTransit: 0, onShelf: onHand, held: 0, damaged: 0, available: onHand });

  it("số còn tồn: cộng mọi dòng; thiếu quyền kho thì không biết, không phải 0", () => {
    expect(stockLeft([{ stock: stock(3) }, { stock: stock(4) }])).toBe(7);
    expect(stockLeft([{ stock: stock(0) }])).toBe(0);
    expect(stockLeft([{}, {}])).toBeUndefined();
    expect(stockLeft([{ stock: stock(3) }, {}])).toBeUndefined();
  });

  it("hết hạn khôi phục đúng từ mốc restoreUntil", () => {
    const until = "2026-12-24T03:00:00Z";
    expect(restoreExpired(until, Date.parse(until) - 1)).toBe(false);
    expect(restoreExpired(until, Date.parse(until))).toBe(true);
  });
});
