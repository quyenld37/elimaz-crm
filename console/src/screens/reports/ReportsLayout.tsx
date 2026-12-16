// Khung trang của mục Báo cáo (Task 239, M6-16; HV21 rà UI 29/11: các báo cáo thành thẻ trong MỘT trang "Báo cáo", mockup
// ux-2911/man-chinh.html mục 10). Tiêu đề trang là "Báo cáo", nút "Tệp đã xuất" ở góc phải, hàng thẻ Đơn, Bán chạy,
// Hãng vận chuyển, Chiết khấu, Tồn và xuất nhập tồn (chỉ thẻ người xem có quyền); mỗi thẻ vẫn có đường dẫn riêng
// /bao-cao/<thẻ> nên địa chỉ, nút quay lại và liên kết cũ vẫn đúng. Trang Tổng quan và Tệp xuất không có hàng thẻ.
// Dòng "Phạm vi" hiện khi người xem chỉ có quyền đọc báo cáo bán hàng theo Page.
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { ActionMenu, Button, Notice, PageHeader, Stack, Tabs, type TabItem } from "../../ui";
import { EXPORTS_PATH } from "./ExportButton";
import { useReportAccess } from "./reportAccess";
import "./reports.css";
import { REPORTS_GUIDE } from "./guide";

export const REPORTS_HOME = "/bao-cao";

export type ReportTab = "don" | "ban-chay" | "van-chuyen" | "chiet-khau" | "ton-kho";

/** Các thẻ theo thứ tự hiện; `permission` là quyền đọc báo cáo của thẻ (như route.tsx). */
export const REPORT_TABS: readonly { key: ReportTab; label: string; permission: string }[] = [
  { key: "don", label: "Đơn", permission: "report.sales.read" },
  { key: "ban-chay", label: "Bán chạy", permission: "report.sales.read" },
  { key: "van-chuyen", label: "Hãng vận chuyển", permission: "report.sales.read" },
  { key: "chiet-khau", label: "Chiết khấu", permission: "report.sales.read" },
  { key: "ton-kho", label: "Tồn và xuất nhập tồn", permission: "report.inventory.read" },
];

export interface ReportsPageProps {
  title: string;
  sub?: string;
  /** Nút ở góc phải đầu trang ("Tải lại", "Xuất Excel"). */
  actions?: ReactNode;
  /** Báo cáo bán hàng: hiện dòng "Phạm vi" cho người chỉ có quyền theo Page. */
  salesScope?: boolean;
  /** Thẻ của báo cáo này; có thì trang là "Báo cáo" với hàng thẻ, không có thì trang riêng (Tổng quan, Tệp xuất). */
  tab?: ReportTab;
  /** Trang riêng nằm dưới "Báo cáo" (Tệp xuất): có đường dẫn "Báo cáo / <tên>". */
  underReports?: boolean;
  children: ReactNode;
}

export const TEXT_PAGE_SCOPE_HEAD = "Phạm vi: chỉ đơn của Page bạn được giao.";
export const TEXT_PAGE_SCOPE_TAIL = "Không gồm đơn của Page khác, đơn website, đơn nhập tay.";

export function ReportsPage({
  title,
  sub,
  actions,
  salesScope = false,
  tab,
  underReports = false,
  children,
}: ReportsPageProps) {
  const access = useReportAccess();
  const go = useNavigate();
  const isTab = tab !== undefined;
  const visible = REPORT_TABS.filter((t) => !access.known || access.can(t.permission));
  const items: TabItem[] = visible.map((t) => ({ key: t.key, label: t.label }));
  const header = (
    <PageHeader
      guide={REPORTS_GUIDE}
      title={isTab ? "Báo cáo" : title}
      {...(underReports ? { crumbs: [{ label: "Báo cáo", to: REPORTS_HOME }, { label: title }] } : {})}
      {...(!isTab && sub !== undefined ? { meta: sub } : {})}
      actions={
        isTab || actions !== undefined ? (
          <>
            {isTab && (
              <span className="rp-desk">
                <Button variant="text" to={EXPORTS_PATH}>
                  Tệp đã xuất
                </Button>
              </span>
            )}
            {actions}
            {isTab && (
              <span className="rp-phone">
                <ActionMenu
                  label="Thêm thao tác"
                  items={[
                    {
                      label: "Tệp đã xuất",
                      onSelect: () => {
                        void go(EXPORTS_PATH);
                      },
                    },
                  ]}
                />
              </span>
            )}
          </>
        ) : undefined
      }
    />
  );
  return (
    <div className="rp">
      <Stack gap="lg">
        {isTab ? (
          <Stack gap="md">
            {header}
            <Tabs
              label="Báo cáo"
              tabs={items}
              value={tab}
              onChange={(k) => {
                void go(`/bao-cao/${k}`);
              }}
            />
          </Stack>
        ) : (
          header
        )}
        {/* Tên báo cáo đã là tab đang chọn: không lặp thành tiêu đề khối, chỉ giữ một dòng mô tả. */}
        {isTab && sub !== undefined && <p className="small muted">{sub}</p>}
        {salesScope && access.known && !access.salesAll && (
          <Notice tone="info" title={TEXT_PAGE_SCOPE_HEAD}>
            {TEXT_PAGE_SCOPE_TAIL}
          </Notice>
        )}
        {children}
      </Stack>
    </div>
  );
}
