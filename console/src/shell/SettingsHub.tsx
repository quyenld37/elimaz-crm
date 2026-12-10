// Trang Cài đặt (HV8, H2–H5 của docs/mockups/ux-2911/nhom-he-thong.html): mọi màn cài đặt về một chỗ. `SettingsToc` là
// mục lục bên trái chia 5 nhóm, bọc quanh mọi màn cài đặt (Layout); `SettingsHub` là trang /cai-dat, lưới thẻ có một câu
// mô tả, gom theo cùng nhóm, đầu trang có hộp đỏ khi hệ thống cần xem.
// ux-0312 (Task 663): trang có đầu trang chuẩn; mỗi nhóm là một danh sách dòng đều nhau (tên + một dòng mô tả + ›) thay
// cho lưới thẻ cao thấp khác nhau; các nhóm xếp 2 cột trên laptop, 1 cột trên điện thoại.
import { useEffect, useRef } from "react";
import { Link, Navigate } from "react-router";
import type { Grant } from "../api";
import { isCurrent, type Screen } from "../app/nav";
import { countLabel } from "./NavCount";
import { groupSettings } from "./settingsGroups";
import type { SystemAttention } from "./useSystemAttention";

const JOBS_PATH = "/he-thong/viec-nen";
const HEALTH_PATH = "/suc-khoe";

/** Số đỏ hay chấm đỏ cạnh một mục (H3); null khi không có gì cần xem. */
function flag(path: string, a: SystemAttention): string | null {
  if (path === JOBS_PATH && a.dead + a.inDoubt > 0) return countLabel(a.dead + a.inDoubt);
  if (path === HEALTH_PATH && a.down.length > 0) return "•";
  return null;
}

export function SettingsToc({
  items,
  pathname,
  attention,
}: {
  items: readonly Screen[];
  pathname: string;
  attention: SystemAttention;
}) {
  const { sections, tech } = groupSettings(items);
  const box = useRef<HTMLElement>(null);
  // Điện thoại: mục lục là một hàng chip cuộn ngang; đưa mục đang mở vào khung (chỉ cuộn hàng chip, không cuộn trang).
  useEffect(() => {
    const el = box.current;
    const on = el?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (el === null || on === null || on === undefined || el.scrollWidth <= el.clientWidth) return;
    const left = on.offsetLeft - el.offsetLeft;
    if (left < el.scrollLeft || left + on.offsetWidth > el.scrollLeft + el.clientWidth)
      el.scrollLeft = Math.max(0, left - 16);
  }, [pathname]);
  return (
    <nav className="settings-toc" aria-label="Mục lục cài đặt" ref={box}>
      {sections.map((sec) => (
        <div className="settings-toc-g" role="group" aria-label={sec.group} key={sec.group}>
          <p aria-hidden="true">{sec.group}</p>
          {sec.items.map((s) => {
            const f = flag(s.path, attention);
            return (
              <Link key={s.path} to={s.path} aria-current={isCurrent(s, pathname, items) ? "page" : undefined}>
                <span className="grow">{s.label}</span>
                {f !== null && (
                  <span className="nav-n is-late" aria-label={f === "•" ? "cần xem" : `${f} việc cần xem`}>
                    {f}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      ))}
      {tech.map((s) => (
        <Link
          key={s.path}
          className="settings-toc-tech"
          to={s.path}
          aria-current={isCurrent(s, pathname, items) ? "page" : undefined}
        >
          Bộ component (kỹ thuật)
        </Link>
      ))}
    </nav>
  );
}

/** /cai-dat: vào Cài đặt là mở thẳng mục đầu tiên, mục lục bên trái đã liệt kê đủ mọi mục (chủ shop 10/12: bỏ trang "Tất cả cài đặt"). */
export function SettingsHub({ items }: { items: readonly Screen[]; grants: readonly Grant[] }) {
  const { sections } = groupSettings(items);
  const first = sections[0]?.items[0];
  if (first !== undefined) return <Navigate to={first.path} replace />;
  return (
    <div className="empty">
      <h2>Tài khoản này chưa được giao cài đặt nào</h2>
      <p className="muted">Nhờ Chủ shop cấp quyền ở Cài đặt › Nhân viên.</p>
    </div>
  );
}
