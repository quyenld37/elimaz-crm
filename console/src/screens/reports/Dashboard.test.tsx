// @vitest-environment jsdom
// Màn Tổng quan /bao-cao/tong-quan (Task 239, M6-16; mockup docs/m6/mockup/tong-quan.html trạng thái A–H; BC01, BC05):
// số của kịch bản chín đơn, khối Chờ xử lý, bấm ô mở danh sách chi tiết, chạy nền, xuất Excel theo quyền, trạng thái
// trống/lỗi/bận, phạm vi một Page.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  BACKGROUND,
  DASH,
  EMPTY_DASH,
  LONG_NAME,
  ONE_PAGE,
  OWNER,
  TODO,
  amounts,
  busySteps,
  fakeReports,
  installFakeNow,
  settleRun,
  orderRow,
  renderDashboard,
} from "./reportsTestkit";

installFakeNow();

function owner(el: HTMLElement | null): HTMLElement {
  if (el === null) throw new Error("thiếu phần tử cha");
  return el;
}

const kpi = (name: RegExp) => screen.getByRole("link", { name });

describe("Dashboard — đầu trang (B1, B4)", () => {
  it("Tải lại và Xuất Excel nằm ở góc phải đầu trang; cách tính gom vào Cách tính", async () => {
    renderDashboard(fakeReports());
    await screen.findByRole("link", { name: /^Đơn lên/ });
    const head = document.querySelector<HTMLElement>(".ui-ph");
    if (head === null) throw new Error("thiếu đầu trang");
    expect(within(head).getByRole("button", { name: /Tải lại/ })).toBeTruthy();
    expect(within(head).getByRole("button", { name: /Xuất Excel/ })).toBeTruthy();
    const calc = screen.getByText("Cách tính").closest("details");
    expect(calc?.open).toBe(false);
    expect(within(calc as HTMLElement).getByText(/Doanh số = tiền hàng sau giảm giá/)).toBeTruthy();
  });
});

