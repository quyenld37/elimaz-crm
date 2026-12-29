// Lịch sử chăm sóc (việc 4): cả shop, hoặc một khách khi có `customerId` (tab trong hồ sơ khách). Lọc và cột như Nhanh.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { History } from "lucide-react";
import { useNow } from "../../../app/useNow";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "cn";
import {
  ColumnMenu,
  EmptyBlock,
  ErrorBlock,
  FilterSelect,
  ListPager,
  LockedMenu,
  OpenItem,
  OpenTable,
  RANGES,
  RANGE_TEXT,
  SearchBox,
  TableLoading,
  formatDateTime,
  rangeQuery,
  useColumns,
  useCursors,
  useDebounced,
  usePerms,
  vnMidnight,
  type ColumnSpec,
} from "../../../shared/khung";
import { careKey, listCareHistory } from "./careApi";
import { ContactBadge, Phone, Reason } from "./careParts";
import { CONTACTS, CONTACT_TEXT, KIND_TEXT, METHODS, METHOD_TEXT } from "./careRules";
import type { CareResult } from "../../../api";
import { ResultPopup } from "./ResultPopup";
import { useCareReasons } from "./useCare";

type ColumnId = "customer" | "at" | "contact" | "method" | "detail" | "note" | "by";
const COLUMNS: readonly ColumnSpec<ColumnId>[] = [
  { id: "at", label: "Ngày", width: 124, locked: true, pin: "start" },
  { id: "customer", label: "Khách hàng", width: 200, locked: true },
  { id: "contact", label: "Hành động", width: 176 },
  { id: "method", label: "Hình thức", width: 116 },
  { id: "detail", label: "Chi tiết", width: 200 },
  { id: "note", label: "Mô tả", width: 200, flex: true },
  { id: "by", label: "Người tạo", width: 112 },
];
const ONE_COLUMNS = COLUMNS.filter((c) => c.id !== "customer");
const ALIGN: Partial<Record<ColumnId, string>> = { at: "pl-4" };

const detailText = (r: CareResult) =>
  [r.kind === undefined ? "Ghi từ hồ sơ khách" : KIND_TEXT[r.kind], r.orderCode]
    .filter((x) => x !== undefined)
    .join(" · ");

function Cell({
  id,
  r,
  onOpen,
  seeCustomer,
}: {
  id: ColumnId;
  r: CareResult;
  onOpen: () => void;
  seeCustomer: boolean;
}) {
  switch (id) {
    case "at":
      return (
        <Button variant="link" className="h-auto p-0 font-normal text-foreground tabular-nums" onClick={onOpen}>
          {formatDateTime(r.at)}
        </Button>
      );
    case "customer":
      return <Customer r={r} link={seeCustomer} />;
    case "contact":
      return <ContactBadge contact={r.contact} method={r.method} />;
    case "method":
      return METHOD_TEXT[r.method];
    case "detail":
      return (
        <div className="flex flex-col">
          <Reason r={r} />
          <span className="text-xs text-foreground-mid tabular-nums">{detailText(r)}</span>
        </div>
      );
    case "note":
      return <span className="line-clamp-2">{r.note ?? <span className="text-foreground-mid">–</span>}</span>;
    case "by":
      return r.byName;
  }
}

function Customer({ r, link }: { r: CareResult; link: boolean }) {
  return (
    <div className="min-w-0">
      {link ? (
        <Link to={`/khach?khach=${r.customer.id}&the=cham-soc`} className="line-clamp-2 font-semibold hover:underline">
          {r.customer.name}
        </Link>
      ) : (
        <span className="line-clamp-2 font-semibold">{r.customer.name}</span>
      )}
      <Phone c={r.customer} />
    </div>
  );
}

const NONE = { range: "all", contact: "", method: "", reason: "", code: "", phone: "" };

