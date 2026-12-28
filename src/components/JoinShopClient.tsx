"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Citrus,
  KeyRound,
  Loader2,
  LogOut,
  PlusCircle,
  Store,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Shop } from "@/types/database";

interface JoinShopClientProps {
  userEmail: string;
  accessibleShops: Shop[];
  activeShopId: string | null;
}

export function JoinShopClient({
  userEmail,
  accessibleShops,
  activeShopId,
}: JoinShopClientProps) {
  const router = useRouter();
  const [joinCode, setJoinCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [newShopName, setNewShopName] = useState("Alt Cha");
  const [creating, setCreating] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleJoinShop(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (!code) return;
    setJoining(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: rpcErr } = await supabase.rpc("join_shop_by_code", {
        p_join_code: code,
      });
      if (rpcErr) {
        setError(rpcErr.message);
        return;
      }
      window.location.href = "/";
    } finally {
      setJoining(false);
    }
  }

  async function handleCreateNewShop(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const supabase = createClient();
      const { data: shopId, error: bootErr } = await supabase.rpc(
        "bootstrap_owner_shop"
      );
      if (bootErr || !shopId) {
        setError(bootErr?.message ?? "ไม่สามารถสร้างร้านใหม่ได้");
        return;
      }
      const trimmed = newShopName.trim();
      if (trimmed && trimmed !== "Alt Cha") {
        await supabase
          .from("shops")
          .update({ name: trimmed })
          .eq("id", shopId);
      }
      window.location.href = "/";
    } finally {
      setCreating(false);
    }
  }

  async function handleEnterShop(shopId: string) {
    setSwitchingId(shopId);
    setError(null);
    try {
      const supabase = createClient();
      const { error: swErr } = await supabase.rpc("switch_active_shop", {
        p_shop_id: shopId,
      });
      if (swErr) {
        setError(swErr.message);
        return;
      }
      window.location.href = "/";
    } finally {
      setSwitchingId(null);
    }
  }

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#faf9f6] px-4 py-10">
      <div className="w-full max-w-2xl space-y-6">
        {/* Header */}
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
            <Citrus className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            เลือกร้าน หรือ เข้าร่วมร้าน
          </h1>
          <p className="mt-1 text-sm text-stone-500">
            เข้าสู่ระบบด้วย{" "}
            <span className="font-medium text-stone-700">{userEmail}</span>
          </p>
        </div>

        {/* Existing Shops (if any) */}
        {accessibleShops.length > 0 && (
          <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-stone-900">
              <Store className="h-4 w-4 text-emerald-600" />
              ร้านที่คุณเป็นสมาชิกอยู่ ({accessibleShops.length})
            </h2>
            <div className="mt-3 space-y-2">
              {accessibleShops.map((shop) => {
                const isActive = shop.id === activeShopId;
                return (
                  <button
                    key={shop.id}
                    type="button"
                    disabled={switchingId === shop.id}
                    onClick={() => handleEnterShop(shop.id)}
                    className="flex w-full items-center justify-between rounded-xl border border-stone-200 px-4 py-3 text-left transition hover:border-emerald-400 hover:bg-emerald-50/40 disabled:opacity-60"
                  >
                    <div>
                      <p className="text-sm font-semibold text-stone-900">
                        {shop.name}
                        {isActive && (
                          <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                            ใช้งานล่าสุด
                          </span>
                        )}
                      </p>
                      {shop.join_code && (
                        <p className="mt-0.5 font-mono text-xs text-stone-500">
                          รหัสร้าน: {shop.join_code}
                        </p>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                      {switchingId === shop.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <>
                          เข้าร้านนี้
                          <ArrowRight className="h-3.5 w-3.5" />
                        </>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Two Main Options: Join Shop vs Create New Shop */}
        <div className="grid gap-4 sm:grid-cols-2">
          {/* Option 1: Join Existing Shop */}
          <form
            onSubmit={handleJoinShop}
            className="flex flex-col justify-between rounded-2xl border border-emerald-200 bg-white p-6 shadow-2xs"
          >
            <div>
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <KeyRound className="h-5 w-5" />
              </div>
              <h2 className="text-base font-semibold text-stone-900">
                เข้าร่วมร้านที่มีอยู่แล้ว
              </h2>
              <p className="mt-1 text-xs text-stone-500">
                กรอกรหัสเข้าร้านจากเจ้าของร้าน (เช่น{" "}
                <span className="font-mono font-semibold">ALT-7K3M</span>)
                เพื่อใช้สต็อกและยอดขายร่วมกัน
              </p>

              <div className="mt-4">
                <label
                  htmlFor="join-code-input"
                  className="mb-1 block text-xs font-medium text-stone-700"
                >
                  รหัสเข้าร้าน
                </label>
                <input
                  id="join-code-input"
                  type="text"
                  required
                  placeholder="ALT-XXXX"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2.5 font-mono text-sm uppercase outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={joining || !joinCode.trim()}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
            >
              {joining ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              เข้าร่วมร้าน
            </button>
          </form>

          {/* Option 2: Create New Shop (only shown when user has no shop yet) */}
          {accessibleShops.length === 0 ? (
            <form
              onSubmit={handleCreateNewShop}
              className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs"
            >
              <div>
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-stone-100 text-stone-700">
                  <PlusCircle className="h-5 w-5" />
                </div>
                <h2 className="text-base font-semibold text-stone-900">
                  สร้างร้านใหม่
                </h2>
                <p className="mt-1 text-xs text-stone-500">
                  สำหรับเจ้าของร้านที่ต้องการเริ่มต้นระบบสต็อก สูตร และบัญชีร้านใหม่
                </p>

                <div className="mt-4">
                  <label
                    htmlFor="new-shop-name"
                    className="mb-1 block text-xs font-medium text-stone-700"
                  >
                    ชื่อร้าน
                  </label>
                  <input
                    id="new-shop-name"
                    type="text"
                    required
                    value={newShopName}
                    onChange={(e) => setNewShopName(e.target.value)}
                    placeholder="เช่น Alt Cha"
                    className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={creating}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-800 disabled:opacity-50"
              >
                {creating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PlusCircle className="h-4 w-4" />
                )}
                สร้างร้านใหม่
              </button>
            </form>
          ) : (
            <div className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
              <div>
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-stone-100 text-stone-700">
                  <Store className="h-5 w-5" />
                </div>
                <h2 className="text-base font-semibold text-stone-900">
                  วิธีดูรหัสเข้าร้านหลัก
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-stone-500">
                  ให้เจ้าของร้านหลักไปที่เมนู{" "}
                  <strong className="text-stone-700">ตั้งค่าร้าน &amp; หน่วย</strong>{" "}
                  แล้วคัดลอกรหัส <span className="font-mono">ALT-XXXX</span>{" "}
                  มาวางในช่องด้านซ้ายเพื่อเข้าใช้ร้านเดียวกันครับ
                </p>
              </div>
              <button
                type="button"
                onClick={() => router.push("/")}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-stone-200 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
              >
                กลับหน้าหลัก
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-center text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="flex justify-center">
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-stone-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            ออกจากระบบ ({userEmail})
          </button>
        </div>
      </div>
    </main>
  );
}
