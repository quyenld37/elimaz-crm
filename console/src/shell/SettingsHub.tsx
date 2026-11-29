// Trang Cài đặt (HV8 của docs/mockups/ux-2911/man-chinh.html): mọi màn cài đặt về một chỗ. `SettingsToc` là mục lục
// bên trái, bọc quanh mọi màn cài đặt (Layout); `SettingsHub` là trang /cai-dat liệt kê chúng.
import { Link } from "react-router";
import { isCurrent, type Screen } from "../app/nav";
import { PageHeader } from "../ui";

export function SettingsToc({ items, pathname }: { items: readonly Screen[]; pathname: string }) {
  return (
    <nav className="settings-toc" aria-label="Mục lục cài đặt">
      <Link to="/cai-dat" aria-current={pathname === "/cai-dat" ? "page" : undefined}>
        Tất cả cài đặt
      </Link>
      {items.map((s) => (
        <Link key={s.path} to={s.path} aria-current={isCurrent(s, pathname, items) ? "page" : undefined}>
          {s.label}
        </Link>
      ))}
    </nav>
  );
}

export function SettingsHub({ items }: { items: readonly Screen[] }) {
  return (
    <div className="stack-sm">
      <PageHeader title="Cài đặt" />
      {items.length === 0 ? (
        <p className="muted">Tài khoản này chưa được giao cài đặt nào.</p>
      ) : (
        <ul className="settings-list">
          {items.map((s) => (
            <li key={s.path}>
              <Link to={s.path}>{s.label}</Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
