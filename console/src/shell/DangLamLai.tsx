// Trang chung cho mọi màn chưa làm lại trên bộ mới (Task 719b, chủ shop 19/12: xóa toàn bộ bộ cũ ngay, "trắng kệ nó,
// làm lại module nào xem module đó"). Đường của màn vẫn giữ trong route.tsx; task làm lại module thay phần tử này.
import { Hammer } from "lucide-react";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";

export const TEXT_DANG_LAM_LAI = "Màn này đang làm lại";

export function DangLamLai() {
  return (
    <Empty className="py-24">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Hammer />
        </EmptyMedia>
        <EmptyTitle>{TEXT_DANG_LAM_LAI}</EmptyTitle>
        <EmptyDescription>Màn này đang được làm lại theo giao diện mới. Làm xong sẽ mở lại ở đây.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
