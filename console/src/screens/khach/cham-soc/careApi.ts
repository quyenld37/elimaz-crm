// Lời gọi dữ liệu của Chăm sóc khách. API chưa có: đang gọi máy chủ giả (qa/fakeChamSoc.ts, chỉ chạy ở npm run dev:gia).
// Khi nối API thì thay từng hàm bằng client sinh cùng tên, màn không đổi.
import { client } from "../../../api/client.gen";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import type {
  CareContact,
  CareCounts,
  CareKind,
  CareMethod,
  CareProfile,
  CareReason,
  CareResult,
  CareResultInput,
  CareResultSaved,
  CareRule,
  CareRuleInput,
  CareRuleKey,
  CareRules,
  CareTask,
  CareTaskDetail,
  CareTaskList,
} from "./careTypes";

const TOPIC = "customer.care";
export const careKey = (...parts: unknown[]) => queryKey(TOPIC, ...parts);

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

export interface TaskQuery {
  kind?: CareKind;
  /** Người làm gần nhất. */
  by?: string;
  q?: string;
  limit: number;
  cursor?: string;
}
export const listCareTasks = (query: TaskQuery) => read<CareTaskList>("/tasks", { ...query });
export const countCareTasks = () => read<CareCounts>("/tasks/count");
export const getCareTask = (id: string) => read<CareTaskDetail>(`/tasks/${id}`);
/** Người đã từng làm việc chăm sóc, cho ô lọc. */
export const listCareStaff = () => read<{ items: { id: string; name: string }[] }>("/staff");
export interface NewTask {
  customerId: string;
  kind: CareKind;
  /** Hạn: ngày Việt Nam, "2026-12-29". */
  dueDay: string;
  note?: string;
}
export const createCareTask = (key: string, body: NewTask) => send<CareTask>("/tasks", key, body);
export const recordCareResult = (key: string, body: CareResultInput) => send<CareResultSaved>("/results", key, body);
export const editCareResult = (key: string, body: CareResultInput & { id: string }) =>
  send<CareResultSaved>("/results/edit", key, body);

export interface HistoryQuery {
  customerId?: string;
  /** ID khách, như KH1024. */
  code?: string;
  phone?: string;
  contact?: CareContact;
  method?: CareMethod;
  reasonId?: string;
  createdFrom?: string;
  createdTo?: string;
  limit: number;
  cursor?: string;
}
export const listCareHistory = (query: HistoryQuery) =>
  read<{ items: CareResult[]; nextCursor?: string }>("/history", { ...query });

export const listCareRules = () => read<CareRules>("/rules");
export const updateCareRule = (key: string, body: CareRuleInput) => send<CareRule>("/rules", key, body);
export const setCareWeeklyMax = (key: string, body: { weeklyMax: number }) => send<CareRules>("/weekly-max", key, body);
/** Ước số việc mỗi tuần theo 30 ngày qua. */
export const previewCareRule = (key: CareRuleKey, days: number) =>
  read<{ perWeek: number }>("/rules/preview", { key, days });

export const listCareReasons = () => read<{ items: CareReason[] }>("/reasons");
export const saveCareReason = (key: string, body: Omit<CareReason, "id"> & { id?: string }) =>
  send<CareReason>("/reasons", key, body);
export const orderCareReasons = (key: string, body: { ids: string[] }) =>
  send<{ items: CareReason[] }>("/reasons/order", key, body);

export const getCareProfile = (customerId: string) => read<CareProfile>(`/customers/${customerId}`);
export const setCareFlags = (key: string, body: { customerId: string; doNotContact: boolean; noAds: boolean }) =>
  send<CareProfile>("/flags", key, body);
