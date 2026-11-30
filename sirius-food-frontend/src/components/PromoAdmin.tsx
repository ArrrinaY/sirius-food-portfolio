"use client";

import { useEffect, useState, type FormEvent } from "react";
import { request } from "@/lib/checkout-request";
import { clearSession, readSession, saveSession } from "@/lib/browser-session";

export function PromoAdmin() {
  const [token, setToken] = useState("");
  const [percent, setPercent] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState("");

  useEffect(() => {
    const session = readSession("admin");
    if (session) setToken(session.token);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError("");
    setCreated("");
    try {
      if (!token) {
        const session = await request<{ access_token: string }>("/auth/login", undefined, {
          email: fields.get("email"),
          password: fields.get("password"),
        });
        await request<void>("/loyalty/promos/access", session.access_token);
        saveSession("admin", session.access_token, String(fields.get("email")));
        setToken(session.access_token);
        return;
      }

      const start = String(fields.get("valid_from"));
      const end = String(fields.get("valid_until"));
      if (end <= start) throw new Error("Окончание должно быть позже начала действия.");
      const promo = await request<{ code: string }>("/loyalty/promos", token, {
        code: fields.get("code"),
        discount_type: percent ? "percent" : "fixed",
        discount_value: fields.get("discount_value"),
        valid_from: `${start}:00+03:00`,
        valid_until: `${end}:00+03:00`,
        max_uses: Number(fields.get("max_uses")),
        min_order_amount: fields.get("min_order_amount"),
        once_per_user: fields.has("once_per_user"),
        is_active: fields.has("is_active"),
      });
      setCreated(promo.code);
      const code = form.elements.namedItem("code") as HTMLInputElement;
      code.value = "";
    } catch (cause) {
      setError(cause instanceof TypeError ? "Не удалось связаться с API." :
        cause instanceof Error ? cause.message : "Запрос не выполнен.");
    } finally {
      setBusy(false);
    }
  }

  function signOut() {
    clearSession("admin");
    setToken("");
    setCreated("");
    setError("");
    setPercent(true);
  }

  return (
    <section className="checkout promo-admin" aria-labelledby="promo-admin-title" aria-busy={busy}>
      <h1 id="promo-admin-title">Управление промокодами</h1>
      {!token ? (
        <form className="checkout-form" key="login" onSubmit={submit}>
          <p>Войдите под аккаунтом администратора.</p>
          <fieldset disabled={busy}>
            <label>Электронная почта<input name="email" type="email" autoComplete="username" required /></label>
            <label>Пароль<input name="password" type="password" autoComplete="current-password" required /></label>
            <button className="button button--dark">{busy ? "Входим…" : "Войти"}</button>
          </fieldset>
        </form>
      ) : (
        <form className="checkout-form" key="promo" onSubmit={submit}>
          <fieldset disabled={busy}>
            <label>Промокод
              <input name="code" pattern={String.raw`[A-Za-z0-9_\-]+`} maxLength={64} required />
              <small>Латинские буквы, цифры, дефис и подчёркивание.</small>
            </label>
            <label>Тип скидки
              <select value={percent ? "percent" : "fixed"} onChange={(event) => setPercent(event.target.value === "percent")}>
                <option value="percent">Процентная</option>
                <option value="fixed">Фиксированная</option>
              </select>
            </label>
            <label>{percent ? "Скидка, %" : "Скидка, ₽"}
              <input name="discount_value" type="number" min="0.01" max={percent ? 100 : 9999999999.99} step="0.01" required />
            </label>
            <label>Начало действия по Москве<input name="valid_from" type="datetime-local" required /></label>
            <label>Окончание действия по Москве<input name="valid_until" type="datetime-local" required /></label>
            <label>Всего применений<input name="max_uses" type="number" min="1" step="1" defaultValue="20" required /></label>
            <label>Минимальная сумма заказа, ₽<input name="min_order_amount" type="number" min="0" max="9999999999.99" step="0.01" defaultValue="0" required /></label>
            <label className="promo-admin-checkbox"><input name="once_per_user" type="checkbox" defaultChecked /> Один раз на студента</label>
            <label className="promo-admin-checkbox"><input name="is_active" type="checkbox" defaultChecked /> Активен</label>
            <div className="checkout-actions">
              <button className="button button--dark">{busy ? "Создаём…" : "Создать промокод"}</button>
              <button className="add-button" type="button" onClick={signOut}>Выйти</button>
            </div>
          </fieldset>
        </form>
      )}
      {created && <p className="checkout-result" role="status">Промокод {created} создан.</p>}
      {error && <p className="checkout-error" role="alert">{error}</p>}
    </section>
  );
}
