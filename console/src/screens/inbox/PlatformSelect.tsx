// Ô chọn nền tảng ở đầu danh sách hội thoại (Task 725; chức năng từ màn cũ 41cddb47 PlatformSelect): DropdownMenu chọn
// một nền tảng, mỗi dòng có dấu nền tảng, "Mặc định", số chưa đọc. Tài khoản mất kết nối: chấm đỏ trên nút và mục "Mất kết
// nối" cuối menu. Kết nối lại: màn cũ đăng nhập lại ngay trong menu; luồng OAuth thuộc màn Kênh (Task 730) nên mục này mở
// màn Kênh kết nối (chỉ người có channel.manage). Đang xem nền tảng khác mặc định: nút "Đặt làm mặc định".
import { AlertCircle, ChevronDown, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router";
import type { ChannelAccount, ConversationPageCount } from "../../api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { OneLine } from "../../shared/khung";
import { degradedReason, unreadText } from "./inboxRules";
import { PlatformMark } from "./parts";
import { PLATFORM_LABEL, pagesOf, platformOf, platformsOf, type PlatformChoice } from "./platform";

export interface PlatformSelectProps {
  accounts: readonly ChannelAccount[];
  counts?: readonly ConversationPageCount[] | undefined;
  value: PlatformChoice;
  defaultValue: PlatformChoice;
  onChange: (p: PlatformChoice) => void;
  onMakeDefault: (p: PlatformChoice) => void;
  canManage: boolean;
}

export function PlatformSelect(p: PlatformSelectProps) {
  const navigate = useNavigate();
  const unread = (c: PlatformChoice) => {
    const ids = new Set(pagesOf(p.accounts, c));
    return (p.counts ?? []).filter((x) => ids.has(x.pageId)).reduce((n, x) => n + x.unread, 0);
  };
  const choices: PlatformChoice[] = ["all", ...platformsOf(p.accounts)];
  if (!choices.includes(p.value)) choices.push(p.value);
  const broken = p.accounts.filter((a) => a.status === "degraded");
  const brokenIn = (c: PlatformChoice) => c === "all" || broken.some((a) => platformOf(a) === c);
  const n = unread(p.value);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" aria-label="Nền tảng" className="h-ctl min-w-0 flex-1 justify-start gap-2 px-2.5">
            <PlatformMark platform={p.value} label={false} />
            <span className="min-w-0 font-semibold">
              <OneLine text={PLATFORM_LABEL[p.value]} />
            </span>
            {n > 0 && <span className="shrink-0 text-xs text-muted-foreground">· {unreadText(n)} chưa đọc</span>}
            {broken.length > 0 && brokenIn(p.value) && (
              <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-destructive">
                <AlertCircle className="size-3.5" />
                Mất kết nối
              </span>
            )}
            <ChevronDown className="ml-auto text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-72">
          <DropdownMenuRadioGroup
            value={p.value}
            onValueChange={(v) => {
              const c = choices.find((x) => x === v);
              if (c !== undefined) p.onChange(c);
            }}
          >
            {choices.map((c, i) => (
              <div key={c} className="contents">
                {i === 1 && <DropdownMenuSeparator />}
                <DropdownMenuRadioItem value={c} className="gap-2">
                  <PlatformMark platform={c} label={false} />
                  <span className="min-w-0">
                    <OneLine text={PLATFORM_LABEL[c]} />
                  </span>
                  {c === p.defaultValue && (
                    <Badge variant="outline" className="h-5 px-1.5 text-2xs">
                      Mặc định
                    </Badge>
                  )}
                  {c !== "all" && brokenIn(c) && (
                    <AlertCircle aria-label="Có tài khoản mất kết nối" className="size-3.5 text-destructive" />
                  )}
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">{unread(c)}</span>
                </DropdownMenuRadioItem>
              </div>
            ))}
          </DropdownMenuRadioGroup>
          {broken.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs text-destructive">Mất kết nối</DropdownMenuLabel>
              {broken.map((a) => (
                <DropdownMenuItem
                  key={a.id}
                  disabled={!p.canManage}
                  className="items-start gap-2"
                  onSelect={() => {
                    void navigate("/settings/channels");
                  }}
                >
                  <PlatformMark platform={platformOf(a)} label={false} className="mt-0.5" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <OneLine text={a.name} className="text-sm font-medium" />
                    <span className="text-xs whitespace-normal text-muted-foreground">
                      {p.canManage ? degradedReason(a) : "Nhờ quản trị kết nối lại."}
                    </span>
                  </span>
                  {p.canManage && (
                    <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-primary">
                      <RefreshCw className="size-3.5" />
                      Kết nối lại
                    </span>
                  )}
                </DropdownMenuItem>
              ))}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {p.value !== p.defaultValue && (
        <Button
          size="sm"
          variant="ghost"
          className="shrink-0"
          onClick={() => {
            p.onMakeDefault(p.value);
          }}
        >
          Đặt mặc định
        </Button>
      )}
    </div>
  );
}
