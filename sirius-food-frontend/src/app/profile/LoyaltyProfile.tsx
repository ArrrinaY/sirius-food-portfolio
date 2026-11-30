"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { request } from "@/lib/checkout-request";
import { clearSession, readSession, saveSession } from "@/lib/browser-session";
import styles from "./profile.module.css";

const levels = [
  { name: "Bronze", rate: 3, threshold: 0 },
  { name: "Silver", rate: 5, threshold: 1000 },
  { name: "Gold", rate: 7, threshold: 3000 },
] as const;

type Account = { balance: string | number; total_earned: string | number; tier: typeof levels[number]["name"] };
const points = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

export function LoyaltyProfile() {
  const [account, setAccount] = useState<Account>();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [error, setError] = useState("");
  const levelIndex = levels.findIndex((level) => level.name === account?.tier);
  const level = levels[levelIndex];
  const nextLevel = levels[levelIndex + 1];
  const earned = Number(account?.total_earned ?? 0);

  useEffect(() => {
    const session = readSession("student");
    if (!session) {
      setRestoring(false);
      return;
    }
    let active = true;
    void request<Account>("/loyalty/me", session.token).then((result) => {
      if (!active) return;
      setEmail(session.email);
      setAccount(result);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : "Не удалось загрузить профиль.");
    }).finally(() => {
      if (active) setRestoring(false);
    });
    return () => { active = false; };
  }, []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const login = String(form.get("email"));
    setBusy(true);
    setError("");
    try {
      const session = await request<{ access_token: string }>("/auth/login", undefined, {
        email: login,
        password: form.get("password"),
      });
      const result = await request<Account>("/loyalty/me", session.access_token);
      saveSession("student", session.access_token, login);
      setEmail(login);
      setAccount(result);
    } catch (cause) {
      setError(cause instanceof Error && cause.message === "Доступ запрещён"
        ? "Для просмотра баллов войдите как студент."
        : cause instanceof TypeError ? "Не удалось связаться с API." :
          cause instanceof Error ? cause.message : "Не удалось войти.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={`page-shell ${styles.page}`}>
      <div className={account ? styles.heading : `${styles.heading} ${styles.loginHeading}`}>
        <div>
          <h1>Профиль</h1>
          {email && <p>{email}</p>}
        </div>
        {account && <button className="add-button" type="button" onClick={() => {
          clearSession("student");
          setAccount(undefined);
          setEmail("");
        }}>Выйти</button>}
      </div>
      {restoring ? <p className={styles.loading} role="status">Загружаем профиль…</p> : !account || !level ? (
        <section className={styles.login} aria-labelledby="loyalty-login-title">
          <h2 id="loyalty-login-title">Баллы и уровень</h2>
          <p>Войдите под аккаунтом студента, чтобы посмотреть баланс и прогресс.</p>
          <form className="checkout-form" onSubmit={signIn}>
            <fieldset disabled={busy}>
              <label>Электронная почта<input name="email" type="email" autoComplete="username" required /></label>
              <label>Пароль<input name="password" type="password" autoComplete="current-password" required /></label>
              <button className="button button--dark">{busy ? "Входим…" : "Войти"}</button>
            </fieldset>
          </form>
          {error && <p className="checkout-error" role="alert">{error}</p>}
        </section>
      ) : (
        <>
          <section className={styles.card} aria-labelledby="loyalty-balance-title">
            <div>
              <h2 id="loyalty-balance-title">Доступно баллов</h2>
              <strong className={styles.balance}>{points.format(Number(account.balance))}</strong>
              <p>Начисляется {level.rate}% от денежной части оплаченного заказа</p>
            </div>
            <div className={`${styles.medallion} ${styles[level.name.toLowerCase()]}`}>
              <span>Уровень</span>
              <strong>{level.name}</strong>
            </div>
            <div className={styles.progress}>
              {nextLevel ? (
                <>
                  <div className={styles.progressLabels}>
                    <strong>До {nextLevel.name} осталось {points.format(Math.max(0, nextLevel.threshold - earned))} баллов</strong>
                    <span>{points.format(earned)} / {points.format(nextLevel.threshold)}</span>
                  </div>
                  <progress aria-label={`Прогресс до уровня ${nextLevel.name}`} value={Math.max(0, earned)} max={nextLevel.threshold} />
                </>
              ) : <strong>У вас максимальный уровень</strong>}
            </div>
          </section>
          <section aria-labelledby="loyalty-levels-title">
            <h2 id="loyalty-levels-title">Уровни лояльности</h2>
            <ul className={styles.levels}>
              {levels.map((item) => (
                <li key={item.name} className={styles.level} aria-current={item.name === account.tier ? "true" : undefined}>
                  <span>{item.name}</span>
                  <strong>{item.rate}%</strong>
                  <small>{item.threshold === 0 ? "С первого заказа" : `От ${points.format(item.threshold)} начисленных баллов`}</small>
                  {item.name === account.tier && <small className={styles.current}>Твой уровень</small>}
                </li>
              ))}
            </ul>
          </section>
          <Link className="button button--dark" href="/menu">Перейти к меню</Link>
        </>
      )}
    </main>
  );
}
