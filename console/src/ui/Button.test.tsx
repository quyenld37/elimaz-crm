// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button, IconButton } from "./Button";

afterEach(cleanup);

describe("Button", () => {
  it("bấm gọi onClick; mặc định type=button (không gửi form)", () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Lưu sản phẩm</Button>);
    const b = screen.getByRole("button", { name: "Lưu sản phẩm" });
    expect(b.getAttribute("type")).toBe("button");
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("đang chạy: khóa, aria-busy, có chữ cho trình đọc, bấm không gọi lại, giữ chữ nút để giữ bề rộng", () => {
    const onClick = vi.fn();
    render(
      <Button loading loadingLabel="Đang lưu…" onClick={onClick}>
        Lưu
      </Button>,
    );
    const b = screen.getByRole("button");
    expect((b as HTMLButtonElement).disabled).toBe(true);
    expect(b.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("Đang lưu…")).toBeTruthy();
    expect(screen.getByText("Lưu").className).toContain("ui-btn-label-hidden");
    fireEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("khóa kèm lý do: câu lý do hiện cạnh nút và gắn aria-describedby", () => {
    const onClick = vi.fn();
    render(
      <Button disabledReason="Chưa đủ thông tin" onClick={onClick}>
        Lưu
      </Button>,
    );
    const b = screen.getByRole("button", { name: "Lưu" });
    expect((b as HTMLButtonElement).disabled).toBe(true);
    const why = screen.getByText("Chưa đủ thông tin");
    expect(b.getAttribute("aria-describedby")).toBe(why.id);
    fireEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("khóa không lý do (disabled) vẫn khóa; không có câu lý do", () => {
    render(<Button disabled>Lưu</Button>);
    expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(true);
  });

  it("các loại: primary, danger, danger-line, text, cỡ nhỏ", () => {
    render(
      <>
        <Button variant="primary">A</Button>
        <Button variant="danger">B</Button>
        <Button variant="danger-line" size="sm">
          C
        </Button>
        <Button variant="text">D</Button>
      </>,
    );
    expect(screen.getByText("A").parentElement?.className).toContain("ui-btn-primary");
    expect(screen.getByText("B").parentElement?.className).toContain("ui-btn-danger");
    expect(screen.getByText("C").parentElement?.className).toContain("ui-btn-sm");
    expect(screen.getByText("D").parentElement?.className).toContain("ui-btn-text");
  });

  it("liên kết giữ aria-label (tên riêng cho từng hàng)", () => {
    render(
      <MemoryRouter>
        <Button to="/vai-tro/1" aria-label="Sửa Quản lý">
          Sửa
        </Button>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Sửa Quản lý" }).getAttribute("href")).toBe("/vai-tro/1");
  });

  it("có `to`: là liên kết; khóa thì là nút khóa chứ không phải liên kết", () => {
    const { rerender } = render(
      <MemoryRouter>
        <Button to="/don">Về danh sách đơn</Button>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Về danh sách đơn" }).getAttribute("href")).toBe("/don");
    rerender(
      <MemoryRouter>
        <Button to="/don" disabledReason="Chưa có đơn">
          Về danh sách đơn
        </Button>
      </MemoryRouter>,
    );
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(true);
  });

  it("có `href`: là liên kết ngoài (tel:); khóa thì là nút khóa", () => {
    const { rerender } = render(<Button href="tel:0912888000">Gọi 0912 888 000</Button>);
    expect(screen.getByRole("link", { name: "Gọi 0912 888 000" }).getAttribute("href")).toBe("tel:0912888000");
    rerender(
      <Button href="tel:0912888000" disabledReason="Chưa có số">
        Gọi
      </Button>,
    );
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Gọi" }).disabled).toBe(true);
  });

  it("có `href`: liên kết ra ngoài trông như nút; mở tab khác thì có rel an toàn; tải tệp có download", () => {
    render(
      <>
        <Button href="tel:0901234567">Gọi</Button>
        <Button href="https://example.com/p" target="_blank">
          Mở Facebook
        </Button>
        <Button href="/f.jpg" download="f.jpg">
          Tải về
        </Button>
      </>,
    );
    expect(screen.getByRole("link", { name: "Gọi" }).getAttribute("href")).toBe("tel:0901234567");
    const out = screen.getByRole("link", { name: "Mở Facebook" });
    expect(out.getAttribute("target")).toBe("_blank");
    expect(out.getAttribute("rel")).toBe("noreferrer noopener");
    expect(out.className).toContain("ui-btn");
    expect(screen.getByRole("link", { name: "Tải về" }).getAttribute("download")).toBe("f.jpg");
  });

  it("IconButton có tên đọc được", () => {
    render(<IconButton label="Mở đơn" icon="↗" />);
    expect(screen.getByRole("button", { name: "Mở đơn" })).toBeTruthy();
  });
});
