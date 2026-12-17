// @vitest-environment jsdom
// Khung điều hướng K1 (Task 577, mockup docs/mockups/ux-2911): menu 12 mục có biểu tượng và số, mục mở xuống, Cài đặt gom,
// ⌘K, nút + Lên đơn, thanh dưới điện thoại, Tổng quan là trang mở đầu; thanh trên và menu trượt; trang không có quyền.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Grant } from "../api";
import type { Screen } from "../app/nav";
import { AppRoutes, TEXT_EMPTY_HOME, TEXT_FORBIDDEN, TEXT_NOT_FOUND } from "../app/router";
import { Layout } from "./Layout";
import { NavCount } from "./NavCount";

afterEach(() => {
  cleanup();
});

const all = { type: "all" as const, id: "" };
const grant = (permission: string, scope: Grant["scope"] = all): Grant => ({ permission, scope });

const screens: Screen[] = [
  {
    path: "/san-pham",
    also: ["/san-pham/:id"],
    label: "Danh sách sản phẩm",
    group: "Sản phẩm",
    permission: "catalog.read",
    element: <h1>Màn sản phẩm</h1>,
  },
  {
    path: "/san-pham/:id",
    label: "Sửa mẫu",
    group: "Sản phẩm",
    permission: "catalog.read",
    hidden: true,
    element: <h1>Màn sửa</h1>,
  },
  { path: "/kho/ton", label: "Tồn kho", group: "Kho", permission: "inventory.read", element: <h1>Màn tồn</h1> },
  {
    path: "/nhan-vien",
    label: "Nhân viên",
    group: "Quản trị",
    permission: "identity.users.manage",
    element: <h1>Màn nhân viên</h1>,
  },
  {
    path: "/suc-khoe",
    label: "Sức khỏe hệ thống",
    group: "Hệ thống",
    permission: "platform.health.read",
    element: <h1>Màn sức khỏe</h1>,
  },
];

function renderAt(path: string, grants: Grant[], list: Screen[] = screens) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Layout screens={list} grants={grants} email="lan@elimaz.vn" banner={<p>băng</p>}>
          <AppRoutes screens={list} grants={grants} />
        </Layout>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const nav = () => screen.getByRole("navigation", { name: "Menu chính" });
const linkNames = () =>
  within(nav())
    .getAllByRole("link")
    .map((a) => a.textContent);

