// Ô chọn nền tảng ở đầu danh sách hội thoại (mockup hộp chat mới ux-1612, chủ shop chốt 16–17/12): DropdownMenu của
// shadcn/ui (chọn một bằng RadioGroup). Nút: biểu tượng gốc của nền tảng, tên đậm, "· n chưa đọc"; có tài khoản mất kết
// nối thì thêm chấm đỏ "Mất kết nối". Menu: Tất cả nền tảng (gạch ngăn) rồi các nền tảng shop đã nối, mỗi dòng biểu
// tượng, tên, chip "Mặc định", số chưa đọc bên phải. Cuối menu: mục "Mất kết nối" liệt kê từng tài khoản lỗi; bấm là kết
// nối lại ngay (đăng nhập Facebook / Zalo lại như nút cùng tên ở màn Kênh, chủ shop 17/12 "kết nối lại luôn trong đó";
// thay băng đỏ trên đầu Hộp chat). Không có channel.manage: dòng chỉ ghi "nhờ quản trị kết nối lại", không bấm được.
// Đang xem nền tảng khác mặc định: nút chữ "Đặt làm mặc định" dưới ô.
import { AlertCircleIcon, ChevronDownIcon, RefreshCwIcon } from "lucide-react";
import type { ChannelAccount, ConversationPageCount } from "../../api";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Button, ShadButton } from "../../ui";
import { useStartFacebookOAuth, useStartZaloOAuth } from "../kenh/ChannelsPage";
import { PlatformMark } from "./PlatformMark";
import { PLATFORM_LABEL, pagesOf, platformOf, platformsOf, type PlatformChoice } from "./platform";
import { degradedReason, unreadText } from "./inboxRules";

export interface PlatformSelectProps {
  accounts: readonly ChannelAccount[];
  counts?: readonly ConversationPageCount[];
  value: PlatformChoice;
  defaultValue: PlatformChoice;
  onChange: (p: PlatformChoice) => void;
  onMakeDefault: (p: PlatformChoice) => void;
  /** Người xem có channel.manage (được kết nối lại). */
  canManage?: boolean;
}

export function PlatformSelect({
  accounts,
  counts,
  value,
  defaultValue,
  onChange,
  onMakeDefault,
  canManage = false,
}: PlatformSelectProps) {
  const fb = useStartFacebookOAuth();
  const zalo = useStartZaloOAuth();
  const unread = (p: PlatformChoice) => {
    const ids = new Set(pagesOf(accounts, p));
    return (counts ?? []).filter((c) => ids.has(c.pageId)).reduce((n, c) => n + c.unread, 0);
  };
  const choices: PlatformChoice[] = ["all", ...platformsOf(accounts)];
  if (!choices.includes(value)) choices.push(value);
  const broken = accounts.filter((a) => a.status === "degraded");
  const brokenIn = (p: PlatformChoice) => p === "all" || broken.some((a) => platformOf(a) === p);
  const pick = (v: string) => {
    const p = choices.find((c) => c === v);
    if (p !== undefined) onChange(p);
  };
  const reconnect = (a: ChannelAccount) => {
    void (a.channel === "zalo" ? zalo : fb).run();
  };
  const message = fb.message ?? zalo.message;
  const n = unread(value);
  const lostHere = broken.length > 0 && brokenIn(value);
  return (
    <div className="grid gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <ShadButton
            variant="outline"
            aria-label="Nền tảng"
            data-value={value}
            className="h-10 w-full justify-start gap-2 rounded-box border-rule bg-paper px-3 text-sm font-normal"
          >
            <PlatformMark platform={value} label={false} />
            <b className="truncate font-bold text-ink">{PLATFORM_LABEL[value]}</b>
            {n > 0 && <span className="shrink-0 text-xs text-muted-foreground">{`· ${unreadText(n)} chưa đọc`}</span>}
            {lostHere && (
              <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-danger-text">
                <AlertCircleIcon aria-hidden="true" className="size-3.5" />
                Mất kết nối
              </span>
            )}
            <ChevronDownIcon aria-hidden="true" className="ml-auto text-muted-foreground" />
          </ShadButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-72 p-1">
          <DropdownMenuRadioGroup value={value} onValueChange={pick}>
            {choices.map((p, i) => (
              <div key={p} className="contents">
                {i === 1 && <DropdownMenuSeparator />}
                <DropdownMenuRadioItem
                  value={p}
                  data-value={p}
                  className="h-10 gap-2 rounded-md pl-3 text-sm data-[state=checked]:bg-primary-soft data-[state=checked]:font-semibold data-[state=checked]:text-primary-deep"
                >
                  <PlatformMark platform={p} label={false} />
                  <span className="truncate">{PLATFORM_LABEL[p]}</span>
                  {p === defaultValue && (
                    <Badge variant="outline" className="h-5 rounded-full border-primary px-2 text-xs text-primary-deep">
                      Mặc định
                    </Badge>
                  )}
                  {p !== "all" && brokenIn(p) && (
                    <AlertCircleIcon aria-label="Có tài khoản mất kết nối" className="size-3.5 text-danger-text" />
                  )}
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">{String(unread(p))}</span>
                </DropdownMenuRadioItem>
              </div>
            ))}
          </DropdownMenuRadioGroup>
          {broken.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs text-danger-text">Mất kết nối</DropdownMenuLabel>
              {broken.map((a) => (
                <DropdownMenuItem
                  key={a.id}
                  disabled={!canManage || fb.pending || zalo.pending}
                  className="items-start gap-2 pl-3"
                  onSelect={() => {
                    reconnect(a);
                  }}
                >
                  <PlatformMark platform={platformOf(a)} label={false} className="mt-0.5" />
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate text-sm font-medium">{a.name}</span>
                    <span className="text-xs whitespace-normal text-muted-foreground">
                      {canManage ? degradedReason(a) : "Nhờ quản trị kết nối lại."}
                    </span>
                  </span>
                  {canManage && (
                    <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-primary-deep">
                      <RefreshCwIcon aria-hidden="true" className="size-3.5" />
                      Kết nối lại
                    </span>
                  )}
                </DropdownMenuItem>
              ))}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {message !== null && (
        <p className="text-xs text-danger-text" role="alert">
          {message}
        </p>
      )}
      {value !== defaultValue && (
        <Button
          size="sm"
          variant="text"
          onClick={() => {
            onMakeDefault(value);
          }}
        >
          Đặt làm mặc định
        </Button>
      )}
    </div>
  );
}
