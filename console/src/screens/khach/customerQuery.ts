// Đọc hồ sơ một khách: popup xem, form sửa, hộp xóa dùng chung một khóa nhớ.
import { getCustomer } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";

export const customerQuery = (id: string) => ({
  queryKey: queryKey("customer.changed", "detail", id),
  meta: { realtimeEntity: id },
  queryFn: () => unwrap(getCustomer({ path: { id } })),
});
