// Danh sách trang chat của shop, kèm tính năng từng kênh; màn Kênh kết nối dùng chung bộ nhớ này.
import { queryOptions } from "@tanstack/react-query";
import { listChannelAccounts } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";

export const accountsQuery = queryOptions({
  queryKey: queryKey("channel.accounts"),
  queryFn: () => unwrap(listChannelAccounts()),
});
