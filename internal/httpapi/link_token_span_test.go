package httpapi

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"go.opentelemetry.io/otel"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
)

// Dấu vết của GET /api/v1/web/payment-links/{token} không chứa token: ai đọc được dấu vết cũng không mở được link của khách.
//
//nolint:paralleltest // đặt tracer provider toàn cục
func TestWebPaymentLink_SpanHidesToken(t *testing.T) {
	exp := tracetest.NewInMemoryExporter()
	prev := otel.GetTracerProvider()
	otel.SetTracerProvider(sdktrace.NewTracerProvider(sdktrace.WithSyncer(exp)))
	t.Cleanup(func() { otel.SetTracerProvider(prev) })

	token := strings.Repeat("a", 32)
	rec := httptest.NewRecorder()
	NewServer(Deps{}).ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/v1/web/payment-links/"+token, nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("không có khóa dịch vụ: %d %s", rec.Code, rec.Body.String())
	}
	found := false
	for _, s := range exp.GetSpans() {
		found = found || strings.Contains(s.Name, "payment-links")
		for _, a := range s.Attributes {
			if strings.Contains(a.Value.String(), token) {
				t.Errorf("span %s có token ở %s", s.Name, a.Key)
			}
		}
	}
	if !found {
		t.Fatal("không có span của đường này")
	}
}
