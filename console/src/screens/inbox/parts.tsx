// Mảnh nhỏ dùng chung trong Hộp chat (Task 725, mẫu src/mau1812/ChatScreen.tsx): ảnh chữ cái đầu có dấu nền tảng ở góc,
// dấu nền tảng (biểu tượng gốc của simple-icons, chủ shop 17/12: không tự vẽ), nhãn hội thoại theo sắc của khung.
import { Layers, MessageCircle } from "lucide-react";
import { siFacebook, siInstagram, siShopee, siTiktok, siZalo, type SimpleIcon } from "simple-icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "cn";
import { OneLine, StatusBadge } from "../../shared/khung";
import { initial, tagHue } from "./inboxRules";
import { PLATFORM_LABEL, type PlatformChoice } from "./platform";

const BRAND: Partial<Record<PlatformChoice, SimpleIcon>> = {
  facebook: siFacebook,
  tiktok: siTiktok,
  zalo: siZalo,
  instagram: siInstagram,
  shopee: siShopee,
};

/** Dấu nền tảng; `label` false khi tên nền tảng đã ghi ngay cạnh (không đọc hai lần). */
export function PlatformMark({
  platform,
  className,
  label = true,
}: {
  platform: PlatformChoice;
  className?: string;
  label?: boolean;
}) {
  const icon = BRAND[platform];
  const a11y = label ? { role: "img", "aria-label": PLATFORM_LABEL[platform] } : { "aria-hidden": true };
  if (icon === undefined)
    return (
      <span {...a11y} className={cn("inline-grid size-4 shrink-0 place-items-center text-primary", className)}>
        {platform === "all" ? <Layers className="size-full" /> : <MessageCircle className="size-full" />}
      </span>
    );
  return (
    <svg
      {...a11y}
      viewBox="0 0 24 24"
      className={cn("size-4 shrink-0 rounded-full bg-background fill-current text-foreground", className)}
    >
      <path d={icon.path} />
    </svg>
  );
}

/** Ảnh chữ cái đầu của khách (ảnh Facebook ở máy chủ ngoài không nạp), dấu nền tảng ở góc dưới phải. */
export function Initials({
  name,
  platform,
  className,
}: {
  name: string;
  platform?: PlatformChoice;
  className?: string;
}) {
  return (
    <span className={cn("relative shrink-0", className)}>
      <Avatar className="size-full">
        <AvatarFallback className="text-xs font-semibold">{initial(name)}</AvatarFallback>
      </Avatar>
      {platform !== undefined && (
        <PlatformMark
          platform={platform}
          label={false}
          className="absolute -right-0.5 -bottom-0.5 size-3.5 ring-2 ring-background"
        />
      )}
    </span>
  );
}

/** Nhãn hội thoại (tĩnh): sắc theo màu nhãn, chữ dài cắt một dòng. */
export function TagChip({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <StatusBadge hue={tagHue(color)} className={cn("max-w-36 min-w-0", className)}>
      <OneLine text={name} />
    </StatusBadge>
  );
}
