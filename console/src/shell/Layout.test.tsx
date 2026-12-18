// @vitest-environment jsdom
// Vỏ app (Task 719, chủ shop chốt 19/12: AppShell của khung cho cả app): thanh biểu tượng trái theo quyền, có số việc;
// hàng tab con cho màn con của mục đang đứng; Cài đặt có mục lục riêng; ⌘K và ô tìm; điện thoại có thanh dưới 4 mục +
// "Thêm" mở menu đầy đủ; Tổng quan là trang mở đầu; trang không có quyền, không có thật.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import type { Grant } from "../api";
import type { Screen } from "../app/nav";
import { AppRoutes, TEXT_EMPTY_HOME, TEXT_FORBIDDEN, TEXT_NOT_FOUND } from "../app/router";
import { Layout } from "./Layout";
import { NavCount } from "./NavCount";
import { OfflineBanner } from "../ui";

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

function renderAt(path: string, grants: Grant[], list: Screen[] = screens, banner: ReactNode = <p>băng</p>) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Layout screens={list} grants={grants} email="lan@elimaz.vn" banner={banner}>
          <AppRoutes screens={list} grants={grants} />
        </Layout>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Thanh biểu tượng trái (máy tính). */
const nav = () => screen.getByRole("navigation", { name: "Menu" });
/** Hàng tab con dưới thanh trên. */
const subTabs = () => screen.queryByRole("tablist", { name: "Màn con" });
const tabNames = () =>
  within(screen.getByRole("tablist", { name: "Màn con" }))
    .getAllByRole("tab")
    .map((t) => t.textContent);
const linkNames = () =>
  within(nav())
    .getAllByRole("link")
    .map((a) => a.getAttribute("aria-label"));

