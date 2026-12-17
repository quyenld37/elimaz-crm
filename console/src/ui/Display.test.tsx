// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Avatar,
  Count,
  InfoList,
  Money,
  ProductThumb,
  Progress,
  RateBar,
  StatTile,
  StatTiles,
  StatusChip,
  formatMoney,
  initials,
} from "./Display";

afterEach(cleanup);

describe("formatMoney", () => {
  it.each([
    [1_800_000, "1.800.000 đ"],
    [289_000, "289.000 đ"],
    [0, "0 đ"],
    [999, "999 đ"],
    [1000, "1.000 đ"],
    [-300_000, "−300.000 đ"],
    [12_345_678_901, "12.345.678.901 đ"],
  ])("%d → %s", (n, text) => {
    expect(formatMoney(n)).toBe(text);
  });
});

describe("Money", () => {
  it("giá gốc gạch ngang và tô đỏ khi giảm", () => {
    render(<Money amount={289_000} was={350_000} sale />);
    expect(screen.getByText("350.000 đ").tagName).toBe("S");
    expect(screen.getByText(/289\.000 đ/).className).toContain("ui-money-sale");
  });
});

describe("Count", () => {
  it.each([
    [0, "0"],
    [12, "12"],
    [99, "99"],
    [100, "99+"],
    [1500, "99+"],
  ])("%d → %s", (n, text) => {
    render(<Count n={n} />);
    expect(screen.getByText(text)).toBeTruthy();
    cleanup();
  });
  it("đỏ khi alert", () => {
    render(<Count n={3} alert />);
    expect(screen.getByText("3").className).toContain("ui-count-red");
  });
});

describe("StatusChip, Avatar", () => {
  it("chip mang lớp của tông", () => {
    render(<StatusChip tone="danger">Cần xử lý</StatusChip>);
    expect(screen.getByText("Cần xử lý").className).toContain("ui-chip-danger");
  });
  it.each([
    ["Trần Thị Hương", "TH"],
    ["Nguyễn Văn An Bình", "AB"],
    ["linh", "L"],
    ["  ", "?"],
    ["", "?"],
    ["đỗ quyên", "ĐQ"],
    // Soát Task 675: từ bắt đầu bằng ký hiệu (dấu gạch, ngoặc, emoji) không thành chữ viết tắt.
    ["Elimaz fashion — Đầm", "FĐ"],
    ["Mai (fb)", "M"],
    ["😀 Lan", "L"],
    ["— —", "?"],
  ])("initials(%j) = %s", (name, want) => {
    expect(initials(name)).toBe(want);
  });
  it("Avatar có tên đọc được; không tên thì nói chưa có tên", () => {
    render(
      <>
        <Avatar name="Trần Hương" />
        <Avatar name="" />
      </>,
    );
    expect(screen.getByRole("img", { name: "Trần Hương" }).textContent).toBe("TH");
    expect(screen.getByRole("img", { name: "Chưa có tên" }).textContent).toBe("?");
  });
});

describe("ProductThumb", () => {
  it("không có ảnh: khung trống nói chưa có ảnh", () => {
    render(<ProductThumb alt="Váy" />);
    expect(screen.getByRole("img", { name: "Váy (chưa có ảnh)" })).toBeTruthy();
  });
  it("đang tải khung xám, tải xong thì hiện; ảnh lỗi thì khung đỏ 'Mất ảnh'", () => {
    const { container } = render(<ProductThumb src="/a.jpg" alt="Váy" />);
    const wrap = container.firstElementChild;
    expect(wrap?.className).toContain("ui-thumb-loading");
    const img = screen.getByAltText("Váy");
    fireEvent.load(img);
    expect(wrap?.className).toContain("ui-thumb-ok");
    fireEvent.error(img);
    expect(wrap?.className).toContain("ui-thumb-broken");
    expect(screen.getByRole("img", { name: "Váy (ảnh mất)" })).toBeTruthy();
    expect(screen.queryByAltText("Váy")).toBeNull();
  });
});

