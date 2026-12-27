// Bình luận: gom trả lời dưới đúng bình luận, ba trạng thái nhắn riêng, khi nào không được gửi.
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../../api";
import { commentSendLock, privateStatus, targetProblem, threadComments } from "./commentRules";

const NOW = Date.parse("2026-12-25T10:00:00Z");
const DAY = 86_400_000;
const msg = (id: string, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  conversationId: "A",
  direction: "in",
  kind: "comment",
  origin: "customer",
  attachments: [],
  isHidden: false,
  removed: false,
  editedCount: 0,
  sentAt: new Date(NOW - DAY).toISOString(),
  ...over,
});
const reply = (id: string, parentMessageId: string) => msg(id, { direction: "out", origin: "staff", parentMessageId });

describe("trả lời nằm dưới đúng bình luận", () => {
  it("trả lời muộn vẫn về dưới bình luận cũ, bình luận giữ thứ tự", () => {
    const t = threadComments([msg("c1"), msg("c2"), reply("r1", "c1")]);
    expect(t.map((n) => [n.m.id, n.replies.map((r) => r.id)])).toEqual([
      ["c1", ["r1"]],
      ["c2", []],
    ]);
  });

  it("bình luận cha chưa tải về: trả lời đứng riêng, không mất", () => {
    expect(threadComments([reply("r1", "cu"), msg("c2")]).map((n) => n.m.id)).toEqual(["r1", "c2"]);
  });

  it("khách bình luận đáp lại vẫn là một bình luận riêng; ghi chú không bị gom", () => {
    const t = threadComments([
      msg("c1"),
      msg("c2", { parentMessageId: "c1" }),
      msg("n", { direction: "out", origin: "staff", kind: "note" }),
    ]);
    expect(t.map((n) => n.m.id)).toEqual(["c1", "c2", "n"]);
  });
});

describe("nhắn riêng", () => {
  const status = (m: ChatMessage, platform = "facebook" as const) => privateStatus(m, NOW, platform, false);

  it("còn hạn, đã nhắn, quá 7 ngày", () => {
    expect(status(msg("c"))).toBe("open");
    expect(status(msg("c", { privateReply: { state: "sent" } }))).toBe("used");
    expect(status(msg("c", { sentAt: new Date(NOW - 7 * DAY - 60_000).toISOString() }))).toBe("expired");
  });

  it("tin riêng trước hỏng thì nhắn lại được", () => {
    expect(status(msg("c", { privateReply: { state: "failed" } }))).toBe("open");
  });

  it("tin riêng đang trên đường đi: không bấm lần hai", () => {
    expect(privateStatus(msg("c"), NOW, "facebook", true)).toBe("sending");
  });

  it("chỉ Facebook, Instagram", () => {
    expect(privateStatus(msg("c"), NOW, "tiktok", false)).toBe("unsupported");
    expect(privateStatus(msg("c"), NOW, "instagram", false)).toBe("open");
  });
});

describe("khóa gửi bình luận", () => {
  it("không dính hạn 24 giờ; chỉ xem và thiếu quyền thì khóa", () => {
    expect(commentSendLock(true, "enabled")).toBeNull();
    expect(commentSendLock(true, "read_only")).toBe("Chỉ xem: CRM không gửi gì ra ngoài");
    expect(commentSendLock(false, "enabled")).toBe("Bạn chưa được cấp quyền trả lời ở trang này");
  });

  it("chưa chọn, đã xóa, đã nhắn, quá hạn: không gửi được", () => {
    expect(targetProblem(undefined, "public", NOW)).not.toBeNull();
    expect(targetProblem(msg("c", { removed: true }), "public", NOW)).toBe("Khách đã xóa bình luận này");
    expect(targetProblem(msg("c"), "public", NOW)).toBeNull();
    const old = msg("c", { sentAt: new Date(NOW - 8 * DAY).toISOString() });
    expect(targetProblem(old, "public", NOW)).toBeNull();
    expect(targetProblem(old, "private", NOW)).toMatch(/7 ngày/);
    expect(targetProblem(msg("c", { privateReply: { state: "queued" } }), "private", NOW)).toMatch(/một lần/);
  });
});
