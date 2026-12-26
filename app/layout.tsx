import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/anek-latin/standard.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Genie by Twiggy",
  description: "Order food by asking for it. Genie keeps to your diet, allergies and budget.",
};

export const viewport: Viewport = { themeColor: "#3f1447", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <body>{children}</body>
    </html>
  );
}
