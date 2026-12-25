import { toast } from "sonner";

/** Chép mã để dán cho khách; trình duyệt không cho thì báo để chép tay. */
export function copyCode(code: string) {
  void navigator.clipboard.writeText(code).then(
    () => toast.success(`Đã sao chép ${code}`),
    () => toast.error("Chưa sao chép được", { description: "Bôi đen mã rồi chép tay." }),
  );
}
