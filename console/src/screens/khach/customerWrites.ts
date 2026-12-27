// Các lệnh ghi nhỏ của form khách, mỗi lệnh lưu ngay. Máy chủ trả hồ sơ khách sau khi ghi.
import {
  addCustomerAddress,
  addCustomerIdentity,
  deleteCustomerAddress,
  removeCustomerIdentity,
  updateCustomerAddress,
  type AddressInput,
  type AddressPatch,
} from "../../api";
import { unwrap } from "../../app/errors";
import { isConflict, failToast as toastFail } from "../../shared/khung";

export type CustomerOp = { id: string } & (
  | { kind: "add-phone"; value: string }
  | { kind: "remove-phone"; identityId: string }
  | { kind: "add-address"; address: AddressInput; isDefault: boolean }
  | { kind: "edit-address"; addressId: string; version: number; address: AddressPatch }
  | { kind: "default-address"; addressId: string; version: number }
  | { kind: "delete-address"; addressId: string }
);

export function sendCustomerOp(key: string, op: CustomerOp) {
  const headers = { "Idempotency-Key": key };
  const { id } = op;
  switch (op.kind) {
    case "add-phone":
      return unwrap(addCustomerIdentity({ path: { id }, body: { kind: "phone", value: op.value }, headers }));
    case "remove-phone":
      return unwrap(removeCustomerIdentity({ path: { id, identityId: op.identityId }, headers }));
    case "add-address":
      return unwrap(
        addCustomerAddress({ path: { id }, body: { address: op.address, isDefault: op.isDefault }, headers }),
      );
    case "edit-address":
      return unwrap(
        updateCustomerAddress({
          path: { id, addressId: op.addressId },
          body: { version: op.version, address: op.address },
          headers,
        }),
      );
    case "default-address":
      return unwrap(
        updateCustomerAddress({
          path: { id, addressId: op.addressId },
          body: { version: op.version, isDefault: true },
          headers,
        }),
      );
    case "delete-address":
      return unwrap(deleteCustomerAddress({ path: { id, addressId: op.addressId }, headers }));
  }
}

/** Màn tự tải bản mới khi người khác vừa sửa, nên câu này không bảo tải lại trang. */
const TEXT_CONFLICT = "Người khác vừa sửa khách này. Xem lại bản mới rồi bấm lại.";

/** Câu báo trong hộp khi ghi hỏng. */
export const failText = (w: { error: unknown; message: string | null }) =>
  isConflict(w.error) ? TEXT_CONFLICT : w.message;

/** Như failToast của khung; khách vừa đổi ở chỗ khác có câu riêng. */
export function failToast(title: string, why: unknown) {
  toastFail(title, isConflict(why) ? TEXT_CONFLICT : why);
}
