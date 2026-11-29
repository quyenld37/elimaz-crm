// Hai khối chung của các màn báo cáo bảng (Task 578; rút từ Hãng vận chuyển để Chiết khấu không chép lại): dòng
// "Theo … · cập nhật lúc …" trên bảng và khối "không có dòng nào" thay bảng.
import type { ReactNode } from "react";
import { ReportBanners } from "./ReportBanners";
import { ReportPeriodPicker, SalesReportPage, type SalesReportPageProps } from "./SalesReportPage";
import { clockTime } from "./format";
import type { ReportPeriod } from "./useReportPeriod";

/** Khung của một báo cáo theo kỳ: tiêu đề, bộ chọn kỳ, thông báo trạng thái chạy; children vẽ khi đã có dữ liệu. */
export function PeriodReportFrame({
  rp,
  children,
  ...page
}: Omit<SalesReportPageProps, "periodBad" | "children"> & {
  rp: ReportPeriod;
  children: ReactNode;
}) {
  return (
    <SalesReportPage {...page} periodBad={rp.bad !== null}>
      <ReportPeriodPicker rp={rp} disabled={page.rep.phase === "loading" && rp.bad === null} />
      <ReportBanners rep={page.rep} failedHint="Thu hẹp kỳ, rồi bấm Tải lại." />
      {children}
    </SalesReportPage>
  );
}

/** Dòng mô tả cách tính (children) và lúc cập nhật. */
export function ReportMeta({ updatedAt, children }: { updatedAt: Date; children: ReactNode }) {
  return (
    <div className="meta">
      <span>{children}</span>
      <span>
        Cập nhật lúc <b>{clockTime(updatedAt)}</b>
      </span>
    </div>
  );
}

/** Khối thay bảng khi kỳ không có dòng nào. */
export function ReportEmpty({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      <p className="muted">{hint}</p>
    </div>
  );
}