describe("Dashboard — số liệu kịch bản chín đơn", () => {
  it("Hôm nay: 8 đơn lên, 1.910.000 doanh số, 272.857 giá trị TB, hủy 1, thành công 2, hoàn 1, khách trả 1 cái", async () => {
    const f = fakeReports();
    renderDashboard(f);
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(within(kpi(/^Đơn lên/)).getByText("8")).toBeTruthy();
    expect(within(kpi(/^Đơn lên/)).getByText("gồm 1 đơn đã hủy")).toBeTruthy();
    expect(within(kpi(/^Doanh số/)).getByText("1.910.000 ₫")).toBeTruthy();
    expect(within(kpi(/^Doanh số/)).getByText("7 đơn chưa hủy")).toBeTruthy();
    expect(within(kpi(/^Giá trị TB/)).getByText("272.857 ₫")).toBeTruthy();
    // Hoàn 1 / (thành công 2 + hoàn 1) = 33,3%.
    expect(within(kpi(/^Tỷ lệ hoàn/)).getByText("33,3%")).toBeTruthy();
    expect(within(kpi(/^Tỷ lệ hoàn/)).getByText("1 hoàn / 3 đơn đã xong")).toBeTruthy();
    // Bốn số chính (mockup man-chinh) cộng ô Lợi nhuận gộp (chủ shop yêu cầu 12/12/2026); bốn ô còn lại ở Báo cáo đơn.
    expect(document.querySelectorAll(".ui-stats .ui-stat").length).toBe(5);
    expect(screen.queryByRole("link", { name: /^Đơn hủy/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Hàng khách trả/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Báo cáo đơn" }).getAttribute("href")).toBe("/bao-cao/don?ky=today");
    // Gọi đúng kỳ Hôm nay theo giờ Việt Nam.
    expect(f.gets[0]).toBe("/api/v1/reports/sales/dashboard?from=2026-11-27&to=2026-11-27");
    expect(screen.getByText(/Cập nhật lúc/)).toBeTruthy();
  });

  it("Theo kênh: thanh tỷ lệ doanh số 68/19/13% và dòng chữ từng kênh; không còn khối Chờ xử lý 3 ô (HV12)", async () => {
    renderDashboard(fakeReports());
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(screen.queryByText("Chờ xử lý")).toBeNull();
    expect(screen.queryByRole("table", { name: "Theo kênh" })).toBeNull();
    const list = owner(screen.getByRole("heading", { name: "Theo kênh" }).parentElement);
    const items = within(list)
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(items).toEqual(["Facebook 5 đơn · 1.300.000 ₫", "Website 1 đơn · 360.000 ₫", "Nhập tay 1 đơn · 250.000 ₫"]);
    const widths = Array.from(within(list).getByRole("img", { name: "Tỷ lệ doanh số theo kênh" }).children).map((i) =>
      Math.round(parseFloat((i as HTMLElement).style.width)),
    );
    expect(widths).toEqual([68, 19, 13]);
    expect(screen.getByText(/Doanh số = tiền hàng sau giảm giá/)).toBeTruthy();
  });

  it("kênh lạ (unknown) hiện 'Không xác định'; kênh không có đơn không có nút bấm", async () => {
    const f = fakeReports({
      dashboard: {
        ...DASH,
        byChannel: [...DASH.byChannel, { channel: "unknown", placed: amounts(0, 0), active: amounts(0, 0) }],
      },
    });
    renderDashboard(f);
    const row = (await screen.findByText("Không xác định")).closest("li");
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).queryAllByRole("button").length).toBe(0);
  });

  it("không có đơn xong: tỷ lệ hoàn '—'; doanh số 0 thì thanh kênh rỗng", async () => {
    renderDashboard(
      fakeReports({
        dashboard: {
          ...DASH,
          delivered: amounts(0, 0),
          returned: amounts(0, 0),
          active: amounts(0, 0),
          byChannel: DASH.byChannel.map((r) => ({ ...r, active: amounts(0, 0) })),
        },
      }),
    );
    await screen.findByText("—", { selector: ".ui-stat-v" });
    expect(within(owner(screen.getByText("Tỷ lệ hoàn").closest(".ui-stat"))).getByText("—")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Tỷ lệ doanh số theo kênh" }).children.length).toBe(0);
  });
});

describe("Dashboard — bấm ô số mở danh sách chi tiết (hành vi (a))", () => {
  it("ô Tỷ lệ hoàn mở danh sách đơn hoàn theo ngày hoàn tất (basis=completed)", async () => {
    const f = fakeReports({ drill: { returned: [orderRow(1), orderRow(9)] } });
    renderDashboard(f);
    fireEvent.click(await screen.findByRole("link", { name: /^Tỷ lệ hoàn/ }));
    expect(await screen.findByRole("heading", { name: "Hoàn · 2 đơn" })).toBeTruthy();
    const q = new URLSearchParams(f.gets.find((g) => g.includes("/drilldown"))?.split("?")[1]);
    expect([q.get("metric"), q.get("basis")]).toEqual(["returned", "completed"]);
    expect(screen.getByText(/theo ngày hoàn tất/, { selector: "p.xs" })).toBeTruthy();
  });

  it("ngăn mở ở ?o=pending_confirm → DrilldownPanel gọi metric=pending_confirm, đầu bảng '1 đơn', dòng O4", async () => {
    const f = fakeReports();
    renderDashboard(f, "/bao-cao/tong-quan?o=pending_confirm");
    expect(await screen.findByRole("heading", { name: "Chờ xác nhận · 1 đơn" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "DH0004804" })).toBeTruthy();
    const call = f.gets.find((g) => g.includes("/drilldown"));
    expect(new URLSearchParams(call?.split("?")[1]).get("metric")).toBe("pending_confirm");
    // Nút ✕ đóng ngăn.
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Chờ xác nhận · 1 đơn" })).toBeNull();
    });
  });

  it("bấm số của kênh Facebook → cellDimension=channel, cellKey=facebook, metric=placed_active", async () => {
    const f = fakeReports({ drill: { placed_active: [orderRow(1), orderRow(2)] } });
    renderDashboard(f);
    const item = (await screen.findByText("Facebook")).closest("li");
    fireEvent.click(within(item as HTMLElement).getByRole("button"));
    expect(await screen.findByRole("heading", { name: "Đơn chưa hủy · Facebook · 2 đơn" })).toBeTruthy();
    const q = new URLSearchParams(f.gets.find((g) => g.includes("/drilldown"))?.split("?")[1]);
    expect([q.get("cellDimension"), q.get("cellKey"), q.get("metric")]).toEqual([
      "channel",
      "facebook",
      "placed_active",
    ]);
  });

  it("ngăn mở ở địa chỉ (?o=…): tải lại trang vẫn đúng ô, nút '← Tổng quan' (điện thoại) đóng ngăn", async () => {
    const f = fakeReports();
    renderDashboard(f, "/bao-cao/tong-quan?o=pending_confirm");
    expect(await screen.findByRole("heading", { name: "Chờ xác nhận · 1 đơn" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "← Tổng quan" }));
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: /1 đơn$/ })).toBeNull();
    });
  });

  it("bấm mã đơn mở màn chi tiết đơn của M2 (/don/:id)", async () => {
    const f = fakeReports();
    const { router } = renderDashboard(f, "/bao-cao/tong-quan?o=pending_confirm");
    fireEvent.click(await screen.findByRole("link", { name: "DH0004804" }));
    await screen.findByText("Trang đơn");
    expect(router.state.location.pathname).toMatch(/^\/don\/0195f3b2-/);
  });
});