describe("ProductThumb ảnh mất (Task 572)", () => {
  it("lost → khung Mất ảnh có tên đọc được, không phải khung chưa có ảnh", () => {
    render(<ProductThumb lost alt="Đầm" />);
    expect(screen.getByRole("img", { name: "Đầm (ảnh mất)" }).textContent).toBe("Mất ảnh");
    expect(screen.queryByRole("img", { name: "Đầm (chưa có ảnh)" })).toBeNull();
  });
});

describe("ProductThumb đổi ảnh", () => {
  it("ảnh trước mất rồi đổi sang ảnh khác: bắt đầu lại từ trạng thái đang tải, không dính 'Mất ảnh'", () => {
    const { rerender } = render(<ProductThumb src="/a.jpg" alt="Váy" />);
    fireEvent.error(screen.getByAltText("Váy"));
    expect(screen.getByRole("img", { name: "Váy (ảnh mất)" })).toBeTruthy();
    rerender(<ProductThumb src="/b.jpg" alt="Váy" />);
    const img = screen.getByAltText("Váy");
    expect(img.getAttribute("src")).toBe("/b.jpg");
    expect(img.parentElement?.className).toContain("ui-thumb-loading");
  });
});

describe("Progress", () => {
  it("87/200: bình thường, có giá trị cho trình đọc", () => {
    render(<Progress value={87} max={200} unit="lượt" />);
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("87");
    expect(bar.className).not.toContain("red");
    expect(screen.getByText("87 / 200 lượt")).toBeTruthy();
  });
  it("96/100: đỏ và ghi 'sắp hết'", () => {
    render(<Progress value={96} max={100} warnText="sắp hết" />);
    expect(screen.getByRole("progressbar").className).toContain("ui-progress-red");
    expect(screen.getByText("96 / 100 · sắp hết")).toBeTruthy();
  });
  it("max = 0 không chia cho 0; vượt max thì kẹp ở 100%", () => {
    const { container, rerender } = render(<Progress value={5} max={0} />);
    // Thanh của Progress shadcn (Task 704) trượt bằng translateX: 0% là lùi hết -100%, đầy là -0%.
    const bar = () => container.querySelector("[data-slot=progress-indicator]")?.getAttribute("style") ?? "";
    expect(bar()).toContain("translateX(-100%)");
    rerender(<Progress value={150} max={100} />);
    expect(bar()).toMatch(/translateX\(-?0%\)/u);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
  });
});

describe("InfoList", () => {
  it("giá trị trống ghi —, kể cả null, chuỗi rỗng, chuỗi khoảng trắng", () => {
    render(
      <InfoList
        items={[
          { label: "Mã khách", value: "KH000231" },
          { label: "Ghi chú", value: "" },
          { label: "Email", value: null },
          { label: "Địa chỉ", value: "   " },
        ]}
      />,
    );
    expect(screen.getByText("KH000231")).toBeTruthy();
    expect(screen.getAllByText("—")).toHaveLength(3);
  });
});

