// "Cách tính" (B4, mockup nhom-bao-cao-tien.html): câu giải thích cách tính của một báo cáo gom vào một mục bấm mới mở,
// dưới bảng. Collapsible của shadcn/ui; chữ vẫn nằm trong trang khi đóng (forceMount, ẩn bằng hidden).
import { ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button as ShadButton } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

export function CalcNote({ children }: { children: ReactNode }) {
  return (
    <Collapsible className="rp-calc">
      <CollapsibleTrigger asChild>
        <ShadButton
          variant="ghost"
          className="group/calc h-auto min-h-tap justify-start gap-1 px-0 hover:bg-transparent aria-expanded:bg-transparent active:not-aria-[haspopup]:translate-y-0 text-small font-normal text-muted-foreground hover:text-muted-foreground aria-expanded:text-muted-foreground"
        >
          Cách tính
          <ChevronDownIcon aria-hidden="true" className="transition-transform group-aria-expanded/calc:rotate-180" />
        </ShadButton>
      </CollapsibleTrigger>
      {/* Lớp lưới (stack-sm) nằm ở khối trong: lớp CSS cũ ngoài layer sẽ đè trạng thái ẩn nếu đặt trên khối mở. */}
      <CollapsibleContent forceMount className="mt-2 data-[state=closed]:hidden">
        <div className="rp-calc-body stack-sm">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
