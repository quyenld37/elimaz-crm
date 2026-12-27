import type { PermissionMatrixRow as FnRow } from "../src/api/index.ts";

/** Một dòng của bảng quyền giả: dòng như API trả, cộng khóa và ô tích mặc định như functions.tsv của PQ-3. */
export interface SeedRow extends FnRow {
  key?: string;
  with?: readonly string[];
  /** Loại "Tách quyền", "Có sẵn quyền" ở bảng khớp: phải có khóa. */
  needsKey?: boolean;
  defaultFor: readonly string[];
}
