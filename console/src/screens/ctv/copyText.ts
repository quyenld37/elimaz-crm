import { toast } from "sonner";
import { failToast } from "../../shared/khung";

export function copyText(text: string, done: string): void {
  void navigator.clipboard.writeText(text).then(
    () => toast.success(done),
    () => {
      failToast("Chưa sao chép được", "Trình duyệt không cho sao chép, chọn chữ rồi chép tay");
    },
  );
}
