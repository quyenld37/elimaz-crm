// Quy luật thuần của màn hội thoại (Task 175): đồng hồ còn lại, chính sách gửi → ô gõ, trạng thái gửi → nút (HV14 sửa),
// khóa nhắn riêng, gộp trang tin.
import { describe, expect, it } from "vitest";
import {
  composerPolicy,
  dayLabel,
  mergeMessages,
  placeMessages,
  privateReplyLock,
  remaining,
  statusView,
  ZALO_CLOSED_TEXT,
  zaloWindow,
} from "./conversationRules";
import { detail, msg, out } from "./conversationTestkit";

const NOW = Date.parse("2026-11-26T03:00:00Z");
const MIN = 60_000;

describe("conversationRules", () => {
  it("remaining: phút, giờ, ngày; hết → null", () => {
    expect(remaining(NOW + 30 * MIN + 20_000, NOW)).toBe("30 phút");
    expect(remaining(NOW + (23 * 60 + 10) * MIN, NOW)).toBe("23 giờ 10 phút");
    expect(remaining(NOW + 20 * 60 * MIN, NOW)).toBe("20 giờ");
    expect(remaining(NOW + (5 * 1440 + 120) * MIN, NOW)).toBe("5 ngày 2 giờ");
    expect(remaining(NOW + 30_000, NOW)).toBeNull();
    expect(remaining(NOW - MIN, NOW)).toBeNull();
  });

  it("composerPolicy: không quyền, chỉ xem, cửa sổ đóng khóa; Human Agent mở kèm đồng hồ", () => {
    expect(composerPolicy(detail(), false, NOW)).toMatchObject({ locked: true });
    expect(
      composerPolicy(detail({ sendPolicy: { allowed: false, reason: "window_closed" } }), true, NOW),
    ).toMatchObject({ locked: true, title: "Đã quá 24 giờ từ tin cuối của khách, Facebook không cho gửi tin thường" });
    const ha = composerPolicy(
      detail({ sendPolicy: { allowed: true, mode: "human_agent", until: new Date(NOW + 1440 * MIN).toISOString() } }),
      true,
      NOW,
    );
    expect(ha).toEqual({
      locked: false,
      humanAgent: true,
      clock: "1 ngày",
      until: new Date(NOW + 1440 * MIN).toISOString(),
    });
  });

  it("statusView: nút gửi lại chỉ ở in_doubt (hỏi lại), expired, failed lý do tạm", () => {
    const fix = (s: ReturnType<typeof statusView>) =>
      s?.kind === "fix" ? { resend: s.resend, confirm: s.confirm } : null;
    expect(fix(statusView(out(1, "in_doubt")))).toEqual({ resend: true, confirm: true });
    expect(fix(statusView(out(1, "expired")))).toEqual({ resend: true, confirm: false });
    expect(fix(statusView(out(1, "failed", { failReason: "not_sent" })))).toEqual({ resend: true, confirm: false });
    expect(fix(statusView(out(1, "failed", { failReason: "window_closed" })))).toEqual({
      resend: false,
      confirm: false,
    });
    expect(fix(statusView(out(1, "failed")))).toEqual({ resend: false, confirm: false });
    expect(statusView(out(1, "discarded"))?.kind).toBe("line");
    expect(statusView(msg(1))).toBeNull();
  });

  it("privateReplyLock: tin riêng đang sống → used; tin riêng lỗi (none) còn nhắn; quá 7 ngày → expired", () => {
    const at = new Date(NOW - 3_600_000).toISOString();
    expect(privateReplyLock(msg(1, { sentAt: at, privateReply: { state: "in_doubt" } }), NOW)).toBe("used");
    expect(privateReplyLock(msg(1, { sentAt: at, privateReply: { state: "none" } }), NOW)).toBeNull();
    expect(privateReplyLock(msg(1, { sentAt: new Date(NOW - 8 * 86_400_000).toISOString() }), NOW)).toBe("expired");
  });

  it("mergeMessages: một tin một dòng, bản sau thắng, theo thời gian", () => {
    const a = msg(2, { body: "cũ" });
    const merged = mergeMessages([
      [msg(1), a],
      [{ ...a, body: "mới" }, msg(3)],
    ]);
    expect(merged.map((m) => m.body)).toEqual(["Tin 1", "mới", "Tin 3"]);
  });

  it("dayLabel: Hôm nay, Hôm qua theo giờ Việt Nam, ngày khác dd/MM, năm khác dd/MM/yyyy", () => {
    expect(dayLabel("2026-11-26T01:00:00Z", NOW)).toBe("Hôm nay");
    expect(dayLabel("2026-11-25T10:00:00Z", NOW)).toBe("Hôm qua");
    // 17:30 UTC ngày 25 = 00:30 ngày 26 giờ Việt Nam: vẫn là hôm nay
    expect(dayLabel("2026-11-25T17:30:00Z", NOW)).toBe("Hôm nay");
    expect(dayLabel("2026-11-20T10:00:00Z", NOW)).toBe("20/11");
    expect(dayLabel("2025-11-20T10:00:00Z", NOW)).toBe("20/11/2025");
  });

  it("placeMessages: dải ngày ở tin đầu mỗi ngày; tin liền nhau cùng người gom (cont), giờ chỉ ở tin cuối nhóm (last)", () => {
    const at = (i: number, iso: string, extra: Parameters<typeof msg>[1] = {}) => msg(i, { sentAt: iso, ...extra });
    const items = [
      at(1, "2026-11-25T05:00:00Z"),
      at(2, "2026-11-25T05:01:00Z"),
      out(3, "sent", { sentAt: "2026-11-25T05:02:00Z" }),
      at(4, "2026-11-26T01:00:00Z"),
      msg(5, { sentAt: "2026-11-26T01:01:00Z", kind: "note", direction: "out" }),
      msg(6, { sentAt: "2026-11-26T01:02:00Z", kind: "comment" }),
      msg(7, { sentAt: "2026-11-26T01:03:00Z", kind: "comment" }),
    ];
    const p = placeMessages(items, NOW);
    expect(p.map((x) => x.day)).toEqual(["Hôm qua", null, null, "Hôm nay", null, null, null]);
    expect(p.map((x) => x.cont)).toEqual([false, true, false, false, false, false, false]);
    expect(p.map((x) => x.last)).toEqual([false, true, true, true, true, true, true]);
  });
});

