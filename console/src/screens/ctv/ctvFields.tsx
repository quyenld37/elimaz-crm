// Ba ô đầu của hộp thêm/sửa CTV (họ tên, số điện thoại, email): trạng thái + ô nhập dùng chung để hai hộp không lệch nhau.
import { useState } from "react";
import { PhoneField, TextField } from "../../ui";

export function useContactFields(init: { fullName: string; phone: string; email: string }) {
  const [fullName, setFullName] = useState(init.fullName);
  const [phone, setPhone] = useState(init.phone);
  const [email, setEmail] = useState(init.email);
  const fields = (
    <>
      <TextField label="Họ tên" required value={fullName} onChange={setFullName} />
      <PhoneField label="Số điện thoại" required value={phone} onChange={setPhone} />
      <TextField label="Email" value={email} onChange={setEmail} />
    </>
  );
  return { fullName, phone, email, fields };
}
