import type { Metadata } from "next";
import Image from "next/image";
import { MenuCatalog } from "@/components/MenuCatalog";
import { getMenuItems } from "@/lib/api";

export const metadata: Metadata = { title: "Меню" };

export default async function MenuPage() {
  const items = await getMenuItems().catch(() => null);
  return (
    <main className="page-shell storefront">
      <section className="hero-panel">
        <div className="hero-copy">
          <p className="eyebrow">Кафе в кампусе</p>
          <h1>Что на<br /><em>обед?</em></h1>
          <p className="hero-description">Выбери блюдо и закажи обед между парами.</p>
          <div className="hero-actions">
            <a className="button button--lime" href="#menu">Смотреть меню <span aria-hidden="true">↓</span></a>
          </div>
        </div>
        <div className="hero-visual">
          <Image src="/posters/hero.webp" alt="" fill preload sizes="(max-width: 740px) 100vw, 60vw" />
        </div>
        <span className="campus-spark" aria-hidden="true">✳</span>
      </section>
      <section className="menu-section" id="menu" aria-labelledby="catalog-title">
        <div className="section-heading menu-catalog-heading">
          <div>
            <h2 id="catalog-title">Сегодня в меню</h2>
          </div>
        </div>
        {items === null ? (
          <div className="empty-state" role="status">
            <h3>Меню временно недоступно</h3>
            <p>Обновите страницу, чтобы загрузить блюда.</p>
          </div>
        ) : items.length ? (
          <MenuCatalog items={items} />
        ) : (
          <div className="empty-state"><h3>Меню пока пусто</h3><p>Загляните позже.</p></div>
        )}
      </section>
    </main>
  );
}
