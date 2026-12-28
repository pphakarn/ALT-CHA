"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      const supabase = createClient();

      if (mode === "login") {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (signInError) {
          setError(signInError.message);
          return;
        }
        router.push("/");
        router.refresh();
      } else if (mode === "forgot") {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(
          email,
          {
            redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
          }
        );
        if (resetError) {
          setError(resetError.message);
          return;
        }
        setMessage(
          "ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมลแล้ว กรุณาตรวจสอบกล่องข้อความ (รวมถึงสแปม)"
        );
      } else {
        const { error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (signUpError) {
          setError(signUpError.message);
          return;
        }
        setMessage(
          "สมัครสมาชิกสำเร็จ หากเปิดยืนยันอีเมลไว้ กรุณาตรวจสอบกล่องข้อความ หรือลองเข้าสู่ระบบได้เลย"
        );
        setMode("login");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการเชื่อมต่อ Supabase"
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#FFFDF4] px-4 py-12">
      <div className="w-full max-w-md rounded-3xl border-2 border-[#EDE4C5] bg-white p-8 shadow-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <img
            src="/mascot.jpg"
            alt="Alt Cha"
            className="mb-3 h-16 w-16 rounded-2xl border-2 border-[#0055FF] object-cover shadow-xs"
          />
          <h1 className="text-2xl font-bold tracking-tight text-[#0055FF]">
            Alt Cha
          </h1>
          <p className="mt-1 text-sm text-stone-500">
            ระบบคำนวณต้นทุน ตั้งราคาขาย &amp; ทำบัญชีร้านชาผลไม้สด
          </p>
        </div>

        <div className="mb-6 grid grid-cols-2 rounded-xl bg-[#FFF6CC] p-1 text-sm font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
              setMessage(null);
            }}
            className={`rounded-lg py-2 transition ${
              mode === "login"
                ? "bg-white text-[#0055FF] shadow-xs"
                : "text-stone-600 hover:text-[#0055FF]"
            }`}
          >
            เข้าสู่ระบบ
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("signup");
              setError(null);
              setMessage(null);
            }}
            className={`rounded-lg py-2 transition ${
              mode === "signup"
                ? "bg-white text-[#0055FF] shadow-xs"
                : "text-stone-600 hover:text-[#0055FF]"
            }`}
          >
            สร้างบัญชีใหม่
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="email"
              className="mb-1.5 block text-sm font-medium text-stone-700"
            >
              อีเมล
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@altcha.com"
              className="w-full rounded-lg border border-stone-300 px-3.5 py-2.5 text-sm text-stone-900 outline-none transition focus:border-[#0055FF] focus:ring-2 focus:ring-[#0055FF]/15"
            />
          </div>

          {mode !== "forgot" && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="password"
                  className="block text-sm font-medium text-stone-700"
                >
                  รหัสผ่าน
                </label>
                {mode === "login" && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("forgot");
                      setError(null);
                      setMessage(null);
                    }}
                    className="text-xs font-medium text-[#0055FF] hover:underline"
                  >
                    ลืมรหัสผ่าน?
                  </button>
                )}
              </div>
              <input
                id="password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="อย่างน้อย 6 ตัวอักษร"
                className="w-full rounded-lg border border-stone-300 px-3.5 py-2.5 text-sm text-stone-900 outline-none transition focus:border-[#0055FF] focus:ring-2 focus:ring-[#0055FF]/15"
              />
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {error}
            </div>
          )}

          {message && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
              {message}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0055FF] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0044CC] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "login"
              ? "เข้าสู่ระบบ"
              : mode === "forgot"
                ? "ส่งลิงก์ตั้งรหัสผ่านใหม่"
                : "สมัครใช้งาน"}
          </button>

          {mode === "forgot" && (
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
                setMessage(null);
              }}
              className="w-full text-center text-xs font-medium text-stone-600 hover:text-stone-900"
            >
              ← กลับไปหน้าเข้าสู่ระบบ
            </button>
          )}
        </form>
      </div>
    </main>
  );
}
