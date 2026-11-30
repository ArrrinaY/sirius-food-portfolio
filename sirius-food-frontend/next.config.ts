import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Keep the lecture demo visually clean; the dev server logs still show build status.
  devIndicators: false,
  async rewrites() {
    const api = (process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
    return [
      "/auth/login",
      "/users/register",
      ...(process.env.NEXT_PUBLIC_DEMO_TOPUP_ENABLED === "false" ? [] : ["/users/:id/topup"]),
      "/loyalty/me",
      "/loyalty/promos",
      "/loyalty/promos/access",
      "/orders/create",
      "/orders/quote",
      "/orders/:id/pay",
      "/orders/:id/cancel",
      "/orders/:id/saga",
      "/payments",
      "/payments/:id",
    ].map((path) => ({ source: `/checkout-api${path}`, destination: `${api}${path}` }));
  },
};

export default nextConfig;
