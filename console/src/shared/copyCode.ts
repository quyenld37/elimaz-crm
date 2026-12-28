import { toast } from "sonner";

/** Chép mã hay link để dán cho khách; trình duyệt không cho thì báo để chép tay. */
export function copyCode(code: string, done = `Đã sao chép ${code}`) {
  void navigator.clipboard.writeText(code).then(
    () => toast.success(done),
    () => toast.error("Chưa sao chép được", { description: "Bôi đen rồi chép tay." }),
  );
}
