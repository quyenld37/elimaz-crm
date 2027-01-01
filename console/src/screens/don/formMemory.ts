// Ngăn nhớ của form đơn đặt trong khung Hộp chat: form bị tháo ra (đổi hội thoại, đóng ngăn kéo) rồi dựng lại vẫn đúng
// chữ đang gõ, đúng lệnh đang chạy và khóa chống trùng. Chỉ ở bộ nhớ, không ghi xuống máy.
import { createOrder, type CreateOrderRequest, type Order, type ShippingFeePick } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { newWriteSlot } from "../../app/idempotency";
import type { OrderBox } from "../../shared/khung";
import type { AddressInput, PickedCustomer } from "../len-don/orderRules";
import type { Discount, EditLine } from "./formRules";
import type { Act } from "./orderActions";
import type { RawParcel } from "./parcelDraft";

/** Mọi ô của form. */
export interface FormKept {
  customer: PickedCustomer;
  address: AddressInput;
  /** SĐT, tên đang có của khách; `orderId`: SĐT đó là số người nhận của đơn này. */
  base: { phone: string; name: string; orderId?: string | undefined };
  filledFor: string;
  lines: readonly EditLine[];
  nextKey: number;
  orderDiscount: Discount;
  deposit: string;
  bank: string;
  couponText: string;
  coupon: string;
  pointsText: string;
  typedFee: string;
  feeTouched: boolean;
  appliedPick: ShippingFeePick | undefined;
  sourceId: string;
  careBy: string;
  printNote: string;
  staffNote: string;
  parcel: RawParcel;
  /** Trạng thái đã chọn; "": theo mặc định. */
  target: string;
  tried: boolean;
}

/** `changed`: đơn đã có từ lần bấm trước, nội dung sửa sau đó chưa vào đơn. */
export interface Created {
  order: Order;
  changed: boolean;
}

const send = (key: string, body: CreateOrderRequest) =>
  unwrap(createOrder({ body, headers: { "Idempotency-Key": key } }));

export class FormMemory {
  kept: FormKept | undefined;
  readonly create = newWriteSlot<CreateOrderRequest, Created>();
  readonly act = newWriteSlot<Act, Order>();
  readonly note = newWriteSlot<{ id: string; body: string }, unknown>();
  /** Các thân đã gửi bằng khóa đang dùng. */
  private sent: { key: string; bodies: CreateOrderRequest[] } = { key: "", bodies: [] };

  keep(f: FormKept) {
    this.kept = f;
  }

  /**
   * Tạo đơn đúng một lần kể cả khi lần trước mất mạng rồi nhân viên sửa thêm: gửi thân mới bằng khóa cũ, máy chủ đã có đơn
   * thì báo idempotency_key_reused, khi đó gửi lại đúng thân cũ để nhận lại đơn đó.
   */
  async post(key: string, body: CreateOrderRequest): Promise<Created> {
    if (this.sent.key !== key) this.sent = { key, bodies: [] };
    const same = (x: CreateOrderRequest) => JSON.stringify(x) === JSON.stringify(body);
    const older = this.sent.bodies.filter((x) => !same(x));
    this.sent.bodies = [...older, body];
    try {
      return { order: await send(key, body), changed: false };
    } catch (e) {
      if (!isReused(e)) throw e;
      for (const old of older.reverse()) {
        try {
          return { order: await send(key, old), changed: true };
        } catch (again) {
          if (!isReused(again)) throw again;
        }
      }
      throw e;
    }
  }
}

const isReused = (e: unknown) => e instanceof ApiError && e.code === "idempotency_key_reused";

export function memoryOf(box: OrderBox): FormMemory {
  if (box.content instanceof FormMemory) return box.content;
  const m = new FormMemory();
  box.content = m;
  return m;
}
