import { describe, expect, it } from "vitest";
import type { Category } from "../../api";
import { buildTree, categoryPatch, draftOf, filterTree, inUseText, parentChoices } from "./categoryTree";

const cat = (id: string, name: string, position: number, parentId?: string): Category => ({
  id,
  name,
  slug: id,
  depth: 1,
  position,
  status: "active",
  version: 3,
  ...(parentId === undefined ? {} : { parentId }),
});

// Áo (Sơ mi (Dài tay), Áo thun), Quần
const ROWS = [
  cat("quan", "Quần", 1),
  cat("thun", "Áo thun", 2, "ao"),
  cat("dai", "Sơ mi dài tay", 0, "somi"),
  cat("somi", "Sơ mi", 1, "ao"),
  cat("ao", "Áo", 0),
];
const lines = (rows: readonly Category[]) => buildTree(rows).map((r) => `${String(r.level)} ${r.id}`);

describe("cây danh mục", () => {
  it("ba cấp, con ngay dưới cha, xếp theo Thứ tự rồi tên", () => {
    expect(lines(ROWS)).toEqual(["1 ao", "2 somi", "3 dai", "2 thun", "1 quan"]);
    expect(buildTree(ROWS)[2]?.path).toBe("Áo > Sơ mi > Sơ mi dài tay");
    expect(lines([cat("b", "Váy", 0), cat("a", "Đầm", 0)])).toEqual(["1 a", "1 b"]);
  });

  it("cha không có trong dữ liệu: đứng ở gốc, không mất dòng nào", () => {
    expect(lines([cat("a", "A", 1), cat("mo-coi", "Mồ côi", 0, "khong-co"), cat("con", "Con", 0, "mo-coi")])).toEqual([
      "1 mo-coi",
      "2 con",
      "1 a",
    ]);
  });

  it("cha không được là chính nó, con cháu, hay chỗ làm cây quá ba cấp", () => {
    const ids = (id: string) => parentChoices(ROWS, id).map((r) => r.id);
    expect(ids("ao")).toEqual([]);
    // Sơ mi còn một cấp con: chỉ chuyển được xuống dưới danh mục gốc.
    expect(ids("somi")).toEqual(["ao", "quan"]);
    expect(ids("thun")).toEqual(["ao", "somi", "quan"]);
    // Thêm mới: mọi danh mục chưa ở cấp 3.
    expect(ids("")).toEqual(["ao", "somi", "thun", "quan"]);
  });

  it("lọc Tên, Mã không dấu, giữ cha của dòng khớp", () => {
    const got = (name: string, code: string) => filterTree(buildTree(ROWS), name, code).map((r) => r.id);
    expect(got("dai tay", "")).toEqual(["ao", "somi", "dai"]);
    expect(got("", "QUAN")).toEqual(["quan"]);
    expect(got("ao", "thun")).toEqual(["ao", "thun"]);
  });
});

describe("gửi và báo lỗi", () => {
  it("sửa chỉ gửi trường đã đổi; bỏ cha thì gửi null", () => {
    const base = cat("somi", "Sơ mi", 1, "ao");
    expect(categoryPatch(base, draftOf(base))).toEqual({ version: 3 });
    expect(categoryPatch(base, { ...draftOf(base), slug: " SoMi " })).toEqual({ version: 3 });
    expect(categoryPatch(base, { name: " Sơ mi nữ ", slug: "somi", parentId: "", position: "" })).toEqual({
      version: 3,
      name: "Sơ mi nữ",
      parentId: null,
      position: 0,
    });
  });

  it("câu còn đang dùng: số 0 thì không nhắc", () => {
    expect(inUseText({ products: 3, children: 2 })).toBe("Danh mục còn 3 sản phẩm và 2 danh mục con, chưa xóa được");
    expect(inUseText({ products: 1200, children: 0 })).toBe("Danh mục còn 1.200 sản phẩm, chưa xóa được");
    expect(inUseText({ children: 1 })).toBe("Danh mục còn 1 danh mục con, chưa xóa được");
    expect(inUseText({})).toBeUndefined();
  });
});
