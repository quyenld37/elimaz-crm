import { tipOf } from "../../../ui/tipTestkit";
// @vitest-environment jsdom
// Khung hội thoại (Task 175; mockup hoi-thoai.html; CH01 phía hội thoại, CH06 "Nhận", đổi trạng thái, đã đọc).
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onRealtimeChanged } from "../../../app/queryClient";
import { conv, NAME_60 } from "../inboxTestkit";
import {
  CONV,
  convFake,
  detail,
  msg,
  msgId,
  out,
  renderConversation,
  stubConversation,
  writesTo,
} from "./conversationTestkit";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Mở viên người phụ trách ở đầu khung rồi chọn "Tôi nhận". */
async function claimFromPill() {
  fireEvent.click(await screen.findByRole("button", { name: /^Người phụ trách/ }));
  fireEvent.click(await screen.findByRole("option", { name: "Tôi nhận" }));
}

describe("ConversationView", () => {
  it("đầu hội thoại: tên khách 60 ký tự, Page, loại, người phụ trách; nút về danh sách", async () => {
    stubConversation(
      convFake({
        detail: detail({
          conversation: conv(1, { customer: { id: "c", name: NAME_60 }, assignee: { id: "u2", name: "Trần Minh An" } }),
        }),
      }),
    );
    renderConversation();
    const name = await screen.findByText(NAME_60);
    expect(name.classList.contains("ellip")).toBe(true);
    expect(screen.getByText("Facebook · ELIMAZ Official")).toBeTruthy();
    // Người phụ trách là viên ở đầu khung (mockup ux-1612), không ghi lại ở dòng phụ.
    expect(screen.getByRole("button", { name: "Người phụ trách: Trần Minh An" }).textContent).toContain("TA");
    expect(screen.getByRole("link", { name: "Về danh sách hội thoại" }).getAttribute("href")).toBe("/inbox");
  });

  it("CH06: chưa ai nhận → viên người phụ trách, mục 'Tôi nhận' gọi claimConversation; không còn nút 'Nhận xử lý'", async () => {
    const f = stubConversation(convFake());
    renderConversation();
    await claimFromPill();
    expect(screen.queryByRole("button", { name: "Nhận xử lý" })).toBeNull();
    await waitFor(() => {
      expect(writesTo(f, "/claim")).toHaveLength(1);
    });
    expect(writesTo(f, "/claim")[0]?.path).toBe(`/api/v1/conversations/${CONV}/claim`);
  });

  it("người khác vừa nhận → 409 already_assigned hiện câu tiếng Việt ở đầu hội thoại", async () => {
    const f = stubConversation(convFake());
    f.queued["/claim"] = [{ status: 409, body: { error: "already_assigned", request_id: "t" } }];
    renderConversation();
    await claimFromPill();
    expect(await screen.findByText(/Hội thoại đã có người khác nhận/)).toBeTruthy();
  });

  it("C3: trạng thái là nút nhỏ 'Đang mở ▾' mở menu (Đang mở, Chờ khách, Xong, Spam); chọn gửi setConversationStatus kèm expectedVersion", async () => {
    const f = stubConversation(convFake({ detail: detail({ conversation: conv(1, { version: 7 }) }) }));
    renderConversation();
    const btn = await screen.findByRole("button", { name: "Trạng thái hội thoại" });
    expect(btn.textContent).toBe("Đang mở");
    expect(screen.queryByRole("combobox", { name: "Trạng thái hội thoại" })).toBeNull();
    fireEvent.click(btn);
    const menu = within(screen.getByRole("menu", { name: "Trạng thái hội thoại" }));
    expect(menu.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Đang mở", "Chờ khách", "Xong", "Spam"]);
    expect(menu.getByRole("menuitem", { name: "Đang mở" }).getAttribute("aria-current")).toBe("true");
    fireEvent.click(menu.getByRole("menuitem", { name: "Xong" }));
    await waitFor(() => {
      expect(writesTo(f, "/status")).toHaveLength(1);
    });
    expect(writesTo(f, "/status")[0]?.body).toEqual({ status: "done", expectedVersion: 7 });
  });

  it("C-đầu: một dòng; chưa ai nhận → viên 'Chưa ai nhận' ở đầu; nút ⓘ (màn hẹp) gọi onInfo; có người xem hiện cùng dòng", async () => {
    stubConversation(
      convFake({
        presence: [{ userId: "u9", displayName: "An", state: "viewing" }],
      }),
    );
    const onInfo = vi.fn();
    renderConversation(undefined, onInfo);
    const pill = await screen.findByRole("button", { name: "Người phụ trách: chưa ai nhận" });
    expect(pill.textContent).toContain("Chưa ai nhận");
    const head = pill.closest(".th");
    expect(head).not.toBeNull();
    expect(await within(head as HTMLElement).findByText("An đang xem")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Thông tin khách" }));
    expect(onInfo).toHaveBeenCalledTimes(1);
  });

  it("C-đầu: nhiều người cùng xem → hiện người đầu, còn lại gom '+N' (đủ tên ở title)", async () => {
    stubConversation(
      convFake({
        presence: ["An", "Bình", "Chi", "Dũng", "Em"].map((displayName, i) => ({
          userId: `u${String(i + 1)}`,
          displayName,
          state: "viewing" as const,
        })),
      }),
    );
    renderConversation();
    expect(await screen.findByText("An đang xem")).toBeTruthy();
    expect(screen.queryByText("Bình đang xem")).toBeNull();
    const more = screen.getByText("+4");
    expect(tipOf(more)).toBe("Bình đang xem\nChi đang xem\nDũng đang xem\nEm đang xem");
  });

  it("C7: ô soạn là con trực tiếp của khung hội thoại, sau khung tin cuộn riêng (dính đáy)", async () => {
    stubConversation(convFake({ messages: [msg(1, { body: "Chào shop" })] }));
    renderConversation();
    const log = await screen.findByRole("log", { name: "Tin của hội thoại" });
    const conv = log.parentElement;
    expect(conv?.classList.contains("conv")).toBe(true);
    expect(conv?.lastElementChild?.classList.contains("cmp")).toBe(true);
    expect(log.nextElementSibling?.classList.contains("cmp")).toBe(true);
  });

  it("có tin chưa đọc → đánh dấu đã đọc tới tin mới nhất của khách (một lần)", async () => {
    const f = stubConversation(
      convFake({
        detail: detail({ conversation: conv(1, { unreadCount: 2 }) }),
        messages: [msg(1), msg(2), out(3, "sent")],
      }),
    );
    renderConversation();
    await waitFor(() => {
      expect(writesTo(f, "/read")).toHaveLength(1);
    });
    expect(writesTo(f, "/read")[0]?.body).toEqual({ upToMessageId: msgId(2) });
  });

  it("CH01: báo hiệu conversation.changed của hội thoại này → tải lại, tin mới hiện", async () => {
    const f = stubConversation(convFake({ messages: [msg(1, { body: "Còn size L không" })] }));
    const { qc } = renderConversation();
    const log = await screen.findByRole("log", { name: "Tin của hội thoại" });
    await within(log).findByText("Còn size L không");
    f.messages = [...f.messages, msg(2, { body: "Chị lấy 2 cái" })];
    act(() => {
      onRealtimeChanged(qc, { topic: "conversation.changed", entity: { type: "conversation", id: CONV } });
    });
    expect(await within(log).findByText("Chị lấy 2 cái")).toBeTruthy();
  });

  it("còn tin cũ hơn → 'Xem tin cũ hơn' tải trang trước bằng before, giữ tin đang có", async () => {
    const f = stubConversation(
      convFake({ messages: [msg(5, { body: "Tin mới" })], older: [msg(1, { body: "Tin cũ" })] }),
    );
    renderConversation();
    await screen.findByText("Tin mới");
    fireEvent.click(screen.getByRole("button", { name: "Xem tin cũ hơn" }));
    expect(await screen.findByText("Tin cũ")).toBeTruthy();
    expect(screen.getByText("Tin mới")).toBeTruthy();
    const before = f.reads.filter((r) => r.path.endsWith("/messages") && r.q.has("before"));
    expect(before.map((r) => r.q.get("before"))).toEqual(["o1"]);
    expect(screen.queryByRole("button", { name: "Xem tin cũ hơn" })).toBeNull();
  });

  it("C7, hình tin: dải ngày; tin liền nhau của khách gom (cont), giờ chỉ dưới tin cuối nhóm; mở hội thoại thì cuộn tới tin mới nhất", async () => {
    const DAY = 86_400_000;
    const now = Date.now();
    stubConversation(
      convFake({
        messages: [
          msg(1, { body: "Shop ơi", sentAt: new Date(now - DAY).toISOString() }),
          msg(2, { body: "Còn size M không", sentAt: new Date(now - DAY + 60_000).toISOString() }),
          out(3, "sent", { body: "Dạ còn ạ", sentAt: new Date(now - 60_000).toISOString() }),
        ],
      }),
    );
    const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: () => 1234 });
    try {
      renderConversation();
      const log = await screen.findByRole("log", { name: "Tin của hội thoại" });
      await within(log).findByText("Dạ còn ạ");
      expect([...log.querySelectorAll(".day")].map((d) => d.textContent)).toEqual(["Hôm qua", "Hôm nay"]);
      const first = within(log).getByText("Shop ơi").closest(".msg");
      const second = within(log).getByText("Còn size M không").closest(".msg");
      expect(first?.classList.contains("cont")).toBe(false);
      expect(first?.classList.contains("last")).toBe(false);
      expect(second?.classList.contains("cont")).toBe(true);
      expect(second?.classList.contains("last")).toBe(true);
      expect(log.scrollTop).toBe(1234);
    } finally {
      if (desc === undefined) Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
      else Object.defineProperty(HTMLElement.prototype, "scrollHeight", desc);
    }
  });
});