describe("menu trái", () => {
  it("mục theo mockup; chỉ mục có quyền; mục ẩn không lên menu; Nhân viên, Sức khỏe gom vào Cài đặt", () => {
    renderAt("/san-pham", [grant("catalog.read"), grant("platform.health.read"), grant("identity.users.manage")]);
    const groups = within(nav())
      .getAllByRole("group")
      .map((g) => g.getAttribute("aria-label"));
    expect(groups).toEqual(["Hàng hóa", "Cài đặt"]);
    expect(linkNames()).toEqual(["Sản phẩm", "Cài đặt"]);
  });

  it("quyền theo kho (phạm vi warehouse) vẫn hiện mục Kho", () => {
    renderAt("/kho/ton", [grant("inventory.read", { type: "warehouse", id: "w1" })]);
    expect(within(nav()).getByRole("link", { name: "Kho" })).toBeTruthy();
  });

  it("không có quyền nào → menu rỗng, không thanh dưới; vào trang chủ thấy câu trống", () => {
    renderAt("/", []);
    expect(within(nav()).queryAllByRole("link")).toHaveLength(0);
    expect(screen.queryByRole("navigation", { name: "Menu nhanh" })).toBeNull();
    expect(screen.getByText(TEXT_EMPTY_HOME)).toBeTruthy();
  });

  it("mục đang mở có aria-current, kể cả trang con (sửa mẫu → Sản phẩm)", () => {
    renderAt("/san-pham/abc", [grant("catalog.read")]);
    expect(within(nav()).getByRole("link", { name: "Sản phẩm" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("heading", { name: "Màn sửa" })).toBeTruthy();
  });

  it("mục có path khớp đúng đường thắng mục chỉ khớp qua also (/khach/gop-y và also /khach/:id, Task 461)", () => {
    const list: Screen[] = [
      {
        path: "/khach",
        also: ["/khach/:id"],
        label: "Khách hàng",
        group: "Khách hàng",
        permission: "customer.read",
        element: <h1>Màn khách</h1>,
      },
      {
        path: "/khach/:id",
        label: "Hồ sơ khách",
        group: "Khách hàng",
        permission: "customer.read",
        hidden: true,
        element: <h1>Màn hồ sơ</h1>,
      },
      {
        path: "/khach/gop-y",
        label: "Góp ý",
        group: "Khách hàng",
        permission: "customer.read",
        element: <h1>Màn góp ý</h1>,
      },
    ];
    const view = renderAt("/khach/gop-y", [grant("customer.read")], list);
    expect(within(nav()).getByRole("link", { name: "Góp ý" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav()).getByRole("link", { name: "Khách hàng" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("heading", { name: "Màn góp ý" })).toBeTruthy();
    view.unmount();
    renderAt("/khach/abc", [grant("customer.read")], list);
    expect(within(nav()).getByRole("link", { name: "Khách hàng" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav()).getByRole("link", { name: "Góp ý" }).getAttribute("aria-current")).toBeNull();
  });

  it("trang chủ chuyển tới màn đầu tiên có quyền", () => {
    renderAt("/", [grant("inventory.read", { type: "warehouse", id: "w1" })]);
    expect(screen.getByRole("heading", { name: "Màn tồn" })).toBeTruthy();
  });

  it("màn có thật nhưng không có quyền → Không có quyền, nêu tên màn, nút về màn đầu tiên có quyền", () => {
    renderAt("/nhan-vien", [grant("catalog.read")]);
    expect(screen.getByRole("heading", { name: TEXT_FORBIDDEN })).toBeTruthy();
    expect(
      screen.getByText("Tài khoản của bạn không được xem Nhân viên. Cần thì nhờ Chủ shop cấp quyền."),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Về trang Danh sách sản phẩm" }).getAttribute("href")).toBe("/san-pham");
    expect(screen.queryByRole("heading", { name: "Màn nhân viên" })).toBeNull();
    expect(screen.queryByText(TEXT_NOT_FOUND)).toBeNull();
  });

  it("không có quyền và không có màn nào được phép → không có nút về", () => {
    renderAt("/san-pham/abc", []);
    expect(screen.getByText("Tài khoản của bạn không được xem Sửa mẫu. Cần thì nhờ Chủ shop cấp quyền.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /^Về trang/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Màn sửa" })).toBeNull();
  });

  it("trang không có thật → câu không tìm thấy", () => {
    renderAt("/khong-co", [grant("catalog.read")]);
    expect(screen.getByText(TEXT_NOT_FOUND)).toBeTruthy();
  });

  it("ô người dùng có email; băng báo nằm trên nội dung", () => {
    renderAt("/san-pham", [grant("catalog.read")]);
    expect(screen.getAllByText("lan@elimaz.vn").length).toBeGreaterThan(0);
    const main = screen.getByRole("main");
    expect(main.firstElementChild?.textContent).toBe("băng");
  });

  // Task 675: initials() bỏ từ bắt đầu bằng ký hiệu; email (chưa có tên tài khoản) vẫn ra chữ đầu.
  it("ảnh ô người dùng: chữ đầu của email khi chưa có tên tài khoản", () => {
    renderAt("/san-pham", [grant("catalog.read")]);
    expect(screen.getByRole("img", { name: "lan@elimaz.vn" }).textContent).toBe("L");
  });

  it("mỗi mục có biểu tượng (chỉ trang trí, ẩn với trình đọc màn hình)", () => {
    renderAt("/san-pham", [grant("catalog.read")]);
    const icon = within(nav()).getByRole("link", { name: "Sản phẩm" }).querySelector("svg.nav-ic");
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("Tổng quan là trang mở đầu (HV13)", () => {
  const withHome: Screen[] = [
    { path: "/inbox", label: "Hộp chat", group: "Hộp chat", permission: "inbox.read", element: <h1>Màn chat</h1> },
    {
      path: "/bao-cao/tong-quan",
      label: "Tổng quan",
      group: "Báo cáo",
      permission: "report.sales.read",
      element: <h1>Màn tổng quan</h1>,
    },
  ];
  it("có quyền doanh số → mở Tổng quan, đứng đầu menu", () => {
    renderAt("/", [grant("inbox.read"), grant("report.sales.read")], withHome);
    expect(screen.getByRole("heading", { name: "Màn tổng quan" })).toBeTruthy();
    expect(linkNames()[0]).toBe("Tổng quan");
  });
  it("không có quyền doanh số → mở mục đầu tiên có quyền, không có Tổng quan", () => {
    renderAt("/", [grant("inbox.read")], withHome);
    expect(screen.getByRole("heading", { name: "Màn chat" })).toBeTruthy();
    expect(linkNames()).toEqual(["Hộp chat"]);
  });
});

describe("mục mở xuống (HV7)", () => {
  const sub: Screen[] = [
    { path: "/don", label: "Danh sách đơn", group: "Đơn hàng", permission: "order.read", element: <h1>Đơn</h1> },
    { path: "/don/trung", label: "Đơn trùng", group: "Đơn hàng", permission: "order.read", element: <h1>Trùng</h1> },
    { path: "/live", label: "Live", group: "Hộp chat", permission: "live.read", element: <h1>Live</h1> },
    { path: "/ops/stuck", label: "Đơn kẹt", group: "Vận chuyển", permission: "ful.read", element: <h1>Kẹt</h1> },
    { path: "/ops/review", label: "Cần xem", group: "Vận chuyển", permission: "ful.read", element: <h1>Xem</h1> },
  ];
  const perms = ["order.read", "live.read", "ful.read"].map((p) => grant(p));

  it("chỉ mục đang đứng mở sẵn; bấm mục khác thì mở, bấm lại thì đóng", () => {
    renderAt("/don/trung", perms, sub);
    const orders = within(nav()).getByRole("button", { name: /^Đơn hàng/ });
    const delivery = within(nav()).getByRole("button", { name: /^Giao hàng/ });
    expect(orders.getAttribute("aria-expanded")).toBe("true");
    expect(delivery.getAttribute("aria-expanded")).toBe("false");
    expect(within(nav()).getByRole("link", { name: "Đơn trùng" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav()).queryByRole("link", { name: "Đơn kẹt" })).toBeNull();
    fireEvent.click(delivery);
    expect(delivery.getAttribute("aria-expanded")).toBe("true");
    expect(within(nav()).getByRole("link", { name: "Đơn kẹt" })).toBeTruthy();
    fireEvent.click(orders);
    expect(orders.getAttribute("aria-expanded")).toBe("false");
  });

  it("mục chỉ có một màn là liên kết thẳng, không có mũi tên", () => {
    renderAt("/live", perms, sub);
    expect(within(nav()).getByRole("link", { name: "Live" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav()).queryByRole("button", { name: /^Live/ })).toBeNull();
  });
});

describe("Cài đặt gom một chỗ (HV8)", () => {
  const set: Screen[] = [
    {
      path: "/settings/channels",
      label: "Kênh kết nối",
      group: "Hộp chat",
      permission: "ch.read",
      element: <h1>Kênh</h1>,
    },
    { path: "/nhan-vien", label: "Nhân viên", group: "Quản trị", permission: "id.manage", element: <h1>NV</h1> },
  ];
  const g = [grant("ch.read"), grant("id.manage")];

  it("vào Cài đặt (/cai-dat) là mở thẳng mục đầu tiên; mục lục liệt kê đủ mọi cài đặt có quyền, không còn Tất cả cài đặt", () => {
    renderAt("/cai-dat", g, set);
    const tocNav = screen.getByRole("navigation", { name: "Mục lục cài đặt" });
    expect(within(tocNav).queryByRole("link", { name: "Tất cả cài đặt" })).toBeNull();
    expect(
      within(tocNav)
        .getAllByRole("link")
        .some((a) => a.getAttribute("aria-current") === "page"),
    ).toBe(true);
    expect(within(tocNav).getByRole("link", { name: /Nhân viên/ })).toBeTruthy();
    const toc = screen.getAllByRole("link", { name: /Kênh kết nối/ });
    expect(toc.length).toBeGreaterThan(0);
    expect(within(nav()).getByRole("link", { name: "Cài đặt" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav()).queryByRole("link", { name: "Kênh kết nối" })).toBeNull();
  });

  it("màn cài đặt có mục lục bên trái; mục đang mở sáng; thanh trên ghi tên màn", () => {
    renderAt("/nhan-vien", g, set);
    const toc = screen.getByRole("navigation", { name: "Mục lục cài đặt" });
    expect(within(toc).getByRole("link", { name: "Nhân viên" }).getAttribute("aria-current")).toBe("page");
    expect(within(toc).getByRole("link", { name: "Kênh kết nối" }).getAttribute("aria-current")).toBeNull();
    expect(within(nav()).getByRole("link", { name: "Cài đặt" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("heading", { name: "NV" })).toBeTruthy();
    // ux-0312: thanh trên là đường dẫn "Cài đặt / Nhân viên", không lặp tiêu đề trang.
    expect([...document.querySelectorAll(".top .top-trail li")].map((li) => li.textContent)).toEqual([
      "Cài đặt",
      "Nhân viên",
    ]);
  });

  it("màn không phải cài đặt thì không có mục lục", () => {
    renderAt("/san-pham", [grant("catalog.read"), ...g], [...screens, ...set]);
    expect(screen.queryByRole("navigation", { name: "Mục lục cài đặt" })).toBeNull();
  });
});

describe("thanh trên ux-0312 (chủ shop duyệt 03/12)", () => {
  const withNew: Screen[] = [
    { path: "/don", label: "Danh sách đơn", group: "Đơn hàng", permission: "order.read", element: <h1>Đơn</h1> },
    { path: "/don/moi", label: "Lên đơn", group: "Đơn hàng", permission: "order.create", element: <h1>Lên đơn</h1> },
    { path: "/inbox", label: "Hộp chat", group: "Hộp chat", permission: "conversation.read", element: <h1>Chat</h1> },
  ];
  const all = [grant("order.read"), grant("order.create"), grant("conversation.read")];
  it("không còn nút Lên đơn ở thanh trên của bất kỳ màn nào (nút chỉ ở màn Đơn hàng)", () => {
    for (const path of ["/don", "/inbox"]) {
      renderAt(path, all, withNew);
      expect(within(screen.getByRole("banner")).queryByRole("link", { name: "Lên đơn" })).toBeNull();
      cleanup();
    }
  });
  it("thanh trên không lặp tiêu đề: hiện đường dẫn nhóm / màn, còn ô cắm cho chip của Hộp chat", () => {
    renderAt("/inbox", all, withNew);
    const bar = screen.getByRole("banner");
    expect(within(bar).queryByRole("heading")).toBeNull();
    expect(bar.querySelector("#top-slot")).not.toBeNull();
    expect(bar.querySelector("#top-crumb")).not.toBeNull();
  });
});

describe("thanh 4 mục dưới đáy điện thoại (HV11)", () => {
  const phone: Screen[] = [
    { path: "/bao-cao/tong-quan", label: "Tổng quan", group: "Báo cáo", permission: "r", element: <h1>TQ</h1> },
    { path: "/inbox", label: "Hộp chat", group: "Hộp chat", permission: "i", element: <h1>Chat</h1> },
    { path: "/don", label: "Danh sách đơn", group: "Đơn hàng", permission: "o", element: <h1>Đơn</h1> },
    { path: "/ops/stuck", label: "Đơn kẹt", group: "Vận chuyển", permission: "f", element: <h1>Kẹt</h1> },
    { path: "/kho/ton", label: "Tồn kho", group: "Kho", permission: "k", element: <h1>Tồn</h1> },
  ];
  const tabs = () => screen.getByRole("navigation", { name: "Menu nhanh" });

  it("Tổng quan, Chat, Đơn, Giao + Thêm; mục đang đứng sáng; Thêm mở menu đầy đủ", () => {
    renderAt(
      "/don",
      ["r", "i", "o", "f", "k"].map((p) => grant(p)),
      phone,
    );
    expect(
      within(tabs())
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Tổng quan", "Chat", "Đơn", "Giao"]);
    expect(within(tabs()).getByRole("link", { name: "Đơn" }).getAttribute("aria-current")).toBe("page");
    expect(within(tabs()).getByRole("link", { name: "Giao" }).getAttribute("href")).toBe("/ops/stuck");
    fireEvent.click(within(tabs()).getByRole("button", { name: "Thêm" }));
    expect(screen.getByRole("button", { name: "Mở menu" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("mục không có quyền thì ẩn khỏi thanh dưới; Thêm luôn có", () => {
    renderAt("/inbox", [grant("i"), grant("k")], phone);
    expect(
      within(tabs())
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Chat"]);
    expect(within(tabs()).getByRole("button", { name: "Thêm" })).toBeTruthy();
  });
});

describe("ô tìm mọi thứ (HV9)", () => {
  it("⌘K và Ctrl K mở hộp tìm ở mọi màn; gõ tên màn thấy liên kết tới màn; Esc đóng", async () => {
    renderAt("/san-pham", [grant("catalog.read"), grant("inventory.read")]);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(document, { key: "k", metaKey: true });
    const dlg = await screen.findByRole("dialog", { name: "Tìm mọi thứ" });
    fireEvent.change(within(dlg).getByRole("searchbox"), { target: { value: "ton kho" } });
    fireEvent.keyDown(within(dlg).getByRole("searchbox"), { key: "Enter" });
    const hit = await within(dlg).findByRole("link", { name: "Tồn kho" });
    expect(hit.getAttribute("href")).toBe("/kho/ton");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    expect(await screen.findByRole("dialog", { name: "Tìm mọi thứ" })).toBeTruthy();
  });

  it("ô tìm ở thanh trên mở hộp tìm", async () => {
    renderAt("/san-pham", [grant("catalog.read")]);
    fireEvent.click(within(screen.getByRole("banner")).getByRole("button", { name: "Tìm mọi thứ" }));
    expect(await screen.findByRole("dialog", { name: "Tìm mọi thứ" })).toBeTruthy();
  });
});

describe("băng mất mạng", () => {
  it("máy mất mạng → băng Mất kết nối trong khung; có lại mạng thì tắt", () => {
    renderAt("/san-pham", [grant("catalog.read")]);
    expect(screen.queryByText(/Mất kết nối/)).toBeNull();
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByText(/Mất kết nối/)).toBeTruthy();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByText(/Mất kết nối/)).toBeNull();
  });
});

describe("thanh trên và menu trượt (điện thoại)", () => {
  // Sidebar của shadcn thành tấm trượt (Sheet) dưới 768px (Task 704).
  const wide = window.innerWidth;
  beforeEach(() => {
    window.innerWidth = 390;
  });
  afterEach(() => {
    window.innerWidth = wide;
  });

  it("thanh trên có tên màn đang mở", () => {
    renderAt("/kho/ton", [grant("inventory.read")]);
    expect(screen.getByRole("banner").textContent).toContain("Tồn kho");
  });

  it("☰ mở menu, Escape đóng và trả focus về nút", async () => {
    renderAt("/san-pham", [grant("catalog.read")]);
    const btn = screen.getByRole("button", { name: "Mở menu" });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector(".app")?.classList.contains("nav-open")).toBe(true);
    // Menu mở (Sheet của shadcn, hộp modal): phần trang sau ẩn với trình đọc màn hình, nên hỏi kèm hidden.
    expect(screen.getByRole("main", { hidden: true }).hasAttribute("inert")).toBe(true);
    await waitFor(() => {
      expect(document.activeElement?.closest("nav")).toBe(nav());
    });
    fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("main").hasAttribute("inert")).toBe(false);
    await waitFor(() => {
      expect(document.activeElement).toBe(btn);
    });
  });

  it("bấm một mục trong menu → đi tới màn đó và đóng menu", () => {
    renderAt("/san-pham", [grant("catalog.read"), grant("inventory.read")]);
    fireEvent.click(screen.getByRole("button", { name: "Mở menu" }));
    act(() => {
      fireEvent.click(within(nav()).getByRole("link", { name: "Kho" }));
    });
    expect(screen.getByRole("heading", { name: "Màn tồn" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mở menu" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("bấm nền mờ → đóng menu", async () => {
    renderAt("/san-pham", [grant("catalog.read")]);
    fireEvent.click(screen.getByRole("button", { name: "Mở menu" }));
    // Radix nghe "bấm ra ngoài" sau một nhịp kể từ lúc mở.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const scrim = document.querySelector("[data-slot=sheet-overlay]");
    if (scrim === null) throw new Error("không có nền mờ");
    fireEvent.click(scrim);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Mở menu", hidden: true }).getAttribute("aria-expanded")).toBe("false");
    });
  });

  it("nút tài khoản có chữ đầu của email và mở menu (ô người dùng ở cuối menu)", () => {
    renderAt("/san-pham", [grant("catalog.read")]);
    const acc = screen.getByRole("button", { name: "Tài khoản lan@elimaz.vn" });
    expect(acc.textContent).toBe("L");
    fireEvent.click(acc);
    expect(screen.getByRole("button", { name: "Mở menu", hidden: true }).getAttribute("aria-expanded")).toBe("true");
  });
});

// HV01, HV02 của mockup M3 (docs/mockups/m3/khung.js): nhóm "Vận chuyển", "Tiền" ngay sau "Đơn hàng"; số đếm cạnh mục
// menu (màn tự khai badge), quá hạn thì nền đỏ; số đọc được bằng trình đọc màn hình.
describe("nhóm Vận chuyển, Tiền và số đếm trên menu (M3)", () => {
  const m3: Screen[] = [
    { path: "/don", label: "Danh sách đơn", group: "Đơn hàng", permission: "order.read", element: <h1>Đơn</h1> },
    { path: "/khach", label: "Khách hàng", group: "Khách hàng", permission: "customer.read", element: <h1>Khách</h1> },
    {
      path: "/cod",
      label: "Đối soát COD",
      group: "Tiền",
      permission: "cash.read",
      badge: <NavCount n={3} />,
      element: <h1>COD</h1>,
    },
    {
      path: "/ops/callbacks",
      label: "Cần gọi lại",
      group: "Vận chuyển",
      permission: "fulfillment.read",
      badge: <NavCount n={12} late={3} />,
      element: <h1>Gọi lại</h1>,
    },
    {
      path: "/settings/carriers",
      label: "Kết nối vận chuyển",
      group: "Vận chuyển",
      permission: "fulfillment.carrier_accounts.read",
      badge: <NavCount n={0} />,
      element: <h1>Kết nối</h1>,
    },
  ];
  const perms = ["order.read", "customer.read", "cash.read", "fulfillment.read", "fulfillment.carrier_accounts.read"];

  it("Giao hàng đứng sau Đơn hàng; Tiền COD ở khu Tiền và số liệu sau Khách hàng (mockup)", () => {
    renderAt(
      "/don",
      perms.map((p) => grant(p)),
      m3,
    );
    const order = linkNames()
      .map((t) => /^(Đơn hàng|Giao hàng|Tiền COD|Khách hàng)/.exec(t)?.[1])
      .filter((t) => t !== undefined);
    expect(order).toEqual(["Đơn hàng", "Giao hàng", "Khách hàng", "Tiền COD"]);
  });

  it("số đếm cạnh tên mục cha là tổng số của mục con; quá hạn → nền đỏ và câu có số quá hạn; 0 → không hiện số", () => {
    renderAt(
      "/don",
      perms.map((p) => grant(p)),
      m3,
    );
    const call = within(nav()).getByRole("link", { name: /^Giao hàng/ });
    const n = call.querySelector(".nav-n");
    expect(n?.textContent).toBe("12");
    expect(n?.classList.contains("is-late")).toBe(true);
    expect(call.textContent).toContain("12 việc, 3 quá hạn");
    const cod = within(nav()).getByRole("link", { name: /^Tiền COD/ });
    expect(cod.querySelector(".nav-n")?.classList.contains("is-late")).toBe(false);
    expect(cod.textContent).toContain("3 việc");
    // Kết nối vận chuyển (số 0) nằm trong Cài đặt: không số.
    expect(within(nav()).getByRole("link", { name: "Cài đặt" }).querySelector(".nav-n")).toBeNull();
  });

  it("mục cha có nhiều màn con: tổng số của các con; mỗi dòng con có số của mình", () => {
    const two: Screen[] = [
      {
        path: "/ops/callbacks",
        label: "Cần gọi lại",
        group: "Vận chuyển",
        permission: "f",
        badge: <NavCount n={12} late={3} />,
        element: <h1>a</h1>,
      },
      {
        path: "/ops/stuck",
        label: "Đơn kẹt",
        group: "Vận chuyển",
        permission: "f",
        badge: <NavCount n={4} />,
        element: <h1>b</h1>,
      },
    ];
    renderAt("/ops/stuck", [grant("f")], two);
    const parent = within(nav()).getByRole("button", { name: /^Giao hàng/ });
    expect(parent.querySelector(".nav-n")?.textContent).toBe("16");
    expect(parent.querySelector(".nav-n")?.classList.contains("is-late")).toBe(true);
    expect(
      within(nav())
        .getByRole("link", { name: /^Đơn kẹt/ })
        .querySelector(".nav-n")?.textContent,
    ).toBe("4");
  });
  it("số đếm rất lớn hiện 99+ (menu không vỡ), câu cho trình đọc vẫn nói số thật; 99 giữ nguyên", () => {
    const big: Screen[] = [
      {
        path: "/ops/callbacks",
        label: "Cần gọi lại",
        group: "Vận chuyển",
        permission: "f",
        badge: <NavCount n={1234567887} />,
        element: <h1>a</h1>,
      },
      {
        path: "/ops/stuck",
        label: "Đơn kẹt",
        group: "Vận chuyển",
        permission: "f",
        badge: <NavCount n={99} />,
        element: <h1>b</h1>,
      },
    ];
    renderAt("/ops/stuck", [grant("f")], big);
    const parent = within(nav()).getByRole("button", { name: /^Giao hàng/ });
    expect(parent.querySelector(".nav-n")?.textContent).toBe("99+");
    expect(parent.textContent).toContain("1234567986 việc");
    const stuck = within(nav()).getByRole("link", { name: /^Đơn kẹt/ });
    expect(stuck.querySelector(".nav-n")?.textContent).toBe("99");
    const callbacks = within(nav()).getByRole("link", { name: /^Cần gọi lại/ });
    expect(callbacks.querySelector(".nav-n")?.textContent).toBe("99+");
    expect(callbacks.textContent).toContain("1234567887 việc");
  });
});
