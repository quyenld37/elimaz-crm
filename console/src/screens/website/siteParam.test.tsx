// @vitest-environment jsdom
// Mọi mục hỏi máy chủ đúng website đang mở: thiếu mã thì máy chủ trả về website mặc định, sửa nhầm website.
import { cleanup, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { renderScreens, reply } from "../../app/screenTestkit";
import { BannerScreen } from "./banners/BannerScreen";
import { CarrierBlock } from "./carriers/CarrierBlock";
import { IntakeBlock } from "./intake/IntakeBlock";
import { KeyBlock } from "./keys/KeyBlock";
import { LookLibrary } from "./looks/LookLibrary";
import { SettingsBlock } from "./settings/SettingsBlock";
import { SITE } from "./siteFixture";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each<[string, ReactElement]>([
  ["/api/v1/content/banners?websiteId=w1", <BannerScreen key="b" site={SITE} />],
  ["/api/v1/content/looks?websiteId=w1", <LookLibrary key="l" site={SITE} />],
  ["/api/v1/web-carrier-settings?websiteId=w1", <CarrierBlock key="c" site={SITE} />],
  ["/api/v1/web-intake?websiteId=w1", <IntakeBlock key="i" site={SITE} />],
  ["/api/v1/identity/service-keys?websiteId=w1", <KeyBlock key="k" site={SITE} />],
  ["/api/v1/websites/w1/settings", <SettingsBlock key="s" site={SITE} />],
])("%s", async (want, element) => {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const url = new URL(req.url);
      asked.push(url.pathname + url.search);
      return Promise.resolve(reply({ error: "not_found", request_id: "r" }, 404));
    }),
  );
  renderScreens([], "/w", [{ path: "/w", element }]);
  await waitFor(() => {
    expect(asked).toContain(want);
  });
});
