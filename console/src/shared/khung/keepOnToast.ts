/** Thông báo nổi trên hộp thoại: bấm vào nó không tính là bấm ra ngoài, không đóng hộp. */
export function keepOnToast(e: { target: EventTarget | null; preventDefault: () => void }) {
  if (e.target instanceof Element && e.target.closest("[data-sonner-toaster]") !== null) e.preventDefault();
}
