// Thêm khách ở khung phải của màn Khách (?mo=moi): họ tên, SĐT, ngày sinh (createCustomer, customer.write). SĐT đã
// thuộc khách khác → 409 identity_taken kèm ownerId: báo và cho mở hồ sơ đó, không tạo trùng.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { createCustomer, type CreateCustomerRequest } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ErrorSummary, FormBar, type FormError } from "../../shared/khung";
import { cleanPhone } from "../len-don/orderRules";
import { headers, reloadCustomers } from "./customerData";

const sendCreate = (key: string, body: CreateCustomerRequest) =>
  unwrap(createCustomer({ body, headers: headers(key) }));

export function NewCustomer({
  onDirty,
  onOpen,
}: {
  onDirty: (d: boolean) => void;
  /** Mở hồ sơ ở khung phải (khách vừa tạo, hay chủ của SĐT đã có). */
  onOpen: (id: string) => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [birthday, setBirthday] = useState("");
  const [tried, setTried] = useState(false);
  const act = useWriteAction(sendCreate);
  const dirty = name !== "" || phone !== "" || birthday !== "";
  const digits = cleanPhone(phone);

  const errors: FormError[] = [];
  // SĐT sai dạng: máy chủ trả lỗi (câu hiện ở băng lỗi), như form Lên đơn.
  if (name.trim() === "") errors.push({ field: "kh-moi-ten", label: "Họ tên", text: "Nhập họ tên" });
  const errOf = (f: string) => (tried ? errors.find((e) => e.field === f)?.text : undefined);

  const set = (f: (v: string) => void) => (v: string) => {
    f(v);
    onDirty(true);
  };

  const save = async () => {
    setTried(true);
    if (errors.length > 0) return;
    const r = await act.run({
      fullName: name.trim(),
      ...(digits === "" ? {} : { phone: digits }),
      ...(birthday === "" ? {} : { birthday }),
    });
    if (r.ok) {
      onDirty(false);
      reloadCustomers(qc);
      onOpen(r.data.rootId);
    }
  };

  const taken =
    act.error instanceof ApiError && act.error.code === "identity_taken" ? act.error.details.ownerId : undefined;

  return (
    <div className="flex min-w-0 flex-col">
      <FormBar
        title="Thêm khách"
        note="Địa chỉ được lưu khi lên đơn cho khách"
        dirty={dirty}
        saving={act.pending}
        errorCount={tried ? errors.length : 0}
        onSave={() => void save()}
      />
      <div className="flex min-w-0 flex-col gap-4 p-4 md:p-5">
        {tried && errors.length > 0 && <ErrorSummary errors={errors} />}
        {act.message !== null && (
          <Alert variant="destructive">
            <AlertDescription className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1">{act.message}</span>
              {typeof taken === "string" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onDirty(false);
                    onOpen(taken);
                  }}
                >
                  Mở hồ sơ khách đó
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}
        <div className="grid min-w-0 gap-4 @2xl:grid-cols-2">
          <Field className="@2xl:col-span-2">
            <FieldLabel htmlFor="kh-moi-ten">Họ tên *</FieldLabel>
            <Input
              id="kh-moi-ten"
              maxLength={200}
              autoFocus
              autoComplete="off"
              value={name}
              aria-invalid={errOf("kh-moi-ten") !== undefined}
              onChange={(e) => {
                set(setName)(e.target.value);
              }}
            />
            {errOf("kh-moi-ten") !== undefined && <p className="text-sm text-destructive">{errOf("kh-moi-ten")}</p>}
          </Field>
          <Field>
            <FieldLabel htmlFor="kh-moi-sdt">SĐT</FieldLabel>
            <Input
              id="kh-moi-sdt"
              inputMode="tel"
              maxLength={20}
              autoComplete="off"
              placeholder="0912 345 678"
              value={phone}
              aria-invalid={errOf("kh-moi-sdt") !== undefined}
              onChange={(e) => {
                set(setPhone)(e.target.value);
              }}
            />
            {errOf("kh-moi-sdt") !== undefined ? (
              <p className="text-sm text-destructive">{errOf("kh-moi-sdt")}</p>
            ) : (
              <FieldDescription>SĐT đã thuộc khách khác thì không tạo trùng.</FieldDescription>
            )}
          </Field>
          <Field>
            <FieldLabel htmlFor="kh-moi-sinh">Ngày sinh</FieldLabel>
            <Input
              id="kh-moi-sinh"
              type="date"
              value={birthday}
              onChange={(e) => {
                set(setBirthday)(e.target.value);
              }}
            />
          </Field>
        </div>
      </div>
    </div>
  );
}
