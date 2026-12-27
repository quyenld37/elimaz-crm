import { describe, expect, it } from "vitest";
import type { ChatMessage, SendPolicy } from "../../../api";
import { canResend, canRetry, keyAction, sendState, textProblem } from "./composerRules";

const enter = { key: "Enter", shiftKey: false, isComposing: false, keyCode: 13 };

describe("keyAction", () => {
  it("Enter gửi, Shift + Enter xuống dòng, phím khác thì thôi", () => {
    expect(keyAction(enter, false)).toBe("send");
    expect(keyAction({ ...enter, shiftKey: true }, false)).toBe("newline");
    expect(keyAction({ ...enter, key: "a" }, false)).toBe("none");
  });

  it("bộ gõ tiếng Việt đang ghép chữ: Enter không gửi (Safari chỉ báo bằng keyCode 229)", () => {
    expect(keyAction({ ...enter, isComposing: true }, false)).toBe("none");
    expect(keyAction({ ...enter, keyCode: 229 }, false)).toBe("none");
  });

  it("màn cảm ứng: Enter xuống dòng", () => {
    expect(keyAction(enter, true)).toBe("newline");
  });
});

describe("sendState", () => {
  const now = Date.parse("2026-12-25T10:00:00Z");
  const ok = (minutes: number): SendPolicy => ({
    allowed: true,
    mode: "standard",
    until: new Date(now + minutes * 60_000).toISOString(),
  });
  const at = (policy: SendPolicy, over: Partial<Parameters<typeof sendState>[3]> = {}) =>
    sendState(policy, "enabled", now, { canReply: true, channel: "Facebook", ...over });

  it("còn 19 giờ 20 phút: gửi được, ghi 19 giờ; còn 59 phút: chữ vàng", () => {
    expect(at(ok(19 * 60 + 20))).toEqual({ locked: false, left: "Còn 19 giờ để trả lời", warn: false });
    expect(at(ok(60))).toMatchObject({ left: "Còn 1 giờ để trả lời", warn: false });
    expect(at(ok(59))).toEqual({ locked: false, left: "Còn 59 phút để trả lời", warn: true });
    expect(at(ok(0.5))).toEqual({ locked: false, left: "Còn dưới 1 phút để trả lời", warn: true });
  });

  it("không có hạn: gửi được, không ghi gì", () => {
    expect(at({ allowed: true })).toEqual({ locked: false, left: null, warn: false });
  });

  it("hết hạn ngay lúc đang mở màn thì khóa, không chờ máy chủ", () => {
    expect(at(ok(0))).toMatchObject({ locked: true, reason: "window_closed" });
  });

  it("chỉ xem, quá 24 giờ, khách chặn, thiếu quyền: khóa đúng lý do", () => {
    expect(sendState(ok(60), "read_only", now, { canReply: true, channel: "Facebook" })).toMatchObject({
      locked: true,
      reason: "read_only",
      text: "Chỉ xem: CRM không gửi gì ra ngoài",
    });
    expect(at({ allowed: false, reason: "window_closed" })).toMatchObject({ locked: true, reason: "window_closed" });
    expect(at({ allowed: false, reason: "blocked_by_user" })).toMatchObject({ reason: "blocked_by_user" });
    expect(at({ allowed: false, reason: "no_permission" })).toMatchObject({ reason: "no_permission" });
    expect(at(ok(60), { canReply: false })).toMatchObject({ locked: true, reason: "forbidden" });
  });

  it("câu lý do gọi đúng tên nền tảng", () => {
    const s = at({ allowed: false, reason: "window_closed" }, { channel: "Zalo OA" });
    expect(s.locked && s.text).toContain("Zalo OA");
    expect(s.locked && s.text).not.toContain("Facebook");
  });
});

describe("gửi lại", () => {
  const m = (sendStatus: ChatMessage["sendStatus"], failReason?: string): ChatMessage => ({
    id: "m",
    conversationId: "c",
    direction: "out",
    kind: "message",
    origin: "staff",
    attachments: [],
    isHidden: false,
    removed: false,
    editedCount: 0,
    sentAt: "2026-12-25T03:00:00Z",
    ...(sendStatus === undefined ? {} : { sendStatus }),
    ...(failReason === undefined ? {} : { failReason }),
  });

  it("không rõ đã gửi chưa: phải hỏi; lỗi tạm, quá hạn chờ: gửi lại luôn", () => {
    expect(canResend(m("in_doubt"))).toBe("ask");
    expect(canResend(m("failed", "not_sent"))).toBe("now");
    expect(canResend(m("expired", "expired"))).toBe("now");
  });

  it("máy chủ không cho gửi lại (khách chặn, bị từ chối) hay tin đã xong: không có nút", () => {
    expect(canResend(m("failed", "blocked_by_user"))).toBe("no");
    expect(canResend(m("failed", "rejected"))).toBe("no");
    expect(canResend(m("sent"))).toBe("no");
    expect(canResend(m("queued"))).toBe("no");
  });

  it("mất mạng lúc gửi: gửi lại luôn vì còn khóa cũ; để quá 48 giờ (máy chủ sắp quên khóa) thì hỏi", () => {
    const at = Date.parse("2026-12-25T03:00:00Z");
    expect(canRetry({ phase: "unknown", at }, at + 60_000)).toBe("now");
    expect(canRetry({ phase: "unknown", at }, at + 49 * 3_600_000)).toBe("ask");
    expect(canRetry({ phase: "failed", at }, at + 49 * 3_600_000)).toBe("now");
  });
});

it("textProblem: tối đa 2.000 chữ tin, 4.000 chữ ghi chú; đếm theo ký tự như máy chủ", () => {
  expect(textProblem("a", "reply")).toBeNull();
  expect(textProblem("ă".repeat(2_000), "reply")).toBeNull();
  expect(textProblem("😀".repeat(2_000), "reply")).toBeNull();
  expect(textProblem("a".repeat(2_001), "reply")).toBe("Dài 2.001 chữ, tối đa 2.000. Tách thành hai tin.");
  expect(textProblem("a".repeat(2_001), "note")).toBeNull();
  expect(textProblem("a".repeat(4_001), "note")).toBe("Dài 4.001 chữ, tối đa 4.000. Tách thành hai ghi chú.");
});

it("textProblem: trả lời công khai tối đa 8.000 chữ, nhắn riêng 2.000", () => {
  expect(textProblem("a".repeat(8_000), "comment")).toBeNull();
  expect(textProblem("a".repeat(8_001), "comment")).toBe("Dài 8.001 chữ, tối đa 8.000. Tách thành hai bình luận.");
  expect(textProblem("a".repeat(2_001), "private")).toBe("Dài 2.001 chữ, tối đa 2.000. Tách thành hai tin.");
});
