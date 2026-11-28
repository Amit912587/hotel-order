# PayDemo — Online Payment Demo

PayDemo is a college-project demonstration of a digital payment flow: account registration and email verification, product selection, simulated checkout, payment outcome, receipt, and transaction history.

> **DEMO MODE — No real money is transferred.** This project does not use a payment gateway, contact a bank, or charge a payment method. Never enter real payment credentials.

## Features

- Responsive plain HTML, CSS, and JavaScript frontend with a blue/purple theme.
- AWS mode uses Amazon Cognito for email/password sign-up, email verification, and JWT-authorized API requests.
- Local mock mode exercises the main flow using browser storage without AWS.
- Six sample products, checkout with UPI/card/wallet choices, deterministic demo outcomes, and a printable receipt.
- Authenticated transaction history and owner-checked receipt lookups.
- AWS SAM infrastructure for API Gateway, four Python 3.12 Lambda functions, DynamoDB, Cognito, CloudWatch log groups, a private S3 bucket, and CloudFront.
- Card number, name, expiry, and CVV are used only during the simulated request. Transaction records contain only the payment method and (for cards) the last four digits.

## Architecture

```mermaid
flowchart LR
  Browser[Browser: static HTML/CSS/JS] -->|HTTPS| CDN[CloudFront]
  CDN -->|Origin Access Control| S3[Private S3 frontend bucket]
  Browser -->|Cognito sign-up / login| Cognito[Amazon Cognito User Pool]
  Browser -->|JWT + REST| API[Amazon API Gateway]
  API -->|Cognito authorizer| Cognito
  API --> Products[Lambda: get_products]
  API --> Create[Lambda: create_payment]
  API --> History[Lambda: get_history]
  API --> Receipt[Lambda: get_payment]
  Products --> ProductTable[(DynamoDB Products)]
  Create --> ProductTable
  Create --> TxnTable[(DynamoDB Transactions)]
  History --> TxnTable
  Receipt --> TxnTable
  Cognito -. manages identities; no passwords in app tables .-> Users[(DynamoDB Users)]
  Products -. structured logs .-> Logs[CloudWatch]
  Create -. structured logs .-> Logs
  History -. structured logs .-> Logs
  Receipt -. structured logs .-> Logs
```

`Users` is provisioned for the requested schema and future non-sensitive profile metadata. Cognito is the identity source of truth; credentials are not copied into DynamoDB. The frontend demo mode uses localStorage for mock accounts and transactions and is not a production authentication system.

## Folder structure

```text
online-payment-demo/
├── frontend/
│   ├── index.html
│   ├── login.html
│   ├── register.html
│   ├── products.html
│   ├── checkout.html
│   ├── processing.html
│   ├── result.html
│   ├── history.html
│   ├── 404.html
│   ├── css/style.css
│   └── js/
│       ├── config.js
│       ├── api.js
│       ├── auth.js
│       └── checkout.js
├── backend/
│   ├── app.py
│   └── payment_simulation.py
├── scripts/seed_products.py
├── tests/test_payment_simulation.py
├── template.yaml
└── README.md
```

## Local setup (no AWS required)

1. Serve the `frontend/` directory from a local HTTP server; for example, from the project root:

   ```powershell
   python -m http.server 8000 --directory frontend
   ```

2. Open `http://localhost:8000/`. `frontend/js/config.js` defaults to `mockMode: true`.
3. Create an account. In mock mode the email verification code is displayed on the registration page; no email is sent.
4. Sign in, select a demo product, and finish a simulated payment. Mock users and transactions are held in that browser's localStorage.

The local mock data is isolated to the browser profile. Clearing site storage removes it. Mock mode is for UI demonstrations only.

### Run the unit tests

From the project root, with Python and pytest installed:

```powershell
python -m pytest -q
```

The simulation tests exercise fixed success/failure outcomes, the 85% fallback decision, and card-number Luhn validation. The Lambda handlers use the AWS-provided `boto3` runtime package.

## AWS setup and deployment

**The commands below deploy resources and may incur AWS charges. Review the AWS account, region, permissions, quotas, and pricing first. No deployment command has been run as part of preparing this project.**

Prerequisites: AWS CLI configured with an authorized account, AWS SAM CLI, Python 3.12, and permission to create the listed AWS resources.

1. From the project root, build and deploy the SAM stack:

   ```powershell
   sam build
   sam deploy --guided
   ```

   Choose a stack name and region and confirm the change set. The stack creates the API, Cognito pool/client, DynamoDB tables, Lambda functions/roles, CloudWatch log groups, S3 bucket, CloudFront distribution, and private bucket policy.

