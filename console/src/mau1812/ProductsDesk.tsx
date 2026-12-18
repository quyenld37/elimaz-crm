// Trang "Sản phẩm" theo khung danh sách – chi tiết (Task 715, chủ shop 18/12): bảng rộng (ProductWide) → bấm một sản
// phẩm thì bảng thu thành cột trái, form sửa (ProductEditor) mở bên phải; sửa hàng loạt mở hộp ngay trên bảng.
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { SP_LIST, type TrangThai } from "./data";
import { ListDetail, useOpenRow } from "./ListDetail";
import { ProductWide, Stock, Thumb, spId } from "./ProductListScreen";
import { ProductEditor } from "./ProductScreen";

const ROWS = SP_LIST.map((p, i) => ({ ...p, id: spId(p, i), i }));

export function ProductsDesk({ tt, start }: { tt: TrangThai; start: "bang" | "mo" | "hangloat" }) {
  const [openId, setOpen] = useOpenRow(start === "mo" ? (ROWS[0]?.id ?? null) : null);
  return (
    <ListDetail
      rows={ROWS}
      rowId={(p) => p.id}
      openId={openId}
      onOpen={setOpen}
      noun="Sản phẩm"
      wide={<ProductWide bulk={start === "hangloat"} />}
      compactHead={
        <div className="flex flex-col gap-2 border-b p-3">
          <h2 className="text-lg font-semibold">Sản phẩm</h2>
          <InputGroup className="h-ctl">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput placeholder="Tên, SKU, mã vạch" />
          </InputGroup>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Badge variant="secondary">Tất cả · 412</Badge>
            giữ nguyên bộ lọc của bảng
          </div>
        </div>
      }
      compactRow={(p) => (
        <div className="flex gap-2.5 px-3 py-2.5 text-sm">
          <Thumb i={p.i} />
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{p.name}</div>
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="font-mono">{p.sku}</span>
              <Stock n={p.stock} />
            </div>
          </div>
        </div>
      )}
      detail={(p) => <ProductEditor huong="c" tt={tt} name={p.name} sku={p.sku} />}
    />
  );
}
