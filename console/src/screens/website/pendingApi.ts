// API Website mà máy chủ chưa có (WS-1); việc 9 của docs/plan/website.md thay bằng client sinh rồi bỏ tệp này.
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
