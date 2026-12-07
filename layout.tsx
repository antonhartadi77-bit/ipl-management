import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "IPL Management",
  description: "Sistem pengelolaan iuran lingkungan perumahan",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body>{children}</body></html>;
}
