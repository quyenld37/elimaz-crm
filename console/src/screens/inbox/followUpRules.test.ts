import { describe, expect, it } from "vitest";
import type { FollowUpItem, ReplyTemplate } from "../../api";
import type { Outgoing } from "./conversation/drafts";
import { chosenTemplate, clock, keepSent, rowState, usableTemplates } from "./followUpRules";

const NOW = Date.parse("2027-01-01T10:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const item = (id: string): FollowUpItem => ({
  conversationId: id,
  pageId: "p1",
  customer: { id: `k-${id}`, name: id },
  lastStaffMessageAt: ago(3),
  windowEndsAt: ago(-20),
});
const out = (patch: Partial<Outgoing>): Outgoing => ({
  key: "k",
  conversationId: "a",
  box: "reply",
  text: "x",
  at: NOW,
  phase: "queued",
  followUp: true,
  ...patch,
});
const template = (id: string, shortcut: string, pageId?: string): ReplyTemplate => ({
  id,
  shortcut,
  title: id,
  body: "x",
  quickReplies: [],
  version: 1,
  createdAt: ago(1),
  ...(pageId === undefined ? {} : { pageId }),
});

describe("thời gian im và còn lại", () => {
  it("ghi giờ, dưới một giờ ghi phút, gần hết hạn thì gấp", () => {
    expect(clock({ lastStaffMessageAt: ago(3), windowEndsAt: ago(-20) }, NOW)).toEqual({
      text: "Im 3 giờ · còn 20 giờ",
      urgent: false,
      expired: false,
    });
    expect(clock({ lastStaffMessageAt: ago(22), windowEndsAt: ago(-0.5) }, NOW)).toMatchObject({
      text: "Im 22 giờ · còn 30 phút",
      urgent: true,
    });
    expect(clock({ lastStaffMessageAt: ago(24), windowEndsAt: ago(0) }, NOW).expired).toBe(true);
  });
});

describe("trạng thái nút Gửi", () => {
  it("đang gửi, hỏng, đã gửi", () => {
    expect(rowState([], undefined, NOW).kind).toBe("ready");
    expect(rowState([out({})], undefined, NOW).kind).toBe("sending");
    expect(rowState([out({ phase: "failed" }), out({})], NOW, NOW).kind).toBe("stuck");
    expect(rowState([], NOW, NOW - 5_000)).toEqual({ kind: "sent", at: NOW });
  });
  it("tin nhân viên tự gửi trong khung chat không tính", () => {
    const typed = out({});
    delete typed.followUp;
    expect(rowState([typed], undefined, NOW).kind).toBe("ready");
  });
  it("đọc lại sau một phút mà máy chủ vẫn liệt kê: tin không tới, cho gửi lại", () => {
    expect(rowState([], NOW, NOW + 30_000).kind).toBe("sent");
    expect(rowState([], NOW, NOW + 61_000).kind).toBe("ready");
    expect(rowState([], NOW, undefined).kind).toBe("sent");
  });
});

it("khách vừa gửi giữ lại dù máy chủ không còn liệt kê, khách khác thì bỏ", () => {
  const list = keepSent([item("a"), item("b")], [item("c")], (id) => id === "a");
  expect(list.map((i) => i.conversationId)).toEqual(["a", "c"]);
});

it("mẫu riêng của trang chỉ dùng khi đang xem đúng trang đó; mặc định là /nhac", () => {
  const all = [template("1", "gia"), template("2", "nhac"), template("3", "size", "p1")];
  expect(usableTemplates(all, ["p1"]).map((t) => t.id)).toEqual(["1", "2", "3"]);
  expect(usableTemplates(all, ["p1", "p2"]).map((t) => t.id)).toEqual(["1", "2"]);
  expect(chosenTemplate(all, "")?.id).toBe("2");
  expect(chosenTemplate(all, "3")?.id).toBe("3");
  expect(chosenTemplate([template("1", "gia")], "")).toBeUndefined();
});
