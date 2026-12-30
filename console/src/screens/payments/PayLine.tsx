// Một dòng "nhãn … giá trị" của lượt chuyển khoản, dùng ở chi tiết đơn và popup link thanh toán.
import type { ReactNode } from "react";
import { Fact } from "../../shared/khung";

export const Line = ({ k, children }: { k: string; children: ReactNode }) => (
  <Fact
    label={k}
    className="flex justify-between gap-3"
    labelClassName="shrink-0 text-muted-foreground"
    valueClassName="flex min-w-0 items-center gap-1 text-right break-all tabular-nums"
  >
    {children}
  </Fact>
);
