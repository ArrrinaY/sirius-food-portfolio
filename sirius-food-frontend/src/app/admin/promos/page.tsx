import type { Metadata } from "next";
import { PromoAdmin } from "@/components/PromoAdmin";

export const metadata: Metadata = { title: "Управление промокодами" };

export default function PromoAdminPage() {
  return (
    <main className="page-shell">
      <PromoAdmin />
    </main>
  );
}
