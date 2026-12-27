// Dấu nền tảng ở góc ảnh khách: chấm tròn màu của nền tảng, hình trắng bên trong.
import type { ReactNode } from "react";
import { Camera, MessageCircle, Music2, ShoppingBag } from "lucide-react";
import type { ChannelAccount } from "../../api";
import { cn } from "cn";
import { channelName } from "./inboxRules";
import { platformOf, type Platform } from "./platform";

const MARK: Readonly<Record<Platform, { color: string; sign: ReactNode }>> = {
  facebook: { color: "bg-channel-facebook", sign: "f" },
  zalo: { color: "bg-channel-zalo", sign: "Z" },
  zalo_personal: { color: "bg-channel-zalo", sign: "Z" },
  tiktok: { color: "bg-channel-tiktok", sign: <Music2 /> },
  instagram: { color: "bg-channel-instagram", sign: <Camera /> },
  shopee: { color: "bg-channel-shopee", sign: <ShoppingBag /> },
  other: { color: "bg-foreground-mid", sign: <MessageCircle /> },
};

export function PlatformMark({
  page,
  className,
}: {
  page: Pick<ChannelAccount, "channel" | "externalId">;
  className?: string;
}) {
  const { color, sign } = MARK[platformOf(page)];
  return (
    <span
      role="img"
      aria-label={channelName(page)}
      title={channelName(page)}
      className={cn(
        "grid size-4.5 place-items-center rounded-full text-xs leading-none font-bold text-white ring-2 ring-background [&>svg]:size-3",
        color,
        className,
      )}
    >
      {sign}
    </span>
  );
}
