# Sirius Food

A university-café storefront with dish browsing, promo codes, loyalty points,
sandbox card payments, and a timeline for order cancellations and refunds.

## Architecture

Next.js and TypeScript power the storefront. FastAPI handles orders and
payments with PostgreSQL and Redis. RabbitMQ consumers receive events through
a transactional outbox and apply Saga compensations when an order is cancelled.
Stripe integration uses test mode only.

## Run locally

See [deployment instructions](docs/deploy.md) for a separate Docker Compose
stack, database migrations, and catalog setup. The storefront defaults to
http://127.0.0.1:8080/menu.

## Check the logic

Run `python -m pytest tests/practice/test_payments.py tests/practice/test_loyalty.py tests/test_architecture.py -q`.
The tests cover payment idempotency, webhook verification, discounts, points,
and compensation. PostgreSQL concurrency and load scenarios use a separate
database named `practice_test_*`.
