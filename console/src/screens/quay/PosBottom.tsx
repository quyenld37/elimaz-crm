// Màn Bán lẻ, khối dưới: tab Khách hàng, Ca làm việc; tab Xuất hóa đơn, Quà tặng còn khóa.
import { useState } from "react";
import { DoorOpen, History, LockKeyhole, ReceiptText, UserCheck, UserPlus, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DateField,
  ErrorBlock,
  LoadingLines,
  LockedField,
  LockedTabs,
  MoneyInput,
  PickField,
  Popup,
  PopupBody,
  PopupFooter,
  TextField,
  formatDateTime,
  formatMoney,
  parseMoney,
  vnToday,
} from "../../shared/khung";
import type { PosShift } from "../../api";
import type { BillCustomer } from "./bills";
import { FOCUS } from "./PosItems";

export type BottomTab = "khach" | "ca";
/** Kết quả tìm khách theo SĐT. */
export type Lookup = "idle" | "searching" | "found" | "new" | "failed";

/** Người bán không có quyền ca (pos.shift): ca do người khác mở, kết. */
export const TEXT_ASK_SHIFT = "Nhờ người có quyền Kết ca làm giúp.";

export const GENDERS = [
  { id: "female", name: "Nữ" },
  { id: "male", name: "Nam" },
  { id: "other", name: "Khác" },
] as const;
const TAB = "h-9 px-3 max-md:h-11";

export interface ShiftView {
  loading: boolean;
  error: unknown;
  /** undefined: chưa biết; null: chưa mở ca. */
  shift: PosShift | null | undefined;
  /** Ca mở từ hôm trước chưa kết: phải kết ca cũ trước khi bán. */
  stale: boolean;
  /** Được mở ca, chi phí, kết ca, xem lịch sử (pos.shift). */
  canManage: boolean;
  onRetry: () => void;
  onOpen: () => void;
  onClose: () => void;
  onHistory: () => void;
  onExpense: () => void;
}

