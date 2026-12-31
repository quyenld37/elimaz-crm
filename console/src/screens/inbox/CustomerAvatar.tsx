// Ảnh khách kèm logo nền tảng ở góc, dùng ở danh sách hội thoại và Khách chưa trả lời.
import type { ChannelAccount, ChatCustomerRef } from "../../api";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { PlatformIcon } from "../../shared/PlatformIcon";
import { platformOf } from "./platform";
import { initial } from "./inboxRules";

export function CustomerAvatar({ customer, page }: { customer: ChatCustomerRef; page: ChannelAccount | undefined }) {
  return (
    <span className="relative shrink-0">
      <Avatar size="lg">
        {customer.avatarUrl !== undefined && <AvatarImage src={customer.avatarUrl} alt="" />}
        <AvatarFallback className="font-semibold">{initial(customer.name)}</AvatarFallback>
      </Avatar>
      {page !== undefined && (
        <PlatformIcon platform={platformOf(page)} className="absolute -right-1 -bottom-1 ring-2 ring-background" />
      )}
    </span>
  );
}
