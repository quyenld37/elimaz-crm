// Thành phần hiển thị (Task 562, mockup bộ component mục 3): nhãn trạng thái, số đếm, ảnh người và hàng, tiền, tiến độ,
// danh sách thông tin. Chỉ dùng màu, cỡ chữ, bo góc đã duyệt (styles.css, :root).
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Avatar as ShadAvatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Progress as ShadProgress } from "@/components/ui/progress";
import { cn } from "./cn";
import { formatPercentBp } from "./fieldFormat";
import type { Tone } from "./statusTone";

// Badge gốc cao cố định h-5, góc 4xl: chip CRM cao theo chữ (tên dài xuống dòng), bo tròn hẳn, có chấm đầu.
const CHIP =
  "h-auto min-h-5 max-w-full rounded-full gap-1.5 px-2.5 py-0.75 font-semibold leading-[1.4] before:size-1.5 before:flex-none before:rounded-full before:bg-current before:content-['']";
const CHIP_TONE: Record<Tone, string> = {
  new: "bg-primary-soft text-primary-deep",
  current: "bg-surface-strong text-label",
  attention: "bg-warn-soft text-warn-text before:bg-warn",
  success: "bg-success-soft text-success",
  danger: "bg-danger-soft text-danger-text",
  off: "bg-surface text-muted-foreground",
};

/** Nhãn trạng thái: tông lấy từ bảng `statusTone` (statusTone.ts), không tự chọn màu ở màn. */
export function StatusChip({ tone, children }: { tone: Tone; children: ReactNode }) {
  // Badge của shadcn/ui với tông CRM (Task 704; mockup ux-1612 m-chip): nền nhạt theo tông, chấm màu đầu chip.
  return (
    <Badge variant="secondary" className={cn(`ui-chip ui-chip-${tone}`, CHIP, CHIP_TONE[tone])}>
      {children}
    </Badge>
  );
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
    <Badge
      variant="secondary"
      className="ui-chip ui-chip-soft h-auto min-h-6 max-w-full rounded-full gap-1.5 bg-surface px-2.5 leading-[1.4] text-ink"
    >
      {children}
      <button
        type="button"
        className="ui-chip-x cursor-pointer border-0 bg-transparent px-0.5 [font:inherit] text-label focus-visible:rounded-r focus-visible:outline-2 focus-visible:outline-ink"
        aria-label={removeLabel}
        disabled={disabled}
        onClick={onRemove}
      >
        ×
      </button>
    </Badge>
  );
}

