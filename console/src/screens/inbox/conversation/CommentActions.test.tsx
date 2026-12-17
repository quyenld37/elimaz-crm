// @vitest-environment jsdom
// Thao tác comment (Task 175; mockup hoi-thoai.html trạng thái C; CH05, CH11; HV19, HV20; Task 621 C4: chữ nhỏ dưới
// comment, trả lời gõ ở ô soạn đáy với dòng "↳ Trả lời công khai cho comment …").
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "../../../api";
import { P1, account, conv } from "../inboxTestkit";
import {
  convFake,
  detail,
  isDisabled,
  msg,
  msgId,
  renderConversation,
  stubConversation,
  writesTo,
} from "./conversationTestkit";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const commentConv = detail({ conversation: conv(1, { kind: "comment" }) });
const comment = (i: number, extra: Partial<ChatMessage> = {}) =>
  msg(i, {
    kind: "comment",
    senderName: "Hoàng Văn Nam",
    sentAt: new Date(Date.now() - 3_600_000).toISOString(),
    privateReply: { state: "none" },
    ...extra,
  });

const actsOf = async (text: string) => {
  const b = await screen.findByText(text);
  const m = b.closest(".msg");
  if (!(m instanceof HTMLElement)) throw new Error("không thấy comment");
  return within(m);
};

