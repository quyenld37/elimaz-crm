// Thanh bộ lọc của màn Xác nhận thanh toán, đủ ô của Nhanh. Chữ tìm và số tài khoản do màn giữ, không lên đường link.
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  LockedField,
  MoneyInput,
  MoreFilters,
  PeriodPicker,
  SearchBox,
  TextField,
  moneyInput,
  parseMoney,
  patchParams,
  writePeriod,
  type Period,
} from "../../shared/khung";
import { amountError } from "./txnRules";

export function TxnFilters({
  sp,
  setSp,
  period,
  today,
  phone,
  text,
  onText,
  account,
  onAccount,
  filtered,
  onClear,
  columns,
}: {
  sp: URLSearchParams;
  setSp: (next: URLSearchParams) => void;
  period: Period;
  today: string;
  phone: boolean;
  text: string;
  onText: (v: string) => void;
  account: string;
  onAccount: (v: string) => void;
  filtered: boolean;
  onClear: () => void;
  /** Nút chọn cột. */
  columns: ReactNode;
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3">
      <PeriodPicker
        period={period}
        today={today}
        onPick={(p) => {
          const next = new URLSearchParams(sp);
          writePeriod(next, p);
          setSp(next);
        }}
        onClear={() => {
          setSp(patchParams(sp, { ky: "", tu: "", den: "" }));
        }}
      />
      <SearchBox
        label="Mã (nội dung) giao dịch"
        placeholder="Mã, nội dung giao dịch"
        className="max-md:order-first max-md:h-11 max-md:w-full md:min-w-52 md:flex-1"
        maxLength={120}
        value={text}
        onChange={onText}
      />
      <SearchBox
        label="ID đơn hàng"
        placeholder="ID đơn hàng"
        className="max-md:h-11 max-md:w-full md:w-44"
        maxLength={40}
        value={sp.get("ma") ?? ""}
        onChange={(v) => {
          setSp(patchParams(sp, { ma: v }));
        }}
      />
      <MoreFilters phone={phone}>
        <LockedField label="Cửa hàng" text="ELIMAZ" />
        <Amounts
          from={sp.get("tien_tu") ?? ""}
          to={sp.get("tien_den") ?? ""}
          onChange={(tien_tu, tien_den) => {
            setSp(patchParams(sp, { tien_tu, tien_den }));
          }}
        />
        <LockedField label="Loại giao dịch" text="Chuyển khoản QR" />
        <LockedField label="Ngân hàng" text="Shop dùng một tài khoản" />
        <TextField
          id="txn-account"
          label="Số tài khoản"
          placeholder="Số tài khoản người chuyển"
          inputMode="numeric"
          maxLength={30}
          value={account}
          onChange={(e) => {
            onAccount(e.target.value);
          }}
        />
      </MoreFilters>
      {columns}
      {filtered && (
        <Button variant="ghost" size="lg" onClick={onClear}>
          Xóa lọc
        </Button>
      )}
    </div>
  );
}

const shown = (v: string) => (/^\d+$/u.test(v) ? moneyInput(Number(v)) : "");
const param = (v: string) => String(parseMoney(v) ?? "");

/** Gõ xong mới lọc; khoảng ngược thì báo, chưa lọc. */
function Amounts({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const [draft, setDraft] = useState({ from: shown(from), to: shown(to) });
  const problem = amountError(draft.from, draft.to);
  const done = () => {
    if (problem === null) onChange(param(draft.from), param(draft.to));
  };
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">Số tiền</legend>
      <div className="grid grid-cols-2 gap-2">
        {(["from", "to"] as const).map((k) => (
          <MoneyInput
            key={k}
            label={k === "from" ? "Số tiền từ" : "Số tiền đến"}
            placeholder={k === "from" ? "Từ" : "Đến"}
            disabled={false}
            invalid={problem !== null}
            value={draft[k]}
            onChange={(v) => {
              setDraft((d) => ({ ...d, [k]: v }));
            }}
            onDone={done}
          />
        ))}
      </div>
      {problem !== null && <p className="text-xs text-destructive">{problem}</p>}
    </fieldset>
  );
}
