// Màn Kho (tự đăng ký, quy ước src/app/loadScreens.ts).
import { Navigate } from "react-router";
import { DangLamLai } from "../../shell/DangLamLai";
import type { ScreenRoute } from "../../app/loadScreens";
import { MoveList } from "./MoveList";
import { StocktakeList } from "./StocktakeList";

// Kiểm kho còn gọi listWarehouses (inventory.read) và listProducts (catalog.read).
const STOCKTAKE_ALSO = ["inventory.read", "catalog.read"];

// Menu Kho hàng chỉ bấm được Xuất nhập kho và Kiểm kho; đường cũ ẩn khỏi menu và gõ thẳng thì về /kho/phieu.
const TO_PHIEU = <Navigate to="/kho/phieu" replace />;

export const screens: readonly ScreenRoute[] = [
  // Task 51: Tồn kho (đường cũ, chuyển về Xuất nhập kho).
  {
    path: "/kho/ton",
    label: "Tồn kho",
    group: "Kho",
    permission: "inventory.documents.read",
    hidden: true,
    order: 10,
    element: TO_PHIEU,
  },
  // Task 328: Xuất nhập kho (menu; trước là Phiếu kho). Danh sách cần inventory.documents.read; soạn, ghi sổ, sửa,
  // xóa có khóa riêng: màn tự ẩn, khóa theo quyền, API kiểm theo kho.
  {
    path: "/kho/phieu",
    also: ["/kho/phieu/:id"],
    label: "Xuất nhập kho",
    group: "Kho",
    permission: "inventory.documents.read",
    order: 20,
    element: <MoveList />,
  },
  {
    path: "/kho/phieu/:id",
    label: "Phiếu kho",
    group: "Kho",
    permission: "inventory.documents.read",
    hidden: true,
    order: 20,
    element: <DangLamLai />,
  },
  // Task 329: Kiểm kho trên điện thoại. Thứ tự theo khung.js: Tồn kho, Phiếu
  // kho, Kiểm kho, Nhà cung cấp. Mỗi phiên có đường dẫn riêng để gửi cho người cùng đếm.
  {
    path: "/kho/kiem-kho",
    label: "Kiểm kho",
    group: "Kho",
    permission: "inventory.stocktake.read",
    alsoRequires: STOCKTAKE_ALSO,
    order: 30,
    also: ["/kho/kiem-kho/:id"],
    element: <StocktakeList />,
  },
  {
    path: "/kho/kiem-kho/:id",
    label: "Kiểm kho",
    group: "Kho",
    permission: "inventory.stocktake.read",
    alsoRequires: STOCKTAKE_ALSO,
    order: 31,
    hidden: true,
    element: <StocktakeList />,
  },
  // Task 327: Nhà cung cấp (đường cũ, chuyển về Xuất nhập kho).
  {
    path: "/kho/nha-cung-cap",
    label: "Nhà cung cấp",
    group: "Kho",
    permission: "inventory.documents.read",
    hidden: true,
    order: 40,
    element: TO_PHIEU,
  },
  // Task 273 (M7-28): Kiểm kho mở sổ (đường cũ, chuyển về Xuất nhập kho). Không có mục menu.
  {
    path: "/kho/mo-so",
    label: "Kiểm kho mở sổ",
    group: "Kho",
    permission: "inventory.stocktake.opening",
    alsoRequires: STOCKTAKE_ALSO,
    order: 32,
    hidden: true,
    element: TO_PHIEU,
  },
  {
    path: "/kho/mo-so/:id",
    label: "Kiểm kho mở sổ",
    group: "Kho",
    permission: "inventory.stocktake.opening",
    alsoRequires: [...STOCKTAKE_ALSO, "inventory.stocktake"],
    order: 33,
    hidden: true,
    element: TO_PHIEU,
  },
  // Task 273 (M7-28): Hàng hoàn đơn cũ (đường cũ, chuyển về Xuất nhập kho), HV02: ngay sau "Nhận hàng hoàn".
  {
    path: "/kho/hang-hoan-cu",
    label: "Hàng hoàn đơn cũ",
    group: "Kho",
    permission: "inventory.legacy_return.create",
    alsoRequires: ["inventory.read", "catalog.read"],
    hidden: true,
    order: 16,
    element: TO_PHIEU,
  },
];
