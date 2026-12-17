import { tipOf } from "../../ui/tipTestkit";
// @vitest-environment jsdom
// Màn Quà sinh nhật (mockup docs/mockups/ux-1612 chốt 16/12; kế hoạch M5 Task 209 + Task 450): dòng cài đặt (lượt chạy
// cuối, Đổi cài đặt, Chạy ngay… có hộp xác nhận), số tổng, khối Cần nhắn tay (chép mã, chép tin, mở Zalo, Đã nhắn),
// lịch 7 ngày tới, màn con mở từ nút, quyền chỉ xem, 403, quà đang tắt. SĐT đầy đủ không hiện, không vào console hay
// localStorage.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DialogHost } from "../../ui";
import {
  LONG_NAME,
  PATH,
  customer,
  gift,
  grantsOf,
  installAt,
  renderAt,
  teardown,
  run,
  settings,
  type Fake,
} from "./birthdayTestkit";

let fake: Fake;
let clip: ReturnType<typeof vi.fn>;
const logs: unknown[][] = [];
beforeEach(() => {
  fake = installAt();
  fake.todo = [
    gift(3, { fullName: "Nguyễn Thị Lan", phone: "+84912345678", code: "SN4E1C95" }),
    gift(4, { fullName: LONG_NAME }),
    gift(0),
    gift(-2),
  ];
  fake.customers = [customer(1, "due"), customer(2, "used"), customer(3, "stopped")];
  clip = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, "clipboard", { value: { writeText: clip }, configurable: true });
  for (const m of ["log", "info", "warn", "error", "debug"] as const)
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => {
      logs.push(a);
    });
});
afterEach(() => {
  teardown();
  logs.length = 0;
  localStorage.clear();
});

const row = (name: string | RegExp) => screen.findByRole("listitem", { name });

