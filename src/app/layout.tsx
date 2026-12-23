import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "ScopeSwap", template: "%s · ScopeSwap" },
  description: "Interactive project proposals your clients can shape to their budget.",
};
export const viewport: Viewport = { themeColor: "#f8f6f1" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans">{children}</body>
    </html>
  );
}
