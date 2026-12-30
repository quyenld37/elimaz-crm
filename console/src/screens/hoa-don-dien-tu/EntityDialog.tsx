// Popup "Pháp nhân xuất hóa đơn" (plan việc 2): thông tin hộ kinh doanh, tài khoản API của hãng, ký hiệu hóa đơn.
import { useState } from "react";
import { Building2, Lock } from "lucide-react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { cn } from "cn";
import { LockedItems, PickField, Popup, PopupBody, PopupFooter, TextField } from "../../shared/khung";
import { demo, demoWait, type Entity } from "../../shared/invoiceDemo";

const KINDS = [
  { id: "company", name: "Công ty", locked: true },
  { id: "household", name: "Hộ kinh doanh", locked: false },
  { id: "person", name: "Cá nhân kinh doanh", locked: true },
] as const;
const PARTNERS = [{ id: "Hãng thử", name: "Hãng thử" }];
/** Mật khẩu hãng giả từ chối, để xem ca tài khoản sai. */
const WRONG = "sai";

const BLANK: Entity = {
  active: true,
  name: "",
  taxCode: "",
  address: "",
  place: "",
  partner: "Hãng thử",
  username: "",
  series: "",
};

export function EntityDialog({ entity, onClose }: { entity: Entity | null; onClose: () => void }) {
  const [d, setD] = useState<Entity>(entity ?? BLANK);
  const [password, setPassword] = useState("");
  const [dirty, setDirty] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rejected, setRejected] = useState(false);
  const put = (patch: Partial<Entity>) => {
    setDirty(true);
    setD((x) => ({ ...x, ...patch }));
  };

  const need = (v: string, what: string) => (tried && v.trim() === "" ? `Nhập ${what}` : undefined);
  const taxError = !tried
    ? undefined
    : /^(\d{10}|\d{13})$/u.test(d.taxCode.trim())
      ? undefined
      : "Mã số thuế gồm 10 hoặc 13 chữ số";
  const seriesError = !tried
    ? undefined
    : d.series.trim() === ""
      ? "Nhập ký hiệu hóa đơn"
      : /^[A-Za-z0-9]+$/u.test(d.series.trim())
        ? undefined
        : "Ký hiệu viết liền, ví dụ 2C26MAA";
  const passwordError = rejected
    ? "Hãng không nhận tài khoản này"
    : tried && entity === null && password === ""
      ? "Nhập mật khẩu"
      : undefined;
  const ok =
    [d.name, d.address, d.username].every((v) => v.trim() !== "") &&
    /^(\d{10}|\d{13})$/u.test(d.taxCode.trim()) &&
    /^[A-Za-z0-9]+$/u.test(d.series.trim()) &&
    (entity !== null || password !== "");

  const save = async () => {
    setTried(true);
    setRejected(false);
    if (!ok) return;
    setBusy(true);
    await demoWait(900);
    setBusy(false);
    if (password === WRONG) {
      setRejected(true);
      return;
    }
    demo.saveEntity({ ...d, name: d.name.trim(), taxCode: d.taxCode.trim(), series: d.series.trim().toUpperCase() });
    toast.success("Đã lưu pháp nhân");
    onClose();
  };

  return (
    <Popup
      icon={Building2}
      title="Pháp nhân xuất hóa đơn"
      text="Lưu xong, CRM kiểm tra tài khoản với hãng hóa đơn"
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
              value={d.partner}
              options={PARTNERS}
              disabled={busy}
              className="data-[size=default]:h-10 max-md:data-[size=default]:h-11"
              onChange={(partner) => {
                put({ partner });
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
                setRejected(false);
                setPassword(e.target.value);
              }}
            />
          </div>
          <p className="text-xs text-foreground-mid">
            Đối tác mới có Hãng thử. Hãng thật thêm sau khi shop chọn hãng. Gõ mật khẩu "{WRONG}" để xem ca hãng từ
            chối.
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <p className="font-semibold">Ký hiệu hóa đơn</p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full md:w-64">
              <TextField
                id="pn-ky-hieu"
                label="Ký hiệu hóa đơn *"
                placeholder="VD: 2C26MAA"
                maxLength={20}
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
      </PopupBody>
      <PopupFooter confirm="Lưu" busy={busy} onCancel={onClose} onConfirm={() => void save()} />
    </Popup>
  );
}
