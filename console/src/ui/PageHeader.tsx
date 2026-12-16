// Đầu trang (Task 569, mockup mục 8; ux-0312, apps/crm/DESIGN.md mục Layout): hàng tiêu đề (h1 duy nhất của trang, chip
// trạng thái của bản ghi ngay cạnh, nút ở bên phải; tối đa một Button primary), rồi dòng mô tả cách 8px. Đường dẫn được
// đưa lên thanh trên của khung (ô `#top-crumb` của Layout) để không chiếm chỗ trong trang; ngoài khung (test riêng một
// màn, trang lẻ) thì vẽ ngay trên tiêu đề như cũ.
import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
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

function CrumbNav({ crumbs }: { crumbs: readonly Crumb[] }) {
  return (
    <nav aria-label="Đường dẫn" className="ui-crumb xs muted">
      <ol>
        {crumbs.map((c) => (
          <li key={c.label}>
            {c.to !== undefined ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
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
    <header className="ui-ph">
      {hasCrumbs && (slot === null ? <CrumbNav crumbs={crumbs} /> : createPortal(<CrumbNav crumbs={crumbs} />, slot))}
      <div className="ui-ph-row">
        <div className="ui-ph-head">
          <div className="ui-ph-title">
            <h1>{title}</h1>
            {status}
          </div>
          {/* Dòng mô tả nằm ngay dưới tiêu đề, kể cả khi hàng nút xuống dòng trên điện thoại (mockup ux-0312 390). */}
          {meta !== undefined && <div className="ui-ph-meta small muted">{meta}</div>}
        </div>
        {(actions !== undefined || guide !== undefined) && (
          <div className="ui-ph-acts">
            {guide !== undefined && <GuideButton guide={guide} />}
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}
