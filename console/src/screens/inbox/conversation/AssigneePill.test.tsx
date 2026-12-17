// @vitest-environment jsdom
// Người phụ trách ở đầu khung chat (mockup hộp chat mới ux-1612; chủ shop 17/12: bỏ nút "Nhận"): viên "LP Lan Phương ▾"
// mở Popover + Command: Tôi nhận, Giao cho (nhân viên của Page, tìm bỏ dấu), Bỏ nhận. Thay AssigneeControl của khung phải
// (các ca cũ chuyển sang đây).
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssigneePill } from "./AssigneePill";
import {
  CONV,
  ME,
  P1,
  SALE,
  U_AN,
  detail,
  onPage,
  renderSide,
  sideFake,
  stubSide,
} from "../side-panel/sidePanelTestkit";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LEAD = [...SALE, onPage("conversation.assign")];
const pill = (name: RegExp | string = /^Người phụ trách/) => screen.getByRole("button", { name });

describe("viên người phụ trách", () => {
  it("chưa ai nhận → 'Chưa ai nhận' khung nét đứt; có quyền trả lời → mở được, chỉ có 'Tôi nhận'", async () => {
    const f = stubSide(sideFake());
    renderSide(<AssigneePill detail={f.detail} grants={SALE} meId={ME} canReply onChanged={vi.fn()} />);
    expect(pill("Người phụ trách: chưa ai nhận").textContent).toContain("Chưa ai nhận");
    fireEvent.click(pill());
    expect(await screen.findByRole("option", { name: "Tôi nhận" })).toBeTruthy();
    expect(screen.queryByText("Giao cho")).toBeNull();
    expect(screen.queryByRole("option", { name: "Bỏ nhận" })).toBeNull();
  });

  it("của tôi → ghi 'Bạn' kèm ảnh 2 chữ; không quyền trả lời, không quyền giao → viên chỉ xem (khóa)", () => {
    const f = stubSide(sideFake({ detail: detail({ assignee: { id: ME, name: "Nguyễn Thị Lan" } }) }));
    renderSide(<AssigneePill detail={f.detail} grants={SALE} meId={ME} canReply={false} onChanged={vi.fn()} />);
    const b = pill("Người phụ trách: Nguyễn Thị Lan");
    expect(b.textContent).toBe("NLBạn");
    expect(b.hasAttribute("disabled")).toBe(true);
  });

  it("conversation.assign trên Page khác → không có mục Giao cho (quyền theo Page)", async () => {
    const f = stubSide(sideFake());
    renderSide(
      <AssigneePill
        detail={f.detail}
        grants={[...SALE, onPage("conversation.assign", U_AN)]}
        meId={ME}
        canReply
        onChanged={vi.fn()}
      />,
    );
    fireEvent.click(pill());
    await screen.findByRole("option", { name: "Tôi nhận" });
    expect(screen.queryByText("Giao cho")).toBeNull();
  });

  it("Giao cho liệt kê nhân viên của Page; chọn gửi userId và expectedVersion rồi báo đổi", async () => {
    const f = stubSide(sideFake({ detail: detail({ version: 7 }) }));
    const onChanged = vi.fn();
    renderSide(<AssigneePill detail={f.detail} grants={LEAD} meId={ME} canReply onChanged={onChanged} />);
    fireEvent.click(pill());
    fireEvent.click(await screen.findByRole("option", { name: "Trần Minh An" }));
    expect(f.reads).toContain(`/api/v1/channels/${P1}/assignable-users`);
    await waitFor(() => {
      expect(f.writes).toHaveLength(1);
    });
    expect(f.writes[0]).toMatchObject({
      path: `/api/v1/conversations/${CONV}/assign`,
      body: { userId: U_AN, expectedVersion: 7 },
    });
    await waitFor(() => {
      expect(onChanged).toHaveBeenCalledTimes(1);
    });
  });

  it("tìm nhân viên bỏ dấu lọc danh sách; người đang xem ghi (bạn)", async () => {
    const f = stubSide(sideFake());
    renderSide(<AssigneePill detail={f.detail} grants={LEAD} meId={ME} canReply onChanged={vi.fn()} />);
    fireEvent.click(pill());
    await screen.findByRole("option", { name: "Trần Minh An" });
    fireEvent.change(screen.getByPlaceholderText("Tìm nhân viên"), { target: { value: "nguyen" } });
    await waitFor(() => {
      expect(screen.queryByRole("option", { name: "Trần Minh An" })).toBeNull();
    });
    expect(screen.getByRole("option", { name: "Nguyễn Thị Lan (bạn)" })).toBeTruthy();
  });

  it("Bỏ nhận gửi userId null kèm expectedVersion", async () => {
    const f = stubSide(sideFake({ detail: detail({ assignee: { id: U_AN, name: "Trần Minh An" }, version: 2 }) }));
    renderSide(<AssigneePill detail={f.detail} grants={LEAD} meId={ME} canReply onChanged={vi.fn()} />);
    fireEvent.click(pill());
    fireEvent.click(await screen.findByRole("option", { name: "Bỏ nhận" }));
    await waitFor(() => {
      expect(f.writes[0]?.body).toEqual({ userId: null, expectedVersion: 2 });
    });
  });
});
