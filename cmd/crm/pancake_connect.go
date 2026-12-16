package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/pancake"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// pancakeConnectCommand là lệnh `crm pancake-connect --staff-email <email> --page <mã page> --name <tên>` (chủ shop
// 15/12/2026): nối một page Pancake vào shop của nhân viên khi chưa có màn hình nối. Token page đọc từ biến
// PANCAKE_PAGE_TOKEN (không qua tham số dòng lệnh, để không nằm trong lịch sử shell hay danh sách tiến trình); token được
// kiểm bằng một lần đọc hội thoại trước khi lưu mã hóa; nối xong ghi một lệnh kéo tin 7 ngày gần nhất.
const pancakeConnectCommand = "pancake-connect"

// historyDays là số ngày lịch sử tin kéo về khi nối page.
const historyDays = 7

var (
	errPancakeConnectUsage = errors.New("cách gọi: PANCAKE_PAGE_TOKEN=<token> crm pancake-connect --staff-email <email> " +
		"--page <mã page Pancake> --name <tên page>")
	errPancakeToken = errors.New("token Pancake không đọc được hội thoại của page này")
)

func isPancakeConnectCommand(args []string) bool {
	return len(args) >= 1 && args[0] == pancakeConnectCommand
}

func pancakeConnectExit(err error, stderr io.Writer) int {
	return oneOffExit(pancakeConnectCommand, []error{errPancakeConnectUsage, errPancakeToken}, err, stderr)
}

func runPancakeConnect(ctx context.Context, cfg config.Config, args []string, getenv func(string) string, stdout io.Writer,
	logger *slog.Logger,
) error {
	fs := flag.NewFlagSet(pancakeConnectCommand, flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	email := fs.String("staff-email", "", "email của nhân viên nối page")
	pageID := fs.String("page", "", "mã page trên Pancake")
	name := fs.String("name", "", "tên page")
	token := logging.Secret(getenv("PANCAKE_PAGE_TOKEN"))
	if err := fs.Parse(args); err != nil || fs.NArg() != 0 || *email == "" || *pageID == "" || *name == "" || token == "" {
		return errPancakeConnectUsage
	}
	kr, err := fieldcrypt.ParseKeyring(logging.Secret(cfg.FieldEncKeys))
	if err != nil {
		return fmt.Errorf("đọc khóa mã hóa trường (FIELD_ENC_KEYS): %w", err)
	}
	h, err := pancake.New(pancake.Options{Logger: logger}).HealthCheck(ctx,
		channel.ChannelAccount{ExternalID: *pageID}, channel.Credentials{AccessToken: token})
	if err != nil {
		return fmt.Errorf("kiểm token Pancake: %w", err)
	}
	if !h.TokenValid {
		return errPancakeToken
	}
	d, err := openCommandDB(ctx, cfg)
	if err != nil {
		return err
	}
	defer d.Pool.Close()
	actor, err := identity.LoadUser(ctx, d, *email)
	if err != nil {
		return fmt.Errorf("nạp nhân viên nối page: %w", err)
	}
	var acc channel.ChannelAccount
	err = tenancy.WithTenant(ctx, d, actor.TenantID, func(tx pgx.Tx) error {
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return fmt.Errorf("đọc người bán của shop: %w", err)
		}
		acc, err = channel.Writer{RequestID: "cli-" + pancakeConnectCommand}.Connect(ctx, tx, kr, channel.ConnectInput{
			Channel: channel.ChannelPancake, PageID: *pageID, Name: *name, SellerID: seller, Token: token,
			TokenKind: channel.TokenPancakePage,
		}, actor)
		if err != nil {
			return err //nolint:wrapcheck // channel đã bọc việc đang làm
		}
		// Kéo lịch sử: hội thoại cập nhật trong historyDays ngày, mỗi hội thoại 30 tin gần nhất (chống trùng theo mã tin).
		since := time.Now().UTC().AddDate(0, 0, -historyDays)
		return channel.EnqueueBackfill(ctx, tx, acc, since, "pancake-connect:"+acc.ID.String()+":"+since.Format(time.DateOnly))
	})
	if err != nil {
		return err //nolint:wrapcheck // như trên
	}
	_, _ = fmt.Fprintf(stdout, "đã nối page %s (%s, nền tảng %s): tài khoản kênh %s, chế độ gửi %s\n",
		acc.Name, acc.ExternalID, pancake.Platform(acc.ExternalID), acc.ID, acc.SendMode)
	return nil
}
