"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { loadStripe } from "@stripe/stripe-js/pure";
import type { Stripe, StripeCardElement } from "@stripe/stripe-js";
import { formatPrice, type MenuItem } from "@/lib/api";
import { request } from "@/lib/checkout-request";
import { clearSession, readSession, saveSession } from "@/lib/browser-session";

const stripeKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const testCardEnabled = stripeKey?.startsWith("pk_test_") ?? false;
type Payment = { id: number; amount: string | number; currency: string; status: string; client_secret: string | null };
type OrderQuote = { original_amount: number; discount_amount: number; points_spent: number; charged_amount: number };
type LoyaltyAccount = { balance: number };

function TestCard({ payment, onSubmitted }: { payment: Payment; onSubmitted: () => void }) {
  const field = useRef<HTMLDivElement>(null);
  const card = useRef<StripeCardElement | null>(null);
  const stripe = useRef<Stripe | null>(null);
  const [ready, setReady] = useState(false);
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!stripeKey || !testCardEnabled) return;
    void loadStripe(stripeKey, { locale: "ru" }).then((instance) => {
      if (!active || !field.current) return;
      if (!instance) throw new Error("Stripe недоступен");
      stripe.current = instance;
      const element = instance.elements().create("card", { hidePostalCode: true });
      card.current = element;
      element.on("ready", () => setReady(true));
      element.on("change", (event) => setComplete(event.complete));
      element.mount(field.current);
    }).catch(() => {
      if (active) setError("Не удалось загрузить форму Stripe. Обновите страницу и попробуйте снова.");
    });
    return () => {
      active = false;
      card.current?.destroy();
      card.current = null;
    };
  }, []);

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !stripe.current || !card.current || !payment.client_secret || !complete) return;
    setBusy(true);
    setError("");
    try {
      const result = await stripe.current.confirmCardPayment(payment.client_secret, {
        payment_method: { card: card.current },
        return_url: window.location.href,
      });
      if (result.error) {
        setError(result.error.message ?? "Stripe отклонил тестовую оплату.");
        return;
      }
      onSubmitted();
    } catch {
      setError("Не удалось получить ответ Stripe. Проверьте статус платежа перед повтором.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="checkout-form" onSubmit={confirm}>
      <p>Тестовый номер 4242 4242 4242 4242, будущий срок и любые три цифры CVC.</p>
      <div className="checkout-card-field" ref={field} aria-label="Реквизиты тестовой карты" />
      {error && <p className="checkout-error" role="alert">{error}</p>}
      <button className="button button--dark" disabled={!ready || !complete || busy}>
        {busy ? "Подтверждаем…" : "Оплатить тестовой картой"}
      </button>
    </form>
  );
}

