// Các mã trong một đợt (Danh sách coupon của Nhanh): bốn trạng thái, tìm mã, chép mã, xem đơn đã dùng.
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Copy, Search, X } from "lucide-react";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import {
  CODE_HUE,
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  LockedItems,
  Pager,
  StatusBadge,
  formatCount,
  pageNav,
  pageRange,
  useDebounced,
  usePerms,
} from "../../shared/khung";
import { RedemptionPopup } from "./RedemptionTable";
import { copyCode } from "./copyCode";
import { listCodes, type CodeRow, type CodeState } from "./pendingApi";
import { PROGRAM_TOPIC } from "./programData";
import { CODE_STATES, CODE_STATE_TEXT } from "./programRules";

const ANY = "all";

export function CodeTable({ batchId, quantity }: { batchId: string; quantity: number }) {
  const phone = useIsMobile();
  const { can } = usePerms();
  const [text, setText] = useState("");
  const [state, setState] = useState<CodeState | null>(null);
  const [size, setSize] = useState("20");
  const [opened, setOpened] = useState<CodeRow | null>(null);
  const q = useDebounced(text.trim());
  const filter = {
    batchId,
    ...(q === "" ? {} : { q }),
    ...(state === null ? {} : { codeState: state }),
    limit: Number(size),
  };
  const filterKey = JSON.stringify(filter);
  const [at, setAt] = useState<{ key: string; cursors: string[] }>({ key: "", cursors: [] });
  const cursors = at.key === filterKey ? at.cursors : [];
  const cursor = cursors.at(-1);
  const query = { ...filter, ...(cursor === undefined ? {} : { cursor }) };
  const list = useQuery({
    queryKey: queryKey(PROGRAM_TOPIC, "codes", query),
    staleTime: 0,
    placeholderData: keepPreviousData,
    queryFn: () => listCodes(query),
  });
  const rows = list.data?.items ?? [];
  const filtered = q !== "" || state !== null;

  const code = (r: CodeRow) => (
    <span className="flex min-w-0 items-center gap-1">
      <span className="font-semibold break-all tabular-nums">{r.code}</span>
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground max-md:size-11"
        aria-label={`Sao chép mã ${r.code}`}
        onClick={() => {
          copyCode(r.code);
        }}
      >
        <Copy />
      </Button>
    </span>
  );
  const badge = (r: CodeRow) => <StatusBadge hue={CODE_HUE[r.codeState]}>{CODE_STATE_TEXT[r.codeState]}</StatusBadge>;
  const uses = (r: CodeRow) =>
    `${formatCount(r.usedCount)}${r.maxUses === undefined ? "" : ` / ${formatCount(r.maxUses)}`}`;
  const order = (r: CodeRow) => (
    <span className="flex flex-wrap items-center gap-x-2">
      {can("order.read") && r.usedOrderId !== undefined && r.usedOrderCode !== undefined && (
        <Link
          to={`/don?ky=all&don=${r.usedOrderId}`}
          className="font-semibold text-primary-strong tabular-nums hover:underline"
        >
          {r.usedOrderCode}
        </Link>
      )}
      <Button
        variant="link"
        className="h-auto p-0 font-normal max-md:min-h-11"
        onClick={() => {
          setOpened(r);
        }}
      >
        Xem lượt dùng
      </Button>
    </span>
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <InputGroup className="h-9 max-md:h-11 sm:w-56">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Tìm mã"
            placeholder="Tìm mã"
            maxLength={32}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
          {text !== "" && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label="Xóa ô Tìm mã"
                onClick={() => {
                  setText("");
                }}
              >
                <X />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
        <Select
          value={state ?? ANY}
          onValueChange={(v) => {
            setState(CODE_STATES.find((s) => s === v) ?? null);
          }}
        >
          <SelectTrigger
            aria-label="Trạng thái mã"
            className="data-[size=default]:h-9 max-md:data-[size=default]:h-11 max-sm:w-full sm:w-44"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Mọi trạng thái</SelectItem>
            {CODE_STATES.map((s) => (
              <SelectItem key={s} value={s}>
                {CODE_STATE_TEXT[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="sm:ml-auto">
          <LockedItems items={["Đổi sang đã tặng", "Hủy mã", "Xuất dữ liệu"]} />
        </div>
      </div>
      {list.data === undefined ? (
        list.isError ? (
          <ErrorBlock error={list.error} what="các mã" onRetry={() => void list.refetch()} />
        ) : (
          <div className="p-4">
            <LoadingLines n={6} />
          </div>
        )
      ) : rows.length === 0 ? (
        <EmptyBlock title="Không có mã nào khớp" text="Bỏ bớt bộ lọc rồi xem lại." />
      ) : (
        <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
          {phone ? (
            <ul className="divide-y divide-input">
              {rows.map((r) => (
                <li key={r.id} className="flex flex-col px-4 py-2">
                  <div className="flex items-center justify-between gap-3">
                    {code(r)}
                    {badge(r)}
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-foreground-mid tabular-nums">Đã dùng {uses(r)}</span>
                    {order(r)}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Table>
              <TableHeader className="bg-muted">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Mã</TableHead>
                  <TableHead className="text-right">Có thể dùng</TableHead>
                  <TableHead className="text-right">Đã sử dụng</TableHead>
                  <TableHead className="text-right">Đã tặng</TableHead>
                  <TableHead className="pl-6">Trạng thái</TableHead>
                  <TableHead className="pr-4">Đơn đã dùng</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id} className="border-input tabular-nums">
                    <TableCell className="py-1.5 pl-4">{code(r)}</TableCell>
                    <TableCell className="text-right">
                      {r.maxUses === undefined ? "Không giới hạn" : formatCount(r.maxUses)}
                    </TableCell>
                    <TableCell className="text-right">{formatCount(r.usedCount)}</TableCell>
                    <TableCell className="text-right">{r.givenAt === undefined ? "0" : "1"}</TableCell>
                    <TableCell className="pl-6">{badge(r)}</TableCell>
                    <TableCell className="pr-4">{order(r)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}
      {rows.length > 0 && (
        <Pager
          {...pageRange(cursors.length, size, rows.length)}
          total={filtered ? undefined : quantity}
          size={size}
          onSize={setSize}
          {...pageNav(cursors, list.isPlaceholderData ? undefined : list.data?.nextCursor, (next) => {
            setAt({ key: filterKey, cursors: next });
          })}
        />
      )}
      {opened !== null && (
        <RedemptionPopup
          row={opened}
          onClose={() => {
            setOpened(null);
          }}
        />
      )}
    </>
  );
}
