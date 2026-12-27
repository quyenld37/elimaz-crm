// API màn Khách mà hợp đồng chưa mô tả đúng; bỏ tệp này khi client sinh lại.
import { client } from "../../api/client.gen";
import type { AddressInput, Customer } from "../../api";
import { unwrap } from "../../app/errors";

/** PQ-6 cho bỏ address.phone khi sửa địa chỉ (giữ số cũ); hợp đồng hiện tại còn bắt buộc. */
export type AddressPatch = Omit<AddressInput, "phone"> & { phone?: string };

export const patchAddress = (key: string, id: string, addressId: string, version: number, address: AddressPatch) =>
  unwrap(
    client.patch<{ 200: Customer }>({
      url: "/api/v1/customers/{id}/addresses/{addressId}",
      path: { id, addressId },
      body: { version, address },
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    }),
  );
