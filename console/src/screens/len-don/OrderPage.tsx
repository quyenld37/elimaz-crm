// Trang /don/moi: đầu trang theo mockup docs/mockups/m2/len-don.html và form lên đơn (OrderForm, dùng lại ở M4).
// Tạo xong form tự trống để lên đơn tiếp (HV02); hộp báo trong form có liên kết mở đơn vừa tạo.
// /don/moi?khach=<mã hoặc id khách> (nút "Lên đơn" ở hồ sơ khách, Task 640): chọn sẵn khách đó (Task 648).
import { Kbd } from "@/components/ui/kbd";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { getCustomer, listCustomers } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Notice, PageHeader, Stack } from "../../ui";
import { CUSTOMER_TOPIC } from "./CustomerPicker";
import { OrderForm } from "./OrderForm";
import { NEW_ORDER_GUIDE } from "./guide";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** Khách chọn sẵn từ đường dẫn; hồ sơ đã gộp thì lên đơn cho hồ sơ gốc (rootId), như màn hồ sơ. */
function usePresetCustomer(param: string) {
  return useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "preset", param),
    enabled: param !== "",
    retry: false,
    queryFn: async () => {
      if (UUID.test(param)) {
        const c = await unwrap(getCustomer({ path: { id: param } }));
        return { id: c.rootId, code: c.code, fullName: c.fullName };
      }
      const found = await unwrap(listCustomers({ query: { q: param, limit: 5 } }));
      const c = found.items.find((x) => x.code.toLowerCase() === param.toLowerCase());
      return c === undefined ? null : { id: c.id, code: c.code, fullName: c.fullName };
    },
  });
}

export function OrderPage() {
  const [params] = useSearchParams();
  const khach = (params.get("khach") ?? "").trim();
  const preset = usePresetCustomer(khach);
  const waiting = khach !== "" && preset.isPending;
  const missing = khach !== "" && !waiting && (preset.data ?? null) === null;
  return (
    <Stack gap="lg">
      <PageHeader
        guide={NEW_ORDER_GUIDE}
        title="Lên đơn"
        crumbs={[{ label: "Đơn hàng", to: "/don" }, { label: "Lên đơn" }]}
        meta="Đơn nhập tay: khách gọi điện, nhắn Zalo, Messenger."
        actions={
          <div className="ld-keys">
            <Kbd className="kbd">F2</Kbd>
            <span className="small muted">khách</span>
            <Kbd className="kbd">F3</Kbd>
            <span className="small muted">thêm dòng</span>
            <Kbd className="kbd">Ctrl</Kbd>
            <Kbd className="kbd">Enter</Kbd>
            <span className="small muted">lưu và xác nhận</span>
          </div>
        }
      />
      {waiting && <p className="muted small">Đang mở hồ sơ khách…</p>}
      {missing && <Notice tone="warn">Không mở được khách "{khach}". Chọn khách ở ô tìm bên dưới.</Notice>}
      {!waiting && (
        <OrderForm
          key={preset.data?.id ?? "none"}
          {...(preset.data == null ? {} : { initialCustomer: preset.data })}
          onCreated={() => undefined}
        />
      )}
    </Stack>
  );
}
