// Danh sách website của shop, mỗi website một thẻ (docs/plan/website.md, việc 1).
import { ChevronRight, Globe, Lock } from "lucide-react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyBlock, ErrorBlock, PageHeader, StatusBadge, formatDateTime } from "../../shared/khung";
import type { Website } from "../../api";
import { useWebsites } from "../../shared/websites";

export function WebsiteList() {
  const sites = useWebsites();
  return (
    <div className="flex flex-col gap-4 p-4 md:gap-6 md:px-6 md:pt-5">
      <PageHeader
        title="Website"
        actions={
          <Button size="lg" className="h-10 max-md:h-11" disabled>
            <Lock aria-label="Đang khóa, sẽ làm sau" /> Thêm website
          </Button>
        }
      />
      {sites.data !== undefined ? (
        sites.data.length === 0 ? (
          <EmptyBlock icon={Globe} title="Chưa có website nào" />
        ) : (
          <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {sites.data.map((s) => (
              <li key={s.id} className="min-w-0">
                <SiteCard site={s} />
              </li>
            ))}
          </ul>
        )
      ) : sites.isError ? (
        <ErrorBlock error={sites.error} what="danh sách website" onRetry={() => void sites.refetch()} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3" role="status" aria-label="Đang tải">
          <Skeleton className="h-40 rounded-xl" />
        </div>
      )}
    </div>
  );
}

function SiteCard({ site }: { site: Website }) {
  return (
    <Card className="h-full gap-0 py-0 hover:border-input">
      <Link
        to={`/website/${encodeURIComponent(site.code)}`}
        className="flex h-full flex-col rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="flex items-center gap-3 p-4">
          <span
            className="grid size-11 shrink-0 place-items-center rounded-xl bg-muted text-foreground-mid"
            aria-hidden
          >
            <Globe className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-base font-semibold">{site.name}</span>
            <span className="block truncate text-muted-foreground">{site.domain}</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </span>
        <span className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-4 py-3">
          {site.blocks.includes("intake") ? (
            <StatusBadge hue={site.paused ? "amber" : "green"}>
              {site.paused ? "Tạm dừng nhận đơn" : "Đang nhận đơn"}
            </StatusBadge>
          ) : (
            <Badge variant="secondary">Không nhận đơn</Badge>
          )}
          <span className="text-xs text-muted-foreground tabular-nums">
            {site.lastSeenAt === undefined
              ? "Chưa kết nối"
              : `Lấy dữ liệu lần cuối: ${formatDateTime(site.lastSeenAt)}`}
          </span>
        </span>
      </Link>
    </Card>
  );
}
