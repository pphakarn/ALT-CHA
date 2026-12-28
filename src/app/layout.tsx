import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Thai } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const notoSansThai = Noto_Sans_Thai({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-noto-sans-thai",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Alt Cha — ระบบคำนวณต้นทุน & บัญชีร้านชาผลไม้สด",
  description:
    "เครื่องมือคำนวณต้นทุนต่อแก้ว/ขวด แนะนำราคาขายหน้าร้านและเดลิเวอรี่ พร้อมสมุดบัญชีรายรับ-รายจ่ายและงบกำไรขาดทุน",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Alt Cha",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#059669",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th" className={`${inter.variable} ${notoSansThai.variable}`}>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
