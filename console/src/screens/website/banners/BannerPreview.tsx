// Hình mô phỏng banner trên trang chủ, máy tính và điện thoại. Không phải website thật: ghi rõ "Gần giống website".
import { ImageOff, Sparkles } from "lucide-react";
import type { HomeBanner, HomeBannerCampaign } from "../../../api";
import { cn } from "cn";
import { formatDateTime } from "../../../shared/khung";
import { FRAME, MAX_PINS, autoText, type Slot } from "./bannerRules";
import type { BannerImages } from "./useBannerImages";

const TONE = {
  red: "bg-destructive text-primary-foreground",
  black: "bg-foreground text-background",
  light: "bg-muted text-foreground",
} as const;

export interface PreviewData {
  banner: HomeBanner;
  images: BannerImages;
  campaign: HomeBannerCampaign | undefined;
  /** Tên chiến dịch hay danh mục của banner. */
  name: string | undefined;
  /** Ảnh các sản phẩm ghim; undefined: có ghim nhưng chưa có ảnh. */
  pins: readonly (string | undefined)[];
}

export function BannerPreview(p: PreviewData) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
        <Frame slot="desktop" label="Máy tính" {...p} />
        <div className="max-w-52">
          <Frame slot="mobile" label="Điện thoại" {...p} />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Gần giống website
        {p.banner.kind !== "image" && p.pins.length < MAX_PINS && ". Chỗ chưa ghim, website tự chọn sản phẩm"}
      </p>
    </div>
  );
}

function Frame({ slot, label, ...p }: PreviewData & { slot: Slot; label: string }) {
  const f = FRAME[slot];
  return (
    <figure className="flex min-w-0 flex-col gap-1.5">
      <figcaption className="text-xs font-medium text-foreground-mid">{label}</figcaption>
      <div
        className="@container relative w-full overflow-hidden rounded-lg border"
        style={{ aspectRatio: `${String(f.w)} / ${String(f.h)}` }}
      >
        {p.banner.kind === "image" ? <Picture slot={slot} {...p} /> : <Composed slot={slot} {...p} />}
      </div>
    </figure>
  );
}

function Picture({ banner, images, slot }: PreviewData & { slot: Slot }) {
  const own = images.image(banner, slot);
  // Không có ảnh điện thoại thì website dùng ảnh máy tính.
  const shown = own ?? images.image(banner, "desktop");
  if (shown?.url === undefined) {
    return (
      <div className="grid size-full place-items-center bg-muted p-2 text-center text-xs text-muted-foreground">
        <span className="flex flex-col items-center gap-1">
          <ImageOff className="size-4" aria-hidden />
          {shown === null ? "Chưa có ảnh" : shown.phase === "processing" ? "Đang xử lý ảnh" : "Ảnh không dùng được"}
        </span>
      </div>
    );
  }
  return <img src={shown.url} alt={banner.alt ?? ""} className="size-full object-cover" />;
}

function Composed({ banner: b, campaign, name, pins, slot }: PreviewData & { slot: Slot }) {
  const auto = autoText(b, name);
  const theme =
    b.theme === undefined || b.theme === "auto"
      ? b.kind === "campaign"
        ? "red"
        : b.kind === "trending"
          ? "black"
          : "light"
      : b.theme;
  const or = (s: string | undefined, d: string) => (s === undefined || s.trim() === "" ? d : s);
  const phone = slot === "mobile";
  const note =
    b.kind === "campaign" && campaign !== undefined
      ? `−${String(campaign.percent)}% · đến ${formatDateTime(campaign.endsAt)}`
      : b.kind === "trending"
        ? "30 ngày qua"
        : undefined;
  return (
    <div className={cn("flex size-full items-center gap-[3cqw] leading-snug p-[2.5cqw]", TONE[theme])}>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-[1cqw]">
        <span className={cn("line-clamp-1 uppercase opacity-85", phone ? "text-[4.5cqw]" : "text-[1.8cqw]")}>
          {or(b.kicker, auto.kicker)}
        </span>
        <span
          className={cn(
            "line-clamp-2 leading-tight font-semibold break-words",
            phone ? "text-[7.5cqw]" : "text-[3cqw]",
          )}
        >
          {or(b.title, auto.title)}
        </span>
        {note !== undefined && (
          <span className={cn("line-clamp-1 opacity-90", phone ? "text-[4.5cqw]" : "text-[1.8cqw]")}>{note}</span>
        )}
        <span
          className={cn(
            "mt-[1cqw] max-w-full truncate rounded-sm bg-background px-[2cqw] py-[0.6cqw] font-semibold text-foreground",
            phone ? "text-[4.5cqw]" : "text-[1.8cqw]",
          )}
        >
          {or(b.cta, auto.cta)}
        </span>
      </div>
      <div className="flex h-full shrink-0 gap-[1cqw]">
        {Array.from({ length: phone ? 1 : MAX_PINS }, (_, i) => (
          <span
            key={i}
            className="grid aspect-3/4 h-full place-items-center overflow-hidden rounded-sm bg-background/40"
          >
            {pins[i] === undefined ? (
              <Sparkles className="size-4 opacity-60" aria-hidden />
            ) : (
              <img src={pins[i]} alt="" className="size-full object-cover object-top" />
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
