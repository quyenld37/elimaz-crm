// Chữ đầu cột của bảng Danh mục, Thuộc tính: cột thao tác chỉ đọc bằng máy đọc màn hình, cột chưa làm có ổ khóa.
import { Lock } from "lucide-react";

export function HeadLabel({ id, label, locked }: { id: string; label: string; locked: boolean }) {
  if (id === "menu") return <span className="sr-only">{label}</span>;
  if (!locked) return label;
  return (
    <span className="inline-flex items-center gap-1">
      {label} <Lock aria-label="Đang khóa" className="size-3.5" />
    </span>
  );
}
