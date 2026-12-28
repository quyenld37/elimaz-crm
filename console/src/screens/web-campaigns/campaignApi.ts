// Gọi API của màn Chiến dịch giảm giá. Mọi truy vấn chung một chủ đề máy chủ báo khi chiến dịch đổi.
import type { QueryClient } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import {
  countWebCampaigns,
  createWebCampaign,
  deleteWebCampaign,
  getWebCampaign,
  getWebCampaignSettings,
  listCampaignTargets,
  listWebCampaigns,
  previewWebCampaign,
  saveWebCampaign,
  setWebCampaignState,
  type DeleteWebCampaignRequest,
  type SetWebCampaignStateRequest,
  type WebCampaignInput,
} from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import type { CampaignTab } from "./campaignRules";

export const CAMPAIGN_TOPIC = "promotion.web_campaign";
export const reloadCampaigns = (qc: QueryClient) => void qc.invalidateQueries({ queryKey: queryKey(CAMPAIGN_TOPIC) });
export const TEXT_CONFLICT = "Người khác vừa sửa chiến dịch này. Đã tải bản mới, xem lại rồi bấm lại.";

const once = (key: string) => ({ "Idempotency-Key": key });

export const listCampaigns = ({ tab, ...rest }: { tab: CampaignTab; q?: string; cursor?: string; limit: number }) =>
  unwrap(listWebCampaigns({ query: { ...rest, ...(tab === "all" ? {} : { status: tab }) } }));
export const countCampaigns = () =>
  unwrap(countWebCampaigns()).then(({ total, ...rest }): Record<CampaignTab, number> => ({ all: total, ...rest }));

/** Một chiến dịch; mở hộp nào cũng đọc bản mới nhất. */
export const useCampaign = (id: string) =>
  useQuery({
    queryKey: queryKey(CAMPAIGN_TOPIC, "detail", id),
    queryFn: () => unwrap(getWebCampaign({ path: { campaignId: id } })),
    refetchOnMount: "always",
  });

/** Mức giảm cao nhất của shop; undefined khi chưa đọc được. */
export const useCap = () =>
  useQuery({
    queryKey: queryKey(CAMPAIGN_TOPIC, "settings"),
    queryFn: () => unwrap(getWebCampaignSettings()),
  }).data?.maxPercent;

export const targetsQuery = (kind: "product" | "category", q: string, limit: number) => ({
  queryKey: queryKey(CAMPAIGN_TOPIC, "targets", kind, q, limit),
  queryFn: () => unwrap(listCampaignTargets({ query: { kind, limit, ...(q === "" ? {} : { q }) } })),
});

export const createCampaign = (body: WebCampaignInput, key: string) =>
  unwrap(createWebCampaign({ body, headers: once(key) }));
export const saveCampaign = (r: { id: string; revision: number; campaign: WebCampaignInput }, key: string) =>
  unwrap(
    saveWebCampaign({
      path: { campaignId: r.id },
      body: { revision: r.revision, campaign: r.campaign },
      headers: once(key),
    }),
  );
export const previewCampaign = (r: { id: string; revision: number }, key: string) =>
  unwrap(previewWebCampaign({ path: { campaignId: r.id }, body: { revision: r.revision }, headers: once(key) }));
export const setCampaignState = ({ id, ...body }: SetWebCampaignStateRequest & { id: string }, key: string) =>
  unwrap(setWebCampaignState({ path: { campaignId: id }, body, headers: once(key) }));
export const deleteCampaign = ({ id, ...body }: DeleteWebCampaignRequest & { id: string }, key: string) =>
  unwrap(deleteWebCampaign({ path: { campaignId: id }, body, headers: once(key) }));
