// @vitest-environment jsdom
// Danh sách hội thoại (Task 174; mockup inbox.html trạng thái A): danh sách ảo, dòng đủ loại (comment kèm tên bài, nhãn
// tối đa 3 rồi +n, 99+, người phụ trách), tên 60 ký tự không tràn, dòng đang mở, dòng vừa có tin (nền hồng).
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it } from "vitest";
import type { ConversationSummary } from "../../api";
import { ConversationList, type ConversationListProps } from "./ConversationList";
import { ME, NAME_60, P2, U2, conv, convId, tag } from "./inboxTestkit";

afterEach(cleanup);

function renderList(rows: ConversationSummary[], p: Partial<ConversationListProps> = {}) {
  return render(
    <MemoryRouter>
      <ConversationList rows={rows} flash={new Set()} search="" now={Date.parse("2026-11-26T03:00:00Z")} {...p} />
    </MemoryRouter>,
  );
}

const rowOf = (text: string) => {
  const el = screen.getByText(text).closest(".cv");
  if (!(el instanceof HTMLElement)) throw new Error(`không thấy dòng của ${text}`);
  return within(el);
};

it("200 hội thoại → chỉ dựng phần đang thấy: dưới 60 dòng trong DOM", () => {
  const rows = Array.from({ length: 200 }, (_, i) => conv(i + 1));
  const { container } = renderList(rows);
  const n = container.querySelectorAll(".cv").length;
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThan(60);
  expect(screen.getByText("Khách 0001")).toBeTruthy();
  expect(screen.queryByText("Khách 0200")).toBeNull();
});

it("mockup ux-1612: dấu nền tảng ở góc ảnh; 99+; comment 'Bình luận: …'; trạng thái chỉ khi 'Chờ khách'; nhãn tối đa 3 rồi +n", () => {
  renderList(
    [
      conv(1, {
        customer: { id: "c1", name: "Lê Hà My" },
        unreadCount: 120,
        tags: [1, 2, 3, 4, 5].map((i) => tag(i, { name: `Nhãn ${String(i)}` })),
      }),
      conv(2, {
        customer: { id: "c2", name: "Hoàng Văn Nam" },
        kind: "comment",
        pageId: P2,
        post: { id: "post1", snippet: "Áo khoác dạ dáng dài" },
      }),
      conv(3, {
        customer: { id: "c3", name: "Đỗ Minh Quân" },
        status: "done",
        assignee: { id: U2, name: "Lê Thu Hằng" },
      }),
      conv(4, {
        customer: { id: "c4", name: "Vũ Bình" },
        status: "pending",
        assignee: { id: ME, name: "Trần Minh An" },
      }),
    ],
    { pagePlatform: new Map([[P2, "tiktok"]]) },
  );
  const my = rowOf("Lê Hà My");
  expect(my.getByRole("img", { name: "Khác" })).toBeTruthy();
  expect(my.getByText("99+").getAttribute("aria-label")).toBe("120 chưa đọc");
  expect(my.getByText("Nhãn 3")).toBeTruthy();
  expect(my.queryByText("Nhãn 4")).toBeNull();
  expect(my.getByText("+2")).toBeTruthy();

  const nam = rowOf("Hoàng Văn Nam");
  expect(nam.getByRole("img", { name: "TikTok" })).toBeTruthy();
  expect(nam.getByText(/^Bình luận: /)).toBeTruthy();
  expect(nam.queryByText(/^Bài/)).toBeNull();
  expect(nam.queryByText("Chưa nhận")).toBeNull();

  const quan = rowOf("Đỗ Minh Quân");
  expect(quan.queryByText("Xong")).toBeNull();
  expect(quan.queryByRole("img", { name: /Phụ trách/ })).toBeNull();
  expect(quan.queryByLabelText(/chưa đọc/)).toBeNull();
  expect(rowOf("Vũ Bình").getByText("Chờ khách")).toBeTruthy();
});

