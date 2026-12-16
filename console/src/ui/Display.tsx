// Thành phần hiển thị (Task 562, mockup bộ component mục 3): nhãn trạng thái, số đếm, ảnh người và hàng, tiền, tiến độ,
// danh sách thông tin. Chỉ dùng màu, cỡ chữ, bo góc đã duyệt (styles.css, :root).
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { formatPercentBp } from "./fieldFormat";
import type { Tone } from "./statusTone";

/** Nhãn trạng thái: tông lấy từ bảng `statusTone` (statusTone.ts), không tự chọn màu ở màn. */
export function StatusChip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`ui-chip ui-chip-${tone}`}>{children}</span>;
}

/** Chip có nút × (Task 603): bộ lọc đang áp, mục đã chọn. Nút × là nút thật, có tên đọc được. */
export function RemovableChip({
  children,
  onRemove,
  removeLabel,
  disabled = false,
}: {
  children: ReactNode;
  onRemove: () => void;
  /** Tên nút ×, vd "Bỏ lọc Đang chạy". */
  removeLabel: string;
  disabled?: boolean;
}) {
  return (
    <span className="ui-chip ui-chip-soft">
      {children}
      <button type="button" className="ui-chip-x" aria-label={removeLabel} disabled={disabled} onClick={onRemove}>
        ×
      </button>
    </span>
  );
}

/** Số đếm trong huy hiệu: từ 100 trở lên hiện "99+"; `alert` tô đỏ (việc quá hạn). */
export function Count({ n, alert = false }: { n: number; alert?: boolean }) {
  const text = n > 99 ? "99+" : String(Math.max(0, Math.trunc(n)));
  return (
    <span className={alert ? "ui-count ui-count-red" : "ui-count"} title={String(n)}>
      {text}
    </span>
  );
}

export interface StatTileProps {
  label: string;
  /** Số lớn của ô (đã định dạng ở màn, vd groupDigits). */
  value: ReactNode;
  /** Dòng nhỏ dưới số ("cái · 1.062 mã"). */
  sub?: ReactNode;
  /** Ô cần xử lý: viền và nhãn đỏ (vd "Thiếu so với phần giữ"). */
  alert?: boolean;
  /** Ô cần chú ý (vàng, ux-0312): việc nên xem nhưng chưa gấp, vd "Thiếu so với phần giữ". */
  attention?: boolean;
  /** Bấm ô là lọc (Task 597): ô thành nút, `pressed` là đang lọc theo ô này. */
  onClick?: () => void;
  pressed?: boolean;
  /** Dòng so kỳ trước (▲▼) dưới dòng nhỏ. */
  delta?: ReactNode;
  /** Ô là liên kết tới `to` (Task 601, Tổng quan); `current`: đang mở danh sách của ô này. */
  to?: string;
  current?: boolean;
  /** Ô chính của trang (Task 700, mockup ux-1612 Tổng quan "Doanh số hôm nay"): nền chàm nhạt, số to hơn. */
  featured?: boolean;
  /** Phần thêm dưới cùng của ô (vd thanh mục tiêu). */
  extra?: ReactNode;
}

/** Ô tóm tắt một con số (mockup ux-2911 mục 6: 4 ô trên đầu Tồn kho); đặt nhiều ô trong `StatTiles`. */
export function StatTile({
  label,
  value,
  sub,
  alert = false,
  attention = false,
  onClick,
  pressed = false,
  delta,
  to,
  current = false,
  featured = false,
  extra,
}: StatTileProps) {
  const cls = `ui-stat${alert ? " ui-stat-alert" : attention ? " ui-stat-attention" : featured ? " ui-stat-featured" : ""}${pressed || current ? " ui-stat-on" : ""}`;
  const body = (
    <>
      <span className="ui-stat-l">{label}</span>
      <span className="ui-stat-v num">{value}</span>
      {sub !== undefined && <span className="xs muted">{sub}</span>}
      {delta}
      {extra}
    </>
  );
  if (to !== undefined) {
    return (
      <Link className={`${cls} ui-stat-btn`} to={to} aria-current={current ? "true" : undefined}>
        {body}
      </Link>
    );
  }
  if (onClick === undefined) return <div className={cls}>{body}</div>;
  return (
    <button type="button" className={`${cls} ui-stat-btn`} aria-pressed={pressed} onClick={onClick}>
      {body}
    </button>
  );
}

/** Lưới các ô tóm tắt, tự xuống dòng ở màn hẹp. */
export function StatTiles({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ui-stats" role="group" aria-label={label}>
      {children}
    </div>
  );
}

/** Chữ cái đầu của tối đa hai từ cuối của tên (bỏ từ không bắt đầu bằng chữ hay số, như "—", "(fb)"); không có thì "?". */
export function initials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/u)
    .filter((w) => /^[\p{L}\p{N}]/u.test(w));
  if (words.length === 0) return "?";
  const pick = words.length === 1 ? words : words.slice(-2);
  return pick
    .map((w) => {
      const cp = w.normalize("NFC").codePointAt(0);
      return cp === undefined ? "" : String.fromCodePoint(cp);
    })
    .join("")
    .toLocaleUpperCase("vi-VN");
}

export function Avatar({ name }: { name: string }) {
  return (
    <span className="ui-avatar" role="img" aria-label={name.trim() === "" ? "Chưa có tên" : name}>
      {initials(name)}
    </span>
  );
}

