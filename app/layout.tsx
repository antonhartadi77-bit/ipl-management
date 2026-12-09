import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cluster Celesta | Portal Pelaporan IPL",
  description: "Sistem pengelolaan iuran lingkungan perumahan",
  icons: {
    icon: "/celestalogo.png",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body>{children}</body></html>;
}
