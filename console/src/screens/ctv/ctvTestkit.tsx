// Dựng màn CTV trên máy chủ giả của dev:gia. Chỉ test nhập tệp này.
import type { ctvGia } from "../../../qa/fakeCtv";
import { NOT_FOUND, meReply, renderScreens, reply, stubApi, type WriteQueue } from "../../app/screenTestkit";
import type { Me } from "../../api";
import { screens } from "./route";

type Answer = ReturnType<typeof ctvGia>;

/** `answer`: máy chủ giả trả lời một yêu cầu; undefined là 404. */
export function openCtv<F extends WriteQueue>(
  path: string,
  queue: F,
  perms: readonly string[],
  me: Partial<Me>,
  answer: (method: string, url: URL, body: Record<string, unknown>, key?: string) => Answer,
) {
  const ask = (method: string, url: string, body: Record<string, unknown>, key?: string) => {
    const a = answer(method, new URL(url, "http://gia"), body, key);
    if (a === undefined) return reply(NOT_FOUND, 404);
    if (a.raw !== undefined) return new Response(a.raw, { status: a.status, headers: a.headers ?? {} });
    return reply(a.body, a.status);
  };
  const grants = perms.map((permission) => ({ permission, scope: { type: "all" as const, id: "" } }));
  const fake = stubApi(
    queue,
    (_, p, q) => (p === "/api/v1/me" ? meReply(grants, me) : ask("GET", `${p}?${q.toString()}`, {})),
    (f, p, body) => ask(f.writes.at(-1)?.method ?? "POST", p, body, f.writes.at(-1)?.key ?? undefined),
  );
  return { fake, view: renderScreens(screens, path) };
}
