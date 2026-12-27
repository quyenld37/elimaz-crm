// API Website mà máy chủ chưa có (WS-1, WS-4); việc 9 của docs/plan/website.md thay bằng client sinh rồi bỏ tệp này.
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";

export type WebsiteBlock = "banners" | "looks" | "carriers" | "intake" | "settings" | "keys";

export interface Website {
  id: string;
  code: string;
  name: string;
  domain: string;
  blocks: WebsiteBlock[];
  paused: boolean;
  /** Vắng: website chưa lấy dữ liệu từ CRM lần nào. */
  lastSeenAt?: string;
}

export const websitesKey = queryKey("platform.websites");

export const listWebsites = () =>
  unwrap(client.get<{ 200: { items: Website[] } }>({ url: "/api/v1/websites" })).then((r) => r.items);

/** Ô trống thì website ẩn ô đó. registeredOn dạng 2017-04-19. */
export interface WebsiteSettings {
  hotline: string;
  email: string;
  supportHours: string;
  zaloUrl: string;
  facebookUrl: string;
  instagramUrl: string;
  tiktokUrl: string;
  /** true: hộ kinh doanh; false: công ty. */
  household: boolean;
  businessName: string;
  taxCode: string;
  registeredOn: string;
  registeredAt: string;
  address: string;
  representative: string;
  moitUrl: string;
  version: number;
}

const SETTINGS_URL = "/api/v1/websites/{id}/settings";

export const getWebsiteSettings = (id: string) =>
  unwrap(client.get<{ 200: WebsiteSettings }>({ url: SETTINGS_URL, path: { id } }));

export const saveWebsiteSettings = (id: string, body: WebsiteSettings, key: string) =>
  unwrap(
    client.put<{ 200: WebsiteSettings }>({
      url: SETTINGS_URL,
      path: { id },
      body,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );
