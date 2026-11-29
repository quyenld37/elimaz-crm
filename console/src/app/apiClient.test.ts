// @vitest-environment jsdom
// Task 539: lệnh ghi không thân của client sinh thật phải mang Content-Type JSON và thân {} (403 bad_origin nếu thiếu).
import { afterEach, describe, expect, it, vi } from "vitest";
import { startFacebookOAuth } from "../api";
import { installApiClient, withJsonBody } from "./apiClient";

afterEach(() => {
  vi.unstubAllGlobals();
});

interface Seen {
  method: string;
  key: string | null;
  contentType: string | null;
  body: string;
}

function server() {
  const seen: Seen[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const req = input instanceof Request ? input : new Request(input);
    seen.push({
      method: req.method,
      key: req.headers.get("Idempotency-Key"),
      contentType: req.headers.get("Content-Type"),
      body: await req.text(),
    });
    return new Response(JSON.stringify({ url: "https://x" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  return seen;
}

describe("apiClient", () => {
  it("POST không thân qua client sinh → Content-Type JSON và thân {}", async () => {
    installApiClient();
    installApiClient(); // gọi lặp không nhân đôi
    const seen = server();
    await startFacebookOAuth({ headers: { "Idempotency-Key": "k1" } });
    expect(seen).toEqual([{ method: "POST", key: "k1", contentType: "application/json", body: "{}" }]);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("%s không thân → bù Content-Type và {}", async (method) => {
    const r = withJsonBody(new Request("http://x.test/a", { method }));
    expect(r.headers.get("Content-Type")).toBe("application/json");
    expect(await r.text()).toBe("{}");
  });

  it("có thân thì giữ nguyên thân và Content-Type", async () => {
    const r = withJsonBody(
      new Request("http://x.test/a", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: '{"a":1}',
      }),
    );
    expect(await r.text()).toBe('{"a":1}');
  });

  it("GET không đổi", () => {
    const r = withJsonBody(new Request("http://x.test/a"));
    expect(r.headers.get("Content-Type")).toBeNull();
  });
});
