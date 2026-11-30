// Ô thao tác cuối hàng của các bảng danh sách (cột c-act): một dãy nút hoặc liên kết dạng nút chữ.
import { Button } from "../ui";
import type { ReactNode } from "react";

export function ActCell({ children }: { children: ReactNode }) {
  return (
    <td className="c-act">
      <div className="row">{children}</div>
    </td>
  );
}

export function ActLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Button variant="text" to={to}>
      {children}
    </Button>
  );
}