export function BottomTabs({
  tab,
  onTab,
  customer,
  lookup,
  sources,
  walkIn,
  busy,
  shift,
  onCustomer,
  onLookup,
}: {
  tab: BottomTab;
  onTab: (t: BottomTab) => void;
  customer: BillCustomer;
  lookup: Lookup;
  sources: readonly { id: string; name: string }[];
  /** Không SĐT, không tên: hóa đơn ghi Khách lẻ. */
  walkIn: boolean;
  busy: boolean;
  shift: ShiftView;
  onCustomer: (patch: Partial<BillCustomer>) => void;
  /** Rời ô SĐT hoặc bấm Enter: tìm khách cũ. */
  onLookup: () => void;
}) {
  // Giới tính, ngày sinh chỉ ghi lúc tạo khách mới.
  const known = customer.id !== "";
  const lost =
    walkIn && [customer.gender, customer.birthday, customer.address, customer.note].some((x) => x.trim() !== "");
  return (
    <Tabs
      value={tab}
      onValueChange={(v) => {
        onTab(v === "ca" ? "ca" : "khach");
      }}
      className="gap-0 rounded-xl border bg-card"
    >
      <div className="overflow-x-auto border-b px-3 py-2">
        <TabsList>
          <TabsTrigger value="khach" className={TAB}>
            Khách hàng
          </TabsTrigger>
          <LockedTabs items={["Xuất hóa đơn", "Quà tặng"]} className={TAB} />
          <TabsTrigger value="ca" className={TAB}>
            Ca làm việc
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="khach" className="p-4">
        <div className="grid gap-x-4 gap-y-3 @2xl:grid-cols-2 @5xl:grid-cols-4">
          <div className="flex flex-col gap-1">
            <TextField
              id={FOCUS.phone}
              label="Số điện thoại (F4)"
              inputMode="tel"
              placeholder="VD: 0987 112 233"
              className="h-9 tabular-nums max-md:h-11"
              disabled={busy}
              value={customer.phone}
              onChange={(e) => {
                // Đổi số của khách cũ là sang khách khác: tên, ngày sinh lấy từ hồ sơ cũ không được đi theo.
                onCustomer({
                  phone: e.target.value,
                  ...(known ? { id: "", code: "", name: "", gender: "", birthday: "" } : {}),
                });
              }}
              onBlur={onLookup}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
            <LookupLine lookup={lookup} customer={customer} />
          </div>
          <TextField
            id="quay-ten-khach"
            label="Tên"
            placeholder="Để trống là Khách lẻ"
            maxLength={120}
            disabled={busy}
            value={customer.name}
            onChange={(e) => {
              onCustomer({ name: e.target.value });
            }}
          />
          <PickField
            label="Giới tính"
            empty="Chọn giới tính"
            value={customer.gender}
            options={GENDERS}
            disabled={busy || known}
            onChange={(gender) => {
              onCustomer({ gender });
            }}
          />
          <Field className="gap-1.5">
            <FieldLabel htmlFor="quay-ngay-sinh">Ngày sinh</FieldLabel>
            <DateField
              id="quay-ngay-sinh"
              label="Ngày sinh"
              placeholder="Chọn ngày sinh"
              value={customer.birthday}
              max={vnToday(new Date())}
              clearable
              disabled={busy || known}
              onChange={(birthday) => {
                onCustomer({ birthday });
              }}
            />
          </Field>
          <PickField
            label="Nguồn khách hàng"
            empty="Chọn nguồn"
            value={customer.sourceId}
            options={sources}
            disabled={busy || sources.length === 0}
            onChange={(sourceId) => {
              onCustomer({ sourceId });
            }}
          />
          <LockedField label="Nhóm" text="Nhóm khách hàng" />
          <LockedField label="Mã thẻ" text="Thẻ khách hàng" />
          <LockedField label="Cấp độ khách hàng" text="Cấp độ" />
          <div className="@2xl:col-span-2">
            <TextField
              id="quay-dia-chi"
              label="Địa chỉ"
              placeholder="Số nhà, đường, phường xã, tỉnh"
              maxLength={500}
              disabled={busy}
              value={customer.address}
              onChange={(e) => {
                onCustomer({ address: e.target.value });
              }}
            />
          </div>
          <div className="@2xl:col-span-2">
            <TextField
              id="quay-ghi-chu-khach"
              label="Ghi chú"
              placeholder="Ghi chú về khách"
              maxLength={500}
              disabled={busy}
              value={customer.note}
              onChange={(e) => {
                onCustomer({ note: e.target.value });
              }}
            />
          </div>
          {lost && (
            <p role="status" className="text-sm font-medium text-st-amber-fg @2xl:col-span-full">
              Khách lẻ: giới tính, ngày sinh, địa chỉ, ghi chú khách không được lưu. Gõ SĐT hoặc tên khách để lưu.
            </p>
          )}
        </div>
      </TabsContent>
      <TabsContent value="ca" className="flex flex-col gap-3 p-4">
        <ShiftBlock view={shift} busy={busy} />
      </TabsContent>
    </Tabs>
  );
}

function LookupLine({ lookup, customer }: { lookup: Lookup; customer: BillCustomer }) {
  if (lookup === "searching") {
    return (
      <p className="flex items-center gap-1.5 text-xs text-foreground-mid">
        <Spinner className="size-3" /> Đang tìm khách
      </p>
    );
  }
  if (customer.id !== "") {
    return (
      <p className="flex items-center gap-1.5 text-xs font-medium text-st-green-fg tabular-nums">
        <UserCheck className="size-3.5" aria-hidden /> Khách cũ {customer.code}
      </p>
    );
  }
  if (lookup === "new") {
    return (
      <p className="flex items-center gap-1.5 text-xs text-foreground-mid">
        <UserPlus className="size-3.5" aria-hidden /> Khách mới: gõ tên, lưu hóa đơn là tạo khách.
      </p>
    );
  }
  if (lookup === "failed") return <p className="text-xs text-destructive">Chưa tìm được khách. Gõ tên rồi bán tiếp.</p>;
  return null;
}

