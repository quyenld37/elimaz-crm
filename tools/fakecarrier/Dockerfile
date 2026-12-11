# Image của hãng vận chuyển giả (Task M1-31), chỉ dev và staging. Dựng từ gốc apps/crm:
#   docker build -f tools/fakecarrier/Dockerfile -t crm-fakecarrier:dev .
# Ghim cùng image dựng và image chạy với Dockerfile chính (digest lấy ngày 18/11/2026).
ARG GO_IMAGE=golang:1.27.5-trixie@sha256:0927a69e8e51ee2a7c8a9eebd81faf0dc9b363f3192a7e84f8c9b41635565f3c
ARG RUN_IMAGE=gcr.io/distroless/static-debian12:nonroot@sha256:afa5c872c891853ca7fcf1f12c3edb23f7eeef36189728842dd51042ff57f7ab

FROM ${GO_IMAGE} AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY internal ./internal
# migrations: gói nhúng mà internal/platform/db cần (fakecarrier nhập adapters/carrier/fake → fulfillment → db).
COPY migrations ./migrations
COPY tools/fakecarrier ./tools/fakecarrier
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -o /out/fakecarrier ./tools/fakecarrier && mkdir -p /out/data

FROM ${RUN_IMAGE}
COPY --from=build /out/fakecarrier /fakecarrier
# Thư mục dữ liệu (FAKECARRIER_DATA=/data/… ở compose dev, Task 395): volume có tên lấy chủ sở hữu từ image ở lần gắn đầu.
COPY --from=build --chown=65532:65532 /out/data /data
USER 65532:65532
EXPOSE 4194
ENTRYPOINT ["/fakecarrier"]
