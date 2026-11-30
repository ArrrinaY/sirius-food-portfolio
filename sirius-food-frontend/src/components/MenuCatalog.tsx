"use client";

import { useState } from "react";
import { DishCard } from "@/components/DishCard";
import type { MenuItem } from "@/lib/api";

export function MenuCatalog({ items }: { items: MenuItem[] }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const categories = [...new Set(items.flatMap((item) => item.category ? [item.category] : []))];
  const term = query.trim().toLocaleLowerCase("ru");
  const visible = items.filter((item) =>
    (!category || item.category === category) && item.name.toLocaleLowerCase("ru").includes(term),
  );

  return (
    <>
      <div className="catalog-controls">
        {categories.length > 1 && (
          <div className="catalog-filters" role="group" aria-label="Категории блюд">
            {["", ...categories].map((value) => (
              <button key={value} type="button" aria-pressed={category === value} onClick={() => setCategory(value)}>
                {value || "Все блюда"}
              </button>
            ))}
          </div>
        )}
        <label className="catalog-search">
          <span className="visually-hidden">Поиск по меню</span>
          <input type="search" placeholder="Найти блюдо" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      </div>
      {visible.length ? (
        <div className="dish-grid">{visible.map((item) => <DishCard key={item.id} item={item} />)}</div>
      ) : (
        <p className="empty-state" role="status">Блюда не найдены</p>
      )}
    </>
  );
}