describe("Dashboard — chọn kỳ", () => {
  it("đổi kỳ khi ngăn chi tiết đang mở (?o=…) thì bỏ ô đang mở khỏi địa chỉ, giữ kỳ mới (Task 616)", async () => {
    const { router } = renderDashboard(fakeReports(), "/bao-cao/tong-quan?o=placed_active");
    await screen.findByRole("link", { name: /^Đơn lên/ });
    fireEvent.click(screen.getByRole("radio", { name: "7 ngày" }));
    await waitFor(() => {
      expect(router.state.location.search).toContain("ky=7d");
    });
    expect(router.state.location.search).not.toContain("o=");
  });

  it("bấm 7 ngày gọi lại API với 21/11–27/11 và hiện bảng Theo ngày có thanh ngang; ngày không đơn không có nút", async () => {
    const f = fakeReports();
    renderDashboard(f);
    await screen.findByRole("link", { name: /^Đơn lên/ });
    f.dashboard = {
      ...DASH,
      period: { from: "2026-11-21", to: "2026-11-27" },
      byDay: [
        { day: "2026-11-27", active: amounts(7, 1910000), delivered: amounts(2, 750000) },
        { day: "2026-11-26", active: amounts(16, 5120000), delivered: amounts(14, 4400000) },
        { day: "2026-11-25", active: amounts(0, 0), delivered: amounts(0, 0) },
      ],
    };
    fireEvent.click(screen.getByRole("radio", { name: "7 ngày" }));
    const table = await screen.findByRole("table", { name: "Theo ngày" });
    expect(f.gets.at(-1)).toBe("/api/v1/reports/sales/dashboard?from=2026-11-21&to=2026-11-27");
    const rows = within(table).getAllByRole("row");
    expect(rows[1]?.textContent).toContain("27/11/2026");
    const empty = within(table).getByText("25/11/2026").closest("tr");
    expect(within(empty as HTMLElement).queryAllByRole("button").length).toBe(0);
    expect(table.querySelectorAll(".bar i").length).toBe(3);
    // Thanh dài nhất = ngày doanh số lớn nhất (26/11); ngày không đơn 0%.
    const widths = [...table.querySelectorAll<HTMLElement>(".bar i")].map((i) => i.style.width);
    expect(widths).toEqual(["37%", "100%", "0%"]);
  });

  it("một ngày: không có bảng Theo ngày", async () => {
    renderDashboard(fakeReports());
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(screen.queryByRole("table", { name: "Theo ngày" })).toBeNull();
  });
});

