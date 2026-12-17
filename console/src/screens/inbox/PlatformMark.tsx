// Dấu nền tảng ở Hộp chat (mockup hộp chat mới ux-1612): biểu tượng GỐC của từng nền tảng (gói simple-icons, CC0, đúng
// đường vẽ và màu thương hiệu chính thức; chủ shop 17/12: không tự vẽ). Dùng ở ô chọn nền tảng, góc ảnh đại diện dòng
// hội thoại và đầu khung chat. "Tất cả nền tảng" và "Khác" không có thương hiệu: biểu tượng lucide.
import { LayersIcon, MessageCircleIcon } from "lucide-react";
import { siFacebook, siInstagram, siShopee, siTiktok, siZalo, type SimpleIcon } from "simple-icons";
import { cn } from "../../ui/cn";
import { Tip } from "../../ui";
import { PLATFORM_LABEL, type PlatformChoice } from "./platform";

const BRAND: Partial<Record<PlatformChoice, SimpleIcon>> = {
  facebook: siFacebook,
  tiktok: siTiktok,
  zalo: siZalo,
  instagram: siInstagram,
  shopee: siShopee,
};

export function PlatformMark({
  platform,
  size = "md",
  className,
  label = true,
}: {
  platform: PlatformChoice;
  size?: "sm" | "md";
  className?: string;
  /** Có tên đọc màn hình (và chữ rê chuột); false khi tên nền tảng đã ghi ngay cạnh. */
  label?: boolean;
}) {
  const icon = BRAND[platform];
  const box = size === "sm" ? "size-4" : "size-4.5";
  const a11y = label ? { role: "img", "aria-label": PLATFORM_LABEL[platform] } : { "aria-hidden": true };
  const mark =
    icon === undefined ? (
      <span {...a11y} className={cn("inline-grid shrink-0 place-items-center text-primary", box, className)}>
        {platform === "all" ? <LayersIcon className="size-full" /> : <MessageCircleIcon className="size-full" />}
      </span>
    ) : (
      <svg
        {...a11y}
        viewBox="0 0 24 24"
        className={cn("shrink-0 rounded-full bg-paper", box, className)}
        style={{ fill: `#${icon.hex}` }}
      >
        <path d={icon.path} />
      </svg>
    );
  return label ? <Tip text={PLATFORM_LABEL[platform]}>{mark}</Tip> : mark;
}
