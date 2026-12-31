import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ServiceWorker } from "../components/service-worker";
import "./globals.css";

export const metadata: Metadata = {
  title: "Browser STT",
  description: "Speech-to-text that runs in the browser.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-canvas text-ink">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
