// Tìm hóa đơn (docs/plan/kenh-ban.md, việc A4): gõ ID hóa đơn hoặc SĐT khách, thêm được Ngày tạo. Bấm một dòng mở chi tiết
// hóa đơn, từ đó trả hàng. SĐT chỉ nằm trong ô gõ, không lên đường link.
import { useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { useNow } from "../../app/useNow";
import {
  DateField,
  EmptyBlock,
  ListBody,
  ListPager,
  PageHeader,
  TextField,
  cleanPhone,
  useDialogLink,
  vnMidnight,
  vnMoment,
  vnToday,
} from "../../shared/khung";
import { BillDetailHost } from "./BillDetail";
import { BillRows, fetchBills, findCols } from "./BillList";
import { BILL_OPENERS, BILL_PARAM, PHONE, POS_KEYS, useDocList } from "./billParts";

const TEXT_ASK = "Bạn vui lòng điền ID hóa đơn hoặc Số điện thoại khách hàng";

/** Khoảng một ngày (giờ Việt Nam) cho bộ lọc Ngày tạo. */
function dayRange(day: string): { createdFrom?: string; createdTo?: string } {
  const from = vnMoment(day, "00:00");
  if (from === null) return {};
  return { createdFrom: from, createdTo: new Date(Date.parse(from) + 86_400_000).toISOString() };
}

export function FindBill() {
  const [, change] = useDialogLink(BILL_OPENERS);
  const today = vnMidnight(useNow(), 0);
  const [form, setForm] = useState({ code: "", phone: "", day: "" });
  // Chỉ tìm khi bấm Tìm hoặc Enter, theo đúng chữ lúc bấm.
  const [asked, setAsked] = useState<{ code: string; phone: string; day: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [size, setSize] = useState("50");
  const filter = {
    ...(asked === null || asked.code === "" ? {} : { code: asked.code }),
    ...(asked === null || asked.phone === "" ? {} : { phone: asked.phone }),
    ...dayRange(asked?.day ?? ""),
    limit: Number(size),
  };
  const { pages, list } = useDocList(POS_KEYS.sales, filter, fetchBills, asked !== null);
  const rows = list.data?.items ?? [];
  const open = (id: string) => {
    change({ [BILL_PARAM]: id });
  };
  const find = () => {
    const next = { code: form.code.trim(), phone: cleanPhone(form.phone), day: form.day };
    const why =
      next.code === "" && next.phone === ""
        ? TEXT_ASK
        : next.phone !== "" && !PHONE.test(next.phone)
          ? "SĐT chưa đúng: gõ đủ số, ví dụ 0987 112 233."
          : null;
    setProblem(why);
    if (why === null) setAsked(next);
  };
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") find();
  };
  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader title="Tìm hóa đơn" />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <div className="grid shrink-0 items-end gap-3 border-b p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_12rem_auto]">
          <TextField
            id="quay-tim-id"
            label="ID hóa đơn"
            placeholder="VD: DH260012"
            className="h-9 tabular-nums max-md:h-11"
            maxLength={50}
            value={form.code}
            onChange={(e) => {
              setForm((f) => ({ ...f, code: e.target.value }));
            }}
            onKeyDown={onEnter}
          />
          <TextField
            id="quay-tim-sdt"
            label="SĐT khách hàng"
            inputMode="tel"
            placeholder="VD: 0987 112 233"
            className="h-9 tabular-nums max-md:h-11"
            value={form.phone}
            onChange={(e) => {
              setForm((f) => ({ ...f, phone: e.target.value }));
            }}
            onKeyDown={onEnter}
          />
          <Field className="gap-1.5">
            <FieldLabel htmlFor="quay-tim-ngay">Ngày tạo</FieldLabel>
            <DateField
              id="quay-tim-ngay"
              label="Ngày tạo"
              placeholder="Mọi ngày"
              value={form.day}
              max={vnToday(new Date())}
              clearable
              onChange={(day) => {
                setForm((f) => ({ ...f, day }));
              }}
            />
          </Field>
          <Button className="h-9 max-md:h-11" onClick={find}>
            <Search /> Tìm
          </Button>
          {problem !== null && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2 lg:col-span-4">
              {problem}
            </p>
          )}
        </div>
        {asked === null ? (
          <div className="min-h-0 flex-1">
            <EmptyBlock icon={Search} title={TEXT_ASK} text="Gõ xong bấm Enter hoặc nút Tìm." />
          </div>
        ) : (
          <ListBody
            list={list}
            what="hóa đơn"
            at={pages.key + String(pages.cursors.length)}
            empty={
              rows.length === 0 ? (
                <EmptyBlock title="Không tìm thấy hóa đơn" text="Xem lại ID hoặc SĐT, hoặc bỏ lọc Ngày tạo." />
              ) : null
            }
          >
            <BillRows rows={rows} cols={findCols(today, open)} width="min-w-220" today={today} onOpen={open} />
          </ListBody>
        )}
        {asked !== null && <ListPager list={list} pages={pages} size={size} onSize={setSize} />}
      </Card>
      <BillDetailHost />
    </div>
  );
}
