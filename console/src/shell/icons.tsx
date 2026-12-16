// Biểu tượng của menu (mockup ux-2911: nét 1.7, bo tròn, 20 px). Chỉ trang trí: tên mục đã có chữ.
import type { ReactNode } from "react";
import type { MenuKey } from "../app/menu";

const PATHS: Record<MenuKey | "menu" | "search" | "plus", ReactNode> = {
  home: <path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10" />,
  chat: <path d="M4 5h16v11H9l-5 4z" />,
  orders: <path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 016 0v2" />,
  delivery: <path d="M2 6h12v10H2zM14 10h4l3 3v3h-7M6 19a1.7 1.7 0 100-.1M17 19a1.7 1.7 0 100-.1" />,
  live: <path d="M3 7h12v10H3zM15 11l6-3v8l-6-3" />,
  products: <path d="M8 3l-5 4 3 3 2-1v12h8V9l2 1 3-3-5-4a4 4 0 01-8 0z" />,
  stock: <path d="M3 8l9-5 9 5v9l-9 5-9-5zM3 8l9 5 9-5M12 13v9" />,
  customers: <path d="M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0" />,
  promo: <path d="M3 12l9-9h8v8l-9 9zM16 8h.01" />,
  affiliate: <path d="M9 11a3 3 0 100-6 3 3 0 000 6zM3 20a6 6 0 0112 0M17 8h4M19 6v4M16 14a5 5 0 015 5" />,
  website: <path d="M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" />,
  cod: <path d="M3 7h18v11H3zM3 11h18M7 15h3" />,
  reports: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  settings: (
    <path d="M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-2-4-2 1a7 7 0 00-2-1l-.5-2h-5L9 7a7 7 0 00-2 1L5 7l-2 4 2 1v2l-2 1 2 4 2-1a7 7 0 002 1l.5 2h5l.5-2a7 7 0 002-1l2 1 2-4-2-1z" />
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  search: <path d="M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4" />,
  plus: <path d="M12 5v14M5 12h14" />,
};

export function Icon({ name, size = 20 }: { name: MenuKey | "menu" | "search" | "plus"; size?: number }) {
  return (
    <svg
      className="nav-ic"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
