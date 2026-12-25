// Chỗ màn Coupon cần mà máy chủ chưa có (docs/plan/ky-thuat/khuyen-mai-may-chu.md, KM-1 đến KM-3). Có rồi thì sinh lại
// client và xóa tệp này. Ngoài các đường ở plan, màn còn cần hai điều: chọn trạng thái ngay lúc tạo (`status` ở cả mã lẻ và
// đợt), và bỏ mức giảm tối đa của mã lẻ (`maxDiscount: null`).
import type {
  Coupon,
  CouponBatch,
  CouponBatchPurpose,
  CouponStatus,
  CreateCouponRequest,
  DiscountKind,
  UpdateCouponRequest,
} from "../../api";
import { client } from "../../api/client.gen";
import { unwrap } from "../../app/errors";

export type ProgramState = "running" | "upcoming" | "disabled" | "ended";
export type ProgramTab = "all" | ProgramState;
export type CodeState = "new" | "used" | "cancelled" | "given";

/** Phần quyết định mã giảm bao nhiêu. `value`: phần trăm tính theo phần vạn (10% = 1000), tiền mặt theo đồng. */
export interface Terms {
  discountKind: DiscountKind;
  value: number;
  maxDiscount: number | null;
  minSubtotal: number;
}

/** Một dòng của danh sách: một mã lẻ, hoặc một đợt nhiều mã. */
export interface Program extends Terms {
  kind: "coupon" | "batch";
  id: string;
  name: string;
  /** Mã lẻ mới có. */
  code: string | null;
  prefix: string;
  codeLength: number;
  purpose: CouponBatchPurpose;
  quantity: number;
  usedCount: number;
  givenCount: number;
  validFrom: string;
  /** Mốc hết hạn, không tính chính nó: hết ngày 31/12 là 0 giờ ngày 01/01. */
  validTo: string;
  status: CouponStatus;
  /** Tab chứa chương trình, máy chủ tính cùng điều kiện với số đếm. */
  state: ProgramState;
  nearlyUsedUp: boolean;
  /** Số lần dùng của mỗi mã; null: không giới hạn. */
  maxUses: number | null;
  version: number;
}
export interface ProgramDetail extends Program {
  remainingUses: number | null;
  revenue: number;
  /** Đã có người dùng: chỉ đổi được tên, hạn cuối, số lần sử dụng, trạng thái. */
  lockedAfterUse: boolean;
}
export type ProgramRef = Pick<Program, "kind" | "id">;

/** Một mã trong đợt. */
export type CodeRow = Coupon & { codeState: CodeState };

export interface ProgramQuery {
  tab: ProgramTab;
  q?: string;
  code?: string;
  /** Chương trình có hiệu lực trong ngày này, dạng 2026-12-25, giờ Việt Nam. */
  day?: string;
  cursor?: string;
  limit: number;
}

export interface BatchBody extends Terms {
  name: string;
  prefix?: string;
  quantity?: number;
  codes?: string[];
  validFrom: string;
  validTo: string;
  maxUses: number;
  status?: CouponStatus;
}
export type CouponBody = CreateCouponRequest & { status?: CouponStatus };
/** Chỉ gửi trường người dùng đổi. */
export type ProgramPatch = Omit<UpdateCouponRequest, "version" | "maxDiscount"> & { maxDiscount?: number | null };

const json = (key: string) => ({ "Content-Type": "application/json", "Idempotency-Key": key });

export const listPrograms = ({ tab, ...rest }: ProgramQuery) =>
  unwrap(
    client.get<{ 200: { items: Program[]; nextCursor?: string } }>({
      url: "/api/v1/promotion/programs",
      query: { ...rest, ...(tab === "all" ? {} : { state: tab }) },
    }),
  );

export const countPrograms = () =>
  unwrap(client.get<{ 200: Record<ProgramTab, number> }>({ url: "/api/v1/promotion/programs/counts" }));

export const getProgram = (p: ProgramRef) =>
  unwrap(
    client.get<{ 200: ProgramDetail }>({
      url: "/api/v1/promotion/programs/{kind}/{id}",
      path: { kind: p.kind, id: p.id },
    }),
  );

export const listCodes = (query: {
  batchId: string;
  q?: string;
  codeState?: CodeState;
  cursor?: string;
  limit: number;
}) => unwrap(client.get<{ 200: { items: CodeRow[]; nextCursor?: string } }>({ url: "/api/v1/coupons", query }));

export type CreateBody = { kind: "coupon"; body: CouponBody } | { kind: "batch"; body: BatchBody };

export async function createProgram(key: string, c: CreateBody): Promise<ProgramRef> {
  const made =
    c.kind === "coupon"
      ? await unwrap(client.post<{ 201: Coupon }>({ url: "/api/v1/coupons", body: c.body, headers: json(key) }))
      : await unwrap(
          client.post<{ 201: CouponBatch }>({ url: "/api/v1/coupon-batches", body: c.body, headers: json(key) }),
        );
  return { kind: c.kind, id: made.id };
}

const URL_OF = { coupon: "/api/v1/coupons/{id}", batch: "/api/v1/coupon-batches/{id}" } as const;

export const updateProgram = (key: string, p: ProgramRef & { version: number; patch: ProgramPatch }) =>
  unwrap(
    client.patch<{ 200: { id: string } }>({
      url: URL_OF[p.kind],
      path: { id: p.id },
      body: { version: p.version, ...p.patch },
      headers: json(key),
    }),
  );

export const deleteProgram = (key: string, p: ProgramRef & { version: number }) =>
  unwrap(
    client.delete<{ 204: undefined }>({
      url: URL_OF[p.kind],
      path: { id: p.id },
      // Mã lẻ: máy chủ tự khóa dòng và kiểm, không nhận version.
      ...(p.kind === "batch" ? { query: { version: p.version } } : {}),
      headers: { "Idempotency-Key": key },
    }),
  );
