// Gõ thẳng đường dẫn không có quyền (như Nhanh). Máy chủ vẫn kiểm quyền thật.
import { Link } from "react-router";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyBlock } from "./blocks";

export const TEXT_NO_ACCESS = "Bạn không có quyền truy cập trang này";

export function NoAccess() {
  return (
    <EmptyBlock
      icon={Lock}
      title={TEXT_NO_ACCESS}
      action={
        <Button asChild variant="outline" size="sm">
          <Link to="/">Trở về trang chủ</Link>
        </Button>
      }
    />
  );
}
