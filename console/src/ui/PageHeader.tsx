// Đầu trang (Task 569, mockup mục 8): đường dẫn, tiêu đề (h1 duy nhất của trang), nút ở bên phải. Mỗi màn tối đa một
// nút chính nên `actions` chỉ có tối đa một Button primary.
import type { ReactNode } from "react";
import { Link } from "react-router";

export interface Crumb {
  label: string;
  /** Không có `to` (mục cuối) thì là chữ, đánh dấu trang hiện tại. */
  to?: string;
}

export function PageHeader({
  title,
  crumbs,
  actions,
}: {
  title: string;
  crumbs?: readonly Crumb[];
  actions?: ReactNode;
}) {
  return (
    <header className="ui-ph">
      {crumbs !== undefined && crumbs.length > 0 && (
        <nav aria-label="Đường dẫn" className="ui-crumb xs muted">
          <ol>
            {crumbs.map((c) => (
              <li key={c.label}>
                {c.to !== undefined ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="ui-ph-row">
        <h1>{title}</h1>
        {actions !== undefined && <div className="ui-ph-acts">{actions}</div>}
      </div>
    </header>
  );
}
