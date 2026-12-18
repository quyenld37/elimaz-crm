// @vitest-environment jsdom
// Trang mẫu kiểu dáng (Task 715): mọi tổ hợp hướng × màn × trạng thái dựng được, đúng trạng thái hiện ra, và tham số
// URL lạ rơi về mặc định. Không so hình (ảnh chụp trên GitHub Actions, workflow mau-giao-dien.yml).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CHI_THUONG, HUONG, MAN, MauApp, TRANG_THAI, readMau, readParams } from "./MauApp";

afterEach(cleanup);

const EXPECT: Record<string, RegExp> = {
  loi: /Không tải được|Chưa lưu được: 3 lỗi/u,
  rong: /Không có đơn nào khớp bộ lọc|Chưa có đơn nào/u,
};

describe("trang mẫu 18/12", () => {
  for (const huong of HUONG)
    for (const man of MAN)
      for (const tt of CHI_THUONG.includes(man) ? (["thuong"] as const) : TRANG_THAI)
        it(`${huong} · ${man} · ${tt}`, () => {
          const { container } = render(<MauApp huong={huong} man={man} tt={tt} />);
          expect(container.querySelector("main")).not.toBeNull();
          const want = man === "don" ? EXPECT[tt] : tt === "loi" ? EXPECT.loi : undefined;
          if (want !== undefined) expect(screen.getAllByText(want).length).toBeGreaterThan(0);
          if (tt === "tai") expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
        });

  it("đơn · thường có 3 đơn chọn sẵn và thanh thao tác hàng loạt", () => {
    render(<MauApp huong="a" man="don" tt="thuong" />);
    expect(screen.getByText("Đã chọn 3 đơn")).toBeTruthy();
    // Chỉ đơn còn "Chờ xác nhận" xác nhận được: 1 trong 3 đơn chọn sẵn; nút nói đúng số, 2 đơn kia bị bỏ qua.
    expect(screen.getByRole("button", { name: "Xác nhận 1 đơn" })).toBeTruthy();
    expect(screen.getByText("2 đơn không còn chờ xác nhận, sẽ bỏ qua")).toBeTruthy();
  });

  it("C · đơn · thường: thanh chọn nói đúng số đơn xác nhận được", () => {
    render(<MauApp huong="c" man="don" tt="thuong" />);
    expect(screen.getByRole("button", { name: "Xác nhận 1 đơn" })).toBeTruthy();
  });

  it("C · chat: danh sách cuộc chat, tin nhắn, ô trả lời nhanh", () => {
    render(<MauApp huong="c" man="chat" tt="thuong" />);
    expect(screen.getByText("Chờ trả lời · 3")).toBeTruthy();
    expect(screen.getByText("chờ 4 giờ")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bảng size" })).toBeTruthy();
  });

  it("C · sản phẩm, bảng rộng: hết hàng, ẩn, nháp; bấm một dòng thì bảng thu trái, form mở; Esc về bảng", async () => {
    render(<MauApp huong="c" man="sp" tt="thuong" />);
    expect(screen.getAllByText("Đang ẩn").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Bản nháp").length).toBeGreaterThan(0);
    const row = document.querySelector('tr[data-row="ASML-0912-1"]');
    if (!(row instanceof HTMLElement)) throw new Error("không thấy dòng ASML-0912-1");
    fireEvent.click(row);
    expect(await screen.findByText("Sản phẩm 2 / 14")).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(await screen.findByText("Sản phẩm 3 / 14")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(await screen.findByRole("button", { name: /Sửa hàng loạt/u })).toBeTruthy();
  });

  it("C · phím đã được ô chọn, hộp thoại dùng (preventDefault) hay đang gõ trong ô thì không đổi, không đóng dòng", async () => {
    render(<MauApp huong="c" man="sp" tt="thuong" mo />);
    expect(await screen.findByText("Sản phẩm 1 / 14")).toBeTruthy();
    for (const key of ["ArrowDown", "Escape"]) {
      const ev = new KeyboardEvent("keydown", { key, cancelable: true });
      ev.preventDefault();
      window.dispatchEvent(ev);
    }
    const input = screen.getByLabelText("Tên sản phẩm");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.getByText("Sản phẩm 1 / 14")).toBeTruthy();
  });

  it("C · sản phẩm, hl: hộp sửa hàng loạt nói đúng số sẽ đổi", () => {
    render(<MauApp huong="c" man="sp" tt="thuong" hl />);
    expect(screen.getByText("Đã chọn 3 sản phẩm")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Sửa hàng loạt 3 sản phẩm" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Đổi giá 3 sản phẩm (35 biến thể)" })).toBeTruthy();
  });

  it("C · đơn và khách: bảng rộng trước, mo mở sẵn dòng đầu", () => {
    render(<MauApp huong="c" man="don" tt="thuong" mo />);
    expect(screen.getByText("Đơn 1 / 25")).toBeTruthy();
    cleanup();
    render(<MauApp huong="c" man="khach" tt="thuong" />);
    expect(screen.getByText("8.214 khách")).toBeTruthy();
  });

  it("tham số lạ rơi về a · don · thuong", () => {
    expect(readParams("?huong=z&man=&tt=xyz")).toEqual({ huong: "a", man: "don", tt: "thuong", mo: false, hl: false });
    expect(readParams("?huong=c&man=sp&tt=loi&mo=ASML-0912-1&hl")).toEqual({
      huong: "c",
      man: "sp",
      tt: "loi",
      mo: true,
      hl: true,
    });
  });

  it("bộ màu thử của C: đọc từ ?mau=, lạ thì về màu gốc", () => {
    expect(readMau("?huong=c&mau=bien")).toBe("bien");
    expect(readMau("?mau=navy")).toBe("navy");
    expect(readMau("?mau=xyz")).toBe("goc");
    expect(readMau("")).toBe("goc");
  });
});
