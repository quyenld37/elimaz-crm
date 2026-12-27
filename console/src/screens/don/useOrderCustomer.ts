// Hồ sơ khách của đơn đang mở; thiếu quyền xem khách thì không gửi yêu cầu.
import { useQuery } from "@tanstack/react-query";
import { getCustomer } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { PERM, usePerms } from "../../shared/khung";

export function useOrderCustomer(customerId: string) {
  const { can } = usePerms();
  return useQuery({
    enabled: can(PERM.customerDetail),
    queryKey: queryKey("customer.changed", "detail", customerId),
    queryFn: () => unwrap(getCustomer({ path: { id: customerId } })),
  });
}
