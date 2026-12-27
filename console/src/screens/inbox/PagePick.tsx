// Ô chọn nền tảng và trang ở đầu danh sách: mỗi nền tảng một nhóm, dưới là từng trang. Bấm nền tảng thì xem gộp mọi
// trang của nó, bấm một trang thì chỉ xem trang đó. Nhóm nhiều trang thu gọn sẵn, bấm mũi
// tên (hay phím phải, trái) để mở, đóng.
import { useRef, useState } from "react";
import { ChevronDown, ChevronsUpDown } from "lucide-react";
import type { ChannelAccount } from "../../api";
import { useIsMobile } from "@/hooks/use-mobile";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "cn";
import { PlatformIcon } from "../../shared/PlatformIcon";
import type { InboxFilterState } from "./InboxScreen";
import { initial, unreadText } from "./inboxRules";
import { PLATFORM_LABEL, pageGroups, platformOf, type Platform, type PlatformChoice } from "./platform";
import { useConversationCounts } from "./useConversationCounts";

/** Từ chừng này trang mới cần ô tìm. */
const SEARCH_FROM = 6;
const ROW = "min-h-11 gap-3 rounded-lg! px-2 py-1 data-[checked=true]:bg-primary-soft!";

function PageAvatar({ page, className }: { page: ChannelAccount; className?: string }) {
  return (
    <Avatar className={className}>
      <AvatarImage src={page.pictureUrl} alt="" referrerPolicy="no-referrer" />
      <AvatarFallback className="text-xs font-semibold">{initial(page.name)}</AvatarFallback>
    </Avatar>
  );
}

function Unread({ n }: { n: number }) {
  if (n === 0) return null;
  return (
    <span className="min-w-5 shrink-0 rounded-full bg-primary px-1.5 text-center text-xs leading-5 font-semibold text-primary-foreground tabular-nums">
      {unreadText(n)}
      <span className="sr-only"> chưa đọc</span>
    </span>
  );
}

