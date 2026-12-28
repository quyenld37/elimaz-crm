import { describe, expect, it } from "vitest";
import type { Look } from "../../../api";
import { blockReason, canGoHome, dotAt, lookErrors, moveHome, newLook, setHome, toRequest } from "./lookRules";

const rect = { left: 100, top: 50, width: 400, height: 600 };
const look = (id: string, onHome = false): Look => ({
  id,
  onHome,
  name: id,
  photoFileId: "f1",
  items: [{ productId: "p1", x: 50, y: 50 }],
});
const ids = (xs: readonly Look[]) => xs.map((x) => x.id).join("");

describe("dotAt: chấm theo phần trăm của ảnh", () => {
  it("làm tròn 2 số; ảnh thu nhỏ một nửa vẫn ra cùng chỗ", () => {
    expect(dotAt({ clientX: 100 + 133, clientY: 50 + 200 }, rect)).toEqual({ x: 33.25, y: 33.33 });
    expect(dotAt({ clientX: 100 + 66.5, clientY: 50 + 100 }, { left: 100, top: 50, width: 200, height: 300 })).toEqual({
      x: 33.25,
      y: 33.33,
    });
  });
  it("không vượt mép ảnh", () => {
    expect(dotAt({ clientX: 0, clientY: 9999 }, rect)).toEqual({ x: 0, y: 100 });
  });
  it("ảnh chưa có cỡ → giữa ảnh, không ra NaN", () => {
    expect(dotAt({ clientX: 5, clientY: 5 }, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 50, y: 50 });
  });
});

describe("trang chủ tối đa 6 bộ", () => {
  const six = ["a", "b", "c", "d", "e", "f"].map((id) => look(id, true));
  it("đủ 6 → từ chối, chưa đủ → được", () => {
    expect(canGoHome(six)).toBe(false);
    expect(canGoHome([...six.slice(1), look("x")])).toBe(true);
    expect(ids(setHome([...six, look("g")], "g", true).filter((x) => x.onHome))).toBe("abcdef");
  });
  it("bật thì đứng cuối trang chủ; đổi thứ tự bỏ qua bộ không ở trang chủ", () => {
    const xs = [look("n"), look("a", true), look("m"), look("b", true)];
    expect(ids(setHome(xs, "n", true).filter((x) => x.onHome))).toBe("abn");
    expect(ids(moveHome(xs, "b", -1))).toBe("nbma");
    expect(ids(moveHome(xs, "a", -1))).toBe("namb");
  });
});

describe("ô còn thiếu và lý do khóa Lưu", () => {
  it("bộ mới: thiếu sản phẩm, ảnh, tên", () => {
    expect(lookErrors(newLook("z"))).toEqual({
      items: "Chọn 1 đến 3 sản phẩm",
      photo: "Chọn ảnh",
      name: "Đặt tên bộ phối",
    });
    expect(lookErrors(look("a"))).toEqual({});
    expect(lookErrors({ ...look("a"), modelHeightCm: 120 })).toEqual({ height: "Chiều cao từ 130 đến 200 cm" });
  });
  it("sau khi gộp mà quá 6 bộ trang chủ → bắt bỏ bớt", () => {
    const seven = ["a", "b", "c", "d", "e", "f", "g"].map((id) => look(id, true));
    expect(blockReason(seven)).toBe("Trang chủ đang có 7 bộ, tối đa 6. Bỏ bớt rồi mới lưu được.");
    expect(blockReason([look("a"), { ...newLook("z"), name: "Đi tiệc" }])).toBe(
      'Bộ "Đi tiệc" chưa đủ: Chọn 1 đến 3 sản phẩm.',
    );
    expect(blockReason([look("a")])).toBeNull();
  });
  it("gửi đi bỏ ô chữ trống", () => {
    expect(toRequest({ ...look("a"), title: " ", story: "", modelSize: "", categoryIds: [] })).toEqual(look("a"));
  });
});