describe("Dashboard — trạng thái", () => {
  it("không có đơn: số 0, giá trị TB '—', thông báo trống của mockup", async () => {
    renderDashboard(fakeReports({ dashboard: EMPTY_DASH }));
    expect(await screen.findByText("Chưa có đơn nào lên hôm nay")).toBeTruthy();
    const tb = screen.getByText("Giá trị TB").closest<HTMLElement>(".ui-stat");
    expect(within(tb ?? document.body).getByText("—")).toBeTruthy();
    const placed = screen.getByText("Đơn lên").closest<HTMLElement>(".ui-stat");
    expect(within(placed ?? document.body).getByText("0")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /^Đơn lên/ })).toBeNull(); // 0 đơn: không có gì để mở
  });

  it("đang tải: không hiện số cũ, chọn kỳ khóa (nhãn tải: ReportBanners.test)", async () => {
    renderDashboard(fakeReports());
    // Chờ đúng lúc đang tải (sau khi biết quyền, trước khi số về): không số cũ, chọn kỳ khóa.
    await waitFor(() => {
      expect(screen.queryByText("1.910.000 ₫")).toBeNull();
      expect(screen.getByRole<HTMLButtonElement>("radio", { name: "7 ngày" }).disabled).toBe(true);
    });
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(screen.getByRole<HTMLButtonElement>("radio", { name: "7 ngày" }).disabled).toBe(false);
  });

  it("lỗi tải 500 → 'Không tải được báo cáo' có nút Thử lại; Thử lại tải được", async () => {
    const f = fakeReports({ steps: [{ status: 500, body: { error: "internal", request_id: "7f3a9c" } }] });
    renderDashboard(f);
    expect(await screen.findByText("Không tải được báo cáo.")).toBeTruthy();
    expect(screen.getByText(/Hệ thống gặp lỗi/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    await screen.findByRole("link", { name: /^Đơn lên/ });
  });

  it("503 retry_later → 'Hệ thống đang bận, thử lại sau ít giây'", async () => {
    const f = fakeReports({
      steps: busySteps(),
    });
    renderDashboard(f);
    expect(await screen.findByText("Hệ thống đang bận, thử lại sau ít giây")).toBeTruthy();
  });

  it("403 → hộp lỗi quyền", async () => {
    renderDashboard(fakeReports({ steps: [{ status: 403, body: { error: "forbidden", request_id: "r" } }] }));
    expect(await screen.findByText("Bạn chưa được cấp quyền làm việc này")).toBeTruthy();
  });

  it("quá 366 ngày ở Tùy chọn: không gọi API, nút Xem khóa", async () => {
    const f = fakeReports();
    renderDashboard(f, "/bao-cao/tong-quan?ky=custom&tu=2026-01-01&den=2027-01-03");
    expect(await screen.findByText(/Khoảng tối đa 366 ngày; đang chọn 368 ngày/)).toBeTruthy();
    expect(f.gets.filter((g) => g.includes("/dashboard"))).toEqual([]);
  });

  it("người chỉ có quyền một Page: dòng 'Phạm vi', không có nút Xuất Excel", async () => {
    renderDashboard(fakeReports({ grants: ONE_PAGE }));
    expect(await screen.findByText(/Phạm vi: chỉ đơn của Page bạn được giao/)).toBeTruthy();
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(screen.queryByRole("button", { name: "Xuất Excel" })).toBeNull();
  });
});

