// Lời gọi dữ liệu của đợt 2. API chưa có: đang gọi máy chủ giả (qa/fakeChamSocNhom.ts, chỉ chạy ở npm run dev:gia).
// Khi nối API thì thay từng hàm bằng client sinh cùng tên, màn không đổi.
import { client } from "../../../api/client.gen";
import { unwrap } from "../../../app/errors";
import type { TagCondition } from "../../../api";
import type {
  CareGroup,
  CareReport,
  GiftInput,
  GiftPreview,
  GroupInput,
  ReportRow,
  Wait,
  WaitStatus,
} from "./nextRules";

/** Đợt 2 chưa có API: chỉ mở ở bản dữ liệu giả, bản thật còn khóa. Nối API xong thì bỏ. */
export const NEXT_OPEN = import.meta.env.MODE === "gia";

const BASE = "/api/v1/gia/cham-soc";
const read = <T>(path: string, query: Record<string, unknown> = {}) =>
  unwrap(client.get<{ 200: T }>({ url: `${BASE}${path}`, query }));
const send = <T>(path: string, key: string, body: object) =>
  unwrap(
    client.post<{ 200: T }>({
      url: `${BASE}${path}`,
      body,
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );

export const listCareGroups = () => read<{ items: CareGroup[] }>("/groups");
export const previewCareGroup = (conditions: readonly TagCondition[]) =>
  read<{ customerCount: number }>("/group-preview", { conditions: JSON.stringify(conditions) });
export const saveCareGroup = (key: string, { id, ...body }: GroupInput & { id?: string }) =>
  send<CareGroup>(id === undefined ? "/groups" : `/groups/${id}`, key, body);
export const deleteCareGroup = (key: string, { id }: { id: string }) =>
  send<{ id: string }>(`/groups/${id}/delete`, key, {});

export const previewGift = (id: string) => read<GiftPreview>(`/groups/${id}/gift`);
export const giveCodes = (key: string, { id, ...body }: GiftInput & { id: string }) =>
  send<GiftPreview>(`/groups/${id}/gift`, key, body);

export interface WaitQuery {
  status?: WaitStatus;
  q?: string;
  limit: number;
  cursor?: string;
}
export const listWaits = (query: WaitQuery) => read<{ items: Wait[]; nextCursor?: string }>("/waits", { ...query });
export const createWait = (key: string, body: { customerId: string; variantId: string }) =>
  send<Wait>("/waits", key, body);
export const cancelWait = (key: string, { id }: { id: string }) => send<{ id: string }>(`/waits/${id}/cancel`, key, {});

export const getCareReport = (days: number) => read<CareReport>("/report", { days });
/** `metric`: "total", "late", "missed", "unhappy:<mẫu>", "rebuy:<kịch bản>". */
export const listReportRows = (days: number, metric: string) =>
  read<{ items: ReportRow[] }>("/report/rows", { days, metric });
