// Màn Hộp chat. Cùng một màn
// cho danh sách và hội thoại đang mở: /inbox/:conversationId thêm cột hội thoại và khung bên phải (máy tính), hay thành
// màn riêng. Mọi API đọc của màn cần conversation.read; máy chủ lọc theo Page được giao.
import type { ScreenRoute } from "../../app/loadScreens";
import { ChatNavCount } from "./ChatNavCount";
import { InboxScreen } from "./InboxScreen";

export const screens: readonly ScreenRoute[] = [
  {
    path: "/inbox",
    label: "Hộp chat",
    group: "Hộp chat",
    permission: "conversation.read",
    order: 10,
    also: ["/inbox/:conversationId"],
    badge: <ChatNavCount />,
    element: <InboxScreen />,
  },
  {
    path: "/inbox/:conversationId",
    label: "Hội thoại",
    group: "Hộp chat",
    permission: "conversation.read",
    hidden: true,
    order: 900,
    element: <InboxScreen />,
  },
];
