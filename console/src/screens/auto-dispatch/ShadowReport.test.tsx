// @vitest-environment jsdom
// Báo cáo chạy thử bóng trên màn Tự gửi hãng (Task 585): chỉ hiện khi đang chạy bóng; rỗng, chưa đủ điều kiện, đủ điều
// kiện; tỷ lệ viết theo điểm cơ bản; luật giữ nhầm và giờ gửi.
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installFake, renderAt, type Fake } from "./autoDispatchTestkit";
import { rateText } from "./ShadowReport";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
});
afterEach(() => {
  cleanup();
});

describe("báo cáo chạy thử bóng", () => {
  it("rateText viết điểm cơ bản thành phần trăm", () => {
    expect(rateText(9859)).toBe("98,59%");
    expect(rateText(10000)).toBe("100,00%");
    expect(rateText(5)).toBe("0,05%");
    expect(rateText(undefined)).toBe("—");
  });

  it("chưa có đơn: bảng rỗng và lý do chưa bật được", async () => {
    renderAt("/settings/auto-dispatch");
    fireEvent.click(await screen.findByRole("tab", { name: "Báo cáo chạy bóng" }));
    await screen.findByText("Chưa có đơn nào được chấm ở chế độ chạy thử");
    expect(screen.getByText(/Chưa đủ điều kiện bật gửi thật/)).toBeTruthy();
    expect(screen.getByText(/mới có 0 ngày có đơn/)).toBeTruthy();
  });

  it("có số liệu: dòng ngày, tỷ lệ, luật giữ nhầm, giờ gửi; đủ điều kiện thì báo cần chủ shop xác nhận", async () => {
    fake.shadow = {
      ...fake.shadow,
      days: [
        {
          date: "2026-11-30",
          matchSend: 8,
          matchHold: 1,
          wrongSend: 0,
          overHold: 1,
          pending: 2,
          resolved: 10,
          matchRateBp: 9000,
        },
      ],
      total: {
        date: "",
        matchSend: 8,
        matchHold: 1,
        wrongSend: 0,
        overHold: 1,
        pending: 2,
        resolved: 10,
        matchRateBp: 9900,
      },
      overHoldRules: [{ code: "D3", count: 1 }],
      sentHours: [{ hour: 10, count: 6 }],
      ready: true,
      notReadyReasons: [],
    };
    renderAt("/settings/auto-dispatch");
    fireEvent.click(await screen.findByRole("tab", { name: "Báo cáo chạy bóng" }));
    const sec = await screen.findByRole("region", { name: "Báo cáo chạy thử bóng" });
    await within(sec).findByText("30/11/2026");
    expect(within(sec).getByText("90,00%")).toBeTruthy();
    expect(within(sec).getByText(/D3 \(1 đơn\)/)).toBeTruthy();
    expect(within(sec).getByText(/10h: 6/)).toBeTruthy();
    expect(within(sec).getByText(/Đủ điều kiện bật gửi thật: khớp 99,00%/)).toBeTruthy();
  });

  it("đã bật gửi thật: không hiện báo cáo bóng", async () => {
    fake.settings = { ...fake.settings, enabled: true, shadow: false };
    renderAt("/settings/auto-dispatch");
    await screen.findByRole("tab", { name: "Nhật ký đổi cài đặt" });
    expect(screen.queryByRole("tab", { name: "Báo cáo chạy bóng" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Báo cáo chạy thử bóng" })).toBeNull();
  });
});
