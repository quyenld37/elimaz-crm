// Hết phiên giữa chừng: đăng nhập lại ngay trên màn đang làm, không đóng được, chữ đang nhập bên dưới còn nguyên.
import { KeyRound } from "lucide-react";
import { whoAmI } from "../../app/authApi";
import { sessionGate } from "../../app/session";
import { Popup, PopupBody } from "../../shared/khung";
import { LoginForm } from "./LoginForm";

export function ReloginDialog() {
  return (
    <Popup
      icon={KeyRound}
      tone="warning"
      title="Đăng nhập lại"
      text="Phiên đã hết hạn. Đăng nhập lại để làm tiếp, chữ đang nhập vẫn còn."
      closable={false}
      onClose={() => undefined}
    >
      <PopupBody>
        <LoginForm
          onDone={async () => {
            // Đúng người thì các yêu cầu đang chờ được gửi tiếp; người khác thì cổng nạp lại trang.
            sessionGate.relogged((await whoAmI()).userId);
          }}
        />
      </PopupBody>
    </Popup>
  );
}
