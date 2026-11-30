import type { Metadata } from "next";
import { OrderSaga } from "@/components/OrderSaga";

export const metadata: Metadata = { title: "Saga заказов" };

export default async function SagaPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string }>;
}) {
  const { order } = await searchParams;
  return <main className="page-shell"><OrderSaga initialOrder={typeof order === "string" ? order : ""} /></main>;
}
