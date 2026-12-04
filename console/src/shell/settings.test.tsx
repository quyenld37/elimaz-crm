// @vitest-environment jsdom
// Trang Cài đặt và góc tài khoản (H2–H5 của docs/mockups/ux-2911/nhom-he-thong.html): mục lục chia 5 nhóm, Bộ component
// ở đáy, số đỏ lấy từ Sức khỏe, lưới thẻ có mô tả, hộp "Hệ thống cần xem", tên và vai trò ở góc tài khoản.
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Grant } from "../api";
import type { Screen } from "../app/nav";
import { AppRoutes } from "../app/router";
import { Layout } from "./Layout";
import { groupSettings } from "./settingsGroups";

const api = vi.hoisted(() => ({ getPlatformHealth: vi.fn(), listStaff: vi.fn(), listRoles: vi.fn() }));
vi.mock("../api", async (orig) => ({ ...(await orig<typeof import("../api")>()), ...api }));
const ok = (data: unknown) => Promise.resolve({ data, response: new Response("{}", { status: 200 }) });
const forbidden = () =>
  Promise.resolve({ error: { error: "forbidden" }, response: new Response("{}", { status: 403 }) });

const all = { type: "all" as const, id: "" };
const grants = (...p: string[]): Grant[] => p.map((permission) => ({ permission, scope: all }));
const s = (path: string, label: string, group: Screen["group"], permission: string): Screen => ({
  path,
  label,
  group,
  permission,
  element: <h1>{label}</h1>,
});
const SET: Screen[] = [
  s("/nhan-vien", "Nhân viên", "Quản trị", "identity.users.manage"),
  s("/bo-component", "Bộ component", "Quản trị", "identity.users.manage"),
  s("/he-thong/viec-nen", "Việc nền", "Hệ thống", "platform.jobs.manage"),
  s("/suc-khoe", "Sức khỏe hệ thống", "Hệ thống", "platform.health.read"),
  s("/settings/channels", "Kênh kết nối", "Hộp chat", "channel.manage"),
  s("/cai-dat/don", "Cài đặt đơn", "Đơn hàng", "order.settings.manage"),
  s("/website/khoa-dich-vu", "Khóa dịch vụ", "Website", "identity.service_keys.manage"),
];
const ALL = grants(
  "identity.users.manage",
  "platform.jobs.manage",
  "platform.health.read",
  "channel.manage",
  "order.settings.manage",
  "identity.service_keys.manage",
);

const health = (over: { dead?: number; inDoubt?: number; ingestAge?: number } = {}) => ({
  processes: [
    { role: "api", lastHeartbeatAgeS: 5 },
    { role: "worker", lastHeartbeatAgeS: 5 },
    { role: "ingest", lastHeartbeatAgeS: over.ingestAge ?? 5 },
  ],
  queue: { dead: over.dead ?? 0, inDoubt: over.inDoubt ?? 0, pending: 0, oldestPendingAgeS: 0 },
  ingest: { spoolFiles: 0 },
  backup: {},
  errors: [{ fingerprint: "a1f9c2aa", name: "x", message: "", role: "worker", count: 1 }],
  alerts: [],
});

function renderAt(path: string, g: Grant[], list: Screen[] = SET) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Layout screens={list} grants={g} email="lan@elimaz.vn" userId="u1" banner={null}>
          <AppRoutes screens={list} grants={g} />
        </Layout>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.getPlatformHealth.mockReset().mockImplementation(() => ok(health()));
  api.listStaff.mockReset().mockImplementation(() =>
    ok([
      {
        id: "u1",
        email: "lan@elimaz.vn",
        displayName: "Nguyễn Thị Lan",
        status: "active",
        version: 1,
        grants: [
          { roleKey: "owner", scopeType: "all", scopeId: "" },
          { roleKey: "sale", scopeType: "all", scopeId: "" },
        ],
      },
    ]),
  );
  api.listRoles.mockReset().mockImplementation(() =>
    ok([
      { id: "r1", key: "owner", name: "Chủ", status: "active", permissions: [] },
      { id: "r2", key: "sale", name: "Bán hàng", status: "active", permissions: [] },
    ]),
  );
});
afterEach(cleanup);

describe("groupSettings (H2, H4)", () => {
  it("chia 5 nhóm theo thứ tự, bỏ nhóm rỗng, Bộ component tách riêng, màn lạ theo nhóm cũ", () => {
    const { sections, tech } = groupSettings([
      ...SET,
      s("/settings/moi", "Màn mới", "Vận chuyển", "x"),
      s("/settings/zalo", "Zalo", "Hộp chat", "x"),
    ]);
    expect(sections.map((x) => x.group)).toEqual(["Bán hàng", "Hộp chat", "Website", "Người và quyền", "Hệ thống"]);
    expect(sections[0]?.items.map((x) => x.label)).toEqual(["Cài đặt đơn", "Màn mới"]);
    expect(sections[1]?.items.map((x) => x.label)).toEqual(["Kênh kết nối", "Zalo"]);
    expect(sections[4]?.items.map((x) => x.label)).toEqual(["Sức khỏe hệ thống", "Việc nền"]);
    expect(tech.map((x) => x.path)).toEqual(["/bo-component"]);
  });

  it("tài khoản chỉ có một nhóm thì chỉ còn nhóm đó", () => {
    const only = SET.filter((x) => x.path === "/nhan-vien");
    expect(groupSettings(only).sections.map((x) => x.group)).toEqual(["Người và quyền"]);
  });
});

