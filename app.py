"""AWS Lambda handlers for the PayDemo REST API."""

import json
import logging
import os
import re
import time
import uuid
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from typing import Any

import boto3
from boto3.dynamodb.conditions import Key

from payment_simulation import luhn_valid, simulate_payment

logger = logging.getLogger()
logger.setLevel(logging.INFO)

dynamodb = boto3.resource("dynamodb")
products_table = dynamodb.Table(os.environ["PRODUCTS_TABLE"])
transactions_table = dynamodb.Table(os.environ["TRANSACTIONS_TABLE"])
ALLOWED_METHODS = {"UPI", "CARD", "WALLET"}
ALLOWED_WALLETS = {"Paytm", "PhonePe", "Amazon Pay"}
UPI_PATTERN = re.compile(r"^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$")
CARD_EXPIRY_PATTERN = re.compile(r"^(0[1-9]|1[0-2])/(\d{2})$")


def _response(status_code: int, payload: dict[str, Any]) -> dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": os.environ.get("ALLOWED_ORIGIN", "*"),
            "Access-Control-Allow-Headers": "Content-Type,Authorization",
            "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
            "Cache-Control": "no-store",
        },
        "body": json.dumps(payload, default=_json_default),
    }


def _json_default(value: Any) -> Any:
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    raise TypeError(f"Object of type {type(value).__name__} is not JSON serializable")


def _claims(event: dict[str, Any]) -> dict[str, Any]:
    claims = event.get("requestContext", {}).get("authorizer", {}).get("claims")
    if not claims or not claims.get("sub"):
        raise ValueError("Authentication required.")
    return claims


def _required_string(value: Any, label: str, max_length: int = 256) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > max_length:
        raise ValueError(f"{label} is required and must be valid.")
    return value.strip()


def _validate_expiry(value: str) -> bool:
    match = CARD_EXPIRY_PATTERN.fullmatch(value)
    if not match:
        return False
    month = int(match.group(1))
    year = 2000 + int(match.group(2))
    now = datetime.now(timezone.utc)
    return (year, month) >= (now.year, now.month)


def _log_exception(event_name: str, error: Exception) -> None:
    logger.exception(json.dumps({"event": event_name, "errorType": type(error).__name__}))


def _validated_payment(event: dict[str, Any]) -> tuple[str, str, Decimal, dict[str, str]]:
    try:
        body = json.loads(event.get("body") or "{}")
    except (TypeError, json.JSONDecodeError) as exc:
        raise ValueError("Request body must be valid JSON.") from exc
    if not isinstance(body, dict):
        raise ValueError("Request body must be a JSON object.")

    product_id = _required_string(body.get("productId"), "productId", 80)
    method = _required_string(body.get("method"), "method", 20).upper()
    if method not in ALLOWED_METHODS:
        raise ValueError("Choose UPI, CARD, or WALLET as the payment method.")
    if isinstance(body.get("amount"), bool):
        raise ValueError("Amount must match the selected product.")
    try:
        amount = Decimal(str(body.get("amount")))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError("Amount must match the selected product.") from exc
    if not amount.is_finite() or amount <= 0 or amount.as_tuple().exponent < -2:
        raise ValueError("Amount must be a positive value with at most two decimal places.")

    details = body.get("paymentDetails")
    if not isinstance(details, dict):
        raise ValueError("Payment details are required.")
    payment_details: dict[str, str] = {}
    if method == "UPI":
        upi_id = _required_string(details.get("upiId"), "UPI ID", 100)
        if not UPI_PATTERN.fullmatch(upi_id):
            raise ValueError("Enter a valid demo UPI ID.")
        payment_details["upiId"] = upi_id
    elif method == "CARD":
        card_number = re.sub(r"\s+", "", _required_string(details.get("cardNumber"), "Card number", 23))
        card_name = _required_string(details.get("cardName"), "Cardholder name", 100)
        expiry = _required_string(details.get("expiry"), "Card expiry", 5)
        cvv = _required_string(details.get("cvv"), "Card CVV", 4)
        if not luhn_valid(card_number):
            raise ValueError("Enter a valid demo card number.")
        if len(card_name) < 2:
            raise ValueError("Enter a valid cardholder name.")
        if not _validate_expiry(expiry):
            raise ValueError("Enter a valid future expiry date in MM/YY format.")
        if not re.fullmatch(r"\d{3,4}", cvv):
            raise ValueError("Enter a valid demo CVV.")
        # These values are used only during this invocation and never logged or returned.
        payment_details["cardNumber"] = card_number
    else:
        wallet = _required_string(details.get("wallet"), "Wallet", 30)
        if wallet not in ALLOWED_WALLETS:
            raise ValueError("Choose Paytm, PhonePe, or Amazon Pay.")
        payment_details["wallet"] = wallet

    return product_id, method, amount, payment_details


