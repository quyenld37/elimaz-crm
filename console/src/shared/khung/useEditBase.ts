import { useState } from "react";

/** Bản đang sửa của form: đọc mới một lần lúc mở, chỉ đổi khi người dùng bấm tải bản mới, không đổi lúc đang gõ. */
export function useEditBase<T>(q: {
  data: T | undefined;
  isFetchedAfterMount: boolean;
  refetch: () => Promise<{ data: T | undefined }>;
}) {
  const [base, setBase] = useState<T | null>(null);
  if (base === null && q.data !== undefined && q.isFetchedAfterMount) setBase(q.data);
  const reload = async () => {
    const r = await q.refetch();
    if (r.data !== undefined) setBase(r.data);
  };
  return { base, reload };
}
