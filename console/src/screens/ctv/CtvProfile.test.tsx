// @vitest-environment jsdom
// Hồ sơ CTV: nút Duyệt tắt khi chưa xác thực; "Xem đầy đủ" gọi API (khóa mới mỗi lần) và số mất khi đóng hộp.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FULL, ID1, affiliate, detail, grantsOf, renderAt, setupCtv, type Fake } from "./ctvTestkit";

let fake: Fake;
setupCtv((f) => {
  fake = f;
});

const isOff = (el: HTMLElement) => (el as HTMLButtonElement).disabled;

describe("Hồ sơ CTV", () => {
  it("chưa xác thực danh tính: nút Duyệt tắt kèm lý do", async () => {
    fake.detail = detail({ affiliate: affiliate({ status: "pending", identityVerified: false, code: undefined }) });
    renderAt(`/ctv/${ID1}`);
    expect(await screen.findByText("Cần xác thực danh tính trước")).toBeTruthy();
    expect(isOff(screen.getByRole("button", { name: "Duyệt" }))).toBe(true);
    expect(isOff(screen.getByRole("button", { name: "Xác thực danh tính" }))).toBe(false);
  });

  it("đã xác thực: Duyệt gửi version và nhóm", async () => {
    fake.detail = detail({ affiliate: affiliate({ status: "pending", code: undefined }) });
    renderAt(`/ctv/${ID1}`);
    await waitFor(() => {
      expect(isOff(screen.getByRole("button", { name: "Duyệt" }))).toBe(false);
    });
    fireEvent.click(screen.getByRole("button", { name: "Duyệt" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.click(within(dlg).getByRole("button", { name: "Duyệt" }));
    await waitFor(() => {
      expect(fake.writes.some((w) => w.path.endsWith("/approve"))).toBe(true);
    });
    expect(fake.writes.find((x) => x.path.endsWith("/approve"))?.body).toMatchObject({ version: 4, tier: "ctv" });
  });

  it("Xem đầy đủ: hỏi xác nhận, khóa mới mỗi lần, đóng hộp thì số biến mất", async () => {
    fake.grants = grantsOf("affiliate.payout_profile.read");
    renderAt(`/ctv/${ID1}`);
    const open = async () => {
      await waitFor(() => {
        expect(isOff(screen.getByRole("button", { name: "Xem đầy đủ" }))).toBe(false);
      });
      fireEvent.click(screen.getByRole("button", { name: "Xem đầy đủ" }));
      const dlg = await screen.findByRole("dialog");
      expect(within(dlg).getByText(/Thao tác được ghi nhật ký/)).toBeTruthy();
      fireEvent.click(within(dlg).getByRole("button", { name: "Xem đầy đủ" }));
      await within(dlg).findByText(FULL.bankAccount);
      return dlg;
    };
    const dlg = await open();
    expect(within(dlg).getByText(FULL.idNumber)).toBeTruthy();
    const closeBtns = within(dlg).getAllByRole("button", { name: "Đóng" });
    fireEvent.click(closeBtns[closeBtns.length - 1] ?? dlg);
    await waitFor(() => {
      expect(screen.queryByText(FULL.bankAccount)).toBeNull();
    });
    expect(screen.queryByText(FULL.idNumber)).toBeNull();
    await open();
    const keys = fake.writes.filter((w) => w.path.endsWith("/reveal")).map((w) => w.key);
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it("thiếu quyền xem hồ sơ: nút Xem đầy đủ tắt kèm lý do", async () => {
    renderAt(`/ctv/${ID1}`);
    expect(await screen.findByText("Cần quyền xem hồ sơ nhận tiền")).toBeTruthy();
    expect(isOff(screen.getByRole("button", { name: "Xem đầy đủ" }))).toBe(true);
  });
});
