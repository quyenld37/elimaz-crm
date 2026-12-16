// Khung chung của các màn Báo cáo đơn, Hãng vận chuyển, Bán chạy (Task 240, M6-17), Tổng quan và Xuất nhập tồn (Task 616): trang có dòng "Phạm vi", nút Tải lại
// và Xuất Excel ở góc phải, thông báo xuất tệp; và bộ chọn kỳ nối với địa chỉ.
import type { ReactNode } from "react";
import { ExportButton, ExportNotice } from "./ExportButton";
import { PeriodPicker } from "./PeriodPicker";
import { ReloadButton } from "./ReportBanners";
import { ReportsPage, type ReportTab } from "./ReportsLayout";
import type { ReportPeriod } from "./useReportPeriod";
import type { ReportState } from "./useReport";
import type { ExportRun } from "./useRunNotice";

export interface SalesReportPageProps {
  title: string;
  sub?: string;
  /** Thẻ của báo cáo trong trang Báo cáo (HV21); Tổng quan không thuộc thẻ nào. */
  tab?: ReportTab;
  /** Có dòng "Phạm vi" của báo cáo bán hàng (mặc định có; Xuất nhập tồn là báo cáo kho nên tắt). */
  salesScope?: boolean;
  /** Hiện Tải lại và Xuất Excel (mặc định có; Tổng quan ẩn khi người xem không có quyền xem doanh số). */
  withActions?: boolean;
  rep: Pick<ReportState<{ status: string }>, "phase" | "message" | "reload">;
  exp: ExportRun;
  /** Kỳ không hợp lệ: khóa Tải lại và Xuất Excel. */
  periodBad: boolean;
  children: ReactNode;
}

export function SalesReportPage({
  title,
  sub,
  tab,
  rep,
  exp,
  periodBad,
  salesScope = true,
  withActions = true,
  children,
}: SalesReportPageProps) {
  return (
    <ReportsPage
      title={title}
      sub={sub}
      tab={tab}
      salesScope={salesScope}
      actions={
        withActions ? (
          <>
            <ReloadButton rep={rep} disabled={periodBad} />
            <ExportButton exp={exp} disabled={rep.phase === "loading" || periodBad} />
          </>
        ) : undefined
      }
    >
      <ExportNotice exp={exp} />
      {children}
    </ReportsPage>
  );
}

/** Bộ chọn kỳ; đổi kỳ thì dựng lại (ô ngày tự chọn theo kỳ mới). */
export function ReportPeriodPicker({
  rp,
  disabled,
  longer,
}: {
  rp: ReportPeriod;
  disabled: boolean;
  longer?: boolean;
}) {
  const { period } = rp;
  return (
    <PeriodPicker
      key={`${period.preset}|${period.from}|${period.to}`}
      value={period}
      today={rp.today}
      onChange={rp.onChange}
      disabled={disabled}
      longer={longer}
    />
  );
}