/** Số đếm trong huy hiệu: từ 100 trở lên hiện "99+"; `alert` tô đỏ (việc quá hạn). */
export function Count({ n, alert = false }: { n: number; alert?: boolean }) {
  const text = n > 99 ? "99+" : String(Math.max(0, Math.trunc(n)));
  return (
    <Badge
      variant={alert ? "destructive" : "secondary"}
      className={cn(
        "ui-count h-5 min-w-5 rounded-full px-1.5 text-2xs leading-none font-semibold",
        alert ? "ui-count-red bg-buy text-paper" : "bg-transparent text-label",
      )}
      title={String(n)}
    >
      {text}
    </Badge>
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
  // Ô số theo mockup ux-1612 (m-kpi, m-hero): khung bo 12 viền nhạt; ô chính nền chàm nhạt bo 16; ô cần chú ý vàng, gấp đỏ.
  const cls = cn(
    "ui-stat grid min-w-0 content-start gap-1 rounded-box border border-rule bg-paper px-4 py-3.5 text-left [font:inherit] text-ink no-underline",
    alert &&
      "ui-stat-alert border-transparent bg-danger-soft [&_.ui-stat-l]:text-danger-text [&_.ui-stat-v]:text-danger-text",
    !alert &&
      attention &&
      "ui-stat-attention border-transparent bg-warn-soft [&_.ui-stat-l]:text-warn-text [&_.ui-stat-v]:text-warn-text",
    !alert &&
      !attention &&
      featured &&
      "ui-stat-featured gap-1.5 rounded-card border-transparent bg-primary-soft p-5 text-primary-deep [&_.ui-stat-l]:text-base [&_.ui-stat-l]:font-semibold [&_.ui-stat-l]:text-primary-deep [&_.ui-stat-v]:text-primary-deep",
    (pressed || current) && "ui-stat-on border-primary ring-1 ring-primary ring-inset",
  );
  const btn = "ui-stat-btn cursor-pointer hover:border-primary";
  const body = (
    <>
      <span className="ui-stat-l flex items-center gap-1.5 text-small text-label">{label}</span>
      <span className="ui-stat-v num font-display text-2xl leading-[1.15] font-extrabold whitespace-nowrap text-title tabular-nums">
        {value}
      </span>
      {sub !== undefined && <span className="text-xs text-muted-foreground">{sub}</span>}
      {delta}
      {extra}
    </>
  );
  if (to !== undefined) {
    return (
      <Link className={cn(cls, btn)} to={to} aria-current={current ? "true" : undefined}>
        {body}
      </Link>
    );
  }
  if (onClick === undefined) return <Card className={cn(cls, "py-3.5 shadow-none ring-0")}>{body}</Card>;
  return (
    <button type="button" className={cn(cls, btn)} aria-pressed={pressed} onClick={onClick}>
      {body}
    </button>
  );
}

/** Lưới các ô tóm tắt, tự xuống dòng ở màn hẹp. */
export function StatTiles({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      className="ui-stats grid grid-cols-2 gap-3 md:grid-cols-[repeat(auto-fit,minmax(170px,1fr))]"
      role="group"
      aria-label={label}
    >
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
    <ShadAvatar className="ui-avatar after:hidden" role="img" aria-label={name.trim() === "" ? "Chưa có tên" : name}>
      <AvatarFallback className="bg-surface-strong font-display text-xs leading-none font-semibold text-label">
        {initials(name)}
      </AvatarFallback>
    </ShadAvatar>
  );
}

/** Ảnh hàng khung 4:5 cố định (không nhảy trang): đang tải khung xám, ảnh mất khung đỏ nét đứt, không có ảnh khung trống. */
export function ProductThumb({ src, alt, lost = false }: { src?: string; alt: string; lost?: boolean }) {
  // `lost`: mẫu có ảnh bìa nhưng tệp đã mất (Task 572) → khung "Mất ảnh" như ảnh tải lỗi, không lẫn với chưa có ảnh.
  if (lost)
    return (
      <span
        className={cn(
          THUMB,
          "ui-thumb-broken flex items-center justify-center border border-dashed border-edge bg-surface-strong text-center text-2xs text-muted-foreground",
        )}
      >
        <span role="img" aria-label={`${alt} (ảnh mất)`}>
          Mất ảnh
        </span>
      </span>
    );
  if (src === undefined || src === "")
    return <span className={cn(THUMB, "ui-thumb-none")} role="img" aria-label={`${alt} (chưa có ảnh)`} />;
  // key theo src: đổi ảnh thì trạng thái tải/mất bắt đầu lại, không dính trạng thái của ảnh trước.
  return <LoadedThumb key={src} src={src} alt={alt} />;
}

const THUMB = "ui-thumb relative inline-block aspect-[4/5] w-14 flex-none overflow-hidden rounded-xs bg-surface";
// Màu thanh của Progress shadcn (thanh con data-slot=progress-indicator, bản gốc luôn màu chàm).
const BAR_TONE: Record<Tone, string> = {
  new: "*:data-[slot=progress-indicator]:bg-primary",
  current: "*:data-[slot=progress-indicator]:bg-ink",
  attention: "*:data-[slot=progress-indicator]:bg-warn",
  success: "*:data-[slot=progress-indicator]:bg-success",
  danger: "*:data-[slot=progress-indicator]:bg-buy",
  off: "*:data-[slot=progress-indicator]:bg-edge",
};

function LoadedThumb({ src, alt }: { src: string; alt: string }) {
  const [state, setState] = useState<"loading" | "ok" | "broken">("loading");
  return (
    <span
      className={cn(
        THUMB,
        `ui-thumb-${state}`,
        state === "broken" &&
          "flex items-center justify-center border border-dashed border-edge bg-surface-strong text-center text-2xs text-muted-foreground",
      )}
    >
      {state !== "broken" && (
        <img
          src={src}
          alt={alt}
          className={cn("block size-full object-cover", state === "loading" && "opacity-0")}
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
    <span className={cn("ui-money font-semibold whitespace-nowrap tabular-nums", sale && "ui-money-sale text-buy")}>
      {formatMoney(amount)}
      {was !== undefined && <s className="ml-1.5 font-normal text-muted-foreground">{formatMoney(was)}</s>}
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
    <span className="ui-progress-row inline-flex flex-wrap items-center gap-2">
      <ShadProgress
        className={cn(
          "ui-progress inline-flex h-1.5 w-auto min-w-30 rounded-2xs bg-surface",
          warn ? "ui-progress-red" : tone !== undefined && `ui-progress-${tone}`,
          warn ? BAR_TONE.attention : tone === undefined ? BAR_TONE.current : BAR_TONE[tone],
        )}
        // Progress gốc tính phần trăm theo 100: đưa vào phần trăm; aria-* dưới đây vẫn đọc số thật.
        value={ratio * 100}
        getValueLabel={() => text}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(max, Math.max(0, value))}
        aria-valuetext={text}
      />
      <span className="text-small">{text}</span>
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
    <span className={cn("ui-rate inline-grid min-w-0 gap-1", alert && "ui-rate-hi")}>
      <span
        className="ui-rate-bar flex h-1.5 min-w-30 overflow-hidden rounded-2xs bg-surface"
        {...(showText ? { "aria-hidden": true } : { role: "img", "aria-label": none ? "Chưa có đơn xong" : text })}
      >
        <i className="ui-rate-ok block h-full bg-ink" style={{ width: `${String(ok)}%` }} />
        <i className="ui-rate-ret block h-full bg-buy" style={{ width: `${String(ret)}%` }} />
      </span>
      {showText && (
        <span
          className={cn("ui-rate-text text-xs text-muted-foreground tabular-nums", alert && "font-semibold text-buy")}
        >
          {text}
        </span>
      )}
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
    <dl className="ui-info m-0 grid gap-1.5 text-base">
      {items.map((it) => (
        <div className="ui-info-row grid grid-cols-[130px_minmax(0,1fr)] gap-3" key={it.label}>
          <dt className="text-small text-muted-foreground">{it.label}</dt>
          <dd className="m-0 min-w-0 wrap-anywhere">{isBlank(it.value) ? "—" : it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function isBlank(v: ReactNode): boolean {
  return v === null || v === undefined || v === false || (typeof v === "string" && v.trim() === "");
}
