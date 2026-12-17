// @vitest-environment jsdom
// Thẻ khách của khung bên phải (Task 176; mockup docs/mockups/m4/khung-ben-phai.html trạng thái A, B, C; HV24, HV29;
// DH03 phía màn hình; Task 621 C6: nút ⋯ có Gọi điện, Ghi kết quả cuộc gọi, không liên hệ, hai hồ sơ trùng).
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomerCard, RecentOrders } from "./CustomerCard";
import { CONV, CUST, OTHER_CUST, card, orderRef, profile, renderSide, sideFake, stubSide } from "./sidePanelTestkit";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Where() {
  const l = useLocation();
  return <p data-testid="where">{`${l.pathname}${l.search}`}</p>;
}
/** Dòng số liệu "nhãn · giá trị" của thẻ (ux-0312 C-g). */
const tile = (name: string) => {
  const row = screen.getByText(name).closest(".kv");
  if (!(row instanceof HTMLElement)) throw new Error(`không thấy dòng ${name}`);
  return row;
};
const openMenu = () => {
  fireEvent.click(screen.getByRole("button", { name: "Thao tác với khách" }));
  return within(screen.getByRole("menu", { name: "Thao tác với khách" }));
};

describe("chỉ số của khách cũ (DH03)", () => {
  it("12 đơn, 8 nhận, 2 hoàn, returnRateBP 2000 → Đơn '12 · hoàn 2 (20%)', Đã chi", () => {
    stubSide(sideFake());
    renderSide(<CustomerCard card={card()} profile={profile()} canWriteCustomer={false} />);
    expect(tile("Đơn").textContent).toContain("12 · hoàn 2 (20%)");
    expect(tile("Đã chi").textContent).toContain("8.450.000 ₫");
    expect(tile("Đơn").className).not.toContain("is-bad");
  });

  it("returnRateBP 1250 → hoàn 12% (làm tròn xuống, không tính lại từ số đơn)", () => {
    stubSide(sideFake());
    renderSide(
      <CustomerCard
        card={card({ returnedCount: 1, deliveredCount: 7, returnRateBp: 1250 })}
        canWriteCustomer={false}
      />,
    );
    expect(tile("Đơn").textContent).toContain("hoàn 1 (12%)");
  });

  it('khách có nhãn "Hay hoàn" của M2 → dòng Đơn tô vàng, nhãn khách và mã khách hiện ở thẻ (HV24)', () => {
    stubSide(sideFake());
    renderSide(
      <CustomerCard
        card={card()}
        profile={profile({
          tags: [
            { tag: { id: "t1", name: "Khách quen", color: "gray", version: 1 }, source: "staff" },
            { tag: { id: "t2", name: "Hay hoàn", color: "red", version: 1 }, source: "rule" },
          ],
        })}
        canWriteCustomer={false}
      />,
    );
    expect(tile("Đơn").className).toContain("is-bad");
    expect(screen.getByText("Hay hoàn").closest(".ui-chip")?.className).toContain("ui-chip-attention");
    expect(screen.getByText("KH000231", { exact: false })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Mở hồ sơ" }).getAttribute("href")).toBe(`/khach/${CUST}`);
  });

  it('mục "Đơn gần đây": 5 đơn có liên kết tới đơn; "Xem cả 12 đơn" mở hồ sơ', () => {
    stubSide(sideFake());
    const five = [1, 2, 3, 4, 5].map((i) =>
      orderRef({ id: `0195f3b2-0000-7000-8000-00000004a00${String(i)}`, code: `DH000123${String(i)}` }),
    );
    renderSide(<RecentOrders card={{ ...card(), recentOrders: five }} canOpenProfile />);
    const list = screen.getByRole("list", { name: "Đơn gần đây" });
    expect(within(list).getAllByRole("link")).toHaveLength(5);
    expect(
      within(list)
        .getByRole("link", { name: /DH0001231/ })
        .getAttribute("href"),
    ).toBe("/don/0195f3b2-0000-7000-8000-00000004a001");
    expect(screen.getByRole("link", { name: "Xem cả 12 đơn" }).getAttribute("href")).toBe(`/khach/${CUST}`);
  });
});

describe("khách mới", () => {
  it('0 đơn → các dòng số về 0 / —, SĐT "+ Thêm SĐT" (có hồ sơ), "Chưa có đơn" ở mục đơn gần đây', () => {
    stubSide(sideFake());
    const c = {
      ...card({ orderCount: 0, deliveredCount: 0, returnedCount: 0, returnRateBp: 0, totalSpent: 0, phones: [] }),
      recentOrders: [],
    };
    renderSide(
      <>
        <CustomerCard card={c} profile={profile()} canWriteCustomer={false} />
        <RecentOrders card={c} canOpenProfile />
      </>,
    );
    expect(tile("Đơn").textContent).toContain("0");
    expect(tile("Mua gần nhất").textContent).toContain("—");
    expect(within(tile("SĐT")).getByRole("link", { name: "Thêm" }).getAttribute("href")).toBe(`/khach/${CUST}`);
    expect(screen.getByText("Chưa có đơn.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Đơn gần đây" })).toBeNull();
  });

  it("tên 60 ký tự không dấu cách nằm trong ô cắt chữ (truncate, không tràn khung)", () => {
    stubSide(sideFake());
    const name = "NguyễnThịThuHàShopThờiTrangCôngSởXuấtKhẩuHàNộiChiNhánhSố0205";
    renderSide(<CustomerCard card={card({ name })} canWriteCustomer={false} />);
    expect(screen.getByText(name).className).toContain("truncate");
  });
});