describe("Dashboard — chạy nền (BC05)", () => {
  it("run_in_background → thông báo 'Báo cáo nặng, đang chạy nền…', đúng một POST; báo hiệu xong → hiện số", async () => {
    const f = fakeReports({ steps: [BACKGROUND] });
    const { qc } = renderDashboard(f);
    expect(await screen.findByText("Báo cáo nặng, đang chạy nền. Sẽ báo khi xong.")).toBeTruthy();
    await waitFor(() => {
      expect(f.writes.length).toBe(1);
    });
    expect(f.writes[0]?.key).toBeTruthy();
    expect(screen.queryByRole("link", { name: /^Đơn lên/ })).toBeNull();
    await settleRun(f, qc, { status: "ready", result: { ...DASH } });
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(within(kpi(/^Đơn lên/)).getByText("8")).toBeTruthy();
    expect(f.writes.length).toBe(1);
  });

  it("lần chạy nền quá nặng → 'Báo cáo quá nặng, thu hẹp khoảng thời gian.'", async () => {
    const f = fakeReports({ steps: [BACKGROUND] });
    const { qc } = renderDashboard(f);
    await settleRun(f, qc, { status: "failed", reason: "too_heavy" });
    expect(await screen.findByText("Báo cáo quá nặng, thu hẹp khoảng thời gian.")).toBeTruthy();
  });
});

/** Mở Tổng quan, bấm Xuất Excel và chờ thông báo "Đang tạo tệp". */
async function startExport() {
  const f = fakeReports();
  const { qc } = renderDashboard(f);
  await screen.findByRole("link", { name: /^Đơn lên/ });
  fireEvent.click(screen.getByRole("button", { name: "Xuất Excel" }));
  await screen.findByText("Đang tạo tệp, xem ở Tệp xuất");
  return { f, qc };
}

