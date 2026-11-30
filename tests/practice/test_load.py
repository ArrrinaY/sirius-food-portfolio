"""Opt-in concurrency load checks for practice tracks A and D."""

import asyncio
from collections import Counter
from datetime import datetime
from decimal import Decimal
import os
from pathlib import Path
from statistics import quantiles
from time import perf_counter
from unittest.mock import Mock

from fastapi import FastAPI, Request
import httpx
import pytest

from app.core.dependencies import get_current_user
from app.core.observability import ObservabilityMiddleware
from app.database import get_db
from app.models import Order, Payment, PromoCode, PromoCodeUsage, User
from app.modules.loyalty.repository import LoyaltyRepository
from app.modules.loyalty.service import LoyaltyService
from app.modules.orders.router import router as orders_router
from app.modules.payments.router import gateway, router as payments_router
from tests.practice.test_loyalty import promo


pytestmark = pytest.mark.skipif(
    os.environ.get("PRACTICE_LOAD") != "1" or not os.environ.get("PRACTICE_TEST_DATABASE_URL"),
    reason="Opt in with PRACTICE_LOAD=1 and a separate practice_test_* PostgreSQL database.",
)


@pytest.fixture
def load_app(database, monkeypatch):
    assert database.kw["bind"].dialect.name == "postgresql"
    app = FastAPI()
    app.add_middleware(ObservabilityMiddleware)
    app.include_router(orders_router, prefix="/orders")
    app.include_router(payments_router, prefix="/payments")

    def session():
        with database() as db:
            yield db

    def student(request: Request):
        with database() as db:
            user = db.get(User, int(request.headers["x-test-user"]))
            _ = user.role
            return user

    app.dependency_overrides[get_db] = session
    app.dependency_overrides[get_current_user] = student
    monkeypatch.setattr("app.modules.orders.service.OrderService.dispatch_notifications", Mock())
    return app


@pytest.fixture(scope="module")
def load_report():
    started = datetime.now().astimezone()
    path = Path(__file__).resolve().parents[2] / "reports" / "practice-load" / "latest.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    results = {}
    yield results
    lines = [
        "# Нагрузочные тесты учебной практики",
        "",
        f"Начало прогона — {started:%d.%m.%Y %H:%M:%S %Z}",
        "",
        "| Сценарий | Результат | Ответов | HTTP-статусы | p95, мс |",
        "|---|---|---:|---|---:|",
    ]
    for track in ("A — последнее применение промокода", "D — платежи и повторы"):
        result = results.get(track, {})
        status = result.get("status", "Не запущен")
        lines.append(
            f"| {track} | {status} | {result.get('count', '—')} | "
            f"{result.get('statuses', '—')} | {result.get('p95', '—')} |"
        )
    lines.extend([
        "",
        "Ожидаемые результаты",
        "",
        "- A — 1 заказ и 999 отказов по лимиту.",
        "- D — 100 платежей и 100 повторов без дублей.",
        "",
        "p95 измеряется после входа в группу активных запросов. "
        "Stripe подменён тестовым адаптером.",
    ])
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


async def run_requests(app, path, requests, result, concurrency=100):
    semaphore = asyncio.Semaphore(concurrency)
    timings = []
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://practice-load",
    ) as client:
        async def send(body, headers):
            async with semaphore:
                started = perf_counter()
                response = await client.post(path, json=body, headers=headers)
                timings.append((perf_counter() - started) * 1000)
                return response

        responses = await asyncio.gather(*(send(body, headers) for body, headers in requests))
    p95 = quantiles(timings, n=100, method="inclusive")[94]
    statuses = Counter(r.status_code for r in responses)
    result.update(count=len(responses), p95=f"{p95:.1f}",
                  statuses=", ".join(f"{code} × {count}" for code, count in sorted(statuses.items())))
    return responses


def test_load_1000_requests_for_last_promo(load_report, database, load_app):
    result = load_report["A — последнее применение промокода"] = {"status": "Не пройден"}
    with database() as db:
        promo(db, max_uses=1)
        db.add_all(User(id=i, email=f"load-{i}@example.com", password_hash="unused",
                        role_id=1, balance=1000) for i in range(3, 1001))
        db.commit()
    body = {"item_id": 1, "quantity": 1, "promo_code": "STUDENT10"}
    requests = [(body, {"x-test-user": str(i)}) for i in range(1, 1001)]
    responses = asyncio.run(run_requests(load_app, "/orders/create", requests, result))
    assert Counter(r.status_code for r in responses) == {200: 1, 400: 999}
    assert {r.json()["detail"] for r in responses if r.status_code == 400} == {"Промокод исчерпан"}
    with database() as db:
        assert db.query(PromoCode).one().current_uses == 1
        assert db.query(PromoCodeUsage).count() == db.query(Order).count() == 1
    result["status"] = "Пройден"


def test_load_100_payments_and_replays(load_report, database, load_app):
    result = load_report["D — платежи и повторы"] = {"status": "Не пройден"}
    order_ids = []
    with database() as db:
        service = LoyaltyService(LoyaltyRepository(db))
        for _ in range(100):
            order_ids.append(service.create_order(1, 1, 1, payment_method="external"))
    adapter = Mock()
    adapter.create.side_effect = lambda order_id, *_: {"id": f"pi_load_{order_id}"}
    load_app.dependency_overrides[gateway] = lambda: adapter
    batch = [
        ({"order_id": order_id, "amount": "200.00"},
         {"x-test-user": "1", "Idempotency-Key": f"load-{order_id}"})
        for order_id in order_ids
    ]
    responses = asyncio.run(run_requests(load_app, "/payments", batch + batch, result))
    assert all(r.status_code == 200 for r in responses)
    first, repeated = responses[:100], responses[100:]
    assert [r.json()["id"] for r in first] == [r.json()["id"] for r in repeated]
    assert len({r.json()["id"] for r in first}) == 100
    assert adapter.create.call_count == 100
    with database() as db:
        assert db.query(Payment).count() == 100
        assert db.get(User, 1).balance == Decimal("1000")
    result["status"] = "Пройден"
