// Đầu trang (Task 569, mockup mục 8; ux-0312, apps/crm/DESIGN.md mục Layout): hàng tiêu đề (h1 duy nhất của trang, chip
// trạng thái của bản ghi ngay cạnh, nút ở bên phải; tối đa một Button primary), rồi dòng mô tả cách 8px. Đường dẫn được
// đưa lên thanh trên của khung (ô `#top-crumb` của Layout) để không chiếm chỗ trong trang; ngoài khung (test riêng một
// màn, trang lẻ) thì vẽ ngay trên tiêu đề như cũ.
import { Fragment, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { GuideButton, type GuideContent } from "./Guide";

export interface Crumb {
  label: string;
  /** Không có `to` (mục cuối) thì là chữ, đánh dấu trang hiện tại. */
  to?: string;
}

/** Id ô cắm đường dẫn trên thanh trên (shell/Layout.tsx). */
export const TOP_CRUMB_ID = "top-crumb";

const noSubscribe = () => () => undefined;
const findSlot = () => document.getElementById(TOP_CRUMB_ID);
const noSlot = () => null;

/** Đường dẫn đầu trang = Breadcrumb của shadcn/ui (Task 704); dấu chia "/" như mockup. */
function CrumbNav({ crumbs }: { crumbs: readonly Crumb[] }) {
  return (
    <Breadcrumb aria-label="Đường dẫn" className="ui-crumb">
      <BreadcrumbList className="m-0 list-none gap-1.5 p-0 text-xs">
        {crumbs.map((c, i) => (
          <Fragment key={c.label}>
            {i > 0 && <BreadcrumbSeparator className="text-muted-foreground">/</BreadcrumbSeparator>}
            <BreadcrumbItem className="min-w-0 wrap-anywhere">
              {c.to !== undefined ? (
                <BreadcrumbLink asChild>
                  <Link to={c.to}>{c.label}</Link>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{c.label}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

export function PageHeader({
  title,
  crumbs,
  actions,
  status,
  meta,
  guide,
}: {
  title: string;
  crumbs?: readonly Crumb[];
  actions?: ReactNode;
  /** Chip trạng thái của bản ghi, nằm ngay sau tiêu đề. */
  status?: ReactNode;
  /** Dòng mô tả dưới hàng tiêu đề (người tạo, giờ cập nhật…). */
  meta?: ReactNode;
  /** Hướng dẫn sử dụng của màn: nút "? Hướng dẫn" đứng trước các nút khác (ux-1612). */
  guide?: GuideContent;
}) {
  // Ô cắm nằm trong khung (Layout); lần gắn đầu tiên của cả ứng dụng nó chưa vào DOM, React đọc lại sau khi gắn và vẽ lại.
  const slot = useSyncExternalStore(noSubscribe, findSlot, noSlot);
  const hasCrumbs = crumbs !== undefined && crumbs.length > 0;
  return (
    <header className="ui-ph grid grid-cols-[minmax(0,1fr)] gap-2">
      {hasCrumbs && (slot === null ? <CrumbNav crumbs={crumbs} /> : createPortal(<CrumbNav crumbs={crumbs} />, slot))}
      <div className="ui-ph-row grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2">
        <div className="ui-ph-head contents">
          <div className="ui-ph-title col-start-1 row-start-1 flex min-w-0 flex-wrap items-center gap-3">
            <h1 className="m-0 min-w-0 font-display text-xl leading-[1.25] font-extrabold wrap-anywhere text-title md:text-2xl">
              {title}
            </h1>
            {status}
          </div>
          {/* Dòng mô tả nằm ngay dưới tiêu đề, kể cả khi hàng nút xuống dòng trên điện thoại (mockup ux-0312 390). */}
          {meta !== undefined && (
            <div className="ui-ph-meta col-span-full row-start-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted-foreground">
              {meta}
            </div>
          )}
        </div>
        {(actions !== undefined || guide !== undefined) && (
          <div className="ui-ph-acts col-start-2 row-start-1 flex flex-wrap items-center justify-end gap-2">
            {guide !== undefined && <GuideButton guide={guide} />}
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}
