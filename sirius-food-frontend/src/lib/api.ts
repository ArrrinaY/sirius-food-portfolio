/**
 * REST-клиент бэкенда «Сириус.Еда».
 *
 * Адрес API берётся из окружения (.env.local), поэтому кит работает с любым
 * бэкендом: поменяйте API_URL / NEXT_PUBLIC_API_URL — и код трогать не нужно.
 *
 * Базовый контракт (Приложение А методички):
 *   GET /menu/items      — список блюд;
 *   GET /menu/items/{id} — одно блюдо или 404.
 */

// Серверный адрес API. Переменные без NEXT_PUBLIC видны только на сервере
// Next.js и не попадают в клиентский бандл.
export const API_URL =
  process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

export type MenuItem = {
  id: number;
  name: string;
  price: number;
  is_available?: boolean;
  category?: string | null;
  category_id?: number | null;
};

export async function getMenuItems(): Promise<MenuItem[]> {
  const response = await fetch(`${API_URL}/menu/items`, {
    // Базовый SSR: каждый запрос рендерит свежие данные.
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    throw new Error(`REST API вернул HTTP ${response.status}`);
  }
  const items: MenuItem[] = await response.json();
  if (!items.some((item) => item.category_id != null && !item.category)) return items;

  try {
    const categoriesResponse = await fetch(`${API_URL}/menu/categories`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    if (!categoriesResponse.ok) return items;
    const categories: { id: number; name: string }[] = await categoriesResponse.json();
    const names = new Map(categories.map(({ id, name }) => [id, name]));
    return items.map((item) => ({
      ...item,
      category: item.category ?? (item.category_id != null ? names.get(item.category_id) : undefined),
    }));
  } catch {
    return items;
  }
}

export async function getMenuItem(id: number | string): Promise<MenuItem | null> {
  const numericId = Number(id);
  if (!/^[1-9]\d*$/.test(String(id)) || !Number.isSafeInteger(numericId) || numericId > 2147483647) return null;

  const response = await fetch(`${API_URL}/menu/items/${numericId}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`REST API вернул HTTP ${response.status}`);
  }
  return response.json();
}

export function formatPrice(price: number): string {
  return new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(price);
}
