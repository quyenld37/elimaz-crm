// @vitest-environment jsdom
// Máy chủ từ chối một ô mà màn không bắt được (link có % lẻ): báo đỏ dưới đúng ô, gõ lại thì hết.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderScreens, reply } from "../../../app/screenTestkit";
import { SITE } from "../siteFixture";
import { SettingsBlock } from "./SettingsBlock";
import { EMPTY } from "./settingsRules";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("ô máy chủ từ chối thì báo dưới ô đó", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) =>
      Promise.resolve(
        req.method === "PUT"
          ? reply({ error: "invalid_input", websiteField: "facebookUrl", request_id: "r" }, 422)
          : reply({ ...EMPTY, version: 0 }),
      ),
    ),
  );
  renderScreens([], "/w", [{ path: "/w", element: <SettingsBlock site={SITE} /> }]);
  const box = await screen.findByLabelText("Facebook");
  fireEvent.change(box, { target: { value: "https://facebook.com/100%" } });
  fireEvent.click(await screen.findByRole("button", { name: "Lưu" }));
  await screen.findByText("Ô này chưa hợp lệ, gõ lại giúp");
  expect(box.getAttribute("aria-invalid")).toBe("true");
  fireEvent.change(box, { target: { value: "https://facebook.com/elimaz" } });
  expect(screen.queryByText("Ô này chưa hợp lệ, gõ lại giúp")).toBeNull();
});
