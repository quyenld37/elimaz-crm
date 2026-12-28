// Số cạnh mục Chăm sóc khách hàng của menu: việc quá hạn cộng hôm nay. Chưa đọc được thì không vẽ số.
import { NavCount } from "../../../shell/NavCount";
import { useCareCounts } from "./useCare";

export function CareNavCount() {
  const c = useCareCounts().data;
  return c === undefined ? null : <NavCount n={c.overdue + c.today} late={c.overdue} />;
}
