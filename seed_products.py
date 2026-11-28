#!/usr/bin/env python3
"""Insert or update the six PayDemo catalog items in DynamoDB."""

import argparse
import os

import boto3


PRODUCTS = [
    {"productId": "prod-coffee", "name": "Coffee & Pastry", "description": "A coffee and pastry for your next study break.", "price": 199, "imageUrl": "☕"},
    {"productId": "prod-essentials", "name": "Everyday Essentials Pack", "description": "A handy collection of everyday essentials.", "price": 499, "imageUrl": "✦"},
    {"productId": "prod-book", "name": "Design Thinking Handbook", "description": "A student-friendly guide to creative problem solving.", "price": 349, "imageUrl": "▤"},
    {"productId": "prod-music", "name": "One-Month Music Pass", "description": "A fictional pass for your study soundtrack.", "price": 129, "imageUrl": "♫"},
    {"productId": "prod-cinema", "name": "Movie Night Bundle", "description": "A pretend ticket and snack combo for two.", "price": 599, "imageUrl": "▶"},
    {"productId": "prod-course", "name": "Coding Mini-Course", "description": "A short, fictional course on web fundamentals.", "price": 799, "imageUrl": "⌘"},
]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--table", default=os.environ.get("PRODUCTS_TABLE"), help="DynamoDB Products table name")
    parser.add_argument("--region", default=os.environ.get("AWS_REGION"), help="AWS region (defaults to AWS CLI configuration)")
    args = parser.parse_args()
    if not args.table:
        parser.error("Pass --table or set PRODUCTS_TABLE.")

    dynamodb = boto3.resource("dynamodb", region_name=args.region)
    table = dynamodb.Table(args.table)
    with table.batch_writer() as batch:
        for product in PRODUCTS:
            batch.put_item(Item=product)
    print(f"Seeded {len(PRODUCTS)} products into {args.table}.")


if __name__ == "__main__":
    main()
