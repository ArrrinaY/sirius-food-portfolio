"use client";

import { useEffect, useState, type FormEvent } from "react";
import { formatPrice } from "@/lib/api";
import { request } from "@/lib/checkout-request";
import { readSession, saveSession } from "@/lib/browser-session";

type Saga = {
  order_id: number;
  status: string;
  payment_method: string;
  payment_status: string | null;
  can_cancel: boolean;
  charged_amount: number | null;
  refunded_amount: number | null;
  discount_amount: number;
  points_spent: number;
  promo_restored: boolean;
  events: { id: number; type: string; published_at: string | null }[];
  transactions: { id: number; type: string; amount: number }[];
};

const orderStatuses: Record<string, string> = {
  processing: "Ожидает оплаты", paid: "Оплачен", cancelled: "Отменён", delivered: "Доставлен",
};
const eventLabels: Record<string, string> = {
  "order.paid": "Оплата подтверждена",
  "delivery.failed": "Не удалось назначить доставку",
  "order.cancelled": "Заказ отменён",
};
const loyaltyLabels: Record<string, string> = {
  spend: "Списаны баллы", earn: "Начислены баллы",
  refund: "Списанные баллы возвращены", revoke: "Начисленные баллы отозваны",
};
const numberFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

export function OrderSaga({ initialOrder }: { initialOrder: string }) {
  const [token, setToken] = useState("");
  const [order, setOrder] = useState(initialOrder);
  const [trackedOrder, setTrackedOrder] = useState("");
  const [saga, setSaga] = useState<Saga>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState("");

  useEffect(() => {
    const session = readSession("student");
    if (!session) return;
    setToken(session.token);
    if (/^[1-9]\d{0,9}$/.test(initialOrder)) setTrackedOrder(initialOrder);
  }, [initialOrder]);

  useEffect(() => {
    if (!token || !trackedOrder) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await request<Saga>(`/orders/${trackedOrder}/saga`, token);
        if (!active) return;
        setSaga(result);
        setError("");
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "Не удалось загрузить события заказа.");
      }
      timer = setTimeout(refresh, 2500);
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token, trackedOrder]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const session = await request<{ access_token: string }>("/auth/login", undefined, {
        email: form.get("email"), password: form.get("password"),
      });
      await request("/loyalty/me", session.access_token);
      saveSession("student", session.access_token, String(form.get("email")));
      setToken(session.access_token);
      if (/^[1-9]\d{0,9}$/.test(order)) setTrackedOrder(order);
    } catch (cause) {
      setError(cause instanceof Error && cause.message === "Доступ запрещён"
        ? "Войдите как студент, который оформил заказ."
        : cause instanceof Error ? cause.message : "Не удалось войти.");
    } finally {
      setBusy(false);
    }
  }

  function track(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (order === trackedOrder) return;
    setSaga(undefined);
    setError("");
    setCancelError("");
    setTrackedOrder(order);
  }

  async function cancelOrder() {
    setCancelBusy(true);
    setCancelError("");
    try {
      await request(`/orders/${trackedOrder}/cancel`, token, {});
    } catch (cause) {
      setCancelError(cause instanceof Error ? cause.message : "Не удалось отменить заказ.");
    } finally {
      setCancelBusy(false);
    }
  }

  return (
    <section className="checkout promo-admin" aria-labelledby="saga-title">
      <h1 id="saga-title">Saga заказов</h1>
      {!token ? (
        <form className="checkout-form" onSubmit={signIn}>
          <p>Войдите как студент, который оформил заказ.</p>
          <fieldset disabled={busy}>
            <label>Электронная почта<input name="email" type="email" autoComplete="username" required /></label>
            <label>Пароль<input name="password" type="password" autoComplete="current-password" required /></label>
            <button className="button button--dark">{busy ? "Входим…" : "Войти"}</button>
          </fieldset>
        </form>
      ) : (
        <form className="checkout-form" onSubmit={track}>
          <fieldset>
            <label>Номер заказа<input inputMode="numeric" pattern="[1-9][0-9]{0,9}" value={order}
              onChange={(event) => setOrder(event.target.value)} required /></label>
            <button className="button button--dark">Показать Saga</button>
          </fieldset>
        </form>
      )}
      {error && <p className="checkout-error" role="alert">{error}</p>}
      {trackedOrder && !saga && !error && <p role="status">Загружаем события заказа…</p>}
      {saga && (
        <div className="checkout-result">
          <h2>Заказ №{saga.order_id}</h2>
          <p role="status">{orderStatuses[saga.status] ?? saga.status}</p>
          {saga.charged_amount !== null && <p>Сумма заказа {formatPrice(saga.charged_amount)}</p>}
          {saga.refunded_amount !== null ? (
            <p>Возвращено {formatPrice(saga.refunded_amount)} {saga.payment_method === "balance" ? "на внутренний баланс" : "через Stripe"}</p>
          ) : saga.payment_method === "external" && saga.payment_status && (
            <p>Статус Stripe <code>{saga.payment_status}</code></p>
          )}
          {saga.payment_method === "external" && saga.payment_status === "succeeded" &&
            saga.events.some((event) => event.type === "delivery.failed") && (
              <p>Доставка не назначена. Можно запросить возврат в Stripe.</p>
            )}
          {saga.payment_status === "refund_pending" && <p role="status">Stripe обрабатывает возврат.</p>}
          {saga.payment_status === "refund_failed" && <p role="alert">Stripe отклонил возврат. Проверьте платёж в тестовой панели Stripe.</p>}
          {saga.can_cancel && <button className="add-button" type="button" disabled={cancelBusy} onClick={cancelOrder}>
            {cancelBusy ? "Отменяем…" : "Отменить заказ"}
          </button>}
          {cancelError && <p className="checkout-error" role="alert">{cancelError}</p>}
          {saga.discount_amount > 0 && <p>{saga.promo_restored ? "Промокод восстановлен" :
            saga.status === "cancelled" ? "Ожидаем восстановления промокода" : "Промокод применён"}</p>}
          <h3>События заказа</h3>
          {saga.events.length ? (
            <ol>{saga.events.map((event) => (
              <li key={event.id}>{eventLabels[event.type] ?? event.type} <code>{event.type}</code>
                {!event.published_at && " · ожидает публикации"}</li>
            ))}</ol>
          ) : <p>Событий пока нет.</p>}
          {(saga.points_spent > 0 || saga.transactions.length > 0) && (
            <>
              <h3>Операции с баллами</h3>
              <ul>{saga.transactions.map((entry) => (
                <li key={entry.id}>{loyaltyLabels[entry.type] ?? entry.type} {entry.amount > 0 ? "+" : ""}{numberFormat.format(entry.amount)}</li>
              ))}</ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
