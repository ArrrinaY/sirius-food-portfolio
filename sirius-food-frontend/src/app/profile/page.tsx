import type { Metadata } from "next";
import { LoyaltyProfile } from "./LoyaltyProfile";

export const metadata: Metadata = { title: "Профиль" };

export default function ProfilePage() {
  return <LoyaltyProfile />;
}
