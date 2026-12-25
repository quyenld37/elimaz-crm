// Các lệnh ghi nhỏ của form khách, mỗi lệnh lưu ngay. Máy chủ trả hồ sơ khách sau khi ghi.
import {
  addCustomerAddress,
  addCustomerIdentity,
  deleteCustomerAddress,
  removeCustomerIdentity,
  updateCustomerAddress,
  type AddressInput,
} from "../../api";
import { unwrap } from "../../app/errors";

export type CustomerOp = { id: string } & (
  | { kind: "add-phone"; value: string }
  | { kind: "remove-phone"; identityId: string }
  | { kind: "add-address"; address: AddressInput; isDefault: boolean }
  | { kind: "edit-address"; addressId: string; version: number; address: AddressInput }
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