/** Ảnh hàng khung 4:5 cố định (không nhảy trang): đang tải khung xám, ảnh mất khung đỏ nét đứt, không có ảnh khung trống. */
export function ProductThumb({ src, alt, lost = false }: { src?: string; alt: string; lost?: boolean }) {
  // `lost`: mẫu có ảnh bìa nhưng tệp đã mất (Task 572) → khung "Mất ảnh" như ảnh tải lỗi, không lẫn với chưa có ảnh.
  if (lost)
    return (
      <span className="ui-thumb ui-thumb-broken">
        <span role="img" aria-label={`${alt} (ảnh mất)`}>
          Mất ảnh
        </span>
      </span>
    );
  if (src === undefined || src === "")
    return <span className="ui-thumb ui-thumb-none" role="img" aria-label={`${alt} (chưa có ảnh)`} />;
  // key theo src: đổi ảnh thì trạng thái tải/mất bắt đầu lại, không dính trạng thái của ảnh trước.
  return <LoadedThumb key={src} src={src} alt={alt} />;
}

function LoadedThumb({ src, alt }: { src: string; alt: string }) {
  const [state, setState] = useState<"loading" | "ok" | "broken">("loading");
  return (
    <span className={`ui-thumb ui-thumb-${state}`}>
      {state !== "broken" && (
        <img
          src={src}
          alt={alt}
          onLoad={() => {
            setState("ok");
          }}
          onError={() => {
            setState("broken");
          }}
        />
      )}
      {state === "broken" && (
        <span role="img" aria-label={`${alt} (ảnh mất)`}>
          Mất ảnh
        </span>
      )}
    </span>
  );
}

/** "1.800.000 đ"; âm dùng dấu trừ "−" (U+2212). Tiền là số nguyên đồng. */
export function formatMoney(amount: number): string {
  const n = Math.round(amount);
  const digits = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/gu, ".");
  return `${n < 0 ? "−" : ""}${digits} đ`;
}

/** Tiền; `was` là giá gốc gạch ngang (khi đang giảm); `sale` tô đỏ. */
export function Money({ amount, was, sale = false }: { amount: number; was?: number; sale?: boolean }) {
  return (
    <span className={sale ? "ui-money ui-money-sale" : "ui-money"}>
      {formatMoney(amount)}
      {was !== undefined && <s>{formatMoney(was)}</s>}
    </span>
  );
}

/** Thanh tiến độ "87 / 200 lượt"; từ `warnAt` (mặc định 90%) trở lên tô đỏ và ghi `warnText`. */
export function Progress({
  value,
  max,
  unit,
  warnAt = 0.9,
  warnText,
  tone,
}: {
  value: number;
  max: number;
  unit?: string;
  warnAt?: number;
  warnText?: string;
  /** Màu thanh theo trạng thái của bản ghi (chip cùng dòng); bỏ trống là màu mực. */
  tone?: Tone;
}) {
  const ratio = max <= 0 ? 0 : Math.min(1, Math.max(0, value / max));
  const warn = max > 0 && ratio >= warnAt;
  const text = `${String(value)} / ${String(max)}${unit !== undefined ? ` ${unit}` : ""}${warn && warnText !== undefined ? ` · ${warnText}` : ""}`;
  return (
    <span className="ui-progress-row">
      <span
        className={
          warn ? "ui-progress ui-progress-red" : tone === undefined ? "ui-progress" : `ui-progress ui-progress-${tone}`
        }
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(max, Math.max(0, value))}
        aria-valuetext={text}
      >
        <i style={{ width: `${String(Math.round(ratio * 100))}%` }} />
      </span>
      <span className="small">{text}</span>
    </span>
  );
}

/** Thanh nhận/hoàn của khách (Task 646; mockup nhóm Khách, hồ sơ và cột "Nhận / hoàn"): phần đậm là đơn nhận, phần
 * đỏ là đơn hoàn, chữ "Nhận 9 · hoàn 2 (18,18%)". Tỷ lệ là số máy chủ trả (`rateBp`, phần vạn, làm tròn xuống), không tự
 * tính lại. `alert` (nhãn Hay hoàn) tô chữ đỏ đậm. `showText=false` chỉ vẽ thanh (ô số ở hồ sơ tự ghi chữ). */
export function RateBar({
  received,
  returned,
  rateBp,
  alert = false,
  showText = true,
}: {
  received: number;
  returned: number;
  rateBp: number;
  alert?: boolean;
  showText?: boolean;
}) {
  const none = received + returned <= 0;
  const bp = Math.min(10000, Math.max(0, Math.trunc(rateBp)));
  const text = none ? "—" : `Nhận ${String(received)} · hoàn ${String(returned)} (${formatPercentBp(bp)})`;
  const ret = none ? 0 : bp / 100;
  const ok = none ? 0 : (10000 - bp) / 100;
  return (
    <span className={alert ? "ui-rate ui-rate-hi" : "ui-rate"}>
      <span
        className="ui-rate-bar"
        {...(showText ? { "aria-hidden": true } : { role: "img", "aria-label": none ? "Chưa có đơn xong" : text })}
      >
        <i className="ui-rate-ok" style={{ width: `${String(ok)}%` }} />
        <i className="ui-rate-ret" style={{ width: `${String(ret)}%` }} />
      </span>
      {showText && <span className="ui-rate-text">{text}</span>}
    </span>
  );
}

export interface InfoItem {
  label: string;
  value: ReactNode;
}

/** Danh sách thông tin nhãn–giá trị; ô trống ghi "—", không để khoảng trắng. */
export function InfoList({ items }: { items: readonly InfoItem[] }) {
  return (
    <dl className="ui-info">
      {items.map((it) => (
        <div className="ui-info-row" key={it.label}>
          <dt>{it.label}</dt>
          <dd>{isBlank(it.value) ? "—" : it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function isBlank(v: ReactNode): boolean {
  return v === null || v === undefined || v === false || (typeof v === "string" && v.trim() === "");
}
