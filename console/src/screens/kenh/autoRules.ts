// Luật tại chỗ của tab Tự động (docs/plan/hop-chat.md, việc 11). Giới hạn chép từ openapi.yaml; máy chủ vẫn kiểm lại.
import type {
  AutoReplyCommentConfig,
  AutomationRule,
  FollowUpConfig,
  GreetingConfig,
  PageSettings,
  ReplyTemplate,
  UpdatePageSettingsRequest,
} from "../../api";
import {
  GREETING_MAX_CHARS,
  PRIVATE_TEXT_MAX_CHARS,
  REPLIES_MAX,
  charCount,
  previewTemplate,
  replyLineError,
} from "./kenhRules";

/** Một năm: mỗi khách trên một bài coi như chỉ trả lời một lần (mức tối đa của hợp đồng). */
export const ONCE_PER_POST_HOURS = 8760;
export const POST_IDS_MAX = 200;
export const SAMPLE_CUSTOMER = "Nguyễn Thu Hà";

/** Tin gửi cho mọi khách nên chỉ điền được tên khách, tên trang (máy chủ: templates.AutoTextOK). */
const AUTO_VARS = new Set(["ten_khach", "ten_page"]);

export function autoVarError(text: string): string | null {
  const bad = [...text.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1] ?? "").filter((n) => !AUTO_VARS.has(n));
  return bad.length === 0
    ? null
    : `Không dùng được ${[...new Set(bad)].map((n) => `{${n}}`).join(", ")}. Tin tự động chỉ điền {ten_khach}, {ten_page}.`;
}

function autoTextError(text: string, max: number, empty: string): string | null {
  if (text.trim() === "") return empty;
  const n = charCount(text);
  return n > max ? `Tối đa ${String(max)} ký tự (đang ${String(n)}).` : autoVarError(text);
}

export const greetingError = (text: string) => autoTextError(text, GREETING_MAX_CHARS, "Nhập nội dung tin chào.");
export const privateTextError = (text: string) =>
  autoTextError(text, PRIVATE_TEXT_MAX_CHARS, "Nhập tin nhắn riêng hoặc tắt nhắn riêng.");
export const publicReplyError = (text: string) => replyLineError(text) ?? autoVarError(text);

export const previewAuto = (text: string, pageName: string) =>
  previewTemplate(text.replaceAll("{ten_khach}", SAMPLE_CUSTOMER), pageName);

/** Mẫu cần mã đơn: khách chưa có đơn thì máy chủ bỏ qua, không nhắn. */
export const needsOrder = (body: string) => /\{(ma_don|ma_van_don)\}/.test(body);

/** Mẫu dùng được ở trang: mẫu chung và mẫu riêng của trang. */
export const templatesFor = (all: readonly ReplyTemplate[], pageId: string) =>
  all.filter((t) => t.pageId === undefined || t.pageId === pageId);

export interface AutoRules {
  greeting: { rule: AutomationRule; config: GreetingConfig };
  reply: { rule: AutomationRule; config: AutoReplyCommentConfig };
  followUp: { rule: AutomationRule; config: FollowUpConfig };
}

/** Tách ba quy tắc màn này sửa; máy chủ luôn trả đủ bốn loại (loại chưa lưu là mặc định, tắt). */
export function splitRules(items: readonly AutomationRule[]): AutoRules | undefined {
  let greeting: AutoRules["greeting"] | undefined;
  let reply: AutoRules["reply"] | undefined;
  let followUp: AutoRules["followUp"] | undefined;
  for (const rule of items) {
    const c = rule.config;
    if (c.kind === "greeting") greeting = { rule, config: c };
    else if (c.kind === "auto_reply_comment") reply = { rule, config: c };
    else if (c.kind === "follow_up") followUp = { rule, config: c };
  }
  return greeting && reply && followUp ? { greeting, reply, followUp } : undefined;
}

export const greetingText = (c: GreetingConfig, on: boolean) =>
  on ? `Gửi khi khách nhắn lần đầu: “${c.text}”` : "Đang tắt";

export function replyText(c: AutoReplyCommentConfig, on: boolean): string {
  if (!on) return "Đang tắt";
  const n = c.replies.length;
  return [
    c.postIds.length === 0 ? "Mọi bài viết" : `${String(c.postIds.length)} bài đã chọn`,
    n === 1 ? "1 câu trả lời" : `${String(n)} câu thay phiên nhau`,
    ...(c.privateMessage === undefined ? [] : ["nhắn riêng kèm theo"]),
  ].join(" · ");
}

export const followUpText = (c: FollowUpConfig, on: boolean, template: ReplyTemplate | undefined) =>
  on
    ? `Sau ${String(c.afterHours)} giờ khách im · ${template === undefined ? "mẫu đã xóa, chưa gửi được" : `gửi mẫu /${template.shortcut}`}`
    : "Đang tắt";

export const shareText = (s: PageSettings, receivers: number) =>
  s.roundRobinEnabled
    ? `Chia lần lượt cho ${String(receivers)} người · ${s.roundRobinOnlineOnly ? "chỉ người đang mở CRM" : "kể cả người đang nghỉ"}`
    : "Đang tắt. Hội thoại mới chờ nhân viên bấm Nhận xử lý";

/** Đủ phần để bật lại ngay bằng công tắc; thiếu hay chưa lưu lần nào thì mở popup. */
export const readyGreeting = (r: AutoRules["greeting"]) => r.rule.version > 0 && greetingError(r.config.text) === null;
export const readyReply = (r: AutoRules["reply"]) =>
  r.rule.version > 0 &&
  r.config.replies.length > 0 &&
  r.config.replies.length <= REPLIES_MAX &&
  r.config.replies.every((x) => publicReplyError(x) === null);
export const readyFollowUp = (r: AutoRules["followUp"], templates: readonly ReplyTemplate[]) =>
  r.rule.version > 0 && templates.some((t) => t.id === r.config.templateId);

/** Lưu cài đặt trang là ghi cả bộ: phần chia hội thoại đổi, phần khác giữ như máy chủ đang có. */
export function shareRequest(
  s: PageSettings,
  next: Pick<PageSettings, "roundRobinEnabled" | "roundRobinUserIds" | "roundRobinOnlineOnly">,
): UpdatePageSettingsRequest {
  return {
    roundRobinEnabled: next.roundRobinEnabled,
    roundRobinUserIds: next.roundRobinUserIds,
    roundRobinOnlineOnly: next.roundRobinOnlineOnly,
    askAddressTemplateId: s.askAddressTemplateId ?? null,
    inboxTrafficSourceId: s.inboxTrafficSourceId ?? null,
    commentTrafficSourceId: s.commentTrafficSourceId ?? null,
    liveSlots: s.liveSlots,
    commentPollMode: s.commentPollMode,
    automationMaxAgeMinutes: s.automationMaxAgeMinutes,
    expectedVersion: s.version,
  };
}
