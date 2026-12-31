// Việc tự động và cài đặt trang giả cho dev:gia: đọc, lưu trong bộ nhớ, chặn quyền, version, trang chỉ xem như máy chủ.
import type { AutomationRule, ChannelAccount, PagePost, PageSettings } from "../src/api/index.ts";
import type { Reply } from "./fakeTinNhan.ts";

const no = (status: number, error: string): Reply => ({ status, body: { error, request_id: "gia-tu-dong" } });
const NONE = "00000000-0000-0000-0000-000000000000";

const defaults = (): AutomationRule[] => [
  { kind: "auto_hide", enabled: false, version: 0, config: { kind: "auto_hide", mode: "off", exceptPostIds: [] } },
  {
    kind: "auto_reply_comment",
    enabled: false,
    version: 0,
    config: {
      kind: "auto_reply_comment",
      replies: ["Dạ shop đã nhắn tin cho mình, mình xem hộp thư giúp shop nhé ạ"],
      postIds: [],
      exceptPostIds: [],
      includeLive: false,
      perUserPerPostHours: 24,
    },
  },
  {
    kind: "greeting",
    enabled: false,
    version: 0,
    config: { kind: "greeting", text: "Dạ shop chào mình, mình cần shop tư vấn mẫu nào ạ?", quickReplies: [] },
  },
  {
    kind: "follow_up",
    enabled: false,
    version: 0,
    config: { kind: "follow_up", afterHours: 4, templateId: NONE },
  },
];

export function createAutomation(w: {
  page: (id: string) => ChannelAccount | undefined;
  lacks: (p: string) => boolean;
}) {
  const rules = new Map<string, AutomationRule[]>();
  const settings = new Map<string, PageSettings>();
  let write: "tot" | "loi" | "xung-dot" = "tot";
  const rulesOf = (id: string) => rules.get(id) ?? defaults();
  const settingsOf = (id: string): PageSettings =>
    settings.get(id) ?? {
      channelAccountId: id,
      roundRobinEnabled: false,
      roundRobinUserIds: [],
      roundRobinOnlineOnly: false,
      liveSlots: [],
      commentPollMode: "auto",
      automationMaxAgeMinutes: 15,
      version: 0,
    };
  const posts = (cursor: string | null): { items: PagePost[]; nextCursor?: string } => {
    const from = cursor === null ? 0 : 20;
    const items = Array.from({ length: cursor === null ? 20 : 6 }, (_, i) => ({
      id: `0195f3b2-0097-7000-8000-${String(from + i).padStart(12, "0")}`,
      externalId: `100000000000001_${String(from + i)}`,
      kind: "post" as const,
      ...(i === 3
        ? {}
        : { snippet: `Đầm linen cổ vuông mẫu ${String(from + i + 1)}, đủ size S đến XL, có sẵn tại shop` }),
      postedAt: new Date(Date.UTC(2026, 11, 30 - i)).toISOString(),
    }));
    return cursor === null ? { items, nextCursor: "2" } : { items };
  };

  return {
    control(k: string) {
      if (k === "tu-dong=tot") write = "tot";
      if (k === "tu-dong=loi") write = "loi";
      if (k === "tu-dong=xung-dot") write = "xung-dot";
    },
    /** Đường của tab Tự động; đường khác thì undefined. */
    answer(method: string, url: URL, b: Record<string, unknown>): Reply | undefined {
      const m = /^\/api\/v1\/channels\/([^/]+)\/(automation-rules|page-settings|posts)(?:\/([a-z_]+))?$/u.exec(
        url.pathname,
      );
      if (m === null) return undefined;
      const [, id = "", what = "", kind = ""] = m;
      const page = w.page(id);
      if (page === undefined || w.lacks("conversation.read")) return no(404, "not_found");
      if (method === "GET") {
        if (what === "posts") return { status: 200, body: posts(url.searchParams.get("cursor")) };
        return { status: 200, body: what === "page-settings" ? settingsOf(id) : { items: rulesOf(id) } };
      }
      if (w.lacks("conversation.settings")) return no(403, "forbidden");
      if (write === "loi") return { ...no(500, "internal"), wait: 400 };
      if (write === "xung-dot") return { ...no(409, "version_conflict"), wait: 400 };
      if (what === "page-settings") {
        const old = settingsOf(id);
        if (b.expectedVersion !== old.version) return no(409, "version_conflict");
        const next = Object.fromEntries(Object.entries(b).filter(([k, v]) => v !== null && k !== "expectedVersion"));
        settings.set(id, { ...old, ...next, version: old.version + 1 });
        return { status: 200, body: settingsOf(id), wait: 400 };
      }
      const old = rulesOf(id).find((r) => r.kind === kind);
      if (old === undefined) return no(422, "invalid_input");
      if (b.enabled === true && page.sendMode !== "enabled") return no(409, "page_read_only");
      if (b.expectedVersion !== old.version) return no(409, "version_conflict");
      const next = {
        ...old,
        enabled: b.enabled === true,
        config: b.config as AutomationRule["config"],
        version: old.version + 1,
      };
      rules.set(
        id,
        rulesOf(id).map((r) => (r.kind === kind ? next : r)),
      );
      return { status: 200, body: next, wait: 400 };
    },
  };
}
