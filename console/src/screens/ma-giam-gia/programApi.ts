// Gọi API của màn Coupon: gộp mã lẻ (`coupon`) và đợt mã (`batch`) thành một thứ là "chương trình".
import {
  countPromotionPrograms,
  createCoupon,
  createCouponBatch,
  deleteCoupon,
  deleteCouponBatch,
  getPromotionProgram,
  listCoupons,
  listPromotionPrograms,
  updateCoupon,
  updateCouponBatch,
  type Coupon,
  type CouponCodeState,
  type CreateCouponBatchRequest,
  type CreateCouponRequest,
  type PromotionProgram,
  type PromotionProgramDetail,
  type PromotionProgramState,
  type UpdateCouponBatchRequest,
} from "../../api";
import { unwrap } from "../../app/errors";

export type Program = PromotionProgram;
export type ProgramState = PromotionProgramState;
export type ProgramTab = "all" | ProgramState;
export type CodeState = CouponCodeState;
/** Một mã trong đợt. */
export type CodeRow = Coupon;

/** Phần quyết định mã giảm bao nhiêu. `value`: phần trăm tính theo phần vạn (10% = 1000), tiền mặt theo đồng. */
export type Terms = Pick<Program, "discountKind" | "value" | "maxDiscount" | "minSubtotal">;
export type ProgramDetail = Program & Omit<PromotionProgramDetail, "program">;
export type ProgramRef = Pick<Program, "kind" | "id">;

export interface ProgramQuery {
  tab: ProgramTab;
  q?: string;
  code?: string;
  /** Chương trình có hiệu lực trong ngày này, dạng 2026-12-25, giờ Việt Nam. */
  day?: string;
  cursor?: string;
  limit: number;
}
/** Chỉ gửi trường người dùng đổi. `maxDiscount: null`: bỏ mức giảm tối đa. */
export type ProgramPatch = Omit<UpdateCouponBatchRequest, "version">;
export type CreateBody =
  { kind: "coupon"; body: CreateCouponRequest } | { kind: "batch"; body: CreateCouponBatchRequest };

const once = (key: string) => ({ "Idempotency-Key": key });

export const listPrograms = ({ tab, ...rest }: ProgramQuery) =>
  unwrap(listPromotionPrograms({ query: { ...rest, ...(tab === "all" ? {} : { state: tab }) } }));

export const countPrograms = () => unwrap(countPromotionPrograms());

export async function getProgram(p: ProgramRef): Promise<ProgramDetail> {
  const { program, ...more } = await unwrap(getPromotionProgram({ path: { kind: p.kind, programId: p.id } }));
  return { ...program, ...more };
}

export const listCodes = (query: {
  batchId: string;
  q?: string;
  codeState?: CodeState;
  cursor?: string;
  limit: number;
}) => unwrap(listCoupons({ query }));

export async function createProgram(key: string, c: CreateBody): Promise<ProgramRef> {
  const made =
    c.kind === "coupon"
      ? await unwrap(createCoupon({ body: c.body, headers: once(key) }))
      : await unwrap(createCouponBatch({ body: c.body, headers: once(key) }));
  return { kind: c.kind, id: made.id };
}

export async function updateProgram(key: string, p: ProgramRef & { version: number; patch: ProgramPatch }) {
  const body = { version: p.version, ...p.patch };
  await (p.kind === "coupon"
    ? unwrap(updateCoupon({ path: { couponId: p.id }, body, headers: once(key) }))
    : unwrap(updateCouponBatch({ path: { batchId: p.id }, body, headers: once(key) })));
}

export async function deleteProgram(key: string, p: ProgramRef & { version: number }) {
  // Mã lẻ: máy chủ tự khóa dòng và kiểm, không nhận version.
  await (p.kind === "coupon"
    ? unwrap(deleteCoupon({ path: { couponId: p.id }, headers: once(key) }))
    : unwrap(deleteCouponBatch({ path: { batchId: p.id }, query: { version: p.version }, headers: once(key) })));
}
