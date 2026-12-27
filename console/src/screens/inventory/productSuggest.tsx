// Phần chung của hai ô tìm sản phẩm (ô Suggest): dòng gợi ý có ảnh, tên, dòng phụ; câu báo khi không có gợi ý.
import type { ReactNode } from "react";
import { Thumb, thumbSrc } from "../../shared/khung";

export function productSuggest<P extends { id: string; name: string; cover?: Parameters<typeof thumbSrc>[0] }>(
  failed: boolean,
  q: string,
  subClass: string,
  sub: (p: P) => ReactNode,
) {
  return {
    empty: failed ? "Chưa tìm được sản phẩm. Thử lại sau." : `Không có sản phẩm nào khớp "${q}".`,
    itemKey: (p: P) => p.id,
    render: (p: P) => (
      <span className="flex w-full items-center gap-3">
        <Thumb src={thumbSrc(p.cover)} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 font-medium">{p.name}</span>
          <span className={subClass}>{sub(p)}</span>
        </span>
      </span>
    ),
  };
}