describe("CommentActions", () => {
  it("C4: ba chữ thao tác luôn hiện; Trả lời công khai chọn đích ở ô soạn đáy rồi gửi replyToComment kèm commentMessageId", async () => {
    const f = stubConversation(
      convFake({ detail: commentConv, messages: [comment(1, { body: "Giá bao nhiêu shop?" })] }),
    );
    renderConversation();
    const c = await actsOf("Giá bao nhiêu shop?");
    expect(isDisabled(c.getByRole("button", { name: "Nhắn riêng" }))).toBe(false);
    expect(isDisabled(c.getByRole("button", { name: "Ẩn trên Page" }))).toBe(false);
    // Chưa chọn đích: không có ô trả lời, không có dòng đích.
    expect(screen.queryByRole("textbox", { name: "Trả lời công khai" })).toBeNull();
    fireEvent.click(c.getByRole("button", { name: "Trả lời công khai" }));
    expect(screen.getByText(/↳ Trả lời công khai cho comment “Giá bao nhiêu shop\?”/)).toBeTruthy();
    expect(c.getByRole("button", { name: "Trả lời công khai" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByRole("textbox", { name: "Trả lời công khai" }), {
      target: { value: "Shop đã inbox ạ" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Gửi trả lời" }));
    await waitFor(() => {
      expect(writesTo(f, "/comment-replies")).toHaveLength(1);
    });
    expect(writesTo(f, "/comment-replies")[0]?.body).toEqual({ commentMessageId: msgId(1), text: "Shop đã inbox ạ" });
    // Gửi xong: bỏ đích, ô trả lời đóng, về ghi chú nội bộ.
    await waitFor(() => {
      expect(screen.queryByText(/↳ Trả lời công khai/)).toBeNull();
    });
    expect(screen.queryByRole("textbox", { name: "Trả lời công khai" })).toBeNull();
  });

  it("Nhắn riêng chọn đích '↳ Nhắn riêng cho comment …', gửi sendPrivateReply kèm commentMessageId; ✕ bỏ đích không gửi gì", async () => {
    const f = stubConversation(
      convFake({ detail: commentConv, messages: [comment(1, { body: "Có màu ghi không?" })] }),
    );
    renderConversation();
    const c = await actsOf("Có màu ghi không?");
    fireEvent.click(c.getByRole("button", { name: "Nhắn riêng" }));
    expect(screen.getByText(/↳ Nhắn riêng cho comment “Có màu ghi không\?”/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ trả lời comment này" }));
    expect(screen.queryByText(/↳ Nhắn riêng/)).toBeNull();
    expect(writesTo(f, "-replies")).toHaveLength(0);
    fireEvent.click(c.getByRole("button", { name: "Nhắn riêng" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Nhắn riêng" }), { target: { value: "Áo 1.290.000đ ạ" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi tin riêng" }));
    await waitFor(() => {
      expect(writesTo(f, "/private-replies")).toHaveLength(1);
    });
    expect(writesTo(f, "/private-replies")[0]?.body).toEqual({ commentMessageId: msgId(1), text: "Áo 1.290.000đ ạ" });
  });

  it("Page chỉ xem: chữ thao tác khóa kèm lý do; không chọn được đích", async () => {
    const page = account(P1, "ELIMAZ Official", { sendMode: "read_only" });
    stubConversation(convFake({ detail: { ...commentConv, page }, messages: [comment(1, { body: "Giá?" })] }));
    renderConversation();
    const c = await actsOf("Giá?");
    expect(isDisabled(c.getByRole("button", { name: "Trả lời công khai" }))).toBe(true);
    expect(isDisabled(c.getByRole("button", { name: "Nhắn riêng" }))).toBe(true);
    expect(c.getByText("Page chỉ xem: CRM không gửi gì ra Facebook.")).toBeTruthy();
  });

  it("CH05: đã nhắn riêng → chữ gạch, lý do '(đã nhắn riêng)' hiện thẳng", async () => {
    stubConversation(
      convFake({
        detail: commentConv,
        messages: [comment(1, { body: "Size M?", privateReply: { state: "sent", messageId: msgId(9) } })],
      }),
    );
    renderConversation();
    const c = await actsOf("Size M?");
    expect(isDisabled(c.getByRole("button", { name: "Nhắn riêng" }))).toBe(true);
    expect(c.getByText("(đã nhắn riêng)")).toBeTruthy();
  });

  it("comment quá 7 ngày → nhắn riêng khóa, lý do '(quá 7 ngày)'", async () => {
    stubConversation(
      convFake({
        detail: commentConv,
        messages: [comment(1, { body: "Có COD không", sentAt: new Date(Date.now() - 8 * 86_400_000).toISOString() })],
      }),
    );
    renderConversation();
    const c = await actsOf("Có COD không");
    expect(isDisabled(c.getByRole("button", { name: "Nhắn riêng" }))).toBe(true);
    expect(c.getByText("(quá 7 ngày)")).toBeTruthy();
  });

  it("CH11: comment bị ẩn → nhãn 'Đã ẩn trên Page', 'Hiện lại trên Page' gọi unhideComment; Ẩn gọi hideComment", async () => {
    const f = stubConversation(
      convFake({
        detail: commentConv,
        messages: [comment(1, { body: "sđt 0987 654 321", isHidden: true }), comment(2, { body: "Còn size S" })],
      }),
    );
    renderConversation();
    const a = await actsOf("sđt 0987 654 321");
    expect(a.getByText("Đã ẩn trên Page")).toBeTruthy();
    fireEvent.click(a.getByRole("button", { name: "Hiện lại trên Page" }));
    await waitFor(() => {
      expect(writesTo(f, "/unhide")).toHaveLength(1);
    });
    expect(writesTo(f, "/unhide")[0]?.path).toBe(`/api/v1/messages/${msgId(1)}/unhide`);
    fireEvent.click((await actsOf("Còn size S")).getByRole("button", { name: "Ẩn trên Page" }));
    await waitFor(() => {
      expect(writesTo(f, "/hide")).toHaveLength(1);
    });
  });

  it("trả lời công khai của shop hiện lồng dưới comment", async () => {
    stubConversation(
      convFake({
        detail: commentConv,
        messages: [
          comment(1, { body: "Giá?" }),
          msg(2, {
            kind: "comment",
            direction: "out",
            origin: "staff",
            body: "Shop đã nhắn riêng ạ",
            parentMessageId: msgId(1),
            sendStatus: "sent",
            senderName: "Nguyễn Thị Lan",
          }),
        ],
      }),
    );
    renderConversation();
    const r = (await screen.findByText("Shop đã nhắn riêng ạ")).closest(".reply-in");
    expect(r).not.toBeNull();
    expect(within(r as HTMLElement).getByText("Trả lời công khai · Nguyễn Thị Lan")).toBeTruthy();
  });

  it("Page không hỗ trợ nhắn riêng, ẩn (tính năng kênh) → không có hai nút đó", async () => {
    const page = account(P1, "ELIMAZ Official", {
      features: {
        messages: true,
        comments: true,
        liveComments: false,
        privateReply: false,
        hideComment: false,
        quickReplies: false,
        humanAgent: false,
      },
    });
    stubConversation(convFake({ detail: { ...commentConv, page }, messages: [comment(1, { body: "Hỏi giá" })] }));
    renderConversation();
    const c = await actsOf("Hỏi giá");
    expect(c.getByRole("button", { name: "Trả lời công khai" })).toBeTruthy();
    expect(c.queryByRole("button", { name: "Nhắn riêng" })).toBeNull();
    expect(c.queryByRole("button", { name: "Ẩn trên Page" })).toBeNull();
  });

  it("hội thoại comment chưa chọn comment: không có ô gõ, chỉ câu chỉ cách trả lời dưới từng comment", async () => {
    stubConversation(convFake({ detail: commentConv, messages: [comment(1, { body: "Hỏi size" })] }));
    renderConversation();
    await actsOf("Hỏi size");
    expect(screen.queryByRole("tab", { name: "Trả lời" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Nội dung trả lời" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Nội dung ghi chú" })).toBeNull();
    expect(screen.getByText(/dưới từng comment/)).toBeTruthy();
  });
});
