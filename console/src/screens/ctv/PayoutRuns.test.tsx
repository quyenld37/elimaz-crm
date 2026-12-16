// @vitest-environment jsdom
// Kỳ chi: danh sách; kỳ thử có nhãn KỲ THỬ và không có nút Ghi đã trả; kỳ thật hỏi lại số tiền trước khi ghi.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RUN1, grantsOf, installFake, payout, renderAt, run, type Fake } from "./ctvTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  fake.grants = grantsOf("affiliate.payout.prepare", "affiliate.payout.approve");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Kỳ chi", () => {
  it("danh sách: 0 dòng rồi nhiều dòng", async () => {
    renderAt("/ctv/ky-chi");
    expect(await screen.findByText("Chưa có kỳ chi nào")).toBeTruthy();
    cleanup();
    fake.runs = [run(), run({ id: "r2", period: "2026-10", kind: "trial", status: "closed" })];
    renderAt("/ctv/ky-chi");
    expect(await screen.findByRole("row", { name: /2026-11/ })).toBeTruthy();
    expect(screen.getByRole("row", { name: /2026-10/ })).toBeTruthy();
  });

  it("kỳ thử: nhãn KỲ THỬ, không có nút Ghi đã trả", async () => {
    fake.runs = [run({ kind: "trial", status: "draft" })];
    fake.payouts = [payout({ trial: true, status: "approved" })];
    renderAt(`/ctv/ky-chi/${RUN1}`);
    expect(await screen.findByText("KỲ THỬ")).toBeTruthy();
    await screen.findByRole("row", { name: /LAN01/ });
    expect(screen.queryByRole("button", { name: "Ghi đã trả" })).toBeNull();
    expect(screen.getByRole("button", { name: "Đối soát thử xong" })).toBeTruthy();
  });

  it("kỳ đã có khoản đã trả: Hủy kỳ tắt, nói lý do (máy chủ từ chối hủy)", async () => {
    fake.runs = [run({ paidCount: 1 })];
    fake.payouts = [payout({ status: "paid" })];
    renderAt(`/ctv/ky-chi/${RUN1}`);
    const btn = await screen.findByRole("button", { name: "Hủy kỳ" });
    expect(btn.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Kỳ đã có khoản đã trả, không hủy được")).toBeTruthy();
  });

  it("kỳ thật: Ghi đã trả hỏi lại số tiền, gửi mã giao dịch; khoản bị chặn và dồn nói bằng lời", async () => {
    fake.payouts = [
      payout(),
      payout({
        id: "p2",
        affiliateCode: "BAO02",
        affiliateName: "Trần Bảo",
        status: "blocked",
        blockedLabels: ["Chưa duyệt hồ sơ nhận tiền"],
      }),
      payout({
        id: "p3",
        affiliateCode: "HOA03",
        affiliateName: "Lê Hoa",
        status: "carried",
        carryReason: "below_threshold",
        net: 50_000,
      }),
    ];
    fake.runs = [run()];
    renderAt(`/ctv/ky-chi/${RUN1}`);
    expect(await screen.findByText("Chưa duyệt hồ sơ nhận tiền")).toBeTruthy();
    expect(screen.getByText("Dưới ngưỡng")).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Ghi đã trả" }).hasAttribute("disabled")).toBe(false);
    });
    fireEvent.click(screen.getByRole("button", { name: "Ghi đã trả" }));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText("Bạn đã chuyển 500.000 ₫ cho LAN01?")).toBeTruthy();
    fireEvent.change(within(dlg).getByLabelText(/Mã giao dịch/), { target: { value: "FT123" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Đã chuyển" }));
    await waitFor(() => {
      expect(fake.writes.length).toBe(1);
    });
    expect(fake.writes[0]?.path).toBe("/api/v1/affiliate-payouts/p1/paid");
    expect(fake.writes[0]?.body).toMatchObject({ bankReference: "FT123", version: 1 });
  });
});
