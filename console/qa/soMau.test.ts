// @vitest-environment jsdom
// So kiểu dáng khung với màn mẫu (Task 716): lệch một thuộc tính là lỗi; bộ chọn không khớp (kể cả cả hai bên) cũng là lỗi.
import { afterEach, describe, expect, it } from "vitest";
import { collect, diff, textSkipped, type Target } from "./soMau.ts";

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

  it("chữ ẩn ở cả hai trang (display:none, sr-only, không có chữ): bỏ cỡ chữ, độ đậm, cao dòng, ghi lại; nền vẫn so", () => {
    const P = ["font-size", "font-weight", "line-height", "background-color"];
    document.body.innerHTML = `<h1 style="font-size:16px;background-color:rgb(1, 1, 1)"><svg></svg></h1><button style="font-size:16px">Tạo</button>`;
    const mau = collect(T, P);
    document.body.innerHTML = `<h1 style="font-size:14px;font-weight:500;background-color:rgb(2, 2, 2)"><span style="display:none">Đơn</span><span class="sr-only">Đơn</span></h1><button style="font-size:14px">Tạo</button>`;
    const khung = collect(T, P);
    expect(diff(T, mau, khung).map((m) => `${m.key} ${m.prop}`)).toEqual(["ten background-color", "nut font-size"]);
    expect(textSkipped(T, mau, khung)).toEqual(["Tên màn"]);
  });

  it("chữ hiện ở một bên, ẩn ở bên kia: báo lệch 'chữ hiện' và vẫn so thuộc tính chữ", () => {
    document.body.innerHTML = `<h1 style="font-size:16px">Đơn</h1>`;
    const mau = collect(T, ["font-size"]);
    document.body.innerHTML = `<h1 style="font-size:14px"><span style="display:none">Đơn</span></h1>`;
    expect(
      diff(T, mau, collect(T, ["font-size"]))
        .filter((m) => m.key === "ten")
        .map((m) => m.prop),
    ).toEqual(["font-size", "chữ hiện"]);
  });

  it("ô số có kiểu chữ riêng không tính là chữ của phần; ô nhập có chữ gợi ý là chữ hiện (không bỏ thuộc tính chữ)", () => {
    const P = ["font-size"];
    document.body.innerHTML = `<h1 style="font-size:16px"><span style="font-size:10px">37</span></h1><button><input placeholder="Tìm đơn" style="font:inherit"></button>`;
    const mau = collect(T, P);
    document.body.innerHTML = `<h1 style="font-size:14px"><span style="font-size:10px">37</span><span style="display:none">Đơn</span></h1><button><input placeholder="Tìm đơn" style="font:inherit"></button>`;
    const khung = collect(T, P);
    expect(textSkipped(T, mau, khung)).toEqual(["Tên màn"]);
    expect(mau.nut?.["chữ hiện"]).toBe("có");
  });
});
