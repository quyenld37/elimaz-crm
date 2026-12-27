// Màn Cài đặt → Nguồn đơn hàng (docs/plan/cai-dat.md, việc 6): lọc, bảng, thêm, đổi tên, ẩn, hiện lại. Máy chủ chỉ cho
// ẩn, không cho xóa. ID, Người tạo, Ngày tạo khóa: máy chủ chưa trả về.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Eye, EyeOff, MoreHorizontal, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { updateTrafficSource, type TrafficSource } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  ColumnHead,
  ColumnMenu,
  ColumnTable,
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  LockedItem,
  LockedItems,
  PageHeader,
  StatusBadge,
  failToast,
  isConflict,
  patchParams,
  useColumns,
  type ColumnSpec,
} from "../../shared/khung";
import { SourceForm } from "../../shared/SourceForm";
import { sourcesKey, useSourceList } from "../../shared/sources";

type Col = "name" | "status" | "menu";
const COLUMNS: readonly ColumnSpec<Col>[] = [
  { id: "name", label: "Tên", width: 240, flex: true, locked: true },
  { id: "status", label: "Trạng thái", width: 160 },
  { id: "menu", label: "Thao tác", width: 56, locked: true, pin: "end" },
];
const LATER = ["ID", "Người tạo", "Ngày tạo"].map((label) => ({ after: "status" as const, label }));
const STATUS = [
  { id: "tat-ca", name: "Tất cả trạng thái" },
  { id: "dang-dung", name: "Đang dùng" },
  { id: "dang-an", name: "Đang ẩn" },
] as const;

/** So tên không phân biệt hoa thường, không dấu. */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/gu, "d").toLowerCase();

function Status({ s }: { s: TrafficSource }) {
  return <StatusBadge hue={s.active ? "green" : "gray"}>{s.active ? "Đang dùng" : "Đang ẩn"}</StatusBadge>;
}

export function SourceList() {
  const qc = useQueryClient();
  const sources = useSourceList();
  const columns = useColumns("crm.cai-dat.nguon-don", COLUMNS);
  const [sp, setSp] = useSearchParams();
  const status = STATUS.find((s) => s.id === sp.get("trang-thai"))?.id ?? "tat-ca";
  const [text, setText] = useState("");
  /** Popup đang mở: thêm mới ("") hay đổi tên một nguồn (mã). */
  const [form, setForm] = useState<string | null>(null);

  const toggle = useWriteAction((key, b: { id: string; version: number; active: boolean }) =>
    unwrap(
      updateTrafficSource({
        path: { sourceId: b.id },
        body: { version: b.version, active: b.active },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const setActive = async (s: TrafficSource, active: boolean) => {
    const r = await toggle.run({ id: s.id, version: s.version, active });
    await qc.invalidateQueries({ queryKey: sourcesKey });
    if (r.ok) toast.success(active ? `Đã hiện lại nguồn ${s.name}` : `Đã ẩn nguồn ${s.name}`);
    else {
      failToast(
        `Chưa ${active ? "hiện lại" : "ẩn"} được nguồn ${s.name}`,
        isConflict(r.error) ? "Nguồn này vừa đổi ở chỗ khác. Đã tải bản mới, xem lại rồi bấm lại." : r.error,
      );
    }
  };

  const all = sources.data?.items ?? [];
  const rows = all.filter(
    (s) => fold(s.name).includes(fold(text.trim())) && (status === "tat-ca" || s.active === (status === "dang-dung")),
  );
  const pick = (v: string) => {
    setSp(patchParams(sp, { "trang-thai": v === "tat-ca" ? "" : v }), { replace: true });
  };

  const menu = (s: TrafficSource) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="max-md:size-11"
          disabled={toggle.pending}
          aria-label={`Thao tác với ${s.name}`}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuItem
          onSelect={() => {
            setForm(s.id);
          }}
        >
          <Pencil /> Sửa
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void setActive(s, !s.active)}>
          {s.active ? <EyeOff /> : <Eye />} {s.active ? "Ẩn" : "Hiện lại"}
        </DropdownMenuItem>
        <LockedItem text="Xóa" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const cell = (s: TrafficSource, id: Col) => {
    switch (id) {
      case "name":
        return <div className="line-clamp-2 font-semibold break-words">{s.name}</div>;
      case "status":
        return <Status s={s} />;
      case "menu":
        return menu(s);
    }
  };
  const addButton = (
    <Button
      size="lg"
      className="h-10 max-md:h-11"
      disabled={sources.data === undefined || toggle.pending}
      onClick={() => {
        setForm("");
      }}
    >
      <Plus /> Thêm mới
    </Button>
  );

  return (
    <div className="flex max-w-5xl flex-col gap-3 p-4 md:gap-4 md:px-6 md:pt-5">
      <PageHeader title="Nguồn đơn hàng" actions={addButton} />
      <LockedItems items={["Nhập excel", "Xuất dữ liệu"]} />
      <Card className="gap-0 py-0">
        <div className="flex flex-wrap items-center gap-2 p-3">
          <Input
            aria-label="Tên nguồn"
            placeholder="Tìm theo tên"
            autoComplete="off"
            maxLength={80}
            className="h-9 w-full md:w-64"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
          <Select value={status} onValueChange={pick}>
            <SelectTrigger aria-label="Trạng thái" className="w-full data-[size=default]:h-9 md:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <LockedItems items={["Ngày tạo"]} />
          <div className="ml-auto max-md:hidden">
            <ColumnMenu c={columns} later={LATER} />
          </div>
        </div>
        <div className="border-t">
          {sources.data === undefined && sources.isError ? (
            <ErrorBlock error={sources.error} what="danh sách nguồn đơn" onRetry={() => void sources.refetch()} />
          ) : sources.data === undefined ? (
            <div className="p-3">
              <LoadingLines />
            </div>
          ) : all.length === 0 ? (
            <EmptyBlock title="Chưa có nguồn đơn nào" text="Bấm Thêm mới để tạo nguồn đầu tiên." />
          ) : rows.length === 0 ? (
            <EmptyBlock
              title="Không tìm thấy nguồn nào"
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setText("");
                    pick("tat-ca");
                  }}
                >
                  Xóa lọc
                </Button>
              }
            />
          ) : (
            <>
              <div className="max-md:hidden">
                <ColumnTable
                  measure={columns.measure}
                  width={columns.total}
                  head={columns.shown.map((c) => (
                    <ColumnHead key={c.id} col={c} align="px-3">
                      {c.id === "menu" ? <span className="sr-only">{c.label}</span> : c.label}
                    </ColumnHead>
                  ))}
                >
                  <TableBody>
                    {rows.map((s) => (
                      <TableRow key={s.id} className="bg-background">
                        {columns.shown.map((c) => (
                          <TableCell
                            key={c.id}
                            style={c.style}
                            className={cn("border-b px-3 py-2 align-middle whitespace-normal", c.className)}
                          >
                            {cell(s, c.id)}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </ColumnTable>
              </div>
              <ul className="divide-y md:hidden">
                {rows.map((s) => (
                  <li key={s.id} className="flex items-center gap-2 py-1.5 pr-1 pl-3">
                    <div className="min-w-0 flex-1">{cell(s, "name")}</div>
                    <Status s={s} />
                    {menu(s)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </Card>
      {form !== null && (
        <SourceForm
          source={all.find((s) => s.id === form)}
          onClose={() => {
            setForm(null);
          }}
        />
      )}
    </div>
  );
}