def get_products(event: dict[str, Any], context: Any) -> dict[str, Any]:
    try:
        items = []
        scan_args = {
            "ProjectionExpression": "productId, #n, description, price, imageUrl",
            "ExpressionAttributeNames": {"#n": "name"},
        }
        while True:
            result = products_table.scan(**scan_args)
            items.extend(result.get("Items", []))
            if "LastEvaluatedKey" not in result:
                break
            scan_args["ExclusiveStartKey"] = result["LastEvaluatedKey"]
        return _response(200, {"products": items})
    except Exception as exc:
        _log_exception("products_list_failed", exc)
        return _response(500, {"message": "Unable to load demo products right now."})


def create_payment(event: dict[str, Any], context: Any) -> dict[str, Any]:
    try:
        user_id = _claims(event)["sub"]
        product_id, method, amount, details = _validated_payment(event)
        product_result = products_table.get_item(Key={"productId": product_id}, ConsistentRead=True)
        product = product_result.get("Item")
        if not product:
            return _response(404, {"message": "Demo product not found."})
        product_price = Decimal(str(product["price"]))
        if amount != product_price:
            return _response(400, {"message": "Amount does not match the selected product."})

        time.sleep(0.25)
        status = simulate_payment(method, details)
        created_at = datetime.now(timezone.utc).isoformat()
        txn_id = f"TXN{datetime.now(timezone.utc):%Y%m%d}{uuid.uuid4().hex[:8].upper()}"
        item: dict[str, Any] = {
            "userId": user_id,
            "txnId": txn_id,
            "productId": product_id,
            "productName": product["name"],
            "amount": product_price,
            "method": method,
            "status": status,
            "createdAt": created_at,
        }
        if method == "CARD":
            item["last4"] = details["cardNumber"][-4:]
        elif method == "WALLET":
            item["wallet"] = details["wallet"]
        transactions_table.put_item(Item=item, ConditionExpression="attribute_not_exists(userId) AND attribute_not_exists(txnId)")
        safe_record = {key: value for key, value in item.items() if key != "userId"}
        logger.info(json.dumps({"event": "demo_payment_created", "txnId": txn_id, "status": status, "method": method}))
        return _response(201, {"transaction": safe_record})
    except ValueError as exc:
        return _response(400, {"message": str(exc)})
    except Exception as exc:
        _log_exception("demo_payment_creation_failed", exc)
        return _response(500, {"message": "Unable to complete the demo payment. Please try again."})


def get_history(event: dict[str, Any], context: Any) -> dict[str, Any]:
    try:
        user_id = _claims(event)["sub"]
        items = []
        query_args = {
            "KeyConditionExpression": Key("userId").eq(user_id),
            "ProjectionExpression": "txnId, productId, productName, amount, #m, #s, createdAt, last4, wallet",
            "ExpressionAttributeNames": {"#m": "method", "#s": "status"},
            "ScanIndexForward": False,
        }
        while True:
            result = transactions_table.query(**query_args)
            items.extend(result.get("Items", []))
            if "LastEvaluatedKey" not in result:
                break
            query_args["ExclusiveStartKey"] = result["LastEvaluatedKey"]
        items.sort(key=lambda item: item.get("createdAt", ""), reverse=True)
        return _response(200, {"transactions": items})
    except ValueError as exc:
        return _response(401, {"message": str(exc)})
    except Exception as exc:
        _log_exception("demo_payment_history_failed", exc)
        return _response(500, {"message": "Unable to load payment history right now."})


def get_payment(event: dict[str, Any], context: Any) -> dict[str, Any]:
    try:
        user_id = _claims(event)["sub"]
        txn_id = _required_string(event.get("pathParameters", {}).get("txnId"), "Transaction ID", 40)
        result = transactions_table.query(
            IndexName="TxnIdIndex",
            KeyConditionExpression=Key("txnId").eq(txn_id),
            Limit=2,
        )
        records = result.get("Items", [])
        if not records or records[0].get("userId") != user_id:
            return _response(404, {"message": "Transaction not found."})
        record = {key: value for key, value in records[0].items() if key != "userId"}
        return _response(200, {"transaction": record})
    except ValueError as exc:
        return _response(400, {"message": str(exc)})
    except Exception as exc:
        _log_exception("demo_payment_receipt_failed", exc)
        return _response(500, {"message": "Unable to load this demo receipt right now."})
