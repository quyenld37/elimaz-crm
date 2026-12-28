// Khối "Địa chỉ lấy hàng của kho": hãng đến đây lấy hàng. Màn Cài đặt đơn dẫn tới khối này (?kho=…#dia-chi-lay-hang).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { Save, Warehouse as WarehouseIcon } from "lucide-react";
import { toast } from "sonner";
import {
  getWarehousePickup,
  listAdminUnits,
  listWarehouses,
  setWarehousePickup,
  type SetWarehousePickupRequest,
  type Warehouse,
  type WarehousePickup,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { AreaField } from "../../shared/AreaField";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  PickField,
  Section,
  TEXT_CONFLICT_NOT_LOADED,
  failToast,
  isConflict,
  useLeaveBlock,
  useLeaveGuard,
} from "../../shared/khung";
import { localPhone, shopProfileKey, useShopProfile } from "../../shared/shopProfile";
import { MAX, pickupBody, validatePickup, type PickupValues } from "./shopRules";
import { TextField } from "./TextField";
import { TEXT_CONFLICT_LOADED, TypedBefore, useDraft, type Reload } from "./useDraft";

export const PICKUP_ANCHOR = "dia-chi-lay-hang";

export function PickupForm() {
  // Link nhắc ở màn Cài đặt đơn chỉ rõ kho. Đổi kho không ghi lên đường link: khối bên cạnh đang gõ dở thì đổi link là
  // bị hỏi rời màn.
  const [params] = useSearchParams();
  const [picked, setPicked] = useState(params.get("kho"));
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
  });
  const active = warehouses.data?.filter((w) => w.status === "active") ?? [];
  const warehouse = active.find((w) => w.id === picked) ?? active[0];
  const leave = useLeaveGuard("Địa chỉ lấy hàng");
  useLeaveBlock(leave);
  return (
    <div id={PICKUP_ANCHOR} className="scroll-mt-16">
      <Section title="Địa chỉ lấy hàng của kho" className="flex flex-col gap-3">
        {warehouses.isPending ? (
          <LoadingLines />
        ) : warehouses.data === undefined ? (
          <ErrorBlock error={warehouses.error} what="danh sách kho" onRetry={() => void warehouses.refetch()} />
        ) : warehouse === undefined ? (
          <EmptyBlock icon={WarehouseIcon} title="Chưa có kho nào đang dùng" />
        ) : (
          <>
            {active.length > 1 && (
              <div className="md:w-1/2">
                <PickField
                  label="Kho"
                  empty="Chọn kho"
                  value={warehouse.id}
                  options={active}
                  disabled={false}
                  className="max-md:data-[size=default]:h-11"
                  onChange={(id) => {
                    leave.guard(() => {
                      setPicked(id);
                    });
                  }}
                />
              </div>
            )}
            <Pickup key={warehouse.id} warehouse={warehouse} onDirty={leave.setDirty} />
          </>
        )}
      </Section>
      {leave.ask}
    </div>
  );
}

function Pickup({ warehouse, onDirty }: { warehouse: Warehouse; onDirty: (v: boolean) => void }) {
  const id = warehouse.id;
  const pickup = useQuery({
    queryKey: queryKey("inventory.pickup", id),
    queryFn: () => unwrap(getWarehousePickup({ path: { id } })),
  });
  if (pickup.data !== undefined) {
    return <Fields warehouse={warehouse} saved={pickup.data} reload={() => pickup.refetch()} onDirty={onDirty} />;
  }
  if (pickup.isError) {
    return <ErrorBlock error={pickup.error} what="địa chỉ lấy hàng" onRetry={() => void pickup.refetch()} />;
  }
  return <LoadingLines />;
}

/** Mở từ link có neo thì cuộn tới khối này, sau khi khối phía trên đã tải xong nên không còn đẩy nó xuống. */
function useScrollHere() {
  const { hash } = useLocation();
  const shop = useShopProfile();
  const [done, setDone] = useState(false);
  return (el: HTMLElement | null) => {
    if (el === null || done || shop.isLoading || hash !== `#${PICKUP_ANCHOR}`) return;
    setDone(true);
    requestAnimationFrame(() => {
      document.getElementById(PICKUP_ANCHOR)?.scrollIntoView();
    });
  };
}

