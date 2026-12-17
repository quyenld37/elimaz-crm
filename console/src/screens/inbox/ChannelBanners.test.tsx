// @vitest-environment jsdom
// Băng trạng thái tài khoản kênh trên đầu danh sách (Task 174; mockup inbox.html trạng thái C; HT15 phía màn hình,
// HV08): Page chỉ xem, Page mất kết nối; Page bình thường, đã ngắt không có băng; nút sang Kênh kết nối chỉ khi có quyền.
import { findTip } from "../../ui/tipTestkit";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it } from "vitest";
import { ChannelBanners } from "./ChannelBanners";
import { P1, P2, account } from "./inboxTestkit";

afterEach(cleanup);

const P3 = "0195f3b2-0000-7000-8000-00000000a003";
const P4 = "0195f3b2-0000-7000-8000-00000000a004";

it("Page read_only và Page degraded → đúng hai câu băng; Page bình thường, đã ngắt không có băng", () => {
  render(
    <MemoryRouter>
      <ChannelBanners
        canManage
        accounts={[
          account(P1, "ELIMAZ Official", { status: "degraded", statusReason: "token_invalid" }),
          account(P2, "ELIMAZ Sale", { sendMode: "read_only" }),
          account(P3, "ELIMAZ Kids"),
          account(P4, "ELIMAZ Cũ", { status: "disconnected", sendMode: "read_only" }),
        ]}
      />
    </MemoryRouter>,
  );
  // Chỉ xem không có băng (C-a): câu đó chỉ ở ô soạn. Mất kết nối: MỘT băng, lý do ở title.
  expect(screen.queryByText(/chế độ chỉ xem/)).toBeNull();
  expect(screen.queryByText(/ELIMAZ Sale/)).toBeNull();
  expect(screen.getByText("Page ELIMAZ Official mất kết nối.")).toBeTruthy();
  expect(findTip(/đổi mật khẩu hoặc gỡ quyền/)).toBeTruthy();
  expect(screen.queryByText(/ELIMAZ Kids/)).toBeNull();
  expect(screen.queryByText(/ELIMAZ Cũ/)).toBeNull();
  expect(screen.getByRole("link", { name: "Kết nối lại" }).getAttribute("href")).toBe("/settings/channels");
});

it("Page mất kết nối mà đang chỉ xem: chỉ băng mất kết nối; không có quyền quản trị kênh: không có nút", () => {
  render(
    <MemoryRouter>
      <ChannelBanners
        canManage={false}
        accounts={[
          account(P1, "ELIMAZ Official", {
            status: "degraded",
            sendMode: "read_only",
            statusReason: "meta_policy:block",
          }),
        ]}
      />
    </MemoryRouter>,
  );
  expect(screen.getByText("Page ELIMAZ Official mất kết nối.")).toBeTruthy();
  expect(findTip(/Meta đang hạn chế Page này/)).toBeTruthy();
  expect(screen.queryByText(/chế độ chỉ xem/)).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});

it("không Page nào có vấn đề → không vẽ gì", () => {
  const { container } = render(
    <MemoryRouter>
      <ChannelBanners canManage accounts={[account(P1, "ELIMAZ Official")]} />
    </MemoryRouter>,
  );
  expect(container.innerHTML).toBe("");
});

function broken(n: number, name: (i: number) => string) {
  return Array.from({ length: n }, (_, i) =>
    account(`0195f3b2-0000-7000-8000-0000000b${String(i).padStart(4, "0")}`, name(i), {
      status: "degraded",
      statusReason: "token_invalid",
    }),
  );
}

it("1 tài khoản mất kết nối → vẫn băng riêng như cũ, không có nút Xem danh sách", () => {
  render(
    <MemoryRouter>
      <ChannelBanners canManage accounts={broken(1, () => "ELIMAZ Official")} />
    </MemoryRouter>,
  );
  expect(screen.getByText("Page ELIMAZ Official mất kết nối.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Xem danh sách" })).toBeNull();
});

it("3 tài khoản mất kết nối → MỘT băng 'N tài khoản', danh sách mở ra ghi đủ tên và lý do", () => {
  render(
    <MemoryRouter>
      <ChannelBanners canManage accounts={broken(3, (i) => `ELIMAZ Page ${String(i + 1)}`)} />
    </MemoryRouter>,
  );
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(screen.getByText("3 tài khoản mất kết nối.")).toBeTruthy();
  expect(screen.queryByText("ELIMAZ Page 2")).toBeNull();
  expect(screen.getAllByRole("link", { name: "Kết nối lại" })).toHaveLength(1);
  const toggle = screen.getByRole("button", { name: "Xem danh sách" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle);
  const items = screen.getAllByRole("listitem");
  expect(items).toHaveLength(3);
  const second = items.at(1);
  if (second === undefined) throw new Error("thiếu mục thứ 2");
  expect(within(second).getByText("Page ELIMAZ Page 2")).toBeTruthy();
  expect(within(second).getByText(/đổi mật khẩu hoặc gỡ quyền/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Ẩn danh sách" }));
  expect(screen.queryAllByRole("listitem")).toHaveLength(0);
});

it("12 tài khoản tên dài → một băng, danh sách đủ 12 tên (không cắt chữ trong dữ liệu); không quyền → không nút Mở", () => {
  const longName = (i: number) => `ELIMAZ-Thoi-Trang-Cong-So-Cao-Cap-Chi-Nhanh-So-${String(i + 1)}-Quan-Binh-Thanh`;
  render(
    <MemoryRouter>
      <ChannelBanners canManage={false} accounts={broken(12, longName)} />
    </MemoryRouter>,
  );
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(screen.getByText("12 tài khoản mất kết nối.")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Xem danh sách" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(12);
  expect(screen.getByText(`Page ${longName(11)}`)).toBeTruthy();
});

it("tài khoản chỉ xem không có băng; mất kết nối và chỉ xem cùng lúc → chỉ MỘT băng mất kết nối", () => {
  render(
    <MemoryRouter>
      <ChannelBanners
        canManage
        accounts={[
          ...broken(1, () => "Kênh A"),
          account(P2, "Kênh B", { sendMode: "read_only" }),
          account(P3, "Kênh C", { sendMode: "read_only" }),
        ]}
      />
    </MemoryRouter>,
  );
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(screen.queryAllByRole("status")).toHaveLength(0);
  expect(screen.queryByText(/chỉ xem/)).toBeNull();
});