2. After deployment completes, read the stack outputs. Set the values in `frontend/js/config.js`:

   ```javascript
   window.PAYDEMO_CONFIG = {
     mockMode: false,
     apiBaseUrl: "https://YOUR_API_ID.execute-api.YOUR_REGION.amazonaws.com/prod",
     cognitoRegion: "YOUR_REGION",
     userPoolId: "YOUR_USER_POOL_ID",
     userPoolClientId: "YOUR_USER_POOL_CLIENT_ID"
   };
   ```

   `ApiBaseUrl`, `CognitoUserPoolId`, and `CognitoUserPoolClientId` are SAM outputs. Keep the frontend config free of secrets; the Cognito app client is intentionally public and has no client secret.

3. Seed the six sample products. Use the `ProductsTable` name from the deployed stack, or its stack-prefixed name:

   ```powershell
   $env:PRODUCTS_TABLE = "YOUR_STACK_NAME-Products"
   python scripts/seed_products.py
   ```

   The command uses the AWS CLI credential chain and selected/default region. Alternatively, pass `--table` and `--region`.

4. Upload the static site to the private frontend bucket. Substitute the `FrontendBucketName` stack output:

   ```powershell
   aws s3 sync frontend/ s3://YOUR_FRONTEND_BUCKET --delete
   ```

5. Invalidate CloudFront after changing uploaded files. Substitute the `CloudFrontDistributionId` output:

   ```powershell
   aws cloudfront create-invalidation --distribution-id YOUR_DISTRIBUTION_ID --paths "/*"
   ```

6. Open the `CloudFrontUrl` output over HTTPS. Register a user and verify the email using the Cognito email delivery configuration for your account/region.

To redeploy frontend edits, sync the frontend folder and invalidate CloudFront again. To update backend or infrastructure changes, rebuild and redeploy with SAM.

## Demo payment outcomes

Use clearly fictitious demo information. These values exercise the simulation only:

| Method | Demo success | Demo failure |
|---|---|---|
| UPI | `student@success` | `student@fail` |
| Card | `4111 1111 1111 1111` | `4000 0000 0000 0002` |
| Wallet | Paytm, PhonePe, or Amazon Pay | Other eligible outcomes use the 85% simulation rule |

For card form validation, supply any name, a valid future `MM/YY` expiry, and a 3–4 digit fictitious CVV. The two demo card numbers pass the client/server Luhn checks. Other valid UPI IDs and cards, and wallet attempts, receive a simulated 85% success outcome. Never use a real card or UPI credential.

Every transaction gets a generated ID such as `TXN20261125A1B2C3`, an amount and timestamp, and a SUCCESS or FAILED status. Failed attempts are also stored so they appear in history. Card number, expiry, and CVV are not written to DynamoDB or application logs.

## API overview

| Method and path | Authentication | Purpose |
|---|---|---|
| `GET /products` | Public | List catalog items |
| `POST /payments` | Cognito JWT | Validate and create a simulated transaction |
| `GET /payments` | Cognito JWT | List only the caller's transactions |
| `GET /payments/{txnId}` | Cognito JWT | Return a receipt only to its owner |

The payment API uses Cognito User Pool authorization. History derives `userId` from the verified JWT `sub` claim, never from a caller-supplied field. Lambda roles are scoped to only the DynamoDB actions/tables needed by each handler.

## DynamoDB schema

- **Products** — `productId` (partition key), `name`, `description`, `price`, `imageUrl`.
- **Transactions** — `userId` (partition key), `txnId` (sort key), `productId`, `productName`, `amount`, `method`, `status`, `createdAt`, and optional safe display metadata (`last4` or wallet name). `TxnIdIndex` supports receipt lookup.
- **Users** — `userId` (partition key), reserved for non-sensitive user profile metadata. Cognito owns passwords, email verification, and identity attributes.

## Screenshots checklist for the college report

- Landing page with the visible demo-mode banner.
- Registration and email verification (mock code or Cognito verification).
- Login and the six-product catalog.
- Checkout with UPI, card, and wallet selections.
- Processing animation and a successful receipt.
- Failed transaction receipt and the demo transaction ID.
- Payment history showing status filters, transaction search, and receipt link.
- Cloud architecture diagram and a CloudWatch structured log entry (do not capture tokens or personal data).
