// Luật của tab Tự động: chữ tin tự động, câu tóm tắt, khi nào bật thẳng được, lưu cài đặt trang không làm mất phần khác.
import { describe, expect, it } from "vitest";
import type { AutoReplyCommentConfig, AutomationRule, PageSettings, ReplyTemplate } from "../../api";
import {
  followUpText,
  greetingError,
  greetingText,
  needsOrder,
  previewAuto,
  privateTextError,
  publicReplyError,
  readyFollowUp,
  readyGreeting,
  readyReply,
  replyText,
  shareRequest,
  shareText,
  splitRules,
  templatesFor,
} from "./autoRules";

const reply: AutoReplyCommentConfig = {
  kind: "auto_reply_comment",
  replies: ["a", "b", "c"],
  privateMessage: { text: "x" },
  postIds: [],
  exceptPostIds: [],
  includeLive: false,
  perUserPerPostHours: 8760,
};
const rule = (config: AutomationRule["config"], version = 1): AutomationRule => ({
  kind: config.kind,
  enabled: false,
  config,
  version,
});
const template: ReplyTemplate = {
  id: "t1",
  shortcut: "nhac",
  title: "Nhắc khách",
  body: "Dạ {ten_khach} ơi",
  quickReplies: [],
  version: 1,
  createdAt: "2027-01-01T00:00:00Z",
};
const settings: PageSettings = {
  channelAccountId: "p1",
  roundRobinEnabled: false,
  roundRobinUserIds: [],
  roundRobinOnlineOnly: false,
  inboxTrafficSourceId: "s1",
  liveSlots: [{ from: "19:00", to: "21:00", trafficSourceId: "s1" }],
  commentPollMode: "auto",
  automationMaxAgeMinutes: 30,
  version: 4,
};

describe("chữ tin tự động", () => {
  it("chỉ nhận tên khách, tên trang", () => {
    expect(greetingError("{ten_page} chào {ten_khach}")).toBeNull();
    expect(greetingError("Đơn {ma_don}")).toContain("{ma_don}");
    expect(publicReplyError("Dạ {nhan_vien}")).toContain("{nhan_vien}");
  });
  it("rỗng và quá dài", () => {
    expect(greetingError("  ")).toBe("Nhập nội dung tin chào.");
    expect(greetingError("a".repeat(640))).toBeNull();
    expect(greetingError("a".repeat(641))).toBe("Tối đa 640 ký tự (đang 641).");
    expect(privateTextError("a".repeat(2001))).toContain("2000");
    expect(publicReplyError("a".repeat(501))).toContain("500");
  });
  it("xem trước điền tên mẫu và tên trang", () => {
    expect(previewAuto("{ten_page} chào {ten_khach}", "Nàng Công Sở")).toBe("Nàng Công Sở chào Nguyễn Thu Hà");
  });
  it("mẫu cần mã đơn", () => {
    expect(needsOrder("Đơn {ma_don}")).toBe(true);
    expect(needsOrder(template.body)).toBe(false);
  });
});

describe("câu tóm tắt", () => {
  it("tắt thì ghi Đang tắt", () => {
    expect(greetingText({ kind: "greeting", text: "Chào", quickReplies: [] }, false)).toBe("Đang tắt");
    expect(replyText(reply, false)).toBe("Đang tắt");
  });
  it("bật thì tóm tắt đúng cấu hình", () => {
    expect(replyText(reply, true)).toBe("Mọi bài viết · 3 câu thay phiên nhau · nhắn riêng kèm theo");
    const open: AutoReplyCommentConfig = { ...reply };
    delete open.privateMessage;
    expect(replyText({ ...open, replies: ["a"], postIds: ["1", "2"] }, true)).toBe("2 bài đã chọn · 1 câu trả lời");
    const c = { kind: "follow_up" as const, afterHours: 3, templateId: "t1" };
    expect(followUpText(c, true, template)).toBe("Sau 3 giờ khách im · gửi mẫu /nhac");
    expect(followUpText(c, true, undefined)).toContain("mẫu đã xóa");
    expect(shareText({ ...settings, roundRobinEnabled: true, roundRobinOnlineOnly: true }, 2)).toBe(
      "Chia lần lượt cho 2 người · chỉ người đang mở CRM",
    );
  });
});

describe("bật bằng công tắc", () => {
  const all = (version: number) =>
    splitRules([
      rule({ kind: "auto_hide", mode: "off", exceptPostIds: [] }, version),
      rule({ kind: "greeting", text: "Chào", quickReplies: [] }, version),
      rule(reply, version),
      rule({ kind: "follow_up", afterHours: 3, templateId: "t1" }, version),
    ]);
  it("chưa lưu lần nào thì phải mở popup, không gửi chữ mặc định cho khách", () => {
    const r = all(0);
    if (r === undefined) throw new Error("thiếu quy tắc");
    expect([readyGreeting(r.greeting), readyReply(r.reply), readyFollowUp(r.followUp, [template])]).toEqual([
      false,
      false,
      false,
    ]);
  });
  it("đã lưu đủ thì bật thẳng; mẫu đã xóa thì không", () => {
    const r = all(1);
    if (r === undefined) throw new Error("thiếu quy tắc");
    expect([readyGreeting(r.greeting), readyReply(r.reply), readyFollowUp(r.followUp, [template])]).toEqual([
      true,
      true,
      true,
    ]);
    expect(readyFollowUp(r.followUp, [])).toBe(false);
  });
  it("thiếu một loại thì không dựng", () => {
    expect(splitRules([rule(reply)])).toBeUndefined();
  });
});

it("mẫu của trang khác không chọn được", () => {
  expect(templatesFor([template, { ...template, id: "t2", pageId: "p2" }], "p1").map((t) => t.id)).toEqual(["t1"]);
});

it("lưu chia hội thoại giữ nguyên nguồn đơn, khung giờ live và cài đặt khác", () => {
  expect(
    shareRequest(settings, { roundRobinEnabled: true, roundRobinUserIds: ["u1"], roundRobinOnlineOnly: true }),
  ).toEqual({
    roundRobinEnabled: true,
    roundRobinUserIds: ["u1"],
    roundRobinOnlineOnly: true,
    askAddressTemplateId: null,
    inboxTrafficSourceId: "s1",
    commentTrafficSourceId: null,
    liveSlots: settings.liveSlots,
    commentPollMode: "auto",
    automationMaxAgeMinutes: 30,
    expectedVersion: 4,
  });
});
