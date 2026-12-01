package httpapi

import (
	"testing"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Task 629: dropOff đi vào lõi và ra lại nguyên vẹn; vắng thì không hiện (tài khoản cũ giữ JSON cũ).
func TestCarrierOptionsDropOffRoundTrip(t *testing.T) {
	t.Parallel()
	for _, o := range []fulfillment.Options{
		{}, {Pickup: true}, {DropOff: true}, {DropOff: true, Payer: "shop", PartialDelivery: "allow"},
	} {
		out := carrierOptionsOut(o)
		if out.DropOff.Or(false) != o.DropOff || out.DropOff.IsSet() != o.DropOff {
			t.Errorf("%+v: dropOff ra = %+v", o, out.DropOff)
		}
		if got := carrierOptionsIn(out); got != o {
			t.Errorf("vòng vào-ra: được %+v, muốn %+v", got, o)
		}
	}
}
