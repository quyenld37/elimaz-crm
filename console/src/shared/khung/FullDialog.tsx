// Khung to để xem, sửa một thứ (đơn, sản phẩm, khách…): hộp thoại phủ màn trên máy tính, ngăn kéo từ đáy trên điện thoại. Bấm ra ngoài hay Esc cũng qua
// onClose, để nơi gọi hỏi lại khi còn chữ đang gõ.
import { useRef, useState, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { MOBILE_BREAKPOINT } from "@/hooks/use-mobile";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { keepOnToast } from "./keepOnToast";
import { Popup, PopupFooter } from "./Popup";
import { useReturnFocus } from "./returnFocus";

export function FullDialog({
  title,
  text,
  onClose,
  children,
}: {
  title: string;
  text: string;
  onClose: () => void;
  children: ReactNode;
}) {
  // Chốt kiểu khung lúc mở: đổi giữa chừng (xoay máy) là dựng lại children, mất hết chữ đang nhập.
  const [phone] = useState(() => window.innerWidth < MOBILE_BREAKPOINT);
  const returnFocus = useReturnFocus();
  const onOpenChange = (open: boolean) => {
    if (!open) onClose();
  };
  if (phone) {
    return (
      <Drawer open handleOnly onOpenChange={onOpenChange}>
        <DrawerContent
          onInteractOutside={keepOnToast}
          onCloseAutoFocus={returnFocus}
          className="h-[96dvh] bg-page data-[vaul-drawer-direction=bottom]:mt-0 data-[vaul-drawer-direction=bottom]:max-h-[96dvh]"
        >
          <DrawerTitle className="sr-only">{title}</DrawerTitle>
          <DrawerDescription className="sr-only">{text}</DrawerDescription>
          {children}
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        onInteractOutside={keepOnToast}
        onCloseAutoFocus={returnFocus}
        className="flex h-dvh max-w-none flex-col gap-0 rounded-none bg-page p-0 ring-0 sm:max-w-none"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">{text}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/**
 * `more`: câu giải thích và nút rời riêng của màn (khi rời không mất gì).
 * Còn chữ đang gõ thì hỏi trước khi rời; không thì đi luôn. `what`: thứ đang sửa, đứng đầu câu ("Đơn").
 * `title`: câu hỏi riêng của màn.
 */
export function useLeaveGuard(
  what: string,
  title = `${what} có thay đổi chưa lưu`,
  more: { text?: string; leave?: string; stay?: string } = {},
): {
  setDirty: (v: boolean) => void;
  isDirty: () => boolean;
  guard: (go: () => void) => void;
  ask: ReactNode;
} {
  const dirty = useRef(false);
  const [leave, setLeave] = useState<(() => void) | null>(null);
  return {
    setDirty: (v) => {
      dirty.current = v;
    },
    isDirty: () => dirty.current,
    guard: (go) => {
      if (dirty.current) setLeave(() => go);
      else go();
    },
    ask: leave !== null && (
      <Popup
        icon={TriangleAlert}
        tone="warning"
        title={title}
        text={more.text ?? "Thoát bây giờ thì các thay đổi vừa nhập sẽ mất"}
        onClose={() => {
          setLeave(null);
        }}
      >
        <PopupFooter
          cancel={more.stay ?? "Tiếp tục sửa"}
          confirm={more.leave ?? "Thoát không lưu"}
          danger
          onCancel={() => {
            setLeave(null);
          }}
          onConfirm={() => {
            dirty.current = false;
            setLeave(null);
            leave();
          }}
        />
      </Popup>
    ),
  };
}