// Task 675 (mockup zalo-0412 mục 6): dòng cửa sổ gửi của hội thoại Zalo và ô gõ khi quá 7 ngày.
describe("cửa sổ gửi Zalo", () => {
  const zalo = (sendPolicy: ReturnType<typeof detail>["sendPolicy"]) =>
    detail({ page: { ...detail().page, channel: "zalo" }, sendPolicy });
  const iso = (min: number) => new Date(NOW + min * MIN).toISOString();

  it("trong 48 giờ: Miễn phí thêm …; 48 giờ–7 ngày: có tính phí kèm mốc (giờ Việt Nam); Facebook, không cho gửi → null", () => {
    expect(
      zaloWindow(zalo({ allowed: true, mode: "standard", until: iso(7 * 1440), freeUntil: iso(47 * 60) }), NOW),
    ).toEqual({
      text: "Miễn phí thêm 1 ngày 23 giờ",
      paid: false,
    });
    expect(zaloWindow(zalo({ allowed: true, mode: "standard", until: "2026-12-09T07:05:00Z" }), NOW)).toEqual({
      text: "Quá 48 giờ: có tính phí · gửi được tới 14:05 09/12",
      paid: true,
    });
    expect(zaloWindow(detail(), NOW)).toBeNull();
    expect(zaloWindow(zalo({ allowed: false, reason: "window_closed" }), NOW)).toBeNull();
  });

  it("quá 7 ngày: khóa ô gõ, câu Zalo không cho gửi từ CRM, có lối sang OA Manager; Facebook giữ câu cũ", () => {
    expect(composerPolicy(zalo({ allowed: false, reason: "window_closed" }), true, NOW)).toEqual({
      locked: true,
      title: ZALO_CLOSED_TEXT,
      box: "box-soft",
      oaManager: true,
    });
    expect(composerPolicy(zalo({ allowed: false, reason: "blocked_by_user" }), true, NOW)).toMatchObject({
      locked: true,
      title: "Khách đã chặn tin nhắn từ Page",
    });
  });
});
