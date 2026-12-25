// Khung to có form thêm, sửa: hàng đầu có tên và nút Đóng. Form bên trong báo cho khung bằng useReport để khung biết lúc
// nào phải hỏi lại hay chưa cho đóng.
import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FullDialog } from "./FullDialog";

export function FormDialog({
  title,
  text,
  onClose,
  children,
}: {
  title: string;
  text: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <FullDialog title={title} text={text} onClose={onClose}>
      <div className="flex shrink-0 items-center gap-4 border-b bg-background px-4 py-2.5 md:px-6">
        <h2 className="text-2xl font-bold tracking-tight max-md:text-base">{title}</h2>
        <Button variant="ghost" size="icon-lg" className="ml-auto" aria-label="Đóng" onClick={onClose}>
          <X />
        </Button>
      </div>
      {children}
    </FullDialog>
  );
}

export interface FormReport {
  /** Báo cho khung: còn chữ chưa lưu, đang ghi. Gọi (false, false) trước khi tự đóng form. */
  report: (dirty: boolean, busy: boolean) => void;
}

export function useReport({ report }: FormReport, dirty: boolean, busy: boolean) {
  useEffect(() => {
    report(dirty, busy);
  });
}
