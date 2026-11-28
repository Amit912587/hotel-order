from backend.payment_simulation import (
    FAILED_CARD,
    SUCCESS_CARD,
    luhn_valid,
    simulate_payment,
)


class FixedRandom:
    def __init__(self, value):
        self.value = value

    def random(self):
        return self.value


def test_documented_demo_card_outcomes():
    assert simulate_payment("CARD", {"cardNumber": SUCCESS_CARD}) == "SUCCESS"
    assert simulate_payment("CARD", {"cardNumber": FAILED_CARD}) == "FAILED"


def test_documented_demo_upi_outcomes():
    assert simulate_payment("UPI", {"upiId": "student@success"}) == "SUCCESS"
    assert simulate_payment("UPI", {"upiId": "student@FAIL"}) == "FAILED"


def test_other_methods_use_eighty_five_percent_success_threshold():
    assert simulate_payment("WALLET", {}, FixedRandom(0.84)) == "SUCCESS"
    assert simulate_payment("WALLET", {}, FixedRandom(0.85)) == "FAILED"


def test_luhn_validation():
    assert luhn_valid(SUCCESS_CARD)
    assert not luhn_valid("4111111111111112")
    assert not luhn_valid("123")
