package spx

import "elimaz.com.vn/crm/internal/modules/fulfillment"

// MapCanonical đổi status_code của SPX (Guide "Order status code") sang trạng thái chuẩn theo docs/carriers/spx.md. Mã
// mơ hồ (3001 On Hold, 5001 Pickup Failed, 6002 Return Failed) và mã lạ → (CanonUnknown, false): không ép sang trạng
// thái kết thúc, chờ người.
func (*Adapter) MapCanonical(raw string) (fulfillment.Canonical, bool) {
	switch raw {
	case "1001":
		return fulfillment.CanonAwaitingPickup, true
	case "2001":
		return fulfillment.CanonInTransit, true
	case "2006":
		return fulfillment.CanonOutForDelivery, true
	case "4001":
		return fulfillment.CanonDelivered, true
	case "5002":
		return fulfillment.CanonDamaged, true
	case "5003":
		return fulfillment.CanonLost, true
	case "6001":
		return fulfillment.CanonReturning, true
	case "6003":
		return fulfillment.CanonReturnedToShop, true
	case "7001":
		return fulfillment.CanonCancelled, true
	}
	return fulfillment.CanonUnknown, false
}

// MapStatus đổi mã thô qua MapCanonical và fulfillment.StatusFromCanonical.
func (a *Adapter) MapStatus(raw string) (fulfillment.Status, bool) {
	c, _ := a.MapCanonical(raw)
	return fulfillment.StatusFromCanonical(c)
}
