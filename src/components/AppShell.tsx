"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Boxes,
  Calculator,
  ChevronDown,
  CupSoda,
  ExternalLink,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  QrCode,
  Receipt,
  Settings,
  ShoppingCart,
  Store,
  Wrench,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const POS_URL = "https://alt-cha-loyalty.pages.dev/staff";

const PRIMARY_NAV = [
  { href: "/", label: "ภาพรวม", icon: LayoutDashboard },
  { href: "/sales", label: "ขาย & การเงิน", icon: Receipt },
  { href: "/purchases", label: "ซื้อของเข้า", icon: ShoppingCart },
  { href: "/inventory", label: "เช็กสต็อก", icon: Boxes },
  { href: "/reports", label: "สรุปกำไร", icon: FileSpreadsheet },
];

const SETUP_NAV = [
  { href: "/recipes", label: "สูตรเมนู", icon: Store },
  { href: "/pricing", label: "ตั้งราคาขาย", icon: Calculator },
  { href: "/ingredients", label: "วัตถุดิบ", icon: Package },
  { href: "/packaging", label: "ขวด & ถุง", icon: CupSoda },
  { href: "/equipment-suppliers", label: "อุปกรณ์ & ร้านค้า", icon: Wrench },
  { href: "/settings", label: "ตั้งค่าร้าน", icon: Settings },
];

const MOBILE_BOTTOM_TABS = [
  { href: "/", label: "ภาพรวม", icon: LayoutDashboard },
  { href: "/sales", label: "ขาย", icon: Receipt },
  { href: "/purchases", label: "ซื้อของ", icon: ShoppingCart },
  { href: "/inventory", label: "สต็อก", icon: Boxes },
];

const ALL_NAV_ITEMS = [...PRIMARY_NAV, ...SETUP_NAV];

interface AppShellProps {
  userEmail?: string | null;
  children: React.ReactNode;
}

