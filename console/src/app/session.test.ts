// @vitest-environment jsdom
// Phiên đăng nhập bằng mật khẩu: đường quay lại, một hộp đăng nhập lại cho nhiều 401, gửi lại đúng một lần cùng khóa
// chống trùng, đổi người thì không gửi gì của người trước, đăng xuất xóa dữ liệu khách trong máy.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, createConfig } from "../api/client";
import { ApiError } from "./errors";
import {
  TEXT_TOO_MANY,
  TEXT_WRONG_LOGIN,
  createSessionGate,
  loginMessage,
  safeNext,
  usesPassword,
  wipeUserStorage,
} from "./session";

describe("safeNext", () => {
  it("giữ đường nội bộ kèm bộ lọc", () => {
    expect(safeNext("/don?tt=new&don=1#a")).toBe("/don?tt=new&don=1#a");
  });
  it.each([
    null,
    "",
    "don",
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "/\t/evil.example",
    "/\n//evil.example",
    " //evil.example",
    "/.//evil.example",
    "/a/..//evil.example",
    "/%2e//evil.example",
    "/dang-nhap",
    "/dang-nhap?ve=%2Fdon",
  ])("chặn %j", (v) => {
    expect(safeNext(v)).toBe("/");
  });
});

describe("câu báo đăng nhập", () => {
  const api = (status: number) => new ApiError({ status, code: "x", details: {} });
  it("sai tên, sai mật khẩu, bị khóa: một câu; quá nhiều lần: câu chờ", () => {
    expect(loginMessage(api(401))).toBe(TEXT_WRONG_LOGIN);
    expect(loginMessage(api(429))).toBe(TEXT_TOO_MANY);
    expect(loginMessage(api(500))).not.toBe(TEXT_WRONG_LOGIN);
  });
});

it("chỉ coi là đăng nhập mật khẩu khi máy chủ báo authMode password", () => {
  expect(usesPassword({ authMode: "password" })).toBe(true);
  expect(usesPassword({ authMode: "access" })).toBe(false);
  expect(usesPassword({ email: "a@b.c" })).toBe(false);
});

it("đăng xuất: xóa bộ lọc Hộp chat (có chữ tìm khách) và sessionStorage, giữ thiết lập máy", () => {
  localStorage.setItem("crm.inbox.filters", "q=0900000000");
  localStorage.setItem("crm.inbox.sound", "1");
  localStorage.setItem("crm.quay.hoa-don-dang-mo.v1", "{}");
  sessionStorage.setItem("x", "y");
  wipeUserStorage();
  expect(localStorage.getItem("crm.quay.hoa-don-dang-mo.v1")).toBeNull();
  expect(localStorage.getItem("crm.inbox.filters")).toBeNull();
  expect(localStorage.getItem("crm.inbox.sound")).toBe("1");
  expect(sessionStorage.length).toBe(0);
});

describe("hết phiên giữa chừng", () => {
  let expired = true;
  let sent: { url: string; key: string | null; body: string }[] = [];
  const onSwitch = vi.fn();
  const fakeFetch = async (input: RequestInfo | URL) => {
    const r = input as Request;
    sent.push({ url: new URL(r.url).pathname, key: r.headers.get("idempotency-key"), body: await r.text() });
    return expired
      ? Response.json({ error: "login_required" }, { status: 401 })
      : Response.json({ ok: true }, { status: 200 });
  };
  const setup = () => {
    const gate = createSessionGate(onSwitch);
    const client = createClient(createConfig({ baseUrl: "http://crm.test", fetch: fakeFetch }));
    client.interceptors.request.use(gate.onRequest);
    client.interceptors.response.use(gate.onResponse);
    return { gate, client };
  };
  const write = (client: ReturnType<typeof createClient>, key: string) =>
    client.post({
      url: "/api/v1/orders",
      body: { n: key },
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    });
  const settle = () => new Promise((r) => setTimeout(r, 20));

  beforeEach(() => {
    expired = true;
    sent = [];
    onSwitch.mockReset();
  });

  it("nhiều 401 mở một hộp; đăng nhập lại xong mới gửi tiếp, mỗi lệnh đúng một lần nữa cùng khóa và thân", async () => {
    const { gate, client } = setup();
    gate.signedIn("u1");
    const opened = vi.fn();
    gate.subscribe(opened);
    let done = 0;
    const all = [write(client, "k1"), write(client, "k2")].map((p) => p.then((r) => (done++, r)));
    await settle();
    expect(gate.snapshot().locked).toBe(true);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(2);
    expect(done).toBe(0);
    expired = false;
    gate.relogged("u1");
    const results = await Promise.all(all);
    expect(results.map((r) => r.response?.status)).toEqual([200, 200]);
    expect(sent.map((s) => s.key)).toEqual(["k1", "k2", "k1", "k2"]);
    expect(sent[2]?.body).toBe(sent[0]?.body);
    expect(gate.snapshot()).toEqual({ locked: false, epoch: 1 });
  });

  it("người khác đăng nhập lại: không gửi lại lệnh của người trước, báo đổi người", async () => {
    const { gate, client } = setup();
    gate.signedIn("u1");
    void write(client, "k1");
    await settle();
    expired = false;
    gate.relogged("u2");
    await settle();
    expect(onSwitch).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(1);
    expect(gate.snapshot().locked).toBe(true);
  });

  it("/me trả về người khác (tab khác đăng nhập): báo đổi người", () => {
    const { gate } = setup();
    gate.signedIn("u1");
    gate.signedIn("u1");
    expect(onSwitch).not.toHaveBeenCalled();
    gate.signedIn("u2");
    expect(onSwitch).toHaveBeenCalledOnce();
  });

  it("401 của yêu cầu gửi trước lần đăng nhập lại mà về sau: gửi lại luôn, không mở hộp nữa", async () => {
    const { gate } = setup();
    gate.signedIn("u1");
    const request = gate.onRequest(new Request("http://crm.test/api/v1/orders"));
    gate.relogged("u1");
    expired = false;
    const res = await gate.onResponse(Response.json({ error: "login_required" }, { status: 401 }), request, {
      fetch: fakeFetch,
    });
    expect(res.status).toBe(200);
    expect(gate.snapshot().locked).toBe(false);
  });

  it.each([
    ["chưa đăng nhập kiểu mật khẩu (chế độ hiện tại)", null, "/api/v1/orders", "default"],
    ["lệnh đăng xuất", "u1", "/api/v1/auth/logout", "default"],
    ["lần hỏi /me ngay sau đăng nhập lại", "u1", "/api/v1/me", "no-store"],
  ] as const)("%s: trả 401 nguyên như cũ", async (_, user, path, cache) => {
    const { gate, client } = setup();
    if (user !== null) gate.signedIn(user);
    const r = await client.get({ url: path, cache });
    expect(r.response?.status).toBe(401);
    expect(gate.snapshot().locked).toBe(false);
    expect(sent).toHaveLength(1);
  });
});
