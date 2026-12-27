// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { getMyAccount, updateMyAccount } from "./authApi";
import { bodyOf, reply } from "./screenTestkit";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("SĐT +84 của máy chủ hiện dạng 0, cả khi đọc và sau khi lưu", async () => {
  const account = { username: "kho.thu", displayName: "Kho", email: "", phone: "+84987112233" };
  const sent: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      if (req.method === "PUT") sent.push(await bodyOf(req));
      return reply(account);
    }),
  );
  expect((await getMyAccount()).phone).toBe("0987 112 233");
  const saved = await updateMyAccount("k1", { displayName: "Kho", email: "", phone: "0987 112 233" });
  expect(saved.phone).toBe("0987 112 233");
  expect(sent).toEqual([{ displayName: "Kho", email: "", phone: "0987 112 233" }]);
});
