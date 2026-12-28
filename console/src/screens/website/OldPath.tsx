// Đường của năm màn Website cũ: mở mục cùng việc của website đầu tiên có mục đó.
import { Navigate } from "react-router";
import { LoadingLines } from "../../shared/khung";
import type { WebsiteBlock } from "./blocks";
import { useWebsites } from "../../shared/websites";

export function OldPath({ block }: { block: WebsiteBlock }) {
  const sites = useWebsites();
  if (sites.isPending) return <LoadingLines />;
  const site = sites.data?.find((s) => s.blocks.includes(block));
  return (
    <Navigate to={site === undefined ? "/website" : `/website/${encodeURIComponent(site.code)}/${block}`} replace />
  );
}