function Fields({
  warehouse,
  saved,
  reload,
  onDirty,
}: {
  warehouse: Warehouse;
  saved: WarehousePickup;
  reload: Reload;
  onDirty: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const scrollHere = useScrollHere();
  const form = useDraft<PickupValues>(
    {
      name: saved.name ?? "",
      phone: localPhone(saved.phone ?? ""),
      line: saved.line ?? "",
      provinceCode: saved.provinceCode ?? "",
      wardCode: saved.wardCode ?? "",
      wardName: saved.wardName ?? "",
    },
    saved.version,
  );
  const [tried, setTried] = useState(false);
  const save = useWriteAction((key, body: SetWarehousePickupRequest) =>
    unwrap(setWarehousePickup({ path: { id: warehouse.id }, body, headers: { "Idempotency-Key": key } })),
  );
  const v = form.values;
  const errors = tried ? validatePickup(v) : {};
  const provinces = useQuery({
    queryKey: queryKey("customer.admin-units", "", ""),
    staleTime: Infinity,
    queryFn: () => unwrap(listAdminUnits({})),
  });
  const provinceName = (code: string) => provinces.data?.items.find((u) => u.code === code)?.name ?? code;
  const set = (patch: Partial<PickupValues>) => {
    form.set(patch);
    onDirty(true);
  };

  const submit = async () => {
    setTried(true);
    if (Object.keys(validatePickup(v)).length > 0) return;
    const r = await save.run(pickupBody(v, form.version));
    if (r.ok) {
      qc.setQueryData(queryKey("inventory.pickup", warehouse.id), r.data);
      // Phiếu in lấy SĐT, địa chỉ của kho qua thông tin shop.
      void qc.invalidateQueries({ queryKey: shopProfileKey });
      form.saved();
      onDirty(false);
      setTried(false);
      toast.success(`Đã lưu địa chỉ lấy hàng của ${warehouse.name}`, {
        description: "Áp cho đơn gửi hãng từ giờ. Đơn đã gửi giữ địa chỉ cũ.",
      });
      return;
    }
    if (!isConflict(r.error)) {
      failToast("Chưa lưu được địa chỉ lấy hàng", r.error);
      return;
    }
    if ((await reload()).isError) {
      failToast("Chưa lưu được địa chỉ lấy hàng", TEXT_CONFLICT_NOT_LOADED);
      return;
    }
    failToast("Chưa lưu được địa chỉ lấy hàng", TEXT_CONFLICT_LOADED);
    form.conflict();
    onDirty(false);
    setTried(false);
  };

  const wardText = (x: PickupValues) => (x.wardName !== "" ? x.wardName : x.wardCode === "" ? "" : `mã ${x.wardCode}`);
  return (
    <form
      ref={scrollHere}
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
            ["Người giao", form.typed.name, v.name],
            ["SĐT", form.typed.phone, v.phone],
            ["Số nhà, đường", form.typed.line, v.line],
            ["Tỉnh, thành phố", provinceName(form.typed.provinceCode), provinceName(v.provinceCode)],
            ["Xã, phường", wardText(form.typed), wardText(v)],
          ]}
          onClose={form.forget}
        />
      )}
      {(saved.wardCode ?? "") === "" && (
        <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
          Kho chưa có địa chỉ lấy hàng, chưa gửi đơn sang SPX được.
        </p>
      )}
      <div className="grid items-start gap-3 md:grid-cols-2">
        <TextField
          id="lay-ten"
          label="Người giao *"
          placeholder="VD: Kho ELIMAZ"
          maxLength={MAX.pickupName}
          disabled={save.pending}
          value={v.name}
          error={errors.name}
          onChange={(name) => {
            set({ name });
          }}
        />
        <TextField
          id="lay-sdt"
          label="SĐT người giao *"
          inputMode="tel"
          placeholder="VD: 0900 000 000"
          maxLength={MAX.phone}
          disabled={save.pending}
          value={v.phone}
          error={errors.phone}
          onChange={(phone) => {
            set({ phone });
          }}
        />
        <TextField
          id="lay-dia-chi"
          label="Số nhà, đường *"
          className="md:col-span-2"
          placeholder="VD: Số 1 đường Thử"
          maxLength={MAX.pickupLine}
          disabled={save.pending}
          value={v.line}
          error={errors.line}
          onChange={(line) => {
            set({ line });
          }}
        />
        <AreaField
          label="Tỉnh, thành phố *"
          value={v.provinceCode}
          disabled={save.pending}
          error={errors.provinceCode}
          onChange={(u) => {
            if (u.code !== v.provinceCode) set({ provinceCode: u.code, wardCode: "", wardName: "" });
          }}
        />
        {/* Danh mục chỉ trả 50 xã một lần: tên xã đã lưu lấy từ wardName; mã không còn trong danh mục thì ghi mã. */}
        <AreaField
          label="Xã, phường *"
          parent={v.provinceCode}
          value={v.wardCode}
          valueName={v.wardName !== "" ? v.wardName : wardText(v) === "" ? undefined : `Xã đã lưu (${wardText(v)})`}
          disabled={save.pending || v.provinceCode === ""}
          error={errors.wardCode}
          onChange={(u) => {
            set({ wardCode: u.code, wardName: u.name });
          }}
        />
      </div>
      <Button type="submit" size="lg" className="self-end max-md:h-11 max-md:w-full" disabled={save.pending}>
        {save.pending ? <Spinner /> : <Save />} Lưu địa chỉ lấy hàng
      </Button>
    </form>
  );
}