describe("mục lục Cài đặt (H2–H4)", () => {
  it("nhóm có tiêu đề; Bộ component (kỹ thuật) ở đáy mục lục, không có thẻ ở trang Tất cả cài đặt", () => {
    renderAt("/nhan-vien", ALL);
    const toc = screen.getByRole("navigation", { name: "Mục lục cài đặt" });
    expect(
      within(toc)
        .getAllByRole("group")
        .map((g) => g.getAttribute("aria-label")),
    ).toEqual(["Bán hàng", "Hộp chat", "Website", "Người và quyền", "Hệ thống"]);
    const links = within(toc).getAllByRole("link");
    expect(links.at(-1)?.textContent).toBe("Bộ component (kỹ thuật)");
  });

  it("trang Tất cả cài đặt: thẻ có mô tả, không có thẻ Bộ component", () => {
    renderAt("/cai-dat", ALL);
    const region = screen.getByRole("region", { name: "Bán hàng" });
    expect(within(region).getByRole("link", { name: /Cài đặt đơn/ }).textContent).toContain("Giữ đơn nháp");
    const hub = document.querySelector(".settings-groups");
    expect(hub).not.toBeNull();
    expect(hub?.textContent).not.toContain("Bộ component");
    // ux-0312: trang có đầu trang chuẩn.
    expect(screen.getByRole("heading", { level: 1, name: "Cài đặt" })).toBeTruthy();
  });

  it("chưa được giao cài đặt nào → câu hướng dẫn", () => {
    renderAt("/cai-dat", grants("catalog.read"), SET);
    expect(screen.getByText("Tài khoản này chưa được giao cài đặt nào")).toBeTruthy();
  });
});

describe("số đỏ hệ thống cần xem (H3, H5)", () => {
  it("2 việc hỏng + 1 không chắc + ingest ngừng → số đỏ ở Việc nền, chấm ở Sức khỏe, tổng ở menu, hộp đỏ ở trang", async () => {
    api.getPlatformHealth.mockImplementation(() => ok(health({ dead: 2, inDoubt: 1, ingestAge: 245 })));
    renderAt("/nhan-vien", ALL);
    const menu0 = screen.getByRole("navigation", { name: "Menu chính" });
    await waitFor(() => {
      expect(
        within(menu0)
          .getByRole("link", { name: /Cài đặt/ })
          .querySelector(".nav-n")?.textContent,
      ).toBe("4");
    });
    const toc = screen.getByRole("navigation", { name: "Mục lục cài đặt" });
    expect(
      within(toc)
        .getByRole("link", { name: /Việc nền/ })
        .querySelector(".nav-n")?.textContent,
    ).toBe("3");
    expect(
      within(toc)
        .getByRole("link", { name: /Sức khỏe hệ thống/ })
        .querySelector(".nav-n")?.textContent,
    ).toBe("•");
    cleanup();
    renderAt("/cai-dat", ALL);
    const box = await screen.findByRole("alert");
    expect(box.textContent).toContain("3 việc nền hỏng hoặc không chắc đã gửi");
    expect(box.textContent).toContain("ingest ngừng");
    const card = screen.getByRole("region", { name: "Hệ thống" });
    expect(within(card).getByRole("link", { name: /Việc nền/ }).textContent).toContain("2 hỏng · 1 không chắc đã gửi");
  });

  it.each([
    ["bình thường → không số, không hộp đỏ", () => undefined],
    [
      "không đọc được Sức khỏe (403) → không số, không báo lỗi ở mục lục",
      () => api.getPlatformHealth.mockImplementation(forbidden),
    ],
  ])("%s", async (_ten, setup) => {
    setup();
    renderAt("/nhan-vien", ALL);
    await waitFor(() => {
      expect(api.getPlatformHealth).toHaveBeenCalled();
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.querySelector(".settings-toc .nav-n")).toBeNull();
  });

  it("không có quyền xem sức khỏe → không gọi máy chủ", () => {
    renderAt("/cai-dat", grants("identity.users.manage"));
    expect(api.getPlatformHealth).not.toHaveBeenCalled();
  });
});

describe("góc tài khoản", () => {
  it("có quyền quản lý nhân viên: tên, vai trò và email; nút tài khoản mang tên", async () => {
    renderAt("/nhan-vien", ALL);
    const corner = await waitFor(() => {
      const el = document.querySelector(".side-user");
      expect(el?.textContent).toContain("Nguyễn Thị Lan");
      return el;
    });
    expect(corner?.textContent).toContain("Chủ · Bán hàng · lan@elimaz.vn");
    expect(corner?.getAttribute("title")).toBe("lan@elimaz.vn");
    expect(screen.getByRole("button", { name: "Tài khoản Nguyễn Thị Lan (lan@elimaz.vn)" }).textContent).toBe("N");
  });

  it("không có quyền quản lý nhân viên: chỉ email, không gọi danh sách nhân viên", () => {
    renderAt("/cai-dat", grants("platform.health.read"));
    expect(document.querySelector(".side-user")?.textContent).toContain("lan@elimaz.vn");
    expect(api.listStaff).not.toHaveBeenCalled();
  });
});
