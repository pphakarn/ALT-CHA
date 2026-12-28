"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Boxes,
  Calculator,
  CupSoda,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  Store,
  Wrench,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const NAV_SECTIONS = [
  {
    title: "ภาพรวม",
    items: [
      { href: "/", label: "ภาพรวม (Dashboard)", icon: LayoutDashboard },
    ],
  },
  {
    title: "ข้อมูลหลัก (Master Data)",
    items: [
      { href: "/ingredients", label: "วัตถุดิบ", icon: Package },
      { href: "/packaging", label: "บรรจุภัณฑ์ (380ml)", icon: CupSoda },
      { href: "/equipment-suppliers", label: "อุปกรณ์ & ผู้จำหน่าย", icon: Wrench },
      { href: "/settings", label: "ตั้งค่าร้าน & หน่วย", icon: Settings },
    ],
  },
  {
    title: "สต็อก สูตร & การเงิน",
    items: [
      { href: "/purchases", label: "การซื้อ", icon: ShoppingCart },
      { href: "/inventory", label: "สต็อก & เตรียมผลไม้", icon: Boxes },
      { href: "/recipes", label: "เมนูและสูตร (Version)", icon: Store },
      { href: "/pricing", label: "ต้นทุนและราคาขาย", icon: Calculator },
      { href: "/sales", label: "ขายสินค้า & ค่าใช้จ่าย", icon: Receipt },
      { href: "/reports", label: "รายงาน & P&L", icon: FileSpreadsheet },
    ],
  },
];

const MOBILE_BOTTOM_TABS = [
  { href: "/", label: "ภาพรวม", icon: LayoutDashboard },
  { href: "/sales", label: "ขาย", icon: Receipt },
  { href: "/purchases", label: "ซื้อของ", icon: ShoppingCart },
  { href: "/inventory", label: "สต็อก", icon: Boxes },
];

const ALL_NAV_ITEMS = NAV_SECTIONS.flatMap((s) => s.items);

interface AppShellProps {
  userEmail?: string | null;
  children: React.ReactNode;
}

export function AppShell({ userEmail, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const currentNav = ALL_NAV_ITEMS.find((item) => item.href === pathname);

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    setDrawerOpen(false);
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#FFFDF4] md:flex-row">
      {/* Mobile Sticky Top Header */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[#EDE4C5] bg-white/95 px-4 backdrop-blur-sm md:hidden">
        <Link href="/" className="flex items-center gap-2.5">
          <img
            src="/mascot.jpg"
            alt="Alt Cha"
            className="h-9 w-9 rounded-xl border-2 border-[#0055FF] object-cover"
          />
          <div className="leading-tight">
            <p className="text-sm font-bold text-[#0055FF]">Alt Cha</p>
            {currentNav && (
              <p className="text-[11px] text-stone-500">{currentNav.label}</p>
            )}
          </div>
        </Link>

        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-stone-200 text-stone-700 active:bg-stone-100"
          aria-label="เปิดเมนูทั้งหมด"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <button
            type="button"
            aria-label="ปิดเมนู"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 bg-stone-900/40 backdrop-blur-[1px]"
          />
          <div className="relative z-10 flex h-full w-72 max-w-[82vw] flex-col bg-white shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-[#EDE4C5] px-4">
              <div className="flex items-center gap-2.5">
                <img
                  src="/mascot.jpg"
                  alt="Alt Cha"
                  className="h-9 w-9 rounded-xl border-2 border-[#0055FF] object-cover"
                />
                <span className="font-bold text-[#0055FF]">Alt Cha</span>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100"
                aria-label="ปิดเมนู"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 space-y-5 overflow-y-auto p-3">
              {NAV_SECTIONS.map((section) => (
                <div key={section.title}>
                  <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wide text-stone-400 uppercase">
                    {section.title}
                  </p>
                  <div className="space-y-0.5">
                    {section.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = pathname === item.href;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setDrawerOpen(false)}
                          className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                            isActive
                              ? "bg-[#0055FF] text-white"
                              : "text-stone-700 active:bg-[#EEF4FF]"
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                          {item.label}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>

            {userEmail && (
              <div className="border-t border-stone-200 p-4">
                <p className="truncate text-xs text-stone-500">{userEmail}</p>
                <Link
                  href="/join-shop"
                  onClick={() => setDrawerOpen(false)}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-[#FED74F] bg-[#FFF6CC] px-3 py-2 text-xs font-semibold text-[#0044CC] active:bg-[#FED74F]"
                >
                  <Store className="h-3.5 w-3.5" />
                  สลับร้าน / เข้าร้าน
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-stone-200 px-3 py-2.5 text-xs font-medium text-stone-700 active:bg-stone-100"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  ออกจากระบบ
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Desktop Left Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#EDE4C5] bg-white md:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-[#EDE4C5] bg-[#FFFBF0] px-5">
          <img
            src="/mascot.jpg"
            alt="Alt Cha"
            className="h-10 w-10 rounded-xl border-2 border-[#0055FF] object-cover"
          />
          <div>
            <p className="text-base font-bold leading-tight text-[#0055FF]">
              Alt Cha
            </p>
            <p className="text-xs text-stone-500">Shop &amp; Cost Manager</p>
          </div>
        </div>

        <nav className="flex-1 space-y-5 p-3">
          {NAV_SECTIONS.map((section) => (
            <div key={section.title}>
              <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wide text-stone-400 uppercase">
                {section.title}
              </p>
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                        isActive
                          ? "bg-[#0055FF] text-white shadow-xs"
                          : "text-stone-600 hover:bg-[#EEF4FF] hover:text-[#0055FF]"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {userEmail && (
          <div className="border-t border-stone-200 p-4">
            <p className="truncate text-xs text-stone-500">{userEmail}</p>
            <Link
              href="/join-shop"
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-[#FED74F] bg-[#FFF6CC] px-3 py-2 text-xs font-semibold text-[#0044CC] transition hover:bg-[#FED74F]"
            >
              <Store className="h-3.5 w-3.5" />
              สลับร้าน / เข้าร้าน
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-stone-200 px-3 py-2 text-xs font-medium text-stone-700 transition hover:bg-stone-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              ออกจากระบบ
            </button>
          </div>
        )}
      </aside>

      {/* Main Content */}
      <main className="flex-1 px-4 pt-4 pb-24 md:p-8">
        <div className="mx-auto max-w-5xl">{children}</div>
      </main>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="เมนูหลักมือถือ"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[#EDE4C5] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm md:hidden"
      >
        {MOBILE_BOTTOM_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium transition ${
                isActive
                  ? "text-[#0055FF]"
                  : "text-stone-500 active:text-stone-900"
              }`}
            >
              <Icon className={`h-5 w-5 ${isActive ? "stroke-[2.25]" : ""}`} />
              <span>{tab.label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium text-stone-500 active:text-stone-900"
        >
          <Menu className="h-5 w-5" />
          <span>เมนูอื่น</span>
        </button>
      </nav>
    </div>
  );
}
