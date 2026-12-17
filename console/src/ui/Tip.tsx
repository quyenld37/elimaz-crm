// Chữ hiện khi rê chuột / focus (thay thuộc tính title của trình duyệt): Tooltip của shadcn/ui. Mỗi Tip có Provider
// riêng để dùng được cả ngoài khung ứng dụng (test, hộp thoại). Luôn giữ cùng một cây phần tử (kể cả khi chưa có
// chữ, vd. lý do khóa nút lúc có lúc không) để React không dựng lại phần tử bên trong; không có chữ thì không mở.
import type { ReactElement, ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export function Tip({ text, children }: { text: ReactNode; children: ReactElement }) {
  const empty = text === undefined || text === null || text === "" || text === false;
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip open={empty ? false : undefined}>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        {!empty && <TooltipContent className="max-w-80 text-xs wrap-anywhere">{text}</TooltipContent>}
      </Tooltip>
    </TooltipProvider>
  );
}