describe("thanh biểu tượng trái", () => {
  it("chỉ mục có quyền; mục ẩn không lên menu; Nhân viên, Sức khỏe gom vào Cài đặt", () => {
    renderAt("/san-pham", [grant("catalog.read"), grant("platform.health.read"), grant("identity.users.manage")]);
    expect(linkNames()).toEqual(["Sản phẩm", "Cài đặt"]);
  });

  it("quyền theo kho (phạm vi warehouse) vẫn hiện mục Kho", () => {
    renderAt("/kho/ton", [grant("inventory.read", { type: "warehouse", id: "w1" })]);
    expect(within(nav()).getByRole("link", { name: "Kho" })).toBeTruthy();
  });

  it("không có quyền nào → menu rỗng, thanh dưới không có mục; vào trang chủ thấy câu trống", () => {
    renderAt("/", []);
    expect(within(nav()).queryAllByRole("link")).toHaveLength(0);
    expect(within(screen.getByRole("navigation", { name: "Menu dưới" })).queryAllByRole("link")).toHaveLength(0);
    expect(screen.getByText(TEXT_EMPTY_HOME)).toBeTruthy();
  });

  it("mục đang mở có aria-current, kể cả trang con (sửa mẫu → Sản phẩm)", () => {
    renderAt("/san-pham/abc", [grant("catalog.read")]);
    expect(within(nav()).getByRole("link", { name: "Sản phẩm" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("heading", { name: "Màn sửa" })).toBeTruthy();
  });

  it("biểu tượng chỉ trang trí (ẩn với trình đọc màn hình); tên mục ở aria-label", () => {
    renderAt("/san-pham", [grant("catalog.read")]);
    const icon = within(nav()).getByRole("link", { name: "Sản phẩm" }).querySelector("svg");
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
  });

  it("ảnh người dùng: chữ đầu của email khi chưa có tên tài khoản; băng báo nằm trên nội dung", () => {
    renderAt("/san-pham", [grant("catalog.read")]);
    expect(screen.getByLabelText("lan@elimaz.vn").textContent).toBe("L");
    expect(screen.getByRole("main").firstElementChild?.textContent).toBe("băng");
  });

  it("màn cũ nằm trong lề .main; màn dựng từ khung (khung: true) chiếm trọn vùng nội dung", () => {
    const list: Screen[] = [
      ...screens,
      {
        path: "/kho/moi",
        label: "Kho mới",
        group: "Kho",
        permission: "inventory.read",
        khung: true,
        element: <h1>Mới</h1>,
      },
    ];
    const view = renderAt("/kho/ton", [grant("inventory.read")], list);
    expect(screen.getByRole("heading", { name: "Màn tồn" }).closest(".main")).not.toBeNull();
    view.unmount();
    renderAt("/kho/moi", [grant("inventory.read")], list);
    expect(screen.getByRole("heading", { name: "Mới" }).closest(".main")).toBeNull();
  });
});

describe("trang theo quyền", () => {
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

describe("hàng tab con (chủ shop chốt 19/12)", () => {
  const sub: Screen[] = [
    { path: "/don", label: "Danh sách đơn", group: "Đơn hàng", permission: "order.read", element: <h1>Đơn</h1> },
    { path: "/don/trung", label: "Đơn trùng", group: "Đơn hàng", permission: "order.read", element: <h1>Trùng</h1> },
    { path: "/live", label: "Live", group: "Hộp chat", permission: "live.read", element: <h1>Live</h1> },
  ];
  const perms = ["order.read", "live.read"].map((p) => grant(p));

  it("mục có từ hai màn con: hàng tab con có đủ màn con, màn đang đứng sáng; bấm tab đổi màn", () => {
    renderAt("/don/trung", perms, sub);
    expect(tabNames()).toEqual(["Danh sách đơn", "Đơn trùng"]);
    const tabs = within(screen.getByRole("tablist", { name: "Màn con" }));
    expect(tabs.getByRole("tab", { name: "Đơn trùng" }).getAttribute("aria-current")).toBe("page");
    expect(tabs.getByRole("tab", { name: "Danh sách đơn" }).getAttribute("aria-current")).toBeNull();
    expect(within(nav()).getByRole("link", { name: "Đơn hàng" }).getAttribute("aria-current")).toBe("page");
    act(() => {
      fireEvent.click(tabs.getByRole("tab", { name: "Danh sách đơn" }));
    });
    expect(screen.getByRole("heading", { name: "Đơn" })).toBeTruthy();
  });

  it("mục chỉ có một màn: không có hàng tab con", () => {
    renderAt("/live", perms, sub);
    expect(within(nav()).getByRole("link", { name: "Live" }).getAttribute("aria-current")).toBe("page");
    expect(subTabs()).toBeNull();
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
    const current = (name: string) =>
      within(screen.getByRole("tablist", { name: "Màn con" }))
        .getByRole("tab", { name })
        .getAttribute("aria-current");
    const view = renderAt("/khach/gop-y", [grant("customer.read")], list);
    expect(current("Góp ý")).toBe("page");
    expect(current("Khách hàng")).toBeNull();
    expect(screen.getByRole("heading", { name: "Màn góp ý" })).toBeTruthy();
    view.unmount();
    renderAt("/khach/abc", [grant("customer.read")], list);
    expect(current("Khách hàng")).toBe("page");
    expect(current("Góp ý")).toBeNull();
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
    expect(within(nav()).getByRole("link", { name: "Cài đặt" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav()).queryByRole("link", { name: "Kênh kết nối" })).toBeNull();
  });

  it("màn cài đặt có mục lục bên trái, không có hàng tab con; mục đang mở sáng; thanh trên điện thoại ghi tên màn", () => {
    renderAt("/nhan-vien", g, set);
    const toc = screen.getByRole("navigation", { name: "Mục lục cài đặt" });
    expect(within(toc).getByRole("link", { name: "Nhân viên" }).getAttribute("aria-current")).toBe("page");
    expect(within(toc).getByRole("link", { name: "Kênh kết nối" }).getAttribute("aria-current")).toBeNull();
    expect(within(nav()).getByRole("link", { name: "Cài đặt" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("heading", { name: "NV" })).toBeTruthy();
    expect(subTabs()).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Nhân viên" })).toBeTruthy();
  });

  it("màn không phải cài đặt thì không có mục lục", () => {
    renderAt("/san-pham", [grant("catalog.read"), ...g], [...screens, ...set]);
    expect(screen.queryByRole("navigation", { name: "Mục lục cài đặt" })).toBeNull();
  });
});

describe("thanh trên", () => {
  const withNew: Screen[] = [
    { path: "/don", label: "Danh sách đơn", group: "Đơn hàng", permission: "order.read", element: <h1>Đơn</h1> },
    { path: "/don/moi", label: "Lên đơn", group: "Đơn hàng", permission: "order.create", element: <h1>Lên đơn</h1> },
    { path: "/inbox", label: "Hộp chat", group: "Hộp chat", permission: "conversation.read", element: <h1>Chat</h1> },
  ];
  const all = [grant("order.read"), grant("order.create"), grant("conversation.read")];
  it("không có nút Lên đơn ở thanh trên của màn nào (nút chỉ ở màn Đơn hàng)", () => {
    for (const path of ["/don", "/inbox"]) {
      renderAt(path, all, withNew);
      for (const bar of screen.getAllByRole("banner")) {
        expect(within(bar).queryByRole("link", { name: "Lên đơn" })).toBeNull();
      }
      cleanup();
    }
  });
  it("có ô cắm cho chip của Hộp chat: #top-slot (máy tính), #top-slot-phone (điện thoại)", () => {
    renderAt("/inbox", all, withNew);
    expect(document.getElementById("top-slot")?.closest("header")).not.toBeNull();
    // Điện thoại có ô riêng trên thanh trên điện thoại (ô máy tính bị ẩn dưới 768px).
    expect(document.getElementById("top-slot-phone")?.closest("header")?.dataset.shell).toBe("phone-top");
  });
});

describe("thanh dưới điện thoại (HV11)", () => {
  const phone: Screen[] = [
    { path: "/bao-cao/tong-quan", label: "Tổng quan", group: "Báo cáo", permission: "r", element: <h1>TQ</h1> },
    { path: "/inbox", label: "Hộp chat", group: "Hộp chat", permission: "i", element: <h1>Chat</h1> },
    { path: "/don", label: "Danh sách đơn", group: "Đơn hàng", permission: "o", element: <h1>Đơn</h1> },
    { path: "/ops/stuck", label: "Đơn kẹt", group: "Vận chuyển", permission: "f", element: <h1>Kẹt</h1> },
    { path: "/kho/ton", label: "Tồn kho", group: "Kho", permission: "k", element: <h1>Tồn</h1> },
  ];
  const tabs = () => screen.getByRole("navigation", { name: "Menu dưới" });
  const more = () => within(tabs()).getByRole("button", { name: "Thêm" });

  it("Tổng quan, Chat, Đơn, Giao + Thêm; mục đang đứng sáng", () => {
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
  });

  it("mục không có quyền thì ẩn khỏi thanh dưới; Thêm luôn có", () => {
    renderAt("/inbox", [grant("i"), grant("k")], phone);
    expect(
      within(tabs())
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Chat"]);
    expect(more()).toBeTruthy();
  });

  it("Thêm mở menu đầy đủ (mục và màn con); bấm một mục → đi tới màn đó và đóng menu", async () => {
    renderAt(
      "/don",
      ["r", "i", "o", "f", "k"].map((p) => grant(p)),
      phone,
    );
    expect(more().getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more());
    const sheet = await screen.findByRole("dialog", { name: "Menu" });
    const full = within(sheet).getByRole("navigation", { name: "Menu chính" });
    expect(within(full).getByRole("link", { name: "Đơn hàng" }).getAttribute("aria-current")).toBe("page");
    act(() => {
      fireEvent.click(within(full).getByRole("link", { name: "Kho" }));
    });
    expect(screen.getByRole("heading", { name: "Tồn" })).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
    });
  });

  it("Escape đóng menu và trả focus về nút Thêm", async () => {
    renderAt("/inbox", [grant("i")], phone);
    fireEvent.click(more());
    const sheet = await screen.findByRole("dialog", { name: "Menu" });
    fireEvent.keyDown(sheet, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(more());
    });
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
  it("ô tìm ở thanh trên (máy tính) và nút tìm (điện thoại) mở hộp tìm", async () => {
    for (const name of ["Tìm mọi thứ", "Tìm"]) {
      renderAt("/san-pham", [grant("catalog.read")]);
      fireEvent.click(screen.getByRole("button", { name }));
      expect(await screen.findByRole("dialog", { name: "Tìm mọi thứ" })).toBeTruthy();
      cleanup();
    }
  });
});

describe("băng mất mạng", () => {
  // App truyền <OfflineBanner /> vào băng của vỏ (shell/App.tsx).
  it("máy mất mạng → băng Mất kết nối trên nội dung; có lại mạng thì tắt", () => {
    renderAt("/san-pham", [grant("catalog.read")], screens, <OfflineBanner />);
    expect(screen.queryByText(/Mất kết nối/)).toBeNull();
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(within(screen.getByRole("main")).getByText(/Mất kết nối/)).toBeTruthy();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByText(/Mất kết nối/)).toBeNull();
  });
});

// HV01, HV02 của mockup M3: Giao hàng ngay sau Đơn hàng, Tiền COD sau Khách hàng; số đếm trên mục (màn tự khai badge),
// quá hạn thì ô đỏ; trình đọc màn hình nghe số thật và có quá hạn hay không.
describe("thứ tự mục và số đếm (M3)", () => {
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
  const link = (name: RegExp) => within(nav()).getByRole("link", { name });
  const badge = (a: HTMLElement) => a.querySelector("span")?.textContent;

  it("Giao hàng đứng sau Đơn hàng; Tiền COD sau Khách hàng (mockup)", () => {
    renderAt(
      "/don",
      perms.map((p) => grant(p)),
      m3,
    );
    const order = linkNames()
      .map((t) => /^(Đơn hàng|Giao hàng|Tiền COD|Khách hàng)/.exec(t ?? "")?.[1])
      .filter((t) => t !== undefined);
    expect(order).toEqual(["Đơn hàng", "Giao hàng", "Khách hàng", "Tiền COD"]);
  });

  it("số ở mục là tổng số của màn con; quá hạn → ô đỏ và câu nói có quá hạn; 0 → không hiện số", async () => {
    renderAt(
      "/don",
      perms.map((p) => grant(p)),
      m3,
    );
    const call = await waitFor(() => link(/^Giao hàng \(12 việc, có việc quá hạn\)$/));
    expect(badge(call)).toBe("12");
    expect(call.querySelector("span")?.classList.contains("bg-destructive")).toBe(true);
    const cod = link(/^Tiền COD \(3 việc\)$/);
    expect(cod.querySelector("span")?.classList.contains("bg-destructive")).toBe(false);
    // Kết nối vận chuyển (số 0) nằm trong Cài đặt: không số.
    expect(within(nav()).getByRole("link", { name: "Cài đặt" }).querySelector("span")).toBeNull();
  });

  it("mục có nhiều màn con: tổng số của các con; mỗi tab con có số của mình", async () => {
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
    const parent = await waitFor(() => link(/^Giao hàng \(16 việc, có việc quá hạn\)$/));
    expect(badge(parent)).toBe("16");
    expect(tabNames()).toEqual(["Cần gọi lại12", "Đơn kẹt4"]);
  });

  it("số rất lớn hiện 99+ (menu không vỡ), câu cho trình đọc vẫn nói số thật; 99 giữ nguyên", async () => {
    const big: Screen[] = [
      {
        path: "/ops/callbacks",
        label: "Cần gọi lại",
        group: "Vận chuyển",
        permission: "f",
        badge: <NavCount n={1234567887} />,
        element: <h1>a</h1>,
      },
      { path: "/ops/stuck", label: "Đơn kẹt", group: "Vận chuyển", permission: "f", element: <h1>b</h1> },
    ];
    renderAt("/ops/stuck", [grant("f")], big);
    const parent = await waitFor(() => link(/^Giao hàng \(1\.234\.567\.887 việc\)$/));
    expect(badge(parent)).toBe("99+");
    cleanup();
    const ninetyNine: Screen[] = [
      {
        path: "/ops/callbacks",
        label: "Cần gọi lại",
        group: "Vận chuyển",
        permission: "f",
        badge: <NavCount n={99} />,
        element: <h1>a</h1>,
      },
      { path: "/ops/stuck", label: "Đơn kẹt", group: "Vận chuyển", permission: "f", element: <h1>b</h1> },
    ];
    renderAt("/ops/stuck", [grant("f")], ninetyNine);
    expect(badge(await waitFor(() => link(/^Giao hàng \(99 việc\)$/)))).toBe("99");
  });
});
