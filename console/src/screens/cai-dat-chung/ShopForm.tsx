// Khối "Thông tin shop": tên, SĐT, địa chỉ in lên phiếu.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { putShopProfile, type PutShopProfileRequest, type ShopProfile } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  ErrorBlock,
  LoadingLines,
  Section,
  TEXT_CONFLICT_NOT_LOADED,
  failToast,
  isConflict,
  useLeaveBlock,
  useLeaveGuard,
} from "../../shared/khung";
import { localPhone, senderOf, shopProfileKey, useShopProfile } from "../../shared/shopProfile";
import { MAX, shopBody, validateShop, type ShopValues } from "./shopRules";
import { TextField } from "./TextField";
import { TEXT_CONFLICT_LOADED, TypedBefore, useDraft, type Reload } from "./useDraft";

export function ShopForm() {
  const shop = useShopProfile();
  return (
    <Section title="Thông tin shop" aside={<span className="text-xs text-muted-foreground">In lên phiếu</span>}>
      {shop.data !== undefined ? (
        <Fields shop={shop.data} reload={() => shop.refetch()} />
      ) : shop.isError ? (
        <ErrorBlock error={shop.error} what="thông tin shop" onRetry={() => void shop.refetch()} />
      ) : (
        <LoadingLines />
      )}
    </Section>
  );
}

function Fields({ shop, reload }: { shop: ShopProfile; reload: Reload }) {
  const qc = useQueryClient();
  const form = useDraft({ name: shop.name, phone: localPhone(shop.phone), address: shop.address }, shop.version);
  const leave = useLeaveGuard("Thông tin shop");
  useLeaveBlock(leave);
  const [tried, setTried] = useState(false);
  // Không gửi `business`: máy chủ giữ thông tin hộ kinh doanh đang lưu.
  const save = useWriteAction((key, body: PutShopProfileRequest) =>
    unwrap(putShopProfile({ body, headers: { "Idempotency-Key": key } })),
  );
  const kho = senderOf({ ...shop, phone: "", address: "" });
  const errors = tried ? validateShop(form.values) : {};

  const set = (patch: Partial<ShopValues>) => {
    form.set(patch);
    leave.setDirty(true);
  };

  const submit = async () => {
    setTried(true);
    if (Object.keys(validateShop(form.values)).length > 0) return;
    const r = await save.run(shopBody(form.values, form.version));
    if (r.ok) {
      qc.setQueryData(shopProfileKey, r.data);
      form.saved();
      leave.setDirty(false);
      setTried(false);
      toast.success("Đã lưu thông tin shop");
      return;
    }
    if (!isConflict(r.error)) {
      failToast("Chưa lưu được thông tin shop", r.error);
      return;
    }
    if ((await reload()).isError) {
      failToast("Chưa lưu được thông tin shop", TEXT_CONFLICT_NOT_LOADED);
      return;
    }
    failToast("Chưa lưu được thông tin shop", TEXT_CONFLICT_LOADED);
    form.conflict();
    leave.setDirty(false);
    setTried(false);
  };

  return (
    <form
      className="flex flex-col gap-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {form.typed !== null && (
        <TypedBefore
          fields={[
            ["Tên shop", form.typed.name, form.values.name],
            ["SĐT", form.typed.phone, form.values.phone],
            ["Địa chỉ", form.typed.address, form.values.address],
          ]}
          onClose={form.forget}
        />
      )}
      {shop.version === 0 && (
        <p className="text-small text-muted-foreground">Chưa nhập lần nào. Phiếu in cần ít nhất tên shop.</p>
      )}
      <p className="text-small text-muted-foreground">
        Để trống SĐT, địa chỉ thì phiếu in lấy theo Địa chỉ lấy hàng của kho. Chỉ điền khi muốn in khác.
      </p>
      <div className="grid items-start gap-3 md:grid-cols-2">
        <TextField
          id="shop-ten"
          label="Tên shop *"
          placeholder="VD: ELIMAZ"
          maxLength={MAX.shopName}
          disabled={save.pending}
          value={form.values.name}
          error={errors.name}
          onChange={(name) => {
            set({ name });
          }}
        />
        <TextField
          id="shop-sdt"
          label="SĐT"
          inputMode="tel"
          placeholder={kho.phone === "" ? "VD: 0900 000 000" : `Theo kho: ${kho.phone}`}
          maxLength={MAX.phone}
          disabled={save.pending}
          value={form.values.phone}
          error={errors.phone}
          onChange={(phone) => {
            set({ phone });
          }}
        />
        <TextField
          id="shop-dia-chi"
          label="Địa chỉ"
          className="md:col-span-2"
          placeholder={kho.address === "" ? "VD: Số 1 đường Thử, phường Mẫu, Hà Nội" : `Theo kho: ${kho.address}`}
          maxLength={MAX.shopAddress}
          disabled={save.pending}
          value={form.values.address}
          error={errors.address}
          onChange={(address) => {
            set({ address });
          }}
        />
      </div>
      <Button type="submit" size="lg" className="self-end max-md:h-11 max-md:w-full" disabled={save.pending}>
        {save.pending ? <Spinner /> : <Save />} Lưu thông tin shop
      </Button>
      {leave.ask}
    </form>
  );
}
