// Popup "Pháp nhân xuất hóa đơn" (plan việc 2): thông tin hộ kinh doanh, tài khoản API của hãng, ký hiệu hóa đơn.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Lock } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { cn } from "cn";
import {
  LockedItems,
  PickField,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  PopupReload,
  TextField,
} from "../../shared/khung";
import { entityQuery, providersQuery, reloadEntity, saveEntity, type InvoiceEntity } from "../../shared/invoice";

const KINDS = [
  { id: "company", name: "Công ty", locked: true },
  { id: "household", name: "Hộ kinh doanh", locked: false },
  { id: "person", name: "Cá nhân kinh doanh", locked: true },
] as const;
const TAX = /^(\d{10}|\d{13})$/u;
const SERIES = /^[A-Z0-9]{6,8}$/u;
const TEXT_SERIES = "Ký hiệu viết liền 6 đến 8 ký tự chữ hoa và số, ví dụ 2C26MAA";
/** Lưu xong máy chủ kiểm tài khoản với hãng ở việc nền: popup chờ kết quả chừng này lâu. */
const CHECK_WAIT_MS = 20_000;

interface Draft {
  active: boolean;
  name: string;
  taxCode: string;
  address: string;
  place: string;
  provider: string;
  username: string;
  series: string;
}
const BLANK: Draft = {
  active: true,
  name: "",
  taxCode: "",
  address: "",
  place: "",
  provider: "",
  username: "",
  series: "",
};

