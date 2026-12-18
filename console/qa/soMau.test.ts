// @vitest-environment jsdom
// So kiểu dáng khung với màn mẫu (Task 716): lệch một thuộc tính là lỗi; bộ chọn không khớp (kể cả cả hai bên) cũng là lỗi.
import { afterEach, describe, expect, it } from "vitest";
import { collect, diff, type Target } from "./soMau.ts";

const T: Target[] = [
  { key: "ten", label: "Tên màn", sel: "h1" },
  { key: "nut", label: "Nút", sel: "button" },
];

afterEach(() => {
  document.body.innerHTML = "";
});

describe("collect, diff", () => {
  it("cùng kiểu: không lệch; khác cỡ chữ: báo đúng phần, thuộc tính, hai giá trị", () => {
    document.body.innerHTML = `<h1 style="font-size:24px">Đơn hàng</h1><button style="color:rgb(1, 2, 3)">Tạo</button>`;
    const mau = collect(T, ["font-size", "color"]);
    expect(diff(T, mau, collect(T, ["font-size", "color"]))).toEqual([]);
    document.body.innerHTML = `<h1 style="font-size:20px">Đơn hàng</h1><button style="color:rgb(1, 2, 3)">Tạo</button>`;
    expect(diff(T, mau, collect(T, ["font-size", "color"]))).toEqual([
      { key: "ten", label: "Tên màn", prop: "font-size", mau: "24px", khung: "20px" },
    ]);
  });

  it("thiếu ở khung, hay không thấy ở cả hai (bộ chọn sai): báo 'có mặt', không coi là khớp", () => {
    document.body.innerHTML = `<h1>Đơn hàng</h1>`;
    const one = collect(T, ["font-size"]);
    document.body.innerHTML = ``;
    const none = collect(T, ["font-size"]);
    expect(diff(T, one, none).map((m) => `${m.key} ${m.prop} ${m.mau}/${m.khung}`)).toEqual([
      "ten có mặt có/không có",
      "nut có mặt không có/không có",
    ]);
  });
});
