// Chỗ màn Cài đặt đơn cần mà API chưa có (plan docs/plan/ky-thuat/cai-dat-may-chu.md, PR CD-2). PR đó gộp xong thì thay
// bằng client sinh rồi xóa tệp này. pickShippingFee nằm ở shared/shippingFee.ts vì form đơn cũng gọi.
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";

export { pickShippingFee, type FeePick } from "../../shared/shippingFee";

export interface FeeRule {
  id: string;
  name: string;
  priority: number;
  active: boolean;
  startsOn: string;
  endsOn: string | null;
  valueFrom: number | null;
  valueTo: number | null;
  qtyFrom: number | null;
  qtyTo: number | null;
  weightFrom: number | null;
  weightTo: number | null;
  provinceCodes: string[];
  wardCodes: string[];
  fee: number;
  version: number;
  /** Tên các xã trong wardCodes: danh mục chỉ tra được xã theo tỉnh nên máy chủ cần trả kèm. */
  wards?: { code: string; name: string }[];
}

export type FeeRuleBody = Omit<FeeRule, "id" | "version" | "wards">;

const RULES = "/api/v1/settings/shipping-fee-rules";

export const listFeeRules = async (): Promise<FeeRule[]> =>
  (await unwrap(client.get<{ 200: { items: FeeRule[] } }>({ url: RULES }))).items;

/** Không có `id`: thêm mới (Copy cũng vậy). */
export const saveFeeRule = (key: string, { id, ...body }: FeeRuleBody & { id?: string; version?: number }) => {
  const headers = { "Content-Type": "application/json", "Idempotency-Key": key };
  return unwrap(
    id === undefined
      ? client.post<{ 200: FeeRule }>({ url: RULES, body, headers })
      : client.put<{ 200: FeeRule }>({ url: `${RULES}/{id}`, path: { id }, body, headers }),
  );
};

export const deleteFeeRule = (key: string, id: string, version: number) =>
  unwrap(
    client.delete<{ 204: undefined }>({
      url: `${RULES}/{id}`,
      path: { id },
      query: { version },
      headers: { "Idempotency-Key": key },
    }),
  );
