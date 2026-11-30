# Развёртывание Сириус.Еды

Профиль `compose.deploy.yml` запускает отдельный проект Docker Compose
с собственными PostgreSQL и RabbitMQ. Витрина использует production-сборку Next.js.
В публичном интерфейсе можно показывать каталог и лояльность. Оплата через Stripe
доступна в песочнице, с тестовыми ключами.

## Первый запуск

Скопируйте `.env.deploy.example` в `.env.deploy`. Сгенерируйте отдельные
секреты для JWT, PostgreSQL и RabbitMQ. Для паролей БД и брокера используйте
случайные шестнадцатеричные строки, которые безопасно подставляются в URL.
Для локального просмотра оставьте `SITE_URL=http://127.0.0.1:8080`.
Для публикации укажите итоговый HTTPS-адрес перед сборкой витрины.

```powershell
docker compose --env-file .env.deploy -f compose.deploy.yml up --build -d --wait
docker compose --env-file .env.deploy -f compose.deploy.yml exec -T api python -m scripts.seed_demo --catalog-only
docker compose --env-file .env.deploy -f compose.deploy.yml ps
```

Для локальной проверки откройте <http://127.0.0.1:8080/menu>. API отвечает
на <http://127.0.0.1:8081/health>. Подготовка каталога загружает блюда и роли
без создания учётных записей с общим учебным паролем. На новом стенде
студент может зарегистрироваться на витрине. Учебное пополнение отключено,
поэтому для демонстрации оплаты настройте Stripe Sandbox.

## HTTPS и тестовые платежи

Подключите обратный прокси на хосте. Направьте URL сайта на
`127.0.0.1:8080`. Для тестовых вебхуков направьте **только**
`POST /payments/webhook` на `127.0.0.1:8081` с сохранением пути,
исходного тела и заголовка `Stripe-Signature`.
В Stripe Sandbox настройте этот HTTPS endpoint на
`payment_intent.succeeded`, `payment_intent.payment_failed`,
`refund.created` и `refund.updated`.

Добавьте в `.env.deploy` ключ `sk_test_…`, публичный `pk_test_…` из той же
песочницы и секрет `whsec_…` именно этого endpoint. Пересоберите витрину
и пересоздайте API командой запуска выше. Проверьте тестовую оплату и
полный возврат на одном заказе перед тем, как делиться ссылкой.

## Эксплуатация

Порты PostgreSQL, Redis и RabbitMQ остаются внутри Compose. Swagger и
OpenAPI выключены, access-токены по умолчанию действуют 15 минут.
Перед обновлением сделайте резервную копию PostgreSQL и проверьте
восстановление. База и очереди сохраняются в именованных томах.
Для штатной остановки используйте `docker compose --env-file .env.deploy -f compose.deploy.yml stop`.
