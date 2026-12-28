// Lời gọi API của Chăm sóc khách, lỗi đã đổi thành ApiError. Lệnh ghi nhận khóa chống trùng của useWriteAction.
import * as api from "../../../api";
import type {
  CareFlagsRequest,
  CareReasonOrderRequest,
  CareReasonRequest,
  CareResultRequest,
  CareRuleKey,
  CareRuleRequest,
  CareWeeklyMaxRequest,
  CreateCareTaskData,
  ListCareHistoryData,
  ListCareTasksData,
} from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";

const TOPIC = "customer.care";
export const careKey = (...parts: unknown[]) => queryKey(TOPIC, ...parts);
const idem = (key: string) => ({ "Idempotency-Key": key });

export const listCareTasks = (query: NonNullable<ListCareTasksData["query"]>) => unwrap(api.listCareTasks({ query }));
export const countCareTasks = () => unwrap(api.countCareTasks());
export const getCareTask = (id: string) => unwrap(api.getCareTask({ path: { id } }));
/** Báo "tôi đang mở việc này" cho người khác thấy; mỗi nhịp là một yêu cầu mới nên khóa mới. */
export const touchCareTask = (id: string) =>
  unwrap(api.touchCareTask({ path: { id }, headers: idem(crypto.randomUUID()) }));
/** Người đã từng làm việc chăm sóc, cho ô lọc. */
export const listCareStaff = () => unwrap(api.listCareStaff());
export const createCareTask = (key: string, body: CreateCareTaskData["body"]) =>
  unwrap(api.createCareTask({ body, headers: idem(key) }));
export const recordCareResult = (key: string, body: CareResultRequest) =>
  unwrap(api.recordCareResult({ body, headers: idem(key) }));
export const editCareResult = (key: string, { id, ...body }: CareResultRequest & { id: string }) =>
  unwrap(api.editCareResult({ path: { id }, body, headers: idem(key) }));

export const listCareHistory = (query: NonNullable<ListCareHistoryData["query"]>) =>
  unwrap(api.listCareHistory({ query }));

export const listCareRules = () => unwrap(api.listCareRules());
export const updateCareRule = (key: string, { rule, ...body }: CareRuleRequest & { rule: CareRuleKey }) =>
  unwrap(api.updateCareRule({ path: { key: rule }, body, headers: idem(key) }));
export const setCareWeeklyMax = (key: string, body: CareWeeklyMaxRequest) =>
  unwrap(api.setCareWeeklyMax({ body, headers: idem(key) }));
/** Ước số việc mỗi tuần theo 30 ngày qua. */
export const previewCareRule = (key: CareRuleKey, days: number) =>
  unwrap(api.previewCareRule({ path: { key }, query: { days } }));

export const listCareReasons = () => unwrap(api.listCareReasons());
export const saveCareReason = (key: string, { id, ...body }: CareReasonRequest & { id?: string }) =>
  unwrap(
    id === undefined
      ? api.createCareReason({ body, headers: idem(key) })
      : api.updateCareReason({ path: { id }, body, headers: idem(key) }),
  );
export const orderCareReasons = (key: string, body: CareReasonOrderRequest) =>
  unwrap(api.orderCareReasons({ body, headers: idem(key) }));

export const getCareProfile = (id: string) => unwrap(api.getCareProfile({ path: { id } }));
export const setCareFlags = (key: string, { customerId, ...body }: CareFlagsRequest & { customerId: string }) =>
  unwrap(api.setCareFlags({ path: { id: customerId }, body, headers: idem(key) }));