describe("nút ⋯ của thẻ khách (C6)", () => {
  it("Gọi điện, Ghi kết quả cuộc gọi (có conversation.reply) nằm trong menu; thẻ không còn nút rời", () => {
    stubSide(sideFake());
    renderSide(<CustomerCard card={card()} canWriteCustomer={false} canReply conversationId={CONV} />);
    expect(screen.queryByRole("button", { name: "Ghi kết quả cuộc gọi" })).toBeNull();
    const m = openMenu();
    expect(m.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Gọi điện", "Ghi kết quả cuộc gọi"]);
    expect(m.getByRole("menuitem", { name: "Gọi điện" }).getAttribute("aria-disabled")).toBeNull();
  });

  it("khách chưa có SĐT → Gọi điện khóa kèm lý do 'chưa có SĐT'; không có conversation.reply → không có Ghi kết quả", () => {
    stubSide(sideFake());
    renderSide(<CustomerCard card={card({ phones: [] })} canWriteCustomer={false} />);
    const m = openMenu();
    expect(m.getByRole("menuitem", { name: /Gọi điện/ }).getAttribute("aria-disabled")).toBe("true");
    expect(m.getByText("chưa có SĐT")).toBeTruthy();
    expect(m.queryByRole("menuitem", { name: "Ghi kết quả cuộc gọi" })).toBeNull();
  });

  it("có mergeSuggestionCustomerId → menu có 'Xem hai hồ sơ trùng' đi tới màn gộp; không tự gộp", () => {
    stubSide(sideFake());
    renderSide(
      <>
        <CustomerCard
          card={{ ...card(), mergeSuggestionCustomerId: OTHER_CUST }}
          profile={profile()}
          canWriteCustomer={false}
        />
        <Where />
      </>,
    );
    expect(screen.getByText(/Có 1 hồ sơ có thể trùng SĐT/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "So sánh" }).getAttribute("href")).toBe(
      `/khach/${CUST}/gop?voi=${OTHER_CUST}`,
    );
    fireEvent.click(openMenu().getByRole("menuitem", { name: "Xem hai hồ sơ trùng" }));
    expect(screen.getByTestId("where").textContent).toBe(`/khach/${CUST}/gop?voi=${OTHER_CUST}`);
  });
});

describe("không liên hệ (HV29)", () => {
  it("không có customer.write → không có mục không liên hệ trong menu, chỉ có chip vàng", () => {
    stubSide(sideFake());
    renderSide(<CustomerCard card={card({ doNotContact: true })} canWriteCustomer={false} />);
    // C-g: chip vàng "Không liên hệ"; bấm mới thấy giải thích.
    const chip = screen.getByRole("button", { name: "Không liên hệ" });
    expect(screen.queryByText(/CRM không tự gửi tin/)).toBeNull();
    fireEvent.click(chip);
    expect(screen.getByText(/CRM không tự gửi tin/)).toBeTruthy();
    const m = openMenu();
    expect(m.queryByRole("menuitem", { name: "Bỏ cờ không liên hệ" })).toBeNull();
    expect(m.queryByRole("menuitem", { name: "Đặt không liên hệ" })).toBeNull();
  });

  it("có customer.write: bỏ cờ gửi on=false một lần có khóa chống trùng", async () => {
    const f = stubSide(sideFake());
    renderSide(<CustomerCard card={card({ doNotContact: true })} canWriteCustomer />);
    fireEvent.click(openMenu().getByRole("menuitem", { name: "Bỏ cờ không liên hệ" }));
    await waitFor(() => {
      expect(f.writes).toHaveLength(1);
    });
    expect(f.writes[0]).toMatchObject({
      method: "PUT",
      path: `/api/v1/customers/${CUST}/do-not-contact`,
      body: { on: false },
    });
    expect(f.writes[0]?.key).not.toBeNull();
  });

  it("có customer.write, khách chưa có cờ: mục đặt cờ gửi on=true", async () => {
    const f = stubSide(sideFake());
    renderSide(<CustomerCard card={card()} canWriteCustomer />);
    fireEvent.click(openMenu().getByRole("menuitem", { name: "Đặt không liên hệ" }));
    await waitFor(() => {
      expect(f.writes[0]?.body).toEqual({ on: true });
    });
  });
});
