import type { Metadata, Viewport } from "next";
import "./globals.css";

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
  themeColor: "#0055FF",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Noto+Sans+Thai:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
