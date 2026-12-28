// Khối "Thu phí khi khách từ chối nhận hàng": như Nhanh, áp dụng cho tất cả đơn với một mức phí, hoặc chọn theo từng đơn.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { updateFulfillmentSettings, type FulfillmentSettings } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import {
  ErrorBlock,
  LoadingLines,
  MoneyInput,
  PickField,
  Section,
  failToast,
  isConflict,
  moneyInput,
  parseMoney,
} from "../../shared/khung";
import { REFUSE_FEE, REFUSE_FEE_TEXT, badRefuseFee, settingsQuery } from "../../shared/refuseFee";

const TITLE = "Thu phí khi khách từ chối nhận hàng";
const MODES = [
  { id: "all", name: "Áp dụng cho tất cả đơn" },
  { id: "each", name: "Lựa chọn theo từng đơn" },
];

export function RefuseFeeSetting() {
  const settings = useQuery(settingsQuery);
  if (settings.data !== undefined) return <Form key={settings.data.version} s={settings.data} />;
  return (
    <Section title={TITLE}>
      {settings.isError ? (
        <ErrorBlock error={settings.error} what="cài đặt vận chuyển" onRetry={() => void settings.refetch()} />
      ) : (
        <LoadingLines />
      )}
    </Section>
  );
}

function Form({ s }: { s: FulfillmentSettings }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState(s.feeOnRefuse === 0 ? "each" : "all");
  const [text, setText] = useState(moneyInput(s.feeOnRefuse === 0 ? REFUSE_FEE : s.feeOnRefuse));
  const save = useWriteAction((key, feeOnRefuse: number) =>
    unwrap(updateFulfillmentSettings({ body: { ...s, feeOnRefuse }, headers: { "Idempotency-Key": key } })),
  );
  const amount = mode === "each" ? 0 : (parseMoney(text) ?? 0);
  const bad = mode === "all" && (amount === 0 || badRefuseFee(text));
  const onSave = async () => {
    const r = await save.run(amount);
    if (r.ok) {
      qc.setQueryData(settingsQuery.queryKey, r.data);
      toast.success("Đã lưu phí khi khách từ chối nhận");
      return;
    }
    failToast(
      "Chưa lưu được",
      isConflict(r.error) ? "Cài đặt vừa đổi ở chỗ khác. Đã tải bản mới, xem lại rồi lưu." : r.error,
    );
    void qc.invalidateQueries({ queryKey: settingsQuery.queryKey });
  };
  return (
    <Section title={TITLE} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="w-64 max-md:w-full">
          <PickField
            label="Cách áp dụng"
            empty=""
            value={mode}
            options={MODES}
            disabled={save.pending}
            onChange={setMode}
          />
        </div>
        {mode === "all" && (
          <Field className="w-56 gap-1.5 max-md:w-full" data-invalid={bad}>
            <FieldLabel htmlFor="phi-tu-choi">Mức phí</FieldLabel>
            <MoneyInput
              id="phi-tu-choi"
              label="Mức phí"
              placeholder="VD: 30.000"
              disabled={save.pending}
              invalid={bad}
              value={text}
              onChange={setText}
            />
            {bad && <FieldError>{REFUSE_FEE_TEXT}</FieldError>}
          </Field>
        )}
        <Button
          className="h-9 max-md:h-11 max-md:w-full md:mt-[1.625rem]"
          disabled={bad || save.pending || amount === s.feeOnRefuse}
          onClick={() => void onSave()}
        >
          {save.pending && <Spinner />} Lưu
        </Button>
      </div>
      <p className="text-small text-foreground-mid">
        {mode === "all"
          ? "Đơn nào cũng điền sẵn mức này, kể cả đơn tự gửi hãng. Từng đơn vẫn sửa hoặc tắt được trước khi gửi."
          : "Mặc định không thu. Muốn thu đơn nào thì bật ở đơn đó."}{" "}
        SPX thu hộ khi khách không nhận, không bảo đảm thu đủ. SPX Hỏa tốc không có mục này.
      </p>
    </Section>
  );
}
