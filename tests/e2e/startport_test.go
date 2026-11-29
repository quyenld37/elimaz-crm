package e2e

import (
	"context"
	"net"
	"os/exec"
	"strconv"
	"testing"
	"time"
)

// maxPortAttempts là số lần thử cổng khác khi tiến trình con thoát trước lúc sẵn sàng (cổng bị tiến trình khác chiếm).
const maxPortAttempts = 5

// startRoleOnFreePort khởi động tiến trình con nghe một cổng do bên gọi dựng vào env (mkEnv) và chờ GET readyPath = 200.
// Cổng tìm bằng freePort rồi mới đóng, nên giữa lúc đóng và lúc tiến trình bind có thể bị test song song khác chiếm
// ("bind: address already in use"): tiến trình thoát trước khi sẵn sàng thì chọn cổng khác và chạy lại, tối đa
// maxPortAttempts lần. Lỗi khác (quá hạn chờ trong khi tiến trình còn sống) báo ngay, không thử lại.
func startRoleOnFreePort(t *testing.T, bin string, mkEnv func(port int) []string, readyPath string) (port int, cmd *exec.Cmd, done <-chan error, stdout, stderr *lineBuffer) {
	t.Helper()
	return startRoleOnPort(t, bin, mkEnv, readyPath, func() int { return freePort(t) })
}

// startRoleOnPort như startRoleOnFreePort nhưng cổng do pick chọn mỗi lần thử (test dùng để ép lần đầu trùng cổng).
func startRoleOnPort(t *testing.T, bin string, mkEnv func(port int) []string, readyPath string, pick func() int) (port int, cmd *exec.Cmd, done <-chan error, stdout, stderr *lineBuffer) {
	t.Helper()
	for attempt := 1; ; attempt++ {
		port = pick()
		var exited bool
		cmd, done, stdout, stderr, exited = tryStartOnPort(t, bin, mkEnv(port), port, readyPath)
		if !exited {
			return port, cmd, done, stdout, stderr
		}
		if attempt >= maxPortAttempts {
			t.Fatalf("tiến trình thoát trước khi sẵn sàng sau %d lần thử cổng\nstdout:\n%s\nstderr:\n%s", attempt, stdout.String(), stderr.String())
		}
		t.Logf("cổng %d không dùng được, thử cổng khác (lần %d)", port, attempt+1)
	}
}

// tryStartOnPort chạy tiến trình một lần trên cổng port và chờ GET readyPath = 200. exited = true khi tiến trình thoát
// trước lúc sẵn sàng (thường vì cổng bị chiếm): bên gọi chọn cổng khác. Quá hạn chờ khi tiến trình còn sống thì
// Fatal ngay, không thử lại.
func tryStartOnPort(t *testing.T, bin string, env []string, port int, readyPath string) (cmd *exec.Cmd, done <-chan error, stdout, stderr *lineBuffer, exited bool) {
	t.Helper()
	cmd, done, stdout, stderr = startRole(t, bin, env)
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	ready := make(chan error, 1)
	go func() { ready <- waitReady(ctx, "http://127.0.0.1:"+strconv.Itoa(port)+readyPath) }()
	select {
	case err := <-ready:
		if err != nil {
			t.Fatalf("tiến trình chưa sẵn sàng ở cổng %d: %v\nstdout:\n%s\nstderr:\n%s", port, err, stdout.String(), stderr.String())
		}
		return cmd, done, stdout, stderr, false
	case exitErr := <-done:
		t.Logf("tiến trình thoát trước lúc sẵn sàng (cổng %d): %v", port, exitErr)
		cancel()
		// waitReady dừng vì ctx đã hủy; chờ nó để không còn goroutine treo.
		if err := <-ready; err != nil {
			t.Logf("dừng chờ sẵn sàng: %v", err)
		}
		return cmd, done, stdout, stderr, true
	}
}

// Cổng bị chiếm ở lần thử đầu → helper thử cổng khác và tiến trình sẵn sàng (hãng giả thật).
func TestStartRoleOnPortRetriesWhenPortTaken(t *testing.T) {
	t.Parallel()
	bin := buildPackage(t, "./tools/fakecarrier")
	busy, err := (&net.ListenConfig{}).Listen(t.Context(), "tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = busy.Close() }()
	busyPort := busy.Addr().(*net.TCPAddr).Port
	calls := 0
	pick := func() int {
		calls++
		if calls == 1 {
			return busyPort
		}
		return freePort(t)
	}
	port, _, _, _, _ := startRoleOnPort(t, bin, func(p int) []string {
		return []string{"PORT=" + strconv.Itoa(p), "FAKECARRIER_WEBHOOK_SECRET=" + secret32, "FAKECARRIER_DATA=-"}
	}, "/health", pick)
	if calls != 2 || port == busyPort {
		t.Fatalf("muốn thử lại đúng 1 lần sang cổng khác: calls=%d port=%d busy=%d", calls, port, busyPort)
	}
}