export function PagePick({
  state,
  platform,
  accounts,
}: {
  state: InboxFilterState;
  platform: PlatformChoice;
  accounts: readonly ChannelAccount[];
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  /** Nhóm người dùng đã tự mở (true) hay đóng (false); chưa đụng tới thì theo expanded(). */
  const [folds, setFolds] = useState<Partial<Record<Platform, boolean>>>({});
  const [active, setActive] = useState("");
  const phone = useIsMobile();
  const box = useRef<HTMLDivElement>(null);
  const counts = useConversationCounts().data;
  const unread = new Map(counts?.byPage.map((c) => [c.pageId, c.unread]));
  const sum = (pages: readonly ChannelAccount[]) => pages.reduce((n, a) => n + (unread.get(a.id) ?? 0), 0);

  const page = accounts.find((a) => a.id === state.filters.page);
  const scope = accounts.filter((a) => platform === "all" || platformOf(a) === platform);
  const searching = text.trim() !== "";
  const groups = pageGroups(accounts, text);
  const withSearch = accounts.length >= SEARCH_FROM;

  const toggle = (v: boolean) => {
    setOpen(v);
    if (!v) return;
    setText("");
    setActive(page?.id ?? platform);
  };
  // Mở sẵn nhóm có trang đang xem, hay khi shop chỉ có một nền tảng.
  const expanded = (p: Platform) => folds[p] ?? (groups.length === 1 || (page !== undefined && platformOf(page) === p));
  const fold = (p: Platform, on: boolean) => {
    setFolds((f) => ({ ...f, [p]: on }));
    if (!on) setActive(p);
  };
  const choose = (p: PlatformChoice, pageId = "") => {
    state.set({ platform: p === state.defaultPlatform ? "" : p, page: pageId });
    setOpen(false);
  };
  const title = page?.name ?? PLATFORM_LABEL[platform];
  const only = scope.length === 1 ? scope[0]?.name : undefined;
  const sub = page === undefined ? (only ?? `${String(scope.length)} trang`) : PLATFORM_LABEL[platformOf(page)];

  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          aria-label={`Đang xem: ${title}. Đổi nền tảng hoặc trang`}
          className="h-13 w-full justify-start gap-3 border-primary/30 bg-primary-soft px-3 hover:border-primary hover:bg-primary-soft aria-expanded:border-primary aria-expanded:bg-primary-soft"
        >
          {page === undefined ? (
            <PlatformIcon platform={platform} decorative className="size-8" />
          ) : (
            <span className="relative shrink-0">
              <PageAvatar page={page} />
              <PlatformIcon
                platform={platformOf(page)}
                decorative
                className="absolute -right-1 -bottom-1 size-4 ring-2 ring-primary-soft"
              />
            </span>
          )}
          <span className="flex min-w-0 flex-1 flex-col items-start leading-tight">
            <span className="max-w-full truncate text-base font-semibold">{title}</span>
            <span className="max-w-full truncate text-xs font-normal text-foreground-mid tabular-nums">{sub}</span>
          </span>
          <Unread n={sum(page === undefined ? scope : [page])} />
          <ChevronsUpDown className="text-foreground-mid" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) gap-0 p-0"
        onOpenAutoFocus={(e) => {
          // Điện thoại: đừng bật bàn phím khi chỉ muốn chọn. Không có ô tìm thì danh sách nhận phím mũi tên.
          if (withSearch && !phone) return;
          e.preventDefault();
          box.current?.focus();
        }}
      >
        <Command
          ref={box}
          shouldFilter={false}
          value={active}
          onValueChange={setActive}
          onKeyDown={(e) => {
            if (searching || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
            const g = groups.find((x) => x.platform === active || x.pages.some((a) => a.id === active));
            if (g === undefined || g.pages.length < 2) return;
            e.preventDefault();
            fold(g.platform, e.key === "ArrowRight");
          }}
          label="Chọn nền tảng hoặc trang"
          className="outline-none"
        >
          {withSearch && <CommandInput placeholder="Tìm trang" value={text} onValueChange={setText} />}
          <CommandList className="max-h-[min(26rem,calc(var(--radix-popover-content-available-height)-6rem))] p-1">
            <CommandEmpty>Không có trang nào tên như vậy.</CommandEmpty>
            {!searching && (
              <CommandItem
                value="all"
                data-checked={page === undefined && platform === "all"}
                className={ROW}
                onSelect={() => {
                  choose("all");
                }}
              >
                <PlatformIcon platform="all" decorative className="size-7" />
                <span className="min-w-0 flex-1 truncate font-semibold">{PLATFORM_LABEL.all}</span>
                <Unread n={sum(accounts)} />
              </CommandItem>
            )}
            {groups.map((g) => {
              const single = g.pages.length === 1 && !searching ? g.pages[0] : undefined;
              const many = g.pages.length > 1 && !searching;
              const shown = searching || (many && expanded(g.platform));
              return (
                <div key={g.platform} className="mt-1 border-t pt-1 first:mt-0 first:border-t-0 first:pt-0">
                  {!searching && (
                    <div className="relative">
                      <CommandItem
                        value={g.platform}
                        data-checked={page === undefined ? platform === g.platform : page.id === single?.id}
                        className={cn(ROW, many && "pr-9 max-md:pr-11 [&>svg:last-child]:hidden")}
                        onSelect={() => {
                          choose(g.platform);
                        }}
                      >
                        <PlatformIcon platform={g.platform} decorative className="size-7" />
                        <span className="flex min-w-0 flex-1 flex-col leading-tight">
                          <span className="truncate font-semibold">{PLATFORM_LABEL[g.platform]}</span>
                          <span className="truncate text-xs text-foreground-mid tabular-nums">
                            {single?.name ?? `Gộp ${String(g.pages.length)} trang`}
                          </span>
                        </span>
                        {single?.status === "degraded" && <Lost />}
                        <Unread n={sum(g.pages)} />
                      </CommandItem>
                      {many && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="absolute top-1/2 right-0.5 aria-expanded:bg-transparent -translate-y-1/2 active:-translate-y-1/2! max-md:size-11"
                          aria-label={`${shown ? "Thu gọn" : "Mở"} các trang ${PLATFORM_LABEL[g.platform]}`}
                          aria-expanded={shown}
                          onClick={() => {
                            fold(g.platform, !shown);
                          }}
                        >
                          <ChevronDown className={cn("transition-transform", shown && "rotate-180")} />
                        </Button>
                      )}
                    </div>
                  )}
                  {shown &&
                    g.pages.map((a) => (
                      <CommandItem
                        key={a.id}
                        value={a.id}
                        data-checked={page?.id === a.id}
                        className={cn(ROW, "md:min-h-9", !searching && "pl-6")}
                        onSelect={() => {
                          choose(g.platform, a.id);
                        }}
                      >
                        <span className="relative shrink-0">
                          <PageAvatar page={a} className="size-6" />
                          {searching && (
                            <PlatformIcon
                              platform={g.platform}
                              className="absolute -right-1 -bottom-1 size-3.5 ring-2 ring-popover"
                            />
                          )}
                        </span>
                        <span className="min-w-0 flex-1 truncate" title={a.name}>
                          {a.name}
                        </span>
                        {a.status === "degraded" && <Lost />}
                        <Unread n={unread.get(a.id) ?? 0} />
                      </CommandItem>
                    ))}
                </div>
              );
            })}
          </CommandList>
        </Command>
        <div className="border-t p-1">
          <Button
            variant="ghost"
            className="w-full justify-start px-3 font-normal max-md:h-11"
            disabled={platform === state.defaultPlatform}
            onClick={() => {
              state.makeDefault(platform);
              setOpen(false);
            }}
          >
            <span className="truncate">
              {platform === state.defaultPlatform
                ? `${PLATFORM_LABEL[platform]} đang là mặc định`
                : `Đặt ${PLATFORM_LABEL[platform]} làm mặc định`}
            </span>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function Lost() {
  return <span className="shrink-0 text-xs font-semibold text-st-amber-fg">Mất kết nối</span>;
}
