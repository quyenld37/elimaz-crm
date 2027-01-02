// Màn Thương hiệu (plan việc 15): bảng, lọc Tên, Mã, Trạng thái; thêm, sửa, xóa.
import { useState } from "react";
import { Award, Ellipsis, Plus } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Brand } from "../../api";
import {
  EmptyBlock,
  ErrorBlock,
  FilterSelect,
  LoadingLines,
  PageHeader,
  StatusBadge,
  formatCount,
  usePerms,
} from "../../shared/khung";
import { usedText } from "./attributeRules";
import { BrandForm } from "./BrandForm";
import { BRAND_STATUS, brandErrorText, filterBrands, removeBrand, useBrands, type BrandFilter } from "./brandQuery";
import { ConfirmDelete } from "./ConfirmDelete";
import { FilterInput } from "./FilterInput";

const NO_FILTER: BrandFilter = { name: "", code: "", status: "" };
const STATUS_OPTIONS = [
  { id: "active", label: BRAND_STATUS.active.label },
  { id: "hidden", label: BRAND_STATUS.hidden.label },
];

export function BrandList() {
  const { can, loaded } = usePerms();
  const canManage = can("catalog.brand.manage");
  const phone = useIsMobile();
  const brands = useBrands();
  const [filter, setFilter] = useState(NO_FILTER);
  /** Form đang mở: bản sửa lấy lúc bấm, thêm mới là {}. */
  const [editing, setEditing] = useState<{ row?: Brand } | null>(null);
  const [deleting, setDeleting] = useState("");

  const all = brands.data ?? [];
  const rows = filterBrands(all, filter);
  const doomed = all.find((b) => b.id === deleting);
  const add = () => {
    setEditing({});
  };
  const onFilter = (change: Partial<typeof filter>) => {
    setFilter((f) => ({ ...f, ...change }));
  };
  const status = (b: Brand) => (
    <StatusBadge hue={BRAND_STATUS[b.status].hue}>{BRAND_STATUS[b.status].label}</StatusBadge>
  );
  const menu = (b: Brand) =>
    canManage && (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="max-md:size-11" aria-label={`Thao tác với ${b.name}`}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          <DropdownMenuItem
            onSelect={() => {
              setEditing({ row: b });
            }}
          >
            Sửa
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              setDeleting(b.id);
            }}
          >
            Xóa
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );

  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Thương hiệu"
        actions={
          loaded &&
          canManage && (
            <Button size="lg" onClick={add}>
              <Plus /> Thêm mới
            </Button>
          )
        }
      />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3">
          <FilterInput
            field="name"
            label="Tên thương hiệu"
            className="basis-40 md:max-w-64"
            filter={filter}
            onFilter={onFilter}
          />
          <FilterInput
            field="code"
            label="Mã thương hiệu"
            className="basis-32 md:max-w-48"
            filter={filter}
            onFilter={onFilter}
          />
          <FilterSelect
            label="Trạng thái"
            value={filter.status}
            options={STATUS_OPTIONS}
            onChange={(v) => {
              setFilter((f) => ({ ...f, status: v }));
            }}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {brands.data === undefined && brands.isError ? (
            <ErrorBlock error={brands.error} what="thương hiệu" onRetry={() => void brands.refetch()} />
          ) : brands.data === undefined || !loaded ? (
            <div className="p-4">
              <LoadingLines n={6} />
            </div>
          ) : all.length === 0 ? (
            <EmptyBlock
              icon={Award}
              title="Chưa có thương hiệu nào"
              text="Thêm thương hiệu rồi chọn ở form sản phẩm."
              action={
                canManage && (
                  <Button variant="outline" onClick={add}>
                    <Plus /> Thêm mới
                  </Button>
                )
              }
            />
          ) : rows.length === 0 ? (
            <EmptyBlock
              title="Không có thương hiệu khớp"
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setFilter(NO_FILTER);
                  }}
                >
                  Xóa lọc
                </Button>
              }
            />
          ) : phone ? (
            <ul className="divide-y">
              {rows.map((b) => (
                <li key={b.id} className="flex items-start gap-2 p-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold break-words">{b.name}</div>
                    {b.code !== "" && <div className="text-xs wrap-anywhere text-foreground-mid">{b.code}</div>}
                    <div className="text-xs text-foreground-mid tabular-nums">
                      {formatCount(b.productCount)} sản phẩm · Thứ tự {b.position}
                    </div>
                    {b.note !== "" && <div className="text-xs break-words text-foreground-mid">{b.note}</div>}
                  </div>
                  {status(b)}
                  {menu(b)}
                </li>
              ))}
            </ul>
          ) : (
            <Table>
              <TableHeader className="bg-muted">
                <TableRow>
                  <TableHead className="pl-4">Tên</TableHead>
                  <TableHead>Mã</TableHead>
                  <TableHead className="text-right">Số SP</TableHead>
                  <TableHead className="text-right">Thứ tự</TableHead>
                  <TableHead>Ghi chú</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  {canManage && (
                    <TableHead className="w-12">
                      <span className="sr-only">Thao tác dòng</span>
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell className="pl-4 font-semibold whitespace-normal">{b.name}</TableCell>
                    <TableCell>{b.code === "" ? "—" : b.code}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(b.productCount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{b.position}</TableCell>
                    <TableCell className="max-w-96 whitespace-normal">{b.note === "" ? "—" : b.note}</TableCell>
                    <TableCell>{status(b)}</TableCell>
                    {canManage && <TableCell>{menu(b)}</TableCell>}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </Card>
      {doomed !== undefined && (
        <ConfirmDelete
          title="Xóa thương hiệu?"
          text={doomed.name}
          confirm="Xóa thương hiệu"
          warning="Xóa rồi không lấy lại được."
          blocked={doomed.productCount > 0 ? usedText(doomed.productCount) : undefined}
          target={{ id: doomed.id, version: doomed.version }}
          send={removeBrand}
          errorText={brandErrorText}
          done={`Đã xóa thương hiệu ${doomed.name}`}
          onClose={() => {
            setDeleting("");
          }}
        />
      )}
      {editing !== null && (
        <BrandForm
          brand={editing.row}
          onClose={() => {
            setEditing(null);
          }}
          onSaved={() => {
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
