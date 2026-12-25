// Gõ thẳng đường dẫn không có quyền (như Nhanh). Máy chủ vẫn kiểm quyền thật.
import { Link } from "react-router";
import { Lock, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyBlock } from "./blocks";

export const TEXT_NO_ACCESS = "Bạn không có quyền truy cập trang này";

/** Trang cụt: một câu và link về trang đầu. */
export function DeadEnd({ icon, title, link }: { icon?: LucideIcon; title: string; link: string }) {
  return (
    <EmptyBlock
      {...(icon === undefined ? {} : { icon })}
      title={title}
      action={
        <Button asChild variant="outline" size="sm">
          <Link to="/">{link}</Link>
        </Button>
      }
    />
  );
}

export function NoAccess() {
  return <DeadEnd icon={Lock} title={TEXT_NO_ACCESS} link="Trở về trang chủ" />;
}