function ShiftBlock({ view, busy }: { view: ShiftView; busy: boolean }) {
  const { shift } = view;
  if (shift === undefined) {
    return view.error === null ? (
      <LoadingLines />
    ) : (
      <ErrorBlock error={view.error} what="ca làm việc" onRetry={view.onRetry} />
    );
  }
  return (
    <>
      {shift === null ? (
        <p className="text-sm text-foreground-mid">
          Chưa mở ca. {view.canManage ? "Bấm Tiền vào ca, nhập tiền đầu ca để bắt đầu bán." : TEXT_ASK_SHIFT}
        </p>
      ) : (
        <p className="text-sm tabular-nums">
          <span className="font-semibold">Ca đang mở</span> từ {formatDateTime(shift.openedAt)}
          {shift.openedByName !== "" && `, ${shift.openedByName} mở`}. Tiền đầu ca {formatMoney(shift.openingCash)}.
        </p>
      )}
      {view.stale && (
        <p role="alert" className="text-sm font-medium text-st-amber-fg">
          Ca này mở từ hôm trước mà chưa kết.{" "}
          {view.canManage ? "Bấm Kết ca, rồi Tiền vào ca để mở ca hôm nay." : TEXT_ASK_SHIFT}
        </p>
      )}
      {view.canManage && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={shift === null ? "default" : "outline"}
            size="sm"
            className="max-md:h-11"
            disabled={busy || shift !== null}
            onClick={view.onOpen}
          >
            <Wallet /> Tiền vào ca
          </Button>
          <Button
            variant={view.stale ? "default" : "outline"}
            size="sm"
            className="max-md:h-11"
            disabled={busy || shift === null}
            onClick={view.onClose}
          >
            <LockKeyhole /> Kết ca
          </Button>
          <Button variant="outline" size="sm" className="max-md:h-11" disabled={busy} onClick={view.onHistory}>
            <History /> Lịch sử kết ca
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="max-md:h-11"
            disabled={busy || shift === null}
            onClick={view.onExpense}
          >
            <ReceiptText /> Thêm chi phí khác
          </Button>
        </div>
      )}
    </>
  );
}

/** Popup Tiền vào ca: nhập tiền đầu ca, mở ca. */
export function OpenShiftPopup({
  busy,
  error,
  onClose,
  onOpen,
}: {
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onOpen: (openingCash: number) => void;
}) {
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);
  const amount = text.trim() === "" ? 0 : parseMoney(text);
  const submit = () => {
    setTouched(true);
    if (amount !== null) onOpen(amount);
  };
  return (
    <Popup
      icon={DoorOpen}
      title="Tiền vào ca"
      text="Đếm tiền mặt đang có trong két rồi nhập vào đây. Mở ca xong mới lưu được hóa đơn."
      busy={busy}
      dirty={text !== ""}
      onClose={onClose}
    >
      <PopupBody onEnter={submit}>
        <Field className="gap-1.5" data-invalid={touched && amount === null}>
          <FieldLabel htmlFor="quay-tien-dau-ca">Tiền đầu ca</FieldLabel>
          <MoneyInput
            id="quay-tien-dau-ca"
            label="Tiền đầu ca"
            placeholder="VD: 2.000.000. Để trống là 0"
            value={text}
            disabled={busy}
            invalid={touched && amount === null}
            onChange={setText}
          />
          {touched && amount === null && <p className="text-sm text-destructive">Gõ số tiền, ví dụ 2.000.000.</p>}
          {error !== null && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </Field>
      </PopupBody>
      <PopupFooter confirm="Mở ca" icon={DoorOpen} busy={busy} onCancel={onClose} onConfirm={submit} />
    </Popup>
  );
}