export function EntityDialog({ entity, onClose }: { entity: InvoiceEntity | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState<Draft>(entity ?? BLANK);
  const [password, setPassword] = useState("");
  const [dirty, setDirty] = useState(false);
  const [tried, setTried] = useState(false);
  /** Đã lưu, đang chờ máy chủ kiểm tài khoản với hãng. */
  const [waiting, setWaiting] = useState(false);
  const providers = useQuery(providersQuery);
  const live = useQuery({ ...entityQuery, refetchInterval: waiting ? 2000 : false }).data;
  const act = useWriteAction(saveEntity);
  const options = (providers.data?.items ?? []).map((p) => ({ id: p.key, name: p.name }));
  // Mới có một hãng thì chọn sẵn.
  const provider = d.provider === "" && options.length === 1 ? (options[0]?.id ?? "") : d.provider;

  const checking = waiting && live?.status === "checking";
  const rejected = waiting && live?.status === "auth_failed";
  const accepted = waiting && live?.status === "active";
  const busy = act.pending || checking || accepted;
  useEffect(() => {
    if (!accepted) return;
    toast.success("Đã lưu pháp nhân", { description: "Hãng hóa đơn đã nhận tài khoản." });
    onClose();
  }, [accepted, onClose]);
  useEffect(() => {
    if (!checking) return;
    const t = setTimeout(() => {
      toast.warning("Đã lưu pháp nhân", {
        description: "Hãng chưa trả lời lần kiểm tra tài khoản. Xem trạng thái ở tab Cài đặt.",
        duration: 10_000,
      });
      onClose();
    }, CHECK_WAIT_MS);
    return () => {
      clearTimeout(t);
    };
  }, [checking, onClose]);

  const put = (patch: Partial<Draft>) => {
    setDirty(true);
    setD((x) => ({ ...x, ...patch }));
  };
  const code = act.error instanceof ApiError ? act.error.code : undefined;
  const need = (v: string, what: string) => (tried && v.trim() === "" ? `Nhập ${what}` : undefined);
  const series = d.series.trim().toUpperCase();
  const taxError =
    code === "invoice_tax_code_invalid" || (tried && !TAX.test(d.taxCode.trim()))
      ? "Mã số thuế gồm 10 hoặc 13 chữ số"
      : undefined;
  const seriesError = !tried
    ? undefined
    : series === ""
      ? "Nhập ký hiệu hóa đơn"
      : code === "invoice_series_invalid" || !SERIES.test(series)
        ? TEXT_SERIES
        : undefined;
  const passwordError = rejected
    ? "Hãng không nhận tài khoản này"
    : tried && entity === null && password === ""
      ? "Nhập mật khẩu"
      : undefined;
  const ok =
    [d.name, d.address, d.username, provider].every((v) => v.trim() !== "") &&
    TAX.test(d.taxCode.trim()) &&
    SERIES.test(series) &&
    (entity !== null || password !== "");

  const save = async () => {
    setTried(true);
    setWaiting(false);
    if (!ok || busy) return;
    const r = await act.run({
      version: live?.version ?? entity?.version ?? 0,
      kind: "household",
      active: d.active,
      name: d.name.trim(),
      taxCode: d.taxCode.trim(),
      address: d.address.trim(),
      place: d.place.trim(),
      provider,
      username: d.username.trim(),
      ...(password === "" ? {} : { password }),
      series,
    });
    if (!r.ok) return;
    void reloadEntity(qc);
    setDirty(false);
    if (r.data.status === "checking" || r.data.status === "auth_failed") {
      qc.setQueryData(entityQuery.queryKey, r.data);
      setWaiting(true);
      return;
    }
    toast.success("Đã lưu pháp nhân");
    onClose();
  };
  const conflict = code === "version_conflict";
  const shown = code === "invoice_tax_code_invalid" || code === "invoice_series_invalid" ? null : act.message;

  return (
    <Popup
      icon={Building2}
      title="Pháp nhân xuất hóa đơn"
      text={checking ? "Đang kiểm tra tài khoản với hãng hóa đơn" : "Lưu xong, CRM kiểm tra tài khoản với hãng hóa đơn"}
      size="md"
      busy={busy}
      dirty={dirty}
      onClose={onClose}
    >
      <PopupBody onEnter={() => void save()}>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <RadioGroup aria-label="Loại" value="household" className="flex flex-wrap gap-x-5 gap-y-1">
            {KINDS.map((k) => (
              <Label
                key={k.id}
                className={cn("min-h-9 font-normal max-md:min-h-11", k.locked && "text-muted-foreground")}
              >
                <RadioGroupItem value={k.id} disabled={k.locked} />
                {k.name}
                {k.locked && <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5" />}
              </Label>
            ))}
          </RadioGroup>
          <Label className="ml-auto font-normal">
            <Switch
              checked={d.active}
              disabled={busy}
              onCheckedChange={(active) => {
                put({ active });
              }}
            />
            Hoạt động
          </Label>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            id="pn-ten"
            label="Tên pháp nhân *"
            placeholder="VD: Hộ kinh doanh ELIMAZ"
            maxLength={200}
            data-focus-first=""
            disabled={busy}
            error={need(d.name, "tên pháp nhân")}
            value={d.name}
            onChange={(e) => {
              put({ name: e.target.value });
            }}
          />
          <TextField
            id="pn-mst"
            label="Mã số thuế *"
            placeholder="10 hoặc 13 chữ số"
            inputMode="numeric"
            maxLength={13}
            disabled={busy}
            error={taxError}
            value={d.taxCode}
            onChange={(e) => {
              put({ taxCode: e.target.value });
            }}
          />
          <div className="md:col-span-2">
            <TextField
              id="pn-dia-chi"
              label="Địa chỉ *"
              placeholder="Địa chỉ trên giấy đăng ký kinh doanh"
              maxLength={300}
              disabled={busy}
              error={need(d.address, "địa chỉ")}
              value={d.address}
              onChange={(e) => {
                put({ address: e.target.value });
              }}
            />
          </div>
          <div className="md:col-span-2">
            <TextField
              id="pn-dia-diem"
              label="Địa điểm kinh doanh"
              placeholder="VD: Kho Hà Nội"
              maxLength={200}
              disabled={busy}
              value={d.place}
              onChange={(e) => {
                put({ place: e.target.value });
              }}
            />
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <p className="font-semibold">Tài khoản API</p>
          <div className="grid gap-4 md:grid-cols-3">
            <PickField
              label="Chọn đối tác *"
              empty="Chọn đối tác"
              value={provider}
              options={options}
              disabled={busy}
              className="data-[size=default]:h-10 max-md:data-[size=default]:h-11"
              onChange={(next) => {
                put({ provider: next });
              }}
            />
            <TextField
              id="pn-tk"
              label="Tên đăng nhập *"
              placeholder="Tài khoản API hãng cấp"
              maxLength={120}
              disabled={busy}
              error={need(d.username, "tên đăng nhập")}
              value={d.username}
              onChange={(e) => {
                put({ username: e.target.value });
              }}
            />
            <TextField
              id="pn-mk"
              label={entity === null ? "Mật khẩu *" : "Mật khẩu"}
              type="password"
              autoComplete="new-password"
              placeholder={entity === null ? "Mật khẩu API hãng cấp" : "Để trống là giữ mật khẩu cũ"}
              maxLength={200}
              disabled={busy}
              error={passwordError}
              value={password}
              onChange={(e) => {
                setDirty(true);
                setWaiting(false);
                setPassword(e.target.value);
              }}
            />
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <p className="font-semibold">Ký hiệu hóa đơn</p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full md:w-64">
              <TextField
                id="pn-ky-hieu"
                label="Ký hiệu hóa đơn *"
                placeholder="VD: 2C26MAA"
                maxLength={8}
                disabled={busy}
                error={seriesError}
                value={d.series}
                onChange={(e) => {
                  put({ series: e.target.value });
                }}
              />
            </div>
            <LockedItems items={["Thêm ký hiệu hoá đơn"]} />
          </div>
        </div>
        {shown !== null && <PopupError>{shown}</PopupError>}
        {conflict && (
          <PopupReload
            onReload={() => {
              void reloadEntity(qc);
            }}
            onClose={onClose}
          />
        )}
      </PopupBody>
      <PopupFooter confirm="Lưu" busy={busy} onCancel={onClose} onConfirm={() => void save()} />
    </Popup>
  );
}
