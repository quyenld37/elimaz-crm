// Trang Cài đặt (HV8, H2–H5 của docs/mockups/ux-2911/nhom-he-thong.html): mọi màn cài đặt về một chỗ. `SettingsToc` là
// mục lục bên trái chia 5 nhóm, bọc quanh mọi màn cài đặt (Layout); `SettingsHub` là trang /cai-dat, lưới thẻ có một câu
// mô tả, gom theo cùng nhóm, đầu trang có hộp đỏ khi hệ thống cần xem.
// ux-0312 (Task 663): trang có đầu trang chuẩn; mỗi nhóm là một danh sách dòng đều nhau (tên + một dòng mô tả + ›) thay
// cho lưới thẻ cao thấp khác nhau; các nhóm xếp 2 cột trên laptop, 1 cột trên điện thoại.
import { useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router";
import type { Grant } from "../api";
import { isCurrent, type Screen } from "../app/nav";
import { Notice, PageHeader, Stack } from "../ui";
import { countLabel } from "./NavCount";
import { groupSettings, SETTINGS_DESC } from "./settingsGroups";
import { useSystemAttention, type SystemAttention } from "./useSystemAttention";

const JOBS_PATH = "/he-thong/viec-nen";
const HEALTH_PATH = "/suc-khoe";
const ERRORS_PATH = "/he-thong/su-kien-loi";

/** Số đỏ hay chấm đỏ cạnh một mục (H3); null khi không có gì cần xem. */
function flag(path: string, a: SystemAttention): string | null {
  if (path === JOBS_PATH && a.dead + a.inDoubt > 0) return countLabel(a.dead + a.inDoubt);
  if (path === HEALTH_PATH && a.down.length > 0) return "•";
  return null;
}

/** Câu tóm tắt tình hình trên thẻ; chỉ những mục lấy được số từ Sức khỏe. */
function summary(path: string, a: SystemAttention): string | null {
  if (path === JOBS_PATH && a.dead + a.inDoubt > 0) {
    return [a.dead > 0 && `${String(a.dead)} hỏng`, a.inDoubt > 0 && `${String(a.inDoubt)} không chắc đã gửi`]
      .filter((x) => x !== false)
      .join(" · ");
  }
  if (path === HEALTH_PATH && a.down.length > 0) return `${String(a.down.length)} tiến trình ngừng`;
  if (path === ERRORS_PATH && a.errorKinds > 0) return `${String(a.errorKinds)} loại lỗi trong 24 giờ`;
  return null;
}

/** Hộp "Hệ thống cần xem": câu liệt kê việc hỏng và tiến trình ngừng; null khi mọi thứ bình thường. */
export function attentionText(a: SystemAttention): string | null {
  const parts = [
    a.dead + a.inDoubt > 0 && `${String(a.dead + a.inDoubt)} việc nền hỏng hoặc không chắc đã gửi`,
    a.down.length > 0 && `tiến trình ${a.down.join(", ")} ngừng`,
  ].filter((x) => x !== false);
  return parts.length === 0 ? null : parts.join(", ");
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
      <Link to="/cai-dat" aria-current={pathname === "/cai-dat" ? "page" : undefined}>
        Tất cả cài đặt
      </Link>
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

export function SettingsHub({ items, grants }: { items: readonly Screen[]; grants: readonly Grant[] }) {
  const navigate = useNavigate();
  const attention = useSystemAttention(grants);
  const { sections } = groupSettings(items);
  const need = attentionText(attention);
  const healthed = items.some((s) => s.path === HEALTH_PATH);
  return (
    <Stack gap="lg">
      <PageHeader title="Cài đặt" meta="Chỉ hiện mục tài khoản này được giao." />
      {sections.length === 0 ? (
        <div className="empty">
          <h2>Tài khoản này chưa được giao cài đặt nào</h2>
          <p className="muted">Nhờ Chủ shop cấp quyền ở Cài đặt › Nhân viên.</p>
        </div>
      ) : (
        <>
          {need !== null && (
            <Notice
              tone="err"
              title="Hệ thống cần xem:"
              action={
                healthed
                  ? {
                      label: "Mở Sức khỏe hệ thống",
                      onClick: () => {
                        void navigate(HEALTH_PATH);
                      },
                    }
                  : undefined
              }
            >
              {need}.
            </Notice>
          )}
          <div className="settings-groups">
            {sections.map((sec) => (
              <section key={sec.group} aria-label={sec.group} className="settings-sec">
                <h2 className="settings-sec-h">{sec.group}</h2>
                <ul className="settings-list">
                  {sec.items.map((s) => {
                    const sum = summary(s.path, attention);
                    const f = flag(s.path, attention);
                    return (
                      <li key={s.path}>
                        <Link to={s.path}>
                          <span className="settings-card-t">
                            <b className="ellip">{s.label}</b>
                            {f !== null && f !== "•" && <span className="nav-n is-late">{f}</span>}
                          </span>
                          {sum !== null && <span className="small err-text">{sum}</span>}
                          <span className="small muted ellip">{SETTINGS_DESC[s.path] ?? ""}</span>
                          <span className="settings-go" aria-hidden="true">
                            ›
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </Stack>
  );
}
