import type { Metadata } from "next";
import { Suspense } from "react";
import type { ReactNode } from "react";

import { Providers } from "@/components/providers";
import { Navbar } from "@/components/navbar";

import "./globals.css";

export const metadata: Metadata = {
  title: "Orders Module",
  description:
    "E-commerce order management, payments, and background workflows",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="corporate">
      <body className="min-h-screen bg-base-200 text-base-content antialiased">
        <Providers>
          <Suspense
            fallback={
              <header className="navbar bg-base-100 border-b border-base-300 sticky top-0 z-30 h-16" />
            }
          >
            <Navbar />
          </Suspense>
          <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8">
            {children}
          </main>
        </Providers>
      </body>
    </html>
  );
}
