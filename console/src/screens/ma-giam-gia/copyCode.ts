// Chép mã vào clipboard (danh sách và chi tiết mã); trang không an toàn (không có navigator.clipboard) thì báo bằng toast.
import { toast } from "../../ui";

export function copyCode(code: string) {
  const fail = () => {
    toast(`Trình duyệt không cho chép; mã: ${code}`, { tone: "err" });
  };
  try {
    navigator.clipboard.writeText(code).then(() => {
      toast(`Đã chép mã ${code}`);
    }, fail);
  } catch {
    fail(); // trang không an toàn: navigator.clipboard không có
  }
}
