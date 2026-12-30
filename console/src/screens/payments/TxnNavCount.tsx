// Số giao dịch Cần xử lý cạnh mục menu Xác nhận thanh toán.
import { useQuery } from "@tanstack/react-query";
import { queryKey } from "../../app/queryClient";
import { NavCount } from "../../shell/NavCount";
import { countBankTransactions } from "./pendingApi";
import { TXN_TOPIC } from "./txnRules";

export function TxnNavCount() {
  const counts = useQuery({
    queryKey: queryKey(TXN_TOPIC, "counts", {}),
    queryFn: () => countBankTransactions({}),
  });
  return <NavCount n={counts.data?.review ?? 0} />;
}
