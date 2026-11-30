"""
Инфраструктурный слой модуля orders (Круг 3: Interface Adapters).

Единственный файл модуля, который знает о SQLAlchemy и о структуре
таблиц базы данных.
"""
from sqlalchemy.orm import Session

from app.models import KitchenOrder, MenuItem, Order, OutboxEvent, User, Payment, Delivery
from app.models import LoyaltyTransaction, PromoCompensation
from app.core.order_events import ORDER_CANCELLED, new_event
from app.core.observability import correlation_id
from app.modules.loyalty.service import money


class OrderRepository:
    """
    Класс отвечает исключительно за выполнение операций ввода-вывода
    в контексте СУБД PostgreSQL с использованием SQLAlchemy ORM.
    Бизнес-правила в данном классе отсутствуют.
    """

    def __init__(self, db: Session):
        self.db = db

    def get_user_by_id(self, user_id: int):
        """Извлечение объекта пользователя по идентификатору."""
        return (
            self.db.query(User).filter(User.id == user_id)
            .with_for_update().populate_existing().first()
        )

    def get_menu_item_by_id(self, item_id: int):
        """Извлечение объекта блюда из меню по идентификатору."""
        return self.db.query(MenuItem).filter(MenuItem.id == item_id).first()

    def update_user_balance(self, user, new_balance: float) -> None:
        """
        Изменение значения баланса пользователя.

        Транзакция НЕ фиксируется здесь: изменение баланса и создание заказа
        должны попасть в БД атомарно (как в MVP-версии, где был один commit).
        Фиксация выполняется в save_order().
        """
        user.balance = new_balance
        self.db.add(user)

    def save_order(self, user_id: int, item_id: int, quantity: int, charged_amount: float) -> int:
        """
        Создание новой записи заказа и фиксация транзакции
        (вместе с ранее изменённым балансом пользователя).
        Возвращает идентификатор созданного заказа.
        """
        new_order = Order(
            user_id=user_id,
            item_id=item_id,
            quantity=quantity,
            charged_amount=charged_amount,
            status="processing",
        )
        self.db.add(new_order)
        self.db.commit()
        self.db.refresh(new_order)
        return new_order.id

    def get_order(self, order_id: int):
        """Извлечение заказа по идентификатору."""
        return self.db.query(Order).filter(Order.id == order_id).with_for_update().first()

    def saga(self, order_id: int, user_id: int):
        order = self.db.query(Order).filter_by(id=order_id, user_id=user_id).first()
        if order is None:
            return None
        events = (self.db.query(OutboxEvent)
                  .filter(OutboxEvent.payload["order_id"].as_integer() == order.id)
                  .order_by(OutboxEvent.id).all())
        transactions = (self.db.query(LoyaltyTransaction).filter_by(order_id=order.id)
                        .order_by(LoyaltyTransaction.id).all())
        promo_restored = (order.discount_amount > 0 and self.db.query(PromoCompensation)
                          .filter_by(order_id=order.id).first() is not None)
        payment = self.db.query(Payment).filter_by(order_id=order.id).first()
        internal_refund = order.status == "cancelled" and order.payment_method == "balance"
        return {
            "order_id": order.id, "status": order.status,
            "payment_method": order.payment_method,
            "payment_status": payment.status if payment else None,
            "can_cancel": order.status in ("processing", "paid")
                and (payment is None or payment.status not in ("refund_pending", "refund_failed"))
                and not self.has_active_delivery(order.id),
            "charged_amount": order.charged_amount,
            "refunded_amount": order.charged_amount if internal_refund or (
                payment and payment.status == "refunded"
            ) else None,
            "discount_amount": order.discount_amount,
            "points_spent": order.points_spent,
            "promo_restored": promo_restored,
            "events": [{"id": event.id, "type": event.routing_key,
                        "published_at": event.published_at} for event in events],
            "transactions": [{"id": entry.id, "type": entry.type, "amount": entry.amount}
                             for entry in transactions],
        }

    def save_payment(self, order, routing_key: str, payload: dict, correlation_id: str) -> None:
        order.status = "paid"
        self.db.add(OutboxEvent(routing_key=routing_key, payload=payload, correlation_id=correlation_id))
        self.db.commit()

    def set_order_status(self, order, status: str) -> None:
        """Сохранение нового статуса заказа."""
        if status == "cancelled":
            # Внешний PaymentIntent может завершиться после отмены. До его
            # завершения отмену блокируем, чтобы не потерять реальный платёж.
            if self.db.query(Payment).filter_by(order_id=order.id).first():
                raise ValueError("Платёж уже инициирован; дождитесь результата шлюза")
            if order.payment_method == "balance" and order.charged_amount is not None:
                user = self.get_user_by_id(order.user_id)
                user.balance = float(money(user.balance) + money(order.charged_amount))
            self.db.add(OutboxEvent(routing_key=ORDER_CANCELLED,
                                   payload=new_event(order.id, order.user_id, order.charged_amount),
                                   correlation_id=correlation_id(None)))
        order.status = status
        self.db.add(order)
        self.db.commit()

    def list_kitchen_orders(self) -> list[tuple]:
        return (
            self.db.query(Order, KitchenOrder.status)
            .join(KitchenOrder, KitchenOrder.order_id == Order.id)
            .filter(KitchenOrder.status == "pending", Order.status == "paid")
            .order_by(Order.id)
            .all()
        )

    def has_active_delivery(self, order_id: int) -> bool:
        return self.db.query(Delivery.id).filter_by(order_id=order_id, status="in_progress").first() is not None
