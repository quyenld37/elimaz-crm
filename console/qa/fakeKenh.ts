// Trang chat giả cho màn Kênh kết nối, chặn quyền và trả lỗi như máy chủ (channel.manage; bật gửi chỉ qua go-live với
// channel.golive). Không gọi ra ngoài: "bật gửi thật" ở đây chỉ đổi một ô trong bộ nhớ của dev server.
import type { ChannelAccount } from "../src/api/index.ts";
import type { Reply } from "./fakeTinNhan.ts";

type Write = "tot" | "cham" | "loi" | "tu-choi" | "chua-ro" | "dut";
type Check = "tot" | "hong" | "cham";
type List = "tot" | "cham" | "loi" | "403";

const LONG =
  "Thời trang công sở ELIMAZ chi nhánh Biên Hòa chuyên sỉ lẻ đầm linen, áo kiểu, chân váy xếp ly (trang dự phòng mùa Tết 2027)";

const no = (status: number, error: string): Reply => ({ status, body: { error, request_id: "gia" } });

export function createChannels(w: {
  pages: readonly ChannelAccount[];
  page: (n: number, name: string, externalId: string) => ChannelAccount;
  lacks: (p: string) => boolean;
}) {
  let items: ChannelAccount[] = [...w.pages];
  let write: Write = "tot";
  let check: Check = "tot";
  let list: List = "tot";
  const done = new Map<string, Reply>();

  /** Đủ mọi trạng thái, chế độ, lý do, nền tảng. */
  const every = (): ChannelAccount[] => {
    const make = (n: number, name: string, ext: string, extra: Partial<ChannelAccount>): ChannelAccount => ({
      ...w.page(n, name, ext),
      sendMode: "read_only",
      ...extra,
    });
    const never = make(20, "Trang vừa nối, chưa kiểm lần nào", "100000000000020", {});
    delete never.tokenCheckedAt;
    return [
      make(11, "ELIMAZ Official", "100000000000011", {}),
      make(12, "ELIMAZ đang gửi thật", "100000000000012", { sendMode: "enabled" }),
      make(13, LONG, "100000000000013", {}),
      make(14, "Mã kết nối hết hạn", "100000000000014", { status: "degraded", statusReason: "token_invalid" }),
      make(15, "Thiếu quyền trên trang", "tt_000000000000015", {
        status: "degraded",
        statusReason: "missing_permissions",
        sendMode: "enabled",
      }),
      make(16, "Meta hạn chế", "100000000000016", { status: "degraded", statusReason: "meta_policy:block" }),
      make(17, "Đã ngắt", "100000000000017", { status: "disconnected" }),
      make(18, "Đã ngắt khi đang gửi", "zl_000000000000000018", { status: "disconnected", sendMode: "enabled" }),
      make(19, "Zalo OA chỉ xem", "zl_000000000000000019", {}),
      never,
    ];
  };

  const CONTROLS: Readonly<Record<string, () => void>> = {
    "trang=mac-dinh": () => {
      items = [...w.pages];
    },
    "trang=0": () => {
      items = [];
    },
    "trang=1": () => {
      items = every().slice(0, 1);
    },
    "trang=du": () => {
      items = every();
    },
    "trang=20": () => {
      const all = every();
      items = [
        ...all,
        ...all.map((p, i) => ({
          ...p,
          id: w.page(40 + i, "", "").id,
          name: `${p.name.slice(0, 40)} (${String(i + 2)})`,
        })),
      ];
    },
    "trang=dao": () => {
      items = [...items].reverse();
    },
    ...Object.fromEntries(
      (["tot", "cham", "loi", "tu-choi", "chua-ro", "dut"] as const).map((m) => [
        `ghi=${m}`,
        () => {
          write = m;
          done.clear();
        },
      ]),
    ),
    ...Object.fromEntries((["tot", "hong", "cham"] as const).map((m) => [`kiem=${m}`, () => (check = m)])),
    ...Object.fromEntries((["tot", "cham", "loi", "403"] as const).map((m) => [`ds=${m}`, () => (list = m)])),
  };

  const patch = (id: string, p: Partial<ChannelAccount>) => {
    items = items.map((a) => (a.id === id ? { ...a, ...p, version: a.version + 1 } : a));
    return items.find((a) => a.id === id);
  };

  return {
    control: (k: string) => CONTROLS[k]?.(),
    all: () => items,
    list(): Reply {
      if (list === "loi") return no(500, "internal");
      if (list === "403" || w.lacks("conversation.read")) return no(403, "forbidden");
      return { status: 200, body: { items }, ...(list === "cham" ? { wait: 4000 } : {}) };
    },
    /** Đường ghi của kênh; đường khác thì undefined. */
    answer(method: string, path: string, b: Record<string, unknown>, key: string): Reply | undefined {
      // Mã truy cập giả: "sai" bị từ chối, "ban" là Pancake bận, "vo-danh" là không biết tên; mã khác thì đúng.
      if (method === "POST" && /^\/api\/v1\/channels\/pancake\/(check|pages)$/u.test(path)) {
        if (w.lacks("channel.manage")) return no(403, "forbidden");
        if (b.token === "sai") return { ...no(422, "page_not_accessible"), wait: 600 };
        if (b.token === "ban") return { ...no(503, "retry_later"), wait: 300 };
        const ext = String(b.pageId);
        const platform = ext.startsWith("zl_") ? "zalo" : "facebook";
        if (path.endsWith("/check"))
          return {
            status: 200,
            wait: 600,
            body: { platform, ...(b.token === "vo-danh" ? {} : { name: "ELIMAZ Official" }) },
          };
        const again = done.get(key);
        if (again !== undefined) return again;
        const old = items.find((a) => a.externalId === ext);
        const fresh = { ...w.page(60 + items.length, String(b.name), ext), sendMode: "read_only" as const };
        delete fresh.tokenCheckedAt;
        if (old === undefined) items = [...items, fresh];
        const body =
          old === undefined ? fresh : patch(old.id, { status: "active", statusReason: "", name: String(b.name) });
        const reply: Reply = { status: 200, body, wait: 600 };
        done.set(key, reply);
        return reply;
      }
      const m = /^\/api\/v1\/channels\/([^/]+)\/(health-check|go-live|send-mode|disconnect)$/u.exec(path);
      if (m === null || method === "GET") return undefined;
      const [, id = "", op = ""] = m;
      if (w.lacks(op === "go-live" ? "channel.golive" : "channel.manage"))
        return op === "go-live" ? no(404, "not_found") : no(403, "forbidden");
      const again = done.get(key);
      if (again !== undefined) return again;
      const a = items.find((x) => x.id === id);
      if (a === undefined) return no(404, "not_found");
      const wait = write === "cham" ? 4000 : 300;
      if (write === "loi") return { ...no(500, "internal"), wait };
      if (write === "tu-choi") return { ...no(409, op === "go-live" ? "mode_mismatch" : "version_conflict"), wait };
      if (write === "chua-ro") return { status: 0, drop: true, wait };

      let body: unknown = a;
      if (op === "go-live") {
        if (b.oldToolAutomationsOff !== true) return no(422, "old_tool_not_confirmed");
        if (a.sendMode !== "read_only" || a.status === "disconnected") return no(409, "mode_mismatch");
        body = { liveSince: new Date().toISOString(), enabled: [], account: patch(id, { sendMode: "enabled" }) };
      } else if (op === "send-mode") {
        if (b.mode !== "read_only") return no(409, "use_go_live");
        if (b.expectedVersion !== a.version) return no(409, "version_conflict");
        body = patch(id, { sendMode: "read_only" });
      } else if (op === "disconnect") {
        body = patch(id, { status: "disconnected", statusReason: "", sendMode: "read_only" });
      } else if (check !== "cham") {
        const bad = check === "hong";
        setTimeout(() => {
          patch(id, {
            tokenCheckedAt: new Date().toISOString(),
            ...(bad ? { status: "degraded" as const, statusReason: "token_invalid" } : {}),
          });
        }, 2500);
      }
      // "dut": máy chủ đã làm nhưng câu trả lời không về được, kể cả khi gửi lại cùng khóa.
      const reply: Reply =
        write === "dut" ? { status: 0, drop: true, wait } : { status: op === "health-check" ? 202 : 200, body, wait };
      done.set(key, reply);
      return reply;
    },
  };
}