describe("StatTile", () => {
  it("ô chỉ đọc: nhãn, số, dòng nhỏ; không phải nút", () => {
    render(
      <StatTiles label="Tóm tắt">
        <StatTile label="Có thể bán" value="2.418" sub="cái · 1.062 mã" />
      </StatTiles>,
    );
    const g = screen.getByRole("group", { name: "Tóm tắt" });
    expect(g.textContent).toBe("Có thể bán2.418cái · 1.062 mã");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("ô chính (featured, Task 700): nền chàm, phần thêm nằm cuối ô; alert thắng featured", () => {
    const { rerender } = render(
      <StatTile label="Doanh số hôm nay" value="18.450.000 ₫" featured extra={<i data-testid="muc-tieu" />} />,
    );
    const tile = screen.getByText("Doanh số hôm nay").parentElement;
    expect(tile?.className).toContain("ui-stat-featured");
    expect(tile?.lastElementChild).toBe(screen.getByTestId("muc-tieu"));
    rerender(<StatTile label="Doanh số hôm nay" value="0" featured alert />);
    expect(screen.getByText("Doanh số hôm nay").parentElement?.className).not.toContain("ui-stat-featured");
  });

  it("ô bấm được: nút có aria-pressed, gọi onClick; alert tô đỏ", () => {
    const onClick = vi.fn();
    render(<StatTile label="Thiếu so với phần giữ" value="2" alert pressed onClick={onClick} />);
    const b = screen.getByRole("button", { name: /Thiếu so với phần giữ/ });
    expect(b.getAttribute("aria-pressed")).toBe("true");
    expect(b.className).toContain("ui-stat-alert");
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("ô liên kết (Task 601): là link có aria-current khi đang mở, kèm dòng so kỳ trước", () => {
    render(
      <MemoryRouter>
        <StatTile label="Đơn lên" value="8" sub="gồm 1 đơn đã hủy" delta={<b>▲ 60%</b>} to="/bao-cao/don" current />
      </MemoryRouter>,
    );
    const a = screen.getByRole("link", { name: /Đơn lên/ });
    expect(a.getAttribute("href")).toBe("/bao-cao/don");
    expect(a.getAttribute("aria-current")).toBe("true");
    expect(a.textContent).toBe("Đơn lên8gồm 1 đơn đã hủy▲ 60%");
  });

  it("ô không liên kết có delta vẫn là khối tĩnh, không aria-current", () => {
    render(<StatTile label="Tỷ lệ hoàn" value="6,2%" delta={<i>▼ 0,8 điểm</i>} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("▼ 0,8 điểm")).toBeTruthy();
  });
});

describe("RateBar (Task 646: thanh nhận/hoàn ở hồ sơ, danh sách khách)", () => {
  it("chữ theo mockup, hai phần của thanh theo tỷ lệ máy chủ trả (không tự tính lại)", () => {
    const { container } = render(<RateBar received={9} returned={2} rateBp={1818} />);
    expect(screen.getByText("Nhận 9 · hoàn 2 (18,18%)")).toBeTruthy();
    const bar = container.querySelector(".ui-rate-bar");
    expect(bar?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector<HTMLElement>(".ui-rate-ret")?.style.width).toBe("18.18%");
    expect(container.querySelector<HTMLElement>(".ui-rate-ok")?.style.width).toBe("81.82%");
    expect(container.querySelector(".ui-rate-hi")).toBeNull();
  });

  it("Hay hoàn (alert): chữ đỏ đậm; chỉ thanh (showText=false) thì thanh có tên cho trình đọc", () => {
    const { container, rerender } = render(<RateBar received={6} returned={4} rateBp={4000} alert />);
    expect(container.querySelector(".ui-rate")?.className).toContain("ui-rate-hi");
    rerender(<RateBar received={6} returned={4} rateBp={4000} alert showText={false} />);
    expect(screen.queryByText(/Nhận 6/)).toBeNull();
    expect(screen.getByRole("img", { name: "Nhận 6 · hoàn 4 (40%)" })).toBeTruthy();
  });

  it("chưa có đơn nào xong: '—', thanh rỗng; tỷ lệ ngoài khoảng bị chặn 0–100%", () => {
    const { container, rerender } = render(<RateBar received={0} returned={0} rateBp={0} />);
    expect(screen.getByText("—")).toBeTruthy();
    expect(container.querySelector<HTMLElement>(".ui-rate-ok")?.style.width).toBe("0%");
    expect(container.querySelector<HTMLElement>(".ui-rate-ret")?.style.width).toBe("0%");
    rerender(<RateBar received={1} returned={0} rateBp={-5} />);
    expect(container.querySelector<HTMLElement>(".ui-rate-ok")?.style.width).toBe("100%");
    rerender(<RateBar received={0} returned={3} rateBp={12000} />);
    expect(container.querySelector<HTMLElement>(".ui-rate-ret")?.style.width).toBe("100%");
    expect(container.querySelector<HTMLElement>(".ui-rate-ok")?.style.width).toBe("0%");
  });
});

describe("StatTile tông (ux-0312)", () => {
  it("attention là ô vàng; alert (gấp) thắng attention", () => {
    render(
      <>
        <StatTile label="Thiếu so với phần giữ" value="7" attention />
        <StatTile label="Lỗi" value="2" alert attention />
      </>,
    );
    expect(screen.getByText("Thiếu so với phần giữ").parentElement?.className).toContain("ui-stat-attention");
    const bad = screen.getByText("Lỗi").parentElement?.className ?? "";
    expect(bad).toContain("ui-stat-alert");
    expect(bad).not.toContain("ui-stat-attention");
  });
});