export function Checkout({ item }: { item: MenuItem }) {
  const [token, setToken] = useState("");
  const [register, setRegister] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [promo, setPromo] = useState("");
  const [pointsToSpend, setPointsToSpend] = useState("");
  const [quote, setQuote] = useState<{ input: string; value?: OrderQuote; error?: string }>();
  const [orderId, setOrderId] = useState<number>();
  const [status, setStatus] = useState("");
  const [loyaltyAccount, setLoyaltyAccount] = useState<LoyaltyAccount>();
  const [balance, setBalance] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [external, setExternal] = useState(false);
  const [payment, setPayment] = useState<Payment>();
  const [submitted, setSubmitted] = useState(false);
  const paymentId = payment?.id;
  const paymentStatus = payment?.status;
  const quoteInput = JSON.stringify({
    item_id: item.id,
    quantity,
    promo_code: promo.trim() || null,
    loyalty_points: pointsToSpend || "0",
    payment_method: external ? "external" : "balance",
  });
  const currentQuote = quote?.input === quoteInput ? quote : undefined;

  useEffect(() => {
    const session = readSession("student");
    if (!session) return;
    let active = true;
    void request<LoyaltyAccount>("/loyalty/me", session.token).then((account) => {
      if (!active) return;
      setLoyaltyAccount(account);
      setToken(session.token);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!token || orderId || quantity < 1 || quantity > 999 || !Number.isInteger(quantity)) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const value = await request<OrderQuote>("/orders/quote", token, JSON.parse(quoteInput));
        if (active) setQuote({ input: quoteInput, value });
      } catch (cause) {
        if (active) setQuote({
          input: quoteInput,
          error: cause instanceof TypeError ? "Не удалось связаться с API для расчёта суммы." :
            cause instanceof Error ? cause.message : "Не удалось рассчитать сумму.",
        });
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [orderId, quantity, quoteInput, token]);

  useEffect(() => {
    if (!paymentId || !submitted || paymentStatus === "succeeded" || paymentStatus === "refunded" || paymentStatus === "refund_failed") return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const next = await request<Payment>(`/payments/${paymentId}`, token);
        if (!active) return;
        setPayment(next);
        if (next.status === "succeeded" || next.status === "refunded" || next.status === "refund_failed") return;
      } catch {
        if (!active) return;
      }
      timer = setTimeout(refresh, 2500);
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [paymentId, paymentStatus, submitted, token]);

  async function preparePayment(id: number) {
    const result = await request<Payment>("/payments", token, { order_id: id }, `checkout-order-${id}`);
    setPayment(result);
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err instanceof TypeError ? "Не удалось связаться с API." :
        err instanceof Error ? err.message : "Запрос не выполнен.");
    } finally {
      setBusy(false);
    }
  }

  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = { email: form.get("email"), password: form.get("password") };
    void run(async () => {
      if (register) {
        await request("/users/register", undefined, credentials);
        setRegister(false);
      }
      const result = await request<{ access_token: string }>("/auth/login", undefined, credentials);
      const loyalty = await request<LoyaltyAccount>("/loyalty/me", result.access_token).catch((error) => {
        if (error instanceof Error && error.message === "Доступ запрещён") {
          throw new Error("Оформлять заказы может только студент. Для демонстрации войдите как practice-student@sirius.ru.");
        }
        throw error;
      });
      setLoyaltyAccount(loyalty);
      saveSession("student", result.access_token, String(credentials.email));
      setToken(result.access_token);
    });
  }

  function createOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      const order = await request<{ order_id: number }>("/orders/create", token, JSON.parse(quoteInput));
      setOrderId(order.order_id);
      setBalance(undefined);
      if (external) await preparePayment(order.order_id);
    });
  }

  function topUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(new FormData(event.currentTarget).get("amount"));
    void run(async () => {
      const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const { sub } = JSON.parse(atob(payload));
      const result = await request<{ new_balance: number }>(`/users/${Number(sub)}/topup?amount=${amount}`, token, {});
      setBalance(result.new_balance);
    });
  }

  function updateOrder(action: "pay" | "cancel") {
    void run(async () => {
      const result = await request<{ status: string }>(`/orders/${orderId}/${action}`, token, {});
      if (result.status === "refund_pending" && payment) {
        setPayment({ ...payment, status: "refund_pending" });
        setSubmitted(true);
        return;
      }
      setStatus(action === "pay" ? "Заказ оплачен" : "Заказ отменён");
    });
  }

  return (
    <section className="checkout" id="checkout" aria-labelledby="checkout-title" aria-busy={busy}>
      <h2 id="checkout-title">Оформление заказа</h2>
      {!token ? (
        <form className="checkout-form" onSubmit={signIn}>
          <p>Войдите, чтобы заказать блюдо.</p>
          <fieldset disabled={busy}>
            <label>Электронная почта<input name="email" type="email" autoComplete="email" required /></label>
            <label>Пароль<input name="password" type="password" autoComplete={register ? "new-password" : "current-password"} minLength={register ? 6 : undefined} required /></label>
            <div className="checkout-actions">
              <button className="button button--dark">{register ? "Создать аккаунт" : "Войти"}</button>
              <button className="add-button" type="button" onClick={() => setRegister(!register)}>{register ? "Уже есть аккаунт" : "Регистрация"}</button>
            </div>
          </fieldset>
        </form>
      ) : orderId ? (
        <div className="checkout-result">
          <strong>Заказ №{orderId}</strong>
          <Link className="add-button" href={`/saga?order=${orderId}`} target="_blank" rel="opener">Открыть Saga заказа</Link>
          {external ? (
            <>
              <p role="status">
                {status || (payment?.status === "refund_pending" ? "Stripe обрабатывает возврат" :
                  payment?.status === "refund_failed" ? "Stripe отклонил возврат. Проверьте платёж в тестовой панели Stripe." :
                  payment?.status === "succeeded" ? "Тестовый платёж подтверждён" :
                  payment?.status === "refunded" ? "Тестовый платёж возвращён" :
                  submitted ? "Ожидаем подтверждение оплаты" :
                  payment?.status === "failed" ? "Тестовый платёж не прошёл" :
                  "Заказ ожидает тестовую оплату")}
              </p>
              {payment && <p>К оплате {new Intl.NumberFormat("ru-RU", { style: "currency", currency: payment.currency }).format(Number(payment.amount))}</p>}
              {!status && payment?.client_secret && !submitted && payment.status !== "succeeded" && payment.status !== "refunded" &&
                <TestCard payment={payment} onSubmitted={() => setSubmitted(true)} />}
              {!status && !payment && <button className="add-button" disabled={busy} onClick={() => void run(() => preparePayment(orderId))}>Повторить загрузку платежа</button>}
            </>
          ) : <p role="status">{status || "Заказ создан. Подтвердите оплату с баланса или отмените заказ."}</p>}
          {status !== "Заказ отменён" && payment?.status !== "refund_pending" && payment?.status !== "refunded" && payment?.status !== "refund_failed" && <div className="checkout-actions">
            {!external && !status && <button className="button button--dark" disabled={busy} onClick={() => updateOrder("pay")}>Подтвердить оплату</button>}
            <button className="add-button" disabled={busy} onClick={() => updateOrder("cancel")}>Отменить заказ</button>
          </div>}
        </div>
      ) : (
        <>
          <button className="add-button" type="button" disabled={busy} onClick={() => {
            clearSession("student");
            setToken("");
            setLoyaltyAccount(undefined);
            setBalance(undefined);
            setQuote(undefined);
            setError("");
          }}>Сменить аккаунт</button>
          <form className="checkout-form" onSubmit={createOrder}>
            <fieldset disabled={busy}>
              <label>Порции<input name="quantity" type="number" min="1" max="999" value={quantity || ""} required onChange={(event) => setQuantity(Number(event.target.value))} /></label>
              <label>Промокод<input name="promo" maxLength={64} value={promo} onChange={(event) => {
                setPromo(event.target.value);
                setError("");
              }} /></label>
              <label>Списать баллы{loyaltyAccount && <small>Доступно {loyaltyAccount.balance}</small>}
                <input name="points" type="number" min="0" max={loyaltyAccount?.balance} step="1" placeholder="0" value={pointsToSpend}
                  onInvalid={() => setError("Введите целое число баллов от нуля до доступного остатка.")}
                  onChange={(event) => {
                    setPointsToSpend(event.target.value);
                    setError("");
                  }} />
              </label>
              <div aria-live="polite">
                <p className="checkout-total">До скидок <strong>{formatPrice(currentQuote?.value?.original_amount ?? item.price * quantity)}</strong></p>
                {currentQuote?.value ? (
                  <>
                    {currentQuote.value.discount_amount > 0 && <p>Скидка по промокоду −{formatPrice(currentQuote.value.discount_amount)}</p>}
                    {currentQuote.value.points_spent > 0 && <p>Списание баллов −{formatPrice(currentQuote.value.points_spent)}</p>}
                    <p className="checkout-total">К оплате <strong>{formatPrice(currentQuote.value.charged_amount)}</strong></p>
                  </>
                ) : currentQuote?.error ? (
                  <p className="checkout-error">{currentQuote.error}</p>
                ) : quantity >= 1 && quantity <= 999 && <p>Рассчитываем стоимость…</p>}
              </div>
              <label>Способ оплаты
                <select value={external ? "external" : "balance"} onChange={(event) => setExternal(event.target.value === "external")}>
                  <option value="balance">С внутреннего баланса</option>
                  <option value="external" disabled={!testCardEnabled}>Оплатить тестовой картой</option>
                </select>
              </label>
              {!testCardEnabled && <p>Тестовая оплата недоступна без публичного ключа Stripe.</p>}
              <button className="button button--dark">Создать заказ</button>
            </fieldset>
          </form>
          {process.env.NEXT_PUBLIC_DEMO_TOPUP_ENABLED !== "false" && <details className="checkout-topup">
            <summary>Пополнить баланс</summary>
            <form className="checkout-form" onSubmit={topUp}>
              <fieldset disabled={busy}>
                <label>Сумма в рублях<input name="amount" type="number" min="0.01" step="0.01" required /></label>
                <button className="add-button">Пополнить</button>
                {balance !== undefined && <p role="status">Баланс {formatPrice(balance)}</p>}
              </fieldset>
            </form>
          </details>}
        </>
      )}
      {busy && <p role="status">Выполняем запрос…</p>}
      {error && <p className="checkout-error" role="alert">{error}</p>}
    </section>
  );
}
