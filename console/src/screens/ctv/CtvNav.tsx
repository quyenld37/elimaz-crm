// Thanh chuyển giữa các màn CTV (điện thoại không có menu con, nên mỗi màn CTV đều có hàng này).
import { useLocation, useNavigate } from "react-router";
import { Tabs } from "../../ui";

const ITEMS = [
  { key: "/ctv", label: "Danh sách" },
  { key: "/ctv/so", label: "Sổ hoa hồng" },
  { key: "/ctv/ky-chi", label: "Kỳ chi" },
  { key: "/ctv/quy-tac", label: "Quy tắc" },
  { key: "/ctv/bao-cao", label: "Báo cáo" },
  { key: "/ctv/cai-dat", label: "Cài đặt" },
];

export function CtvNav() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const value =
    ITEMS.filter((i) => pathname === i.key || (i.key !== "/ctv" && pathname.startsWith(`${i.key}/`))).at(-1)?.key ??
    "/ctv";
  return (
    <Tabs
      label="Mục CTV"
      tabs={ITEMS}
      value={value}
      onChange={(k) => {
        void navigate(k);
      }}
    />
  );
}
