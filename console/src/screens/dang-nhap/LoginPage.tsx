// Trang đăng nhập (không có menu). Đăng ký ở shell/App.tsx, không qua route.tsx: trang này không theo quyền nào.
import { Card, CardContent } from "@/components/ui/card";
import { LoginForm } from "./LoginForm";

export function LoginPage({ onDone }: { onDone: () => void }) {
  return (
    <main className="grid min-h-svh place-items-center bg-page p-4">
      <Card className="w-full max-w-sm">
        <CardContent className="flex flex-col gap-5 py-2">
          <div className="flex flex-col items-center gap-2">
            <span className="grid size-11 place-items-center rounded-xl bg-logo font-bold text-logo-foreground">M</span>
            <h1 className="text-2xl font-bold tracking-tight">Đăng nhập</h1>
          </div>
          <LoginForm onDone={onDone} />
        </CardContent>
      </Card>
    </main>
  );
}