describe("Dashboard — Xuất Excel (hành vi (b))", () => {
  it("người có report.export phạm vi toàn shop thấy nút; bấm → một POST xlsx có Idempotency-Key, thông báo 'Đang tạo tệp'", async () => {
    const f = fakeReports();
    renderDashboard(f);
    await screen.findByRole("link", { name: /^Đơn lên/ });
    fireEvent.click(screen.getByRole("button", { name: "Xuất Excel" }));
    expect(await screen.findByText("Đang tạo tệp, xem ở Tệp xuất")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Mở Tệp xuất" }).getAttribute("href")).toBe("/bao-cao/tep-xuat");
    expect(f.writes.length).toBe(1);
    expect(f.writes[0]?.body).toEqual({
      report: "dashboard",
      format: "xlsx",
      params: { from: "2026-11-27", to: "2026-11-27" },
    });
    expect(f.writes[0]?.key).toBeTruthy();
  });

  it("tệp xong (báo hiệu report.run_finished) → 'Tệp … đã sẵn sàng — Tải về'", async () => {
    const { f, qc } = await startExport();
    await settleRun(f, qc, { format: "xlsx", status: "ready" });
    expect(await screen.findByText(/Tệp Tổng quan 27\/11\/2026 đã sẵn sàng/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tải về" })).toBeTruthy();
  });

  it("đổi kỳ sau khi bấm xuất: thông báo vẫn nói đúng kỳ lúc bấm, không đổi sang kỳ mới", async () => {
    const { f, qc } = await startExport();
    fireEvent.click(screen.getByRole("radio", { name: "7 ngày" }));
    await waitFor(() => {
      expect(f.gets.at(-1)).toContain("from=2026-11-21");
    });
    await settleRun(f, qc, { format: "xlsx", status: "ready", params: { from: "2026-11-27", to: "2026-11-27" } });
    expect(await screen.findByText(/Tệp Tổng quan 27\/11\/2026 đã sẵn sàng/)).toBeTruthy();
    expect(screen.queryByText(/21\/11\/2026 – 27\/11\/2026 đã sẵn sàng/)).toBeNull();
  });

  it("máy chủ từ chối (403 export_forbidden) → câu tiếng Việt riêng", async () => {
    const f = fakeReports();
    f.replies.push({ status: 403, body: { error: "export_forbidden", request_id: "r" } });
    renderDashboard(f);
    await screen.findByRole("link", { name: /^Đơn lên/ });
    fireEvent.click(screen.getByRole("button", { name: "Xuất Excel" }));
    expect(await screen.findByText("Bạn chưa được cấp quyền xuất Excel")).toBeTruthy();
  });

  it("report.export chỉ ở phạm vi page → không có nút", async () => {
    const f = fakeReports({
      grants: [
        ...OWNER.filter((g) => g.permission !== "report.export"),
        { permission: "report.export", scope: { type: "page", id: "p1" } },
      ],
    });
    renderDashboard(f);
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(screen.queryByRole("button", { name: "Xuất Excel" })).toBeNull();
  });
});

describe("Dashboard — dữ liệu khó", () => {
  it("tên nhân viên 120 ký tự trong danh sách chi tiết: cắt bằng dấu ba chấm, đủ tên ở title", async () => {
    const f = fakeReports({ drill: { pending_confirm: [orderRow(4, { careByName: LONG_NAME })] } });
    renderDashboard(f, "/bao-cao/tong-quan?o=pending_confirm");
    const nm = await screen.findByTitle(LONG_NAME);
    expect(nm.className).toContain("nm");
  });

  it("tiền 9 chữ số hiện đủ", async () => {
    renderDashboard(fakeReports({ dashboard: { ...DASH, active: amounts(398, 123456789) } }));
    // Ô Doanh số (và dòng kênh nếu có).
    expect((await screen.findAllByText("123.456.789 ₫")).length).toBeGreaterThanOrEqual(1);
  });
});

describe("Dashboard — Việc cần làm ngay (HV12)", () => {
  it("bố cục: bốn số chính hiện trước, Việc cần làm là một hàng chip gọn ngay dưới (không khối to phía trên)", async () => {
    renderDashboard(fakeReports());
    await screen.findByRole("link", { name: /^Đơn lên/ });
    const todo = await screen.findByRole("region", { name: "Việc cần làm ngay" });
    await within(todo).findByRole("link", { name: "Mở Gọi lại khách" });
    const tiles = document.querySelector(".ui-stats");
    expect(tiles).not.toBeNull();
    // DOCUMENT_POSITION_FOLLOWING (4): khối việc đứng sau các ô số.
    expect((tiles as Node).compareDocumentPosition(todo) & 4).toBe(4);
    expect(todo.querySelectorAll("a.todo-chip").length).toBeGreaterThan(0);
  });

  it("mỗi việc có số và nút Mở tới đúng màn; việc số 0 không hiện; quá hạn nói riêng; gọi đúng một GET /todo", async () => {
    const f = fakeReports();
    renderDashboard(f);
    const block = await screen.findByRole("region", { name: "Việc cần làm ngay" });
    await within(block).findByRole("link", { name: "Mở Gọi lại khách" });
    const hrefOf = (name: string) => within(block).getByRole("link", { name }).getAttribute("href");
    expect(hrefOf("Mở Gọi lại khách")).toBe("/ops/callbacks");
    expect(hrefOf("Mở Tin nhắn chưa đọc")).toBe("/inbox");
    expect(hrefOf("Mở Đơn chờ gửi hãng")).toBe("/don");
    expect(hrefOf("Mở Mẫu sắp hết hàng")).toBe("/kho/ton");
    expect(within(block).queryByText(/Đơn kẹt ở hãng/)).toBeNull();
    expect(within(block).getByText(/quá hạn 2/)).toBeTruthy();
    expect(f.todoCalls).toBe(1);
  });

  it("không có việc nào: câu trống; lỗi 500: có nút Thử lại, tải lại được", async () => {
    renderDashboard(fakeReports({ todo: { items: [{ kind: "low_stock", count: 0 }] } }));
    expect(await screen.findByText("Không có việc nào cần làm ngay")).toBeTruthy();
    cleanup();
    const f = fakeReports({ todo: null });
    renderDashboard(f);
    expect(await screen.findByText("Không tải được việc cần làm")).toBeTruthy();
    f.todo = TODO;
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("link", { name: "Mở Gọi lại khách" })).toBeTruthy();
  });

  it("HV13: người không có quyền xem doanh số chỉ thấy khối Việc cần làm, không gọi báo cáo, không có ô số", async () => {
    const f = fakeReports({ grants: [{ permission: "order.read", scope: { type: "all", id: "" } }] });
    renderDashboard(f);
    await screen.findByRole("link", { name: "Mở Gọi lại khách" });
    expect(screen.queryByRole("link", { name: /^Đơn lên/ })).toBeNull();
    expect(screen.queryByRole("radio", { name: "7 ngày" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Xuất Excel" })).toBeNull();
    expect(f.gets.filter((g) => g.includes("/reports/"))).toEqual([]);
  });
});

describe("Dashboard — so với kỳ trước", () => {
  it("có previous: ▲ tăng, ▼ giảm theo %; hoàn tăng là xấu (đỏ); kỳ trước 0 thì không có phần trăm", async () => {
    const f = fakeReports({
      dashboard: {
        ...DASH,
        previous: {
          period: { from: "2026-11-26", to: "2026-11-26" },
          placed: amounts(5, 1000000),
          active: amounts(8, 2000000),
          cancelled: amounts(0, 0),
          delivered: amounts(4, 900000),
          returned: amounts(0, 0),
          avgGoodsAmount: 250000,
        },
      },
    });
    renderDashboard(f);
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(within(kpi(/^Đơn lên/)).getByText("▲ 60% so kỳ trước").className).toContain("delta-good");
    expect(within(kpi(/^Doanh số/)).getByText("▼ 4% so kỳ trước").className).toContain("delta-bad");
    expect(within(kpi(/^Giá trị TB/)).getByText("▲ 9% so kỳ trước")).toBeTruthy();
    // Tỷ lệ hoàn không có dòng so kỳ trước.
    expect(within(kpi(/^Tỷ lệ hoàn/)).queryByText(/so kỳ trước/)).toBeNull();
  });

  it("không có previous: không có dòng so kỳ trước", async () => {
    renderDashboard(fakeReports());
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(screen.queryByText(/so kỳ trước/)).toBeNull();
  });
});

describe("Dashboard — Lợi nhuận gộp (yêu cầu 12/12/2026)", () => {
  const prof = (grossProfit: number, linesWithCost: number, linesMissingCost: number) => ({
    grossProfit,
    linesWithCost,
    linesMissingCost,
  });
  const prev = (profit: ReturnType<typeof prof>) => ({
    period: { from: "2026-11-26", to: "2026-11-26" },
    placed: amounts(5, 1000000),
    active: amounts(8, 2000000),
    cancelled: amounts(0, 0),
    delivered: amounts(4, 900000),
    returned: amounts(0, 0),
    avgGoodsAmount: 250000,
    profit,
  });
  const tile = () => owner(screen.getByText("Lợi nhuận gộp").closest(".ui-stat"));

  it("ca 1, 6: hiện lợi nhuận ước tính, tăng so kỳ trước thì ▲ xanh", async () => {
    renderDashboard(
      fakeReports({ dashboard: { ...DASH, profit: prof(370000, 3, 0), previous: prev(prof(200000, 2, 0)) } }),
    );
    await screen.findByRole("link", { name: /^Đơn lên/ });
    const t = tile();
    expect(within(t).getByText("370.000 ₫")).toBeTruthy();
    expect(within(t).getByText("ước tính, giá vốn hiện tại")).toBeTruthy();
    expect(within(t).getByText("▲ 85% so kỳ trước").className).toContain("delta-good");
    expect(t.tagName).toBe("DIV");
  });

  it("ca 6: lợi nhuận giảm thì ▼ đỏ", async () => {
    renderDashboard(
      fakeReports({ dashboard: { ...DASH, profit: prof(100000, 1, 0), previous: prev(prof(200000, 2, 0)) } }),
    );
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(within(tile()).getByText("▼ 50% so kỳ trước").className).toContain("delta-bad");
  });

  it("ca 2: dòng thiếu giá vốn được ghi rõ để không hiểu nhầm là lãi", async () => {
    renderDashboard(fakeReports({ dashboard: { ...DASH, profit: prof(490000, 3, 1) } }));
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(within(tile()).getByText("ước tính, giá vốn hiện tại · 1 dòng chưa có giá vốn")).toBeTruthy();
  });

  it('ca 4: chưa dòng nào có giá vốn thì nói "Chưa có giá vốn", không hiện 0 ₫, không so kỳ trước', async () => {
    renderDashboard(fakeReports({ dashboard: { ...DASH, profit: prof(0, 0, 2), previous: prev(prof(200000, 2, 0)) } }));
    await screen.findByRole("link", { name: /^Đơn lên/ });
    const t = tile();
    expect(within(t).getByText("Chưa có giá vốn")).toBeTruthy();
    expect(within(t).queryByText(/₫/)).toBeNull();
    expect(within(t).queryByText(/so kỳ trước/)).toBeNull();
  });

  it("kết quả cũ đã lưu không có profit: không có ô Lợi nhuận", async () => {
    renderDashboard(fakeReports({ dashboard: { ...DASH, profit: undefined } }));
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(screen.queryByText("Lợi nhuận gộp")).toBeNull();
  });
});

describe("Dashboard — tỷ lệ hoàn 30 ngày (Task 601)", () => {
  const rr = (returned: number, delivered: number, pr: number, pd: number) => ({
    period: { from: "2026-10-28", to: "2026-11-26" },
    returned,
    delivered,
    previousReturned: pr,
    previousDelivered: pd,
  });
  const tileOf = (name: string) => owner(screen.getByText(name).closest(".ui-stat"));

  it("ô thứ tư là tỷ lệ 30 ngày, hoàn giảm ▼ điểm (tốt), không phải liên kết", async () => {
    renderDashboard(fakeReports({ dashboard: { ...DASH, returnRate30: rr(5, 75, 8, 72) } }));
    await screen.findByRole("link", { name: /^Đơn lên/ });
    const t = tileOf("Tỷ lệ hoàn 30 ngày");
    expect(within(t).getByText("6,2%")).toBeTruthy();
    expect(within(t).getByText("5 hoàn / 80 đơn đã xong")).toBeTruthy();
    // kỳ trước 8/80 = 10,0% → 6,2 − 10,0 = −3,8 điểm
    expect(within(t).getByText("▼ 3,8 điểm so 30 ngày trước").className).toContain("delta-good");
    expect(t.tagName).toBe("DIV");
    expect(screen.queryByText("Tỷ lệ hoàn")).toBeNull();
  });

  it("hoàn tăng là xấu (đỏ); kỳ trước chưa có đơn xong thì không có dòng so; chưa có đơn xong → —", async () => {
    renderDashboard(fakeReports({ dashboard: { ...DASH, returnRate30: rr(10, 70, 1, 79) } }));
    await screen.findByRole("link", { name: /^Đơn lên/ });
    expect(within(tileOf("Tỷ lệ hoàn 30 ngày")).getByText(/^▲ 11,3 điểm/).className).toContain("delta-bad");
    cleanup();
    renderDashboard(fakeReports({ dashboard: { ...DASH, returnRate30: rr(0, 0, 0, 0) } }));
    await screen.findByRole("link", { name: /^Đơn lên/ });
    const t = tileOf("Tỷ lệ hoàn 30 ngày");
    expect(within(t).getByText("—")).toBeTruthy();
    expect(within(t).queryByText(/điểm/)).toBeNull();
  });
});