export function HistoryTab({ customerId }: { customerId?: string }) {
  const one = customerId !== undefined;
  const { can } = usePerms();
  const phone = useIsMobile();
  const today = vnMidnight(useNow(), 0);
  // SĐT, mã khách không nằm trên đường link.
  const [f, setF] = useState(NONE);
  const set = (patch: Partial<typeof NONE>) => {
    setF((prev) => ({ ...prev, ...patch }));
  };
  const code = useDebounced(f.code.trim());
  const digits = useDebounced(f.phone.replace(/\D/gu, ""));
  const [size, setSize] = useState("50");
  const reasons = useCareReasons();
  const contact = CONTACTS.find((c) => c === f.contact);
  const method = METHODS.find((m) => m === f.method);
  const filter = {
    ...(customerId === undefined ? {} : { customerId }),
    ...(code === "" ? {} : { code }),
    ...(digits.length < 4 ? {} : { q: digits }),
    ...(contact === undefined ? {} : { contact }),
    ...(method === undefined ? {} : { method }),
    ...(f.reason === "" ? {} : { reasonId: f.reason }),
    ...rangeQuery(RANGES.find((r) => r === f.range) ?? "all", today),
    limit: Number(size),
  };
  const pages = useCursors(filter);
  const query = { ...filter, ...pages.page };
  const list = useQuery({
    queryKey: careKey("history", query),
    placeholderData: keepPreviousData,
    queryFn: () => listCareHistory(query),
  });
  const columns = useColumns(one ? "crm.khach.cham-soc.cot" : "crm.cham-soc.lich-su.cot", one ? ONE_COLUMNS : COLUMNS);
  const [shown, setShown] = useState<CareResult | null>(null);
  const rows = list.data?.items ?? [];
  const open = (id: string) => {
    setShown(rows.find((r) => r.id === id) ?? null);
  };
  const filtered = Object.values({ ...f, range: f.range === "all" ? "" : f.range }).some((v) => v !== "");
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3 max-md:grid max-md:grid-cols-2">
        {!one && (
          <>
            <Input
              aria-label="ID khách"
              placeholder="ID, VD: KH1024"
              autoComplete="off"
              maxLength={20}
              className="h-9 md:w-36"
              value={f.code}
              onChange={(e) => {
                set({ code: e.target.value });
              }}
            />
            <SearchBox
              label="SĐT, ít nhất 4 số"
              placeholder="SĐT, từ 4 số"
              maxLength={20}
              className="md:w-44"
              value={f.phone}
              onChange={(v) => {
                set({ phone: v });
              }}
            />
          </>
        )}
        <FilterSelect
          label="Ngày"
          value={f.range === "all" ? "" : f.range}
          options={RANGES.filter((r) => r !== "all").map((id) => ({ id, label: RANGE_TEXT[id] }))}
          onChange={(v) => {
            set({ range: v === "" ? "all" : v });
          }}
        />
        <FilterSelect
          label="Hành động"
          value={f.contact}
          options={CONTACTS.map((id) => ({ id, label: CONTACT_TEXT[id] }))}
          onChange={(v) => {
            set({ contact: v });
          }}
        />
        <FilterSelect
          label="Hình thức"
          value={f.method}
          options={METHODS.map((id) => ({ id, label: METHOD_TEXT[id] }))}
          onChange={(v) => {
            set({ method: v });
          }}
        />
        <FilterSelect
          label="Lý do"
          value={f.reason}
          options={(reasons.data?.items ?? []).map((r) => ({ id: r.id, label: r.name }))}
          onChange={(v) => {
            set({ reason: v });
          }}
        />
        {!one && (
          <div className="ml-auto flex items-center gap-2 max-md:col-span-2">
            <LockedMenu label="Thao tác" size="lg" items={["Nhập Excel", "Xuất Excel"]} />
            {!phone && <ColumnMenu c={columns} />}
          </div>
        )}
      </div>
      <div
        className={cn(
          "min-h-0 flex-1 transition-opacity md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible",
          list.isPlaceholderData && "pointer-events-none opacity-50",
        )}
      >
        {list.data === undefined && list.isError ? (
          <ErrorBlock error={list.error} what="lịch sử chăm sóc" onRetry={() => void list.refetch()} />
        ) : list.data === undefined ? (
          <TableLoading />
        ) : rows.length === 0 ? (
          <EmptyBlock
            icon={History}
            title={filtered ? "Không có lần chăm sóc nào khớp" : "Chưa có lần chăm sóc nào"}
            {...(filtered
              ? {
                  action: (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setF(NONE);
                      }}
                    >
                      Xóa lọc
                    </Button>
                  ),
                }
              : {})}
          />
        ) : phone ? (
          <ul className="divide-y divide-input">
            {rows.map((r) => (
              <OpenItem key={r.id} id={r.id} onOpen={open} className="gap-1.5">
                {!one && <Customer r={r} link={can("customer.detail")} />}
                <div className="flex flex-wrap items-center gap-2">
                  <ContactBadge contact={r.contact} method={r.method} />
                  <Reason r={r} />
                </div>
                {r.note !== undefined && <span className="line-clamp-2">{r.note}</span>}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-foreground-mid tabular-nums">
                    {METHOD_TEXT[r.method]} · {r.byName} · {formatDateTime(r.at)}
                  </span>
                  <Button
                    variant="ghost"
                    className="h-9 px-2 text-primary-strong"
                    onClick={() => {
                      open(r.id);
                    }}
                  >
                    Xem
                  </Button>
                </div>
              </OpenItem>
            ))}
          </ul>
        ) : (
          <OpenTable
            rows={rows}
            columns={columns}
            measure={columns.measure}
            align={ALIGN}
            cell={(id, r) => (
              <Cell
                id={id}
                r={r}
                seeCustomer={can("customer.detail")}
                onOpen={() => {
                  setShown(r);
                }}
              />
            )}
            onOpen={open}
          />
        )}
      </div>
      <ListPager list={list} pages={pages} size={size} onSize={setSize} />
      {shown !== null && (
        <ResultPopup
          r={shown}
          onClose={() => {
            setShown(null);
          }}
        />
      )}
    </>
  );
}
