import Link from "next/link";
import { BrandMark } from "./BrandMark";


export function SiteHeader() {
  return (
    <header className="site-header">
      <Link className="brand" href="/menu" aria-label="Сириус.Еда — к меню">
        <BrandMark />
        <span className="brand-copy">
          <strong>Сириус.Еда</strong>
        </span>
      </Link>

      <nav className="header-links" aria-label="Навигация по витрине">
        <Link className="header-menu-link" href="/menu#menu">Меню</Link>
        <Link className="header-action" href="/profile">Профиль</Link>
      </nav>
    </header>
  );
}
