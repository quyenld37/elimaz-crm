// Khung một website: tên, cột mục bên trái (dưới 1280px là ô chọn trên đầu), phần của mục đang mở bên phải. Rời mục khi
// còn chữ chưa lưu thì useLeaveBlock của mục đó hỏi, vì mỗi mục là một đường link riêng.
import type { ComponentType } from "react";
import { ArrowLeft, Lock } from "lucide-react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyBlock, ErrorBlock, LoadingLines, NoAccess, PageHeader, TEXT_LATER, usePerms } from "../../shared/khung";
import { cn } from "cn";
import { BLOCKS, LATER, blocksOf } from "./blocks";
import { BannerScreen } from "./banners/BannerScreen";
import { CarrierBlock } from "./carriers/CarrierBlock";
import { IntakeBlock } from "./intake/IntakeBlock";
import { KeyBlock } from "./keys/KeyBlock";
import { LookLibrary } from "./looks/LookLibrary";
import { NotLiveBar } from "./NotLiveBar";
import type { Website } from "../../api";
import type { WebsiteBlock } from "./blocks";
import { SettingsBlock } from "./settings/SettingsBlock";
import { useWebsites } from "../../shared/websites";

export interface BlockProps {
  site: Website;
}
/** Màn của từng mục; mục chưa có ở đây hiện có ổ khóa. */
const SCREEN: Readonly<Partial<Record<WebsiteBlock, ComponentType<BlockProps>>>> = {
  banners: BannerScreen,
  looks: LookLibrary,
  carriers: CarrierBlock,
  intake: IntakeBlock,
  settings: SettingsBlock,
  keys: KeyBlock,
};

const pathOf = (site: Website, block: WebsiteBlock) => `/website/${encodeURIComponent(site.code)}/${block}`;
const labelOf = (key: WebsiteBlock) => BLOCKS.find((b) => b.key === key)?.label ?? key;

export function WebsiteShell() {
  const { code, block } = useParams();
  const sites = useWebsites();
  const { can, loaded } = usePerms();
  if (sites.data === undefined || !loaded) {
    return (
      <div className="p-4 md:px-6 md:pt-5">
        {sites.isError ? (
          <ErrorBlock error={sites.error} what="website" onRetry={() => void sites.refetch()} />
        ) : (
          <LoadingLines n={6} />
        )}
      </div>
    );
  }
  const site = sites.data.find((s) => s.code === code);
  if (site === undefined) {
    return (
      <EmptyBlock
        title="Không có website này"
        action={
          <Button asChild variant="outline">
            <Link to="/website">Về danh sách website</Link>
          </Button>
        }
      />
    );
  }
  const blocks = blocksOf(site, can);
  const open = blocks.filter((b) => SCREEN[b] !== undefined);
  const first = open[0];
  if (block === undefined && first !== undefined) return <Navigate to={pathOf(site, first)} replace />;
  const current = open.find((b) => b === block);
  if (block !== undefined && current === undefined) return <NoAccess />;
  return <Shell site={site} open={open} locked={blocks.filter((b) => !open.includes(b))} current={current} />;
}

function Shell({
  site,
  open,
  locked,
  current,
}: {
  site: Website;
  open: readonly WebsiteBlock[];
  locked: readonly WebsiteBlock[];
  current: WebsiteBlock | undefined;
}) {
  const navigate = useNavigate();
  const later = [...locked.map(labelOf), ...LATER];
  const Block = current === undefined ? undefined : SCREEN[current];
  return (
    <div className="flex flex-col gap-4 p-4 md:px-6 md:pt-5">
      <div className="flex items-start gap-2">
        <Button
          asChild
          variant="ghost"
          size="icon-lg"
          className="shrink-0 max-md:size-11"
          aria-label="Về danh sách website"
        >
          <Link to="/website">
            <ArrowLeft />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <PageHeader
            title={site.name}
            sub={
              <span className="inline-flex max-w-full items-center gap-1.5">
                <span className="truncate">{site.domain}</span>
                <Lock className="size-3.5 shrink-0" aria-label="Đổi tên miền: sẽ làm sau" />
              </span>
            }
          />
        </div>
      </div>
      <Select
        value={current ?? ""}
        onValueChange={(v) => {
          const to = open.find((b) => b === v);
          if (to !== undefined) void navigate(pathOf(site, to));
        }}
      >
        <SelectTrigger aria-label="Mục của website" className="w-full data-[size=default]:h-11 xl:hidden">
          <SelectValue placeholder="Chọn mục" />
        </SelectTrigger>
        <SelectContent>
          {open.map((b) => (
            <SelectItem key={b} value={b} className="max-md:min-h-11">
              {labelOf(b)}
            </SelectItem>
          ))}
          <SelectGroup>
            <SelectLabel>{TEXT_LATER}</SelectLabel>
            {later.map((t) => (
              <SelectItem key={t} value={`khoa:${t}`} disabled>
                <Lock className="size-3.5" aria-label="Đang khóa" /> {t}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <div className="flex items-start gap-6">
        <nav aria-label="Mục của website" className="w-44 shrink-0 max-xl:hidden">
          <ul className="flex flex-col gap-0.5">
            {open.map((b) => (
              <li key={b}>
                <Button
                  asChild
                  variant="ghost"
                  className={cn(
                    "h-9 w-full justify-start px-2.5",
                    b === current && "bg-primary-soft font-semibold text-primary-strong hover:bg-primary-soft",
                  )}
                >
                  <Link to={pathOf(site, b)} aria-current={b === current ? "page" : undefined}>
                    {labelOf(b)}
                  </Link>
                </Button>
              </li>
            ))}
            {later.map((t) => (
              <li
                key={t}
                aria-disabled="true"
                className="flex h-8 items-center justify-between gap-2 px-2.5 text-sm text-muted-foreground/70"
              >
                {t}
                <Lock aria-label="Đang khóa" className="size-3.5 shrink-0" />
              </li>
            ))}
          </ul>
          <p className="px-2.5 pt-2 text-xs text-muted-foreground">{TEXT_LATER}</p>
        </nav>
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {site.lastSeenAt === undefined && current !== "keys" && <NotLiveBar />}
          {Block === undefined ? (
            <EmptyBlock icon={Lock} title="Chưa có mục nào mở được" text="Các mục của website này sẽ làm sau." />
          ) : (
            <Block key={site.id} site={site} />
          )}
        </div>
      </div>
    </div>
  );
}