describe("Đầu trang", () => {
  it("dòng cài đặt, lượt chạy cuối, bốn số tổng như mockup; màn chính không còn hàng tab", async () => {
    fake.upcomingWeek = 12;
    fake.yearGifts = { year: 2026, issued: 1112, used: 38 };
    fake.settings = settings({ minOrder: 300_000, lastRun: run() });
    renderAt(PATH);
    const info = await screen.findByTestId("bg-run");
    expect(within(info).getByText("Đang bật")).toBeTruthy();
    expect(info.textContent).toContain("Giảm 50.000 ₫ cho đơn từ 300.000 ₫ · gửi trước 7 ngày · dùng trong 14 ngày");
    expect(info.textContent).toContain("Lần chạy gần nhất 09:00 24/11 (theo lịch): 6 mã mới, 0 lỗi.");
    expect(within(info).getByRole("button", { name: "Đổi cài đặt" })).toBeTruthy();
    expect(within(info).getByRole("button", { name: "Chạy ngay…" })).toBeTruthy();
    const kpis = await screen.findByTestId("bg-kpis");
    await waitFor(() => {
      expect(within(kpis).getByTestId("kpi-todo").textContent).toContain("4");
    });
    expect(within(kpis).getByText("Cần nhắn tay")).toBeTruthy();
    const week = within(kpis).getByTestId("kpi-week");
    expect(within(week).getByText("Sắp gửi mã · 7 ngày tới")).toBeTruthy();
    await waitFor(() => {
      expect(within(week).getByText("12")).toBeTruthy();
    });
    expect(within(week).getByText("sẽ nhận mã tự động")).toBeTruthy();
    const used = within(kpis).getByTestId("kpi-used");
    expect(within(used).getByText("Mã đã dùng · năm 2026")).toBeTruthy();
    expect(within(used).getByText("38 / 1.112")).toBeTruthy();
    expect(within(used).getByText("3% mã đã tặng")).toBeTruthy();
    expect(within(kpis).getByTestId("kpi-saved").textContent).toContain("3");
    expect(within(kpis).getByTestId("kpi-saved").textContent).toContain("1 khách đã hủy nhận");
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("chưa chạy lần nào; lượt đang chạy; đơn tối thiểu 0 thì không ghi 'cho đơn từ'", async () => {
    fake.settings = settings();
    renderAt(PATH);
    const info = await screen.findByTestId("bg-run");
    expect(info.textContent).toContain("Chưa có lượt tạo mã nào.");
    expect(info.textContent).not.toContain("cho đơn từ");
    cleanup();
    fake.settings = settings({ lastRun: run({ finishedAt: undefined, trigger: "manual" }) });
    renderAt(PATH);
    expect((await screen.findByTestId("bg-run")).textContent).toContain("Lượt bấm tay bắt đầu 09:00 24/11 đang chạy.");
  });

  it("quà đang tắt: báo rõ, khách Đến hạn ghi quà đang tắt", async () => {
    fake.settings = settings({ enabled: false });
    renderAt(PATH);
    const info = await screen.findByTestId("bg-run");
    expect(within(info).getByText("Đang tắt")).toBeTruthy();
    expect(info.textContent).toContain("CRM không tạo mã mới");
    expect(within(screen.getByTestId("kpi-week")).getByText("quà đang tắt, chưa tạo mã")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tất cả khách" }));
    const r = await screen.findByRole("row", { name: /Khách 1/ });
    expect(within(r).getByText("Đến hạn · quà đang tắt")).toBeTruthy();
  });

  it("ca 16 (Task 701): máy chủ có revenue → '43% · mang về 18,2tr doanh số' (mockup ux-1612)", async () => {
    fake.yearGifts = { year: 2026, issued: 96, used: 41, revenue: 18_200_000 };
    renderAt(PATH);
    const used = await screen.findByTestId("kpi-used");
    expect(await within(used).findByText("43% · mang về 18,2tr doanh số")).toBeTruthy();
  });

  it("năm chưa có quà, không ai sắp gửi: số 0 (tập rỗng), không ô trống", async () => {
    renderAt(PATH);
    const used = await screen.findByTestId("kpi-used");
    await waitFor(() => {
      expect(within(used).getByText("0 / 0")).toBeTruthy();
    });
    expect(within(used).getByText("mã đã tặng")).toBeTruthy();
    expect(within(screen.getByTestId("kpi-week")).getByText("0")).toBeTruthy();
  });

  it("Chạy ngay…: hộp xác nhận có số khách đến hạn; Hủy không gửi; Chạy ngay gửi có khóa; 409 hiện hộp", async () => {
    fake.customers = [customer(1, "due"), customer(2, "due"), customer(3, "used")];
    renderAt(PATH);
    render(<DialogHost />);
    const runBox = await screen.findByTestId("bg-run");
    await waitFor(() => {
      expect(within(screen.getByTestId("kpi-saved")).getByText("3")).toBeTruthy();
    });
    fireEvent.click(within(runBox).getByRole("button", { name: "Chạy ngay…" }));
    const dlg = await screen.findByRole("alertdialog", { name: "Chạy tạo mã ngay?" });
    expect(dlg.textContent).toContain("2 khách đến hạn sẽ được tạo mã");
    fireEvent.click(within(dlg).getByRole("button", { name: "Hủy" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(fake.writes).toHaveLength(0);
    fireEvent.click(within(runBox).getByRole("button", { name: "Chạy ngay…" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Chạy ngay" }));
    expect(await screen.findByText("Đã chạy xong: 2 mã mới, 0 lỗi.")).toBeTruthy();
    expect(fake.writes[0]).toMatchObject({ method: "POST", path: "/api/v1/birthday-runs" });
    expect(fake.writes[0]?.key).toBeTruthy();
    fake.replies.push({ status: 409, body: { error: "another_run_in_progress", request_id: "t" } });
    fireEvent.click(screen.getByRole("button", { name: "Chạy ngay…" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Chạy ngay" }));
    expect(await screen.findByText("Đang có một lần tạo mã khác chạy.")).toBeTruthy();
  });

  it("chỉ promotion.read: không nút ghi, có câu chỉ xem", async () => {
    fake.grants = grantsOf();
    renderAt(PATH);
    await row(/Nguyễn Thị Lan/);
    expect(screen.queryByRole("button", { name: "Chạy ngay…" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Đã nhắn" })).toBeNull();
    expect(screen.getByText(/Bạn chỉ xem được/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Chép tin/ })).toHaveLength(4);
  });

  it("403 của API: hiện câu không quyền, không vẽ như danh sách rỗng", async () => {
    fake.forbidden = true;
    renderAt(PATH);
    expect((await screen.findAllByText("Bạn không có quyền xem khuyến mãi.")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Không có mã nào cần nhắn tay")).toBeNull();
  });
});

describe("Màn con mở từ nút", () => {
  it("Đổi cài đặt mở Cài đặt quà (tab Cài đặt quà, Đợt mã); ← Quà sinh nhật về màn chính", async () => {
    renderAt(PATH);
    fireEvent.click(within(await screen.findByTestId("bg-run")).getByRole("button", { name: "Đổi cài đặt" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Cài đặt quà" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Cài đặt quà" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: "Đợt mã" }));
    expect(screen.getByRole("tab", { name: "Đợt mã" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByTestId("bg-kpis")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "← Quà sinh nhật" }));
    expect(await screen.findByTestId("bg-kpis")).toBeTruthy();
    expect(screen.queryByRole("tablist")).toBeNull();
  });
});

describe("Cần nhắn tay", () => {
  it("bốn mã: tờ lịch, còn/hôm nay/đã qua, số che giữa, tên dài, lý do, Zalo mở số đầy đủ", async () => {
    renderAt(PATH);
    const lan = await row(/Nguyễn Thị Lan/);
    expect(within(lan).getByText("0912 *** 678")).toBeTruthy();
    expect(within(lan).getByRole("button", { name: "Chép mã SN4E1C95" })).toBeTruthy();
    expect(within(lan).getByText("còn 3 ngày")).toBeTruthy();
    expect(within(lan).getByText("TH11")).toBeTruthy();
    expect(within(lan).getByText("24")).toBeTruthy();
    expect(lan.textContent).toContain("khách chưa đồng ý nhận Zalo, email");
    expect(
      within(lan)
        .getByRole("link", { name: /Mở Zalo/ })
        .getAttribute("href"),
    ).toBe("https://zalo.me/0912345678");
    expect((await row(/Khách số 0/)).textContent).toContain("hôm nay");
    expect((await row(/Khách số -2/)).textContent).toContain("đã qua 2 ngày");
    expect(tipOf(screen.getByText(LONG_NAME))).toBe(LONG_NAME);
    expect(within(screen.getByTestId("bg-todo")).getByText("4")).toBeTruthy();
    expect(document.body.textContent).not.toContain("0912345678");
  });

  it("khách đồng ý Zalo mà chưa gửi được: lý do 'chưa gửi tự động được'", async () => {
    fake.todo = [gift(1, { zalo: true })];
    renderAt(PATH);
    expect((await row(/Khách số 1/)).textContent).toContain("chưa gửi tự động được");
  });

  it("Chép tin, chép mã: chép đúng chữ, báo; không ghi SĐT vào console, localStorage", async () => {
    renderAt(PATH);
    const lan = await row(/Nguyễn Thị Lan/);
    fireEvent.click(within(lan).getByRole("button", { name: /Chép tin/ }));
    await waitFor(() => {
      expect(clip).toHaveBeenCalledTimes(1);
    });
    expect(clip.mock.calls[0]?.[0]).toContain("Mừng sinh nhật Lan! ELIMAZ tặng bạn mã SN4E1C95 giảm 50.000 ₫.");
    expect(await screen.findByText('Đã chép tin cho Nguyễn Thị Lan. Dán vào Zalo rồi bấm "Đã nhắn".')).toBeTruthy();
    fireEvent.click(within(lan).getByRole("button", { name: "Chép mã SN4E1C95" }));
    expect(await screen.findByText("Đã chép mã SN4E1C95.")).toBeTruthy();
    expect(clip.mock.calls[1]?.[0]).toBe("SN4E1C95");
    expect(JSON.stringify(logs)).not.toContain("912345678");
    expect(JSON.stringify(Object.keys(localStorage).map((k) => localStorage.getItem(k)))).not.toContain("912345678");
  });

  it("Đã nhắn một mã: gửi đúng mã, dòng biến mất; mã người khác đã ghi trước được báo riêng", async () => {
    renderAt(PATH);
    const lan = await row(/Nguyễn Thị Lan/);
    fireEvent.click(within(lan).getByRole("button", { name: "Đã nhắn" }));
    expect(await screen.findByText("Đã ghi đã nhắn 1 mã.")).toBeTruthy();
    expect(fake.writes[0]).toMatchObject({ path: "/api/v1/birthday-gifts/messaged", body: { codes: ["SN4E1C95"] } });
    await waitFor(() => {
      expect(screen.queryByRole("listitem", { name: /Nguyễn Thị Lan/ })).toBeNull();
    });
    fake.replies.push({ status: 200, body: { marked: [] } });
    fireEvent.click(within(await row(/Khách số 0/)).getByRole("button", { name: "Đã nhắn" }));
    expect(await screen.findByText("Mã này đã được ghi đã nhắn trước đó.")).toBeTruthy();
  });

  it("không mã nào: câu trống, không số đỏ", async () => {
    fake.todo = [];
    renderAt(PATH);
    expect(await screen.findByText("Không có mã nào cần nhắn tay")).toBeTruthy();
    expect(within(screen.getByTestId("kpi-todo")).getByText("0")).toBeTruthy();
  });
});

describe("7 ngày tới", () => {
  it("bảy ngày từ hôm nay (giờ VN), số khách mỗi ngày; bấm ngày hiện khách và mã", async () => {
    fake.customers = [
      customer(1, "waiting", { day: 24, month: 11, birthdayIn: 0, fullName: "Khách hôm nay" }),
      customer(2, "given", { day: 28, month: 11, birthdayIn: 4, code: "SNABC123", fullName: "Khách thứ bảy" }),
      customer(3, "due", { day: 28, month: 11, birthdayIn: 4 }),
      customer(4, "used", { day: 10, month: 11, birthdayIn: -14 }),
    ];
    renderAt(PATH);
    const week = await screen.findByTestId("bg-week");
    const days = within(week).getByRole("group", { name: "Sinh nhật 7 ngày tới" });
    const btns = await within(days).findAllByRole("button");
    expect(btns.map((b) => b.getAttribute("aria-label"))).toEqual([
      "T3 24/11: 1 khách",
      "T4 25/11: 0 khách",
      "T5 26/11: 0 khách",
      "T6 27/11: 0 khách",
      "T7 28/11: 2 khách",
      "CN 29/11: 0 khách",
      "T2 30/11: 0 khách",
    ]);
    expect(btns[1]?.hasAttribute("disabled")).toBe(true);
    fireEvent.click(within(days).getByRole("button", { name: "T7 28/11: 2 khách" }));
    const list = within(week).getByRole("list", { name: "Khách sinh nhật 28/11" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByText("SNABC123")).toBeTruthy();
    expect(within(list).getByText("Khách thứ bảy")).toBeTruthy();
    expect(document.body.textContent).not.toContain("0987654302");
    fireEvent.click(within(days).getByRole("button", { name: "T7 28/11: 2 khách" }));
    expect(within(week).queryByRole("list")).toBeNull();
  });

  it("tuần chạm hai tháng: đọc cả hai tháng, đọc hết trang theo con trỏ", async () => {
    vi.setSystemTime(new Date("2026-11-28T03:00:00Z"));
    fake.customers = Array.from({ length: 205 }, (_, i) =>
      customer(i + 10, "waiting", { day: 1, month: 12, birthdayIn: 3, fullName: `Khách tháng 12 số ${String(i)}` }),
    );
    renderAt(PATH);
    const week = await screen.findByTestId("bg-week");
    expect(await within(week).findByRole("button", { name: "T3 1/12: 205 khách" })).toBeTruthy();
    const months = fake.customerCalls.map((q) => q.get("month")).filter((m) => m !== null);
    expect(new Set(months)).toEqual(new Set(["11", "12"]));
    expect(fake.customerCalls.some((q) => q.get("cursor") !== null)).toBe(true);
  });

  it("Tất cả khách mở màn con danh sách khách", async () => {
    renderAt(PATH);
    fireEvent.click(within(await screen.findByTestId("bg-week")).getByRole("button", { name: "Tất cả khách" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Tất cả khách" })).toBeTruthy();
    expect(screen.queryByTestId("bg-week")).toBeNull();
  });
});