it("CH08 (Task 501): newLead → '· mới' cạnh tên, ở dòng tin nhắn và dòng comment; không newLead → không", () => {
  renderList([
    conv(1, { customer: { id: "c1", name: "Lê Hà My" }, newLead: true }),
    conv(2, {
      customer: { id: "c2", name: "Hoàng Văn Nam" },
      kind: "comment",
      newLead: true,
      post: { id: "post1", snippet: "Áo khoác dạ dáng dài" },
    }),
    conv(3, { customer: { id: "c3", name: "Đỗ Minh Quân" } }),
  ]);
  expect(rowOf("Lê Hà My").getByText("· mới")).toBeTruthy();
  expect(rowOf("Hoàng Văn Nam").getByText("· mới")).toBeTruthy();
  expect(rowOf("Đỗ Minh Quân").queryByText("· mới")).toBeNull();
});

it("tên khách 60 ký tự liền: giữ nguyên chữ, ô tên cắt một dòng (ellip), dòng là lưới có cột co được", () => {
  expect(NAME_60.length).toBe(60);
  renderList([conv(1, { customer: { id: "c1", name: NAME_60 }, unreadCount: 3 })]);
  const name = screen.getByText(NAME_60);
  expect(name.className).toContain("truncate");
  expect(name.closest(".cv")?.className).toContain("grid-cols-[48px_minmax(0,1fr)]");
});

it("dòng đang mở có aria-current, dòng vừa có tin có nền hồng; liên kết giữ bộ lọc", () => {
  renderList([conv(1), conv(2)], { selectedId: convId(2), flash: new Set([convId(1)]), search: "?assignee=me" });
  const first = screen.getByText("Khách 0001").closest("a");
  const second = screen.getByText("Khách 0002").closest("a");
  expect(first?.className).toContain("is-new");
  expect(first?.getAttribute("href")).toBe(`/inbox/${convId(1)}?assignee=me`);
  expect(second?.getAttribute("aria-current")).toBe("true");
  expect(first?.getAttribute("aria-current")).toBeNull();
});

it("tên và đoạn tin là chữ thuần: không dựng HTML từ nội dung của khách", () => {
  const { container } = renderList([
    conv(1, { customer: { id: "c1", name: "<b>x</b>" }, lastSnippet: "<img src=x onerror=alert(1)>" }),
  ]);
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
});

it("Task 651: tin cuối của shop → 'Bạn: …'; gửi lỗi → 'Chưa gửi được · …' (không 'Bạn:'); tin khách và dữ liệu cũ → chỉ đoạn tin", () => {
  renderList([
    conv(1, { customer: { id: "c1", name: "Lê Hà My" }, lastDirection: "out", lastSendFailed: false }),
    conv(2, { customer: { id: "c2", name: "Trần Thu Hà" }, lastDirection: "out", lastSendFailed: true }),
    conv(3, { customer: { id: "c3", name: "Đỗ Minh Quân" }, lastDirection: "in", lastSendFailed: false }),
    conv(4, { customer: { id: "c4", name: "Vũ Bình" } }),
    conv(5, { customer: { id: "c5", name: "Ngô Lan" }, lastDirection: "out", lastSendFailed: false, lastSnippet: "" }),
  ]);
  const my = rowOf("Lê Hà My");
  expect(my.getByText("Bạn: Tin cuối 0001")).toBeTruthy();
  expect(my.queryByText("Chưa gửi được")).toBeNull();

  const ha = rowOf("Trần Thu Hà");
  const fail = ha.getByText("Chưa gửi được");
  expect(fail.className).toContain("cv-fail");
  expect(fail.parentElement?.textContent).toBe("Chưa gửi được · Tin cuối 0002");
  expect(ha.queryByText(/Bạn:/)).toBeNull();

  expect(rowOf("Đỗ Minh Quân").getByText("Tin cuối 0003")).toBeTruthy();
  expect(rowOf("Vũ Bình").getByText("Tin cuối 0004")).toBeTruthy();
  expect(screen.queryAllByText(/Bạn:/)).toHaveLength(1);
  // Tin cuối chỉ có tệp (không có đoạn chữ): vẫn không vẽ "Bạn:" trơ trọi.
  expect(rowOf("Ngô Lan").queryByText(/Bạn:/)).toBeNull();
});
