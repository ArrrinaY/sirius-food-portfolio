import Link from "next/link";
import { BrandMark } from "./BrandMark";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <Link className="brand brand--footer" href="/menu">
        <BrandMark />
        <span className="brand-copy">
          <strong>Сириус.Еда</strong>
          <small>Кухня рядом</small>
        </span>
      </Link>
      <Link className="admin-link" href="/admin/promos">Промокоды для администратора</Link>
      <Link href="/saga">Saga заказов</Link>
    </footer>
  );
}
