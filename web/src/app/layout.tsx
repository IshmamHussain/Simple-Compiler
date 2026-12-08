import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "De Compiler — C / C++ / Java",
  description: "6-phase compiler powered by Flex & Bison.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#0a0d12] text-[#f0f4f8] selection:bg-blue-500/30 selection:text-white antialiased">
        {children}
      </body>
    </html>
  );
}
