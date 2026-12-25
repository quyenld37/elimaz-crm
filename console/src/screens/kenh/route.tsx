// Màn Kênh kết nối và Cài đặt hộp chat của nhóm "Hộp chat" (kế hoạch M4 Task 178
// ket-noi-page.html, cai-dat.html). Tự đăng ký theo quy ước src/app/loadScreens.ts; đường và chỗ trên menu theo khung
// của Task 174 (kenh/route.test.tsx). API đọc của các màn cần conversation.read (alsoRequires).
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";
import { InboxSettings } from "./InboxSettings";

const SETTINGS_TABS = ["/settings/pages/:pageId", "/settings/tags", "/settings/templates"];

export const screens: readonly ScreenRoute[] = [
  {
    path: "/settings/channels",
    label: "Kênh kết nối",
    group: "Hộp chat",
    permission: "channel.manage",
    alsoRequires: ["conversation.read"],
    also: ["/settings/channels/facebook/callback"],
    order: 40,
    element: <DangLamLai />,
  },
  {
    path: "/settings/inbox",
    label: "Cài đặt hộp chat",
    group: "Hộp chat",
    permission: "conversation.settings",
    alsoRequires: ["conversation.read"],
    also: SETTINGS_TABS,
    order: 50,
    element: <InboxSettings />,
  },
  {
    path: "/settings/channels/facebook/callback",
    label: "Kết nối Page Facebook",
    group: "Hộp chat",
    permission: "channel.manage",
    alsoRequires: ["conversation.read"],
    hidden: true,
    order: 930,
    element: <DangLamLai />,
  },
  {
    path: "/settings/pages/:pageId",
    label: "Cài đặt Page",
    group: "Hộp chat",
    permission: "conversation.settings",
    alsoRequires: ["conversation.read"],
    hidden: true,
    order: 940,
    element: <DangLamLai />,
  },
  {
    path: "/settings/tags",
    label: "Nhãn hội thoại",
    group: "Hộp chat",
    permission: "conversation.settings",
    alsoRequires: ["conversation.read"],
    hidden: true,
    order: 950,
    element: <InboxSettings />,
  },
  {
    path: "/settings/templates",
    label: "Mẫu trả lời",
    group: "Hộp chat",
    permission: "conversation.settings",
    alsoRequires: ["conversation.read"],
    hidden: true,
    order: 960,
    element: <InboxSettings />,
  },
];
