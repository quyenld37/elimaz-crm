// Chuyển trang của báo cáo phân trang theo số trang.
import { useState } from "react";
import { Pager } from "../../shared/khung";

export interface ReportPage {
  page: number;
  size: string;
  setSize: (v: string) => void;
  goTo: (page: number) => void;
}

/** Trang đang xem; `filters` (mọi thứ đang lọc, sắp xếp) hay số dòng đổi thì về trang đầu. */
export function useReportPage(filters: readonly unknown[], startSize: string): ReportPage {
  const [size, setSize] = useState(startSize);
  const view = [...filters, size].join("|");
  const [at, setAt] = useState({ view, page: 1 });
  return {
    page: at.view === view ? at.page : 1,
    size,
    setSize,
    goTo: (page) => {
      setAt({ view, page });
    },
  };
}

/** Số thứ tự của dòng đứng trước trang này. */
export const rowsBefore = (p: ReportPage) => (p.page - 1) * Number(p.size);

export function ReportPager({ p, shown, total }: { p: ReportPage; shown: number; total: number }) {
  const first = rowsBefore(p);
  const go = (page: number) => () => {
    p.goTo(page);
  };
  return (
    <Pager
      from={first + 1}
      to={first + shown}
      total={total}
      size={p.size}
      onSize={p.setSize}
      onPrev={p.page === 1 ? undefined : go(p.page - 1)}
      onNext={first + shown >= total ? undefined : go(p.page + 1)}
    />
  );
}
