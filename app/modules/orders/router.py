"""
Транспортный слой модуля orders (Круг 4: Frameworks & Drivers).

Роутер — диспетчер: принимает HTTP-запрос, выполняет техническую
валидацию, собирает слои, вызывает сервис и переводит исключения
в HTTP-статусы. Бизнес-правил и SQL здесь нет.

Все эндпоинты требуют JWT; эндпоинт кухни — роль cook (require_role),
создание заказа — роль student (RBAC: персонал не заказывает еду).
user_id берётся из токена, а не из тела запроса —
так закрыта уязвимость создания заказов от имени других пользователей.
"""
from time import perf_counter

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, require_role
from app.core.exceptions import ForbiddenError, NotFoundError
from app.core.observability import log
from app.database import get_db
from app.models import User
from app.schemas import OrderCreate
from app.modules.orders.repository import OrderRepository
from app.modules.orders.service import OrderService
from app.modules.loyalty.repository import LoyaltyRepository
from app.modules.loyalty.service import LoyaltyService
from app.modules.payments.gateway import GatewayError, StripeGateway
from app.modules.payments.repository import PaymentRepository
from app.modules.payments.service import PaymentService

router = APIRouter()


@router.get("/{order_id}/saga")
def order_saga(
    order_id: int,
    current_user: User = Depends(require_role("student")),
    db: Session = Depends(get_db),
):
    saga = OrderRepository(db).saga(order_id, current_user.id)
    if saga is None:
        raise HTTPException(404, "Заказ не найден среди ваших заказов")
    return saga


@router.post("/quote")
def quote_order(
    payload: OrderCreate,
    current_user: User = Depends(require_role("student")),
    db: Session = Depends(get_db),
):
    try:
        return LoyaltyService(LoyaltyRepository(db)).quote_order(
            current_user.id, payload.item_id, payload.quantity, payload.promo_code,
            payload.loyalty_points, payload.payment_method,
        )
    except NotFoundError as error:
        raise HTTPException(404, str(error)) from error
    except ValueError as error:
        raise HTTPException(400, str(error)) from error


@router.post("/create")
def create_order(
    payload: OrderCreate,
    request: Request,
    current_user: User = Depends(require_role("student")),
    db: Session = Depends(get_db),
):
    """
    Заказ может оформить только студент (RBAC): повар, курьер и админ —
    персонал столовой, они еду через этот API не заказывают.
    Проверка роли — на транспортном слое (свойство точки входа).
    """
    # Техническая валидация уровня транспортного протокола.
    if payload.quantity <= 0:
        raise HTTPException(
            status_code=400,
            detail="Количество должно быть больше нуля",
        )

    # Сборка архитектурных слоёв.
    repository = OrderRepository(db)
    service = OrderService(repository)

    # user_id берётся из JWT, а не из payload — клиент не может
    # создать заказ от имени другого пользователя.
    started = perf_counter()
    try:
        order_id = LoyaltyService(LoyaltyRepository(db)).create_order(
            user_id=current_user.id,
            item_id=payload.item_id,
            quantity=payload.quantity,
            promo_code=payload.promo_code,
            points=payload.loyalty_points,
            payment_method=payload.payment_method,
        )
    except NotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ForbiddenError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    service.dispatch_notifications(order_id, current_user)
    log.info("order_created", order_id=order_id, user_id=current_user.id,
             correlation_id=request.state.correlation_id,
             duration_ms=round((perf_counter() - started) * 1000, 2))
    return {"status": "success", "order_id": order_id}


@router.post("/{order_id}/pay")
def pay_order(
    order_id: int,
    request: Request,
    current_user: User = Depends(require_role("student")),
    db: Session = Depends(get_db),
):
    cid = request.state.correlation_id
    try:
        event = OrderService(OrderRepository(db)).pay_order(order_id, current_user.id, cid)
    except NotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except ForbiddenError as error:
        raise HTTPException(status_code=403, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error

    if event:
        log.info("order_paid", order_id=order_id, event_id=event["event_id"], correlation_id=cid)
    return {"status": "paid", "order_id": order_id, "event_id": event["event_id"] if event else None}


@router.post("/{order_id}/cancel")
def cancel_order(
    order_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Отмена заказа. Проверка «заказ принадлежит текущему пользователю»
    (защита от IDOR) выполняется в Service-слое.
    """
    repository = OrderRepository(db)
    service = OrderService(repository)

    try:
        payments = PaymentRepository(db)
        order = payments.order(order_id)
        if order is not None and order.payment_method == "external":
            if order.user_id != current_user.id:
                raise ForbiddenError("Можно отменять только свои заказы")
            if order.status == "cancelled":
                return {"status": "success"}
            if repository.has_active_delivery(order.id):
                raise ValueError("Заказ уже передан курьеру")
            payment = payments.by_order(order.id)
            if payment is not None:
                status = PaymentService(payments, StripeGateway()).cancel_order(
                    order, payment, request.state.correlation_id,
                )
                return {"status": status}
        service.cancel_order(order_id, current_user.id)
    except GatewayError as error:
        raise HTTPException(502, "Stripe не подтвердил отмену или возврат. Проверьте статус и повторите.") from error
    except NotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ForbiddenError as e:
        raise HTTPException(status_code=403, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    return {"status": "success"}


@router.get("/kitchen/orders")
def kitchen_orders(
    current_user: User = Depends(require_role("cook")),
    db: Session = Depends(get_db),
):
    """Очередь заказов для кухни. Только для роли cook (RBAC)."""
    return OrderService(OrderRepository(db)).get_kitchen_orders()
