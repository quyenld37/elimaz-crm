// Màn Website (tự đăng ký, quy ước src/app/loadScreens.ts). docs/plan/website.md.
import type { ScreenRoute } from "../../app/loadScreens";
import { OldPath } from "./OldPath";
import { WebsiteList } from "./WebsiteList";
import { WebsiteShell } from "./WebsiteShell";
import type { WebsiteBlock } from "./pendingApi";

// Có quyền với ít nhất một mục thì thấy menu (blocks.ts; máy chủ: listWebsites). Mục Cài đặt mở bằng website.manage,
// thêm vào đây khi WS-4 đưa khóa đó vào docs/quyen.md.
const access = {
  group: "Website",
  permission: "content.read",
  orPermissions: ["fulfillment.carrier_accounts.read", "order.web_intake.manage", "identity.service_keys.manage"],
} as const;

const old = (path: string, block: WebsiteBlock, order: number): ScreenRoute => ({
  ...access,
  path,
  label: "Website",
  order,
  hidden: true,
  khung: true,
  element: <OldPath block={block} />,
});

export const screens: readonly ScreenRoute[] = [
  {
    ...access,
    path: "/website",
    label: "Website",
    also: ["/website/:code/:block?"],
    order: 10,
    khung: true,
    element: <WebsiteList />,
  },
  old("/website/banner", "banners", 900),
  old("/website/bo-phoi", "looks", 901),
  old("/website/hang-tren-web", "carriers", 902),
  old("/website/nhan-don-web", "intake", 903),
  old("/website/khoa-dich-vu", "keys", 904),
  // Đứng sau các đường cũ: currentScreen lấy màn khớp đầu tiên theo order.
  {
    ...access,
    path: "/website/:code/:block?",
    label: "Website",
    order: 910,
    hidden: true,
    khung: true,
    element: <WebsiteShell />,
  },
];