export function AppShell({ userEmail, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const isInsideSetup = SETUP_NAV.some((item) => item.href === pathname);
  const [setupOpen, setSetupOpen] = useState(isInsideSetup);

  const currentNav = ALL_NAV_ITEMS.find((item) => item.href === pathname);

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    setDrawerOpen(false);
    router.push("/login");
    router.refresh();
  }

  function renderNavList(closeOnClick = false) {
    return (
      <div className="space-y-4">
        {/* 5 Daily Main Items */}
        <div className="space-y-1">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={closeOnClick ? () => setDrawerOpen(false) : undefined}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  isActive
                    ? "bg-[#0055FF] text-white shadow-xs"
                    : "text-[#0C1A36]/80 hover:bg-[#EEF4FF] hover:text-[#0055FF]"
                }`}
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </div>

        {/* Collapsible Setup & Shop Data */}
        <div className="border-t border-[#F0E9D2] pt-3">
          <button
            type="button"
            onClick={() => setSetupOpen((v) => !v)}
            className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              isInsideSetup
                ? "bg-[#FFF6CC] text-[#0044CC]"
                : "text-stone-500 hover:bg-stone-100 hover:text-[#0C1A36]"
            }`}
          >
            <span className="flex items-center gap-2">
              <Settings className="h-4 w-4" />
              ตั้งค่า &amp; ข้อมูลร้าน
            </span>
            <ChevronDown
              className={`h-4 w-4 transition-transform ${
                setupOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {setupOpen && (
            <div className="mt-1.5 space-y-0.5 pl-2">
              {SETUP_NAV.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={closeOnClick ? () => setDrawerOpen(false) : undefined}
                    className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                      isActive
                        ? "bg-[#0055FF] text-white"
                        : "text-stone-600 hover:bg-[#EEF4FF] hover:text-[#0055FF]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    {item.label}
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#FFFDF4] md:flex-row">
      {/* Mobile Sticky Top Header */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[#EAE2C8] bg-white/95 px-4 backdrop-blur-sm md:hidden">
        <Link href="/" className="flex min-w-0 items-center gap-2.5">
          <img
            src="/mascot.jpg"
            alt="Alt Cha"
            className="h-9 w-9 shrink-0 rounded-xl border-2 border-[#0055FF] object-cover"
          />
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-extrabold text-[#0055FF]">Alt Cha</p>
            {currentNav && (
              <p className="truncate text-[11px] font-medium text-stone-500">
                {currentNav.label}
              </p>
            )}
          </div>
        </Link>

        <div className="flex shrink-0 items-center gap-2">
          <a
            href={POS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-xl bg-[#FED74F] px-2.5 py-1.5 text-xs font-bold text-[#003EC2] transition active:scale-95"
          >
            <QrCode className="h-3.5 w-3.5" />
            POS
          </a>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#EAE2C8] bg-white text-[#0C1A36] active:bg-stone-100"
            aria-label="เปิดเมนูทั้งหมด"
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <button
            type="button"
            aria-label="ปิดเมนู"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-[#0C1A36]/40 backdrop-blur-[1px]"
          />
          <div className="relative z-10 flex h-full w-72 max-w-[84vw] flex-col bg-white shadow-2xl">
            <div className="flex h-15 items-center justify-between border-b border-[#EAE2C8] bg-[#FFFBF0] px-4">
              <div className="flex items-center gap-2.5">
                <img
                  src="/mascot.jpg"
                  alt="Alt Cha"
                  className="h-9 w-9 rounded-xl border-2 border-[#0055FF] object-cover"
                />
                <span className="text-sm font-extrabold text-[#0055FF]">Alt Cha</span>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-stone-500 hover:bg-stone-100"
                aria-label="ปิดเมนู"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="px-3 pt-3">
              <a
                href={POS_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setDrawerOpen(false)}
                className="flex items-center justify-between rounded-xl bg-[#FED74F] px-3.5 py-2.5 text-xs font-extrabold text-[#003EC2] shadow-2xs"
              >
                <span className="flex items-center gap-2">
                  <QrCode className="h-4 w-4" />
                  เปิดหน้า POS สะสมแต้ม
                </span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <nav className="flex-1 overflow-y-auto p-3">
              {renderNavList(true)}
            </nav>

            {userEmail && (
              <div className="border-t border-[#EAE2C8] bg-[#FFFDF8] p-3.5">
                <p className="truncate text-xs text-stone-500">{userEmail}</p>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <Link
                    href="/join-shop"
                    onClick={() => setDrawerOpen(false)}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-[#FED74F] bg-[#FFF6CC] px-2.5 py-2 text-xs font-bold text-[#0044CC]"
                  >
                    <Store className="h-3.5 w-3.5" />
                    สลับร้าน
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-xs font-semibold text-stone-700"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    ออกระบบ
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Desktop Left Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-[#EAE2C8] bg-white md:sticky md:top-0 md:flex md:h-screen">
        <div className="flex h-16 items-center gap-2.5 border-b border-[#EAE2C8] bg-[#FFFBF0] px-5">
          <img
            src="/mascot.jpg"
            alt="Alt Cha"
            className="h-10 w-10 rounded-xl border-2 border-[#0055FF] object-cover"
          />
          <div>
            <p className="text-base font-extrabold leading-tight text-[#0055FF]">
              Alt Cha
            </p>
            <p className="text-[11px] font-medium text-stone-500">หลังบ้านร้าน</p>
          </div>
        </div>

        <div className="px-3 pt-3">
          <a
            href={POS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between rounded-xl bg-[#FED74F] px-3.5 py-2.5 text-xs font-extrabold text-[#003EC2] shadow-2xs transition hover:bg-[#F7CB35]"
          >
            <span className="flex items-center gap-2">
              <QrCode className="h-4 w-4" />
              เปิดหน้า POS
            </span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <nav className="flex-1 overflow-y-auto p-3">
          {renderNavList(false)}
        </nav>

        {userEmail && (
          <div className="border-t border-[#EAE2C8] bg-[#FFFDF8] p-3.5">
            <p className="truncate text-xs text-stone-500">{userEmail}</p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <Link
                href="/join-shop"
                className="flex items-center justify-center gap-1.5 rounded-xl border border-[#FED74F] bg-[#FFF6CC] px-2.5 py-2 text-xs font-bold text-[#0044CC] transition hover:bg-[#FED74F]"
              >
                <Store className="h-3.5 w-3.5" />
                สลับร้าน
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-xs font-semibold text-stone-700 transition hover:bg-stone-100"
              >
                <LogOut className="h-3.5 w-3.5" />
                ออกระบบ
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content */}
      <main className="min-w-0 flex-1 overflow-x-hidden px-4 py-5 pb-24 sm:px-6 md:px-8 md:py-7 md:pb-10">
        <div className="mx-auto max-w-5xl">{children}</div>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="fixed right-0 bottom-0 left-0 z-30 flex items-center justify-around border-t border-[#EAE2C8] bg-white/95 px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(12,26,54,0.06)] backdrop-blur-sm md:hidden">
        {MOBILE_BOTTOM_TABS.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl py-1 text-[11px] font-semibold transition ${
                isActive ? "text-[#0055FF]" : "text-stone-500"
              }`}
            >
              <span
                className={`flex h-7 w-11 items-center justify-center rounded-full transition ${
                  isActive ? "bg-[#EEF4FF]" : ""
                }`}
              >
                <Icon className="h-4.5 w-4.5" />
              </span>
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl py-1 text-[11px] font-semibold text-stone-500"
        >
          <span className="flex h-7 w-11 items-center justify-center rounded-full">
            <Menu className="h-4.5 w-4.5" />
          </span>
          <span>เมนูอื่น</span>
        </button>
      </nav>
    </div>
  );
}
