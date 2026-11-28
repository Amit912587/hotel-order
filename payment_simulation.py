"""Pure payment-demo decision logic; this module never persists payment credentials."""

import random
import re
from typing import Any


SUCCESS_CARD = "4111111111111111"
FAILED_CARD = "4000000000000002"


def luhn_valid(number: str) -> bool:
    if not re.fullmatch(r"\d{13,19}", number):
        return False
    digits = [int(char) for char in number]
    checksum = 0
    parity = len(digits) % 2
    for index, digit in enumerate(digits):
        if index % 2 == parity:
            digit *= 2
            if digit > 9:
                digit -= 9
        checksum += digit
    return checksum % 10 == 0


def simulate_payment(method: str, payment_details: dict[str, Any], rng: Any = random) -> str:
    """Return SUCCESS or FAILED using the documented deterministic demo cases."""
    if method == "CARD":
        card_number = payment_details.get("cardNumber", "")
        if card_number == SUCCESS_CARD:
            return "SUCCESS"
        if card_number == FAILED_CARD:
            return "FAILED"
    elif method == "UPI":
        upi_id = str(payment_details.get("upiId", "")).lower()
        if upi_id.endswith("@success"):
            return "SUCCESS"
        if upi_id.endswith("@fail"):
            return "FAILED"
    return "SUCCESS" if rng.random() < 0.85 else "FAILED"
