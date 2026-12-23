// Chỗ giữ cho màn chưa viết lại; route.tsx của màn thay phần tử này khi làm tới.
import { Hammer } from "lucide-react";
import { EmptyBlock } from "../shared/khung";

export const TEXT_DANG_LAM_LAI = "Màn này đang làm lại";

export function DangLamLai() {
  return <EmptyBlock icon={Hammer} title={TEXT_DANG_LAM_LAI} text="Làm xong sẽ mở ở đúng chỗ này." />;
}
