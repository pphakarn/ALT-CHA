"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type {
  AppSettings,
  CostingMethod,
  Shop,
  ShopMember,
  Unit,
  UnitConversion,
  UnitType,
} from "@/types/database";

interface SettingsClientProps {
  currentUserId: string;
  initialShop: Shop;
  initialSettings: AppSettings;
  initialUnits: Unit[];
  initialConversions: UnitConversion[];
  initialMembers: ShopMember[];
  accessibleShops: Shop[];
  membersReady: boolean;
}

const UNIT_TYPE_LABELS: Record<UnitType, string> = {
  weight: "น้ำหนัก",
  volume: "ปริมาตร",
  count: "จำนวนนับ",
};

export function SettingsClient({
  currentUserId,
  initialShop,
  initialSettings,
  initialUnits,
  initialConversions,
  initialMembers,
  accessibleShops,
  membersReady,
}: SettingsClientProps) {
  const router = useRouter();
  const isOwner = initialShop.owner_id === currentUserId;
  const [joinCode, setJoinCode] = useState(initialShop.join_code ?? "");
  const [copiedCode, setCopiedCode] = useState(false);
  const [regenLoading, setRegenLoading] = useState(false);
  const [joinInput, setJoinInput] = useState("");
  const [joiningShop, setJoiningShop] = useState(false);
  const [switchingShopId, setSwitchingShopId] = useState<string | null>(null);
  const [removingUserId, setRemovingUserId] = useState<string | null>(null);
  const [members, setMembers] = useState<ShopMember[]>(initialMembers);
  const [accessMsg, setAccessMsg] = useState<string | null>(null);
  const [accessErr, setAccessErr] = useState<string | null>(null);
  const [shopForm, setShopForm] = useState({
    name: initialShop.name,
    default_bottle_ml: String(initialShop.default_bottle_ml),
    timezone: initialShop.timezone,
  });

  const [settingsForm, setSettingsForm] = useState({
    costing_method: initialSettings.costing_method as CostingMethod,
    target_monthly_bottles: String(initialSettings.target_monthly_bottles),
    target_profit_margin_pct: String(initialSettings.target_profit_margin_pct),
    target_food_cost_pct: String(initialSettings.target_food_cost_pct),
    default_waste_buffer_pct: String(initialSettings.default_waste_buffer_pct),
    default_delivery_gp_pct: String(initialSettings.default_delivery_gp_pct),
    default_payment_fee_pct: String(initialSettings.default_payment_fee_pct),
    default_direct_labor_per_bottle: String(
      initialSettings.default_direct_labor_per_bottle
    ),
    default_overhead_per_bottle: String(
      initialSettings.default_overhead_per_bottle
    ),
    initial_capital: String(initialSettings.initial_capital),
  });

  const [savingMain, setSavingMain] = useState(false);
  const [mainMsg, setMainMsg] = useState<string | null>(null);
  const [mainErr, setMainErr] = useState<string | null>(null);

  const [units, setUnits] = useState<Unit[]>(initialUnits);
  const [unitForm, setUnitForm] = useState({
    code: "",
    name: "",
    unit_type: "weight" as UnitType,
  });
  const [savingUnit, setSavingUnit] = useState(false);
  const [unitErr, setUnitErr] = useState<string | null>(null);

  const [conversions, setConversions] =
    useState<UnitConversion[]>(initialConversions);
  const [convForm, setConvForm] = useState({
    from_unit_id: initialUnits[1]?.id ?? "",
    to_unit_id: initialUnits[0]?.id ?? "",
    multiplier: "",
  });
  const [savingConv, setSavingConv] = useState(false);
  const [convErr, setConvErr] = useState<string | null>(null);

  const unitsMap = new Map(units.map((u) => [u.id, u]));

  async function handleSaveShopAndSettings(
    e: React.FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();
    setSavingMain(true);
    setMainMsg(null);
    setMainErr(null);

    try {
      const supabase = createClient();

      const [shopRes, settingsRes] = await Promise.all([
        supabase
          .from("shops")
          .update({
            name: shopForm.name.trim() || "Alt Cha",
            default_bottle_ml: Math.max(
              1,
              Math.round(Number(shopForm.default_bottle_ml) || 380)
            ),
            timezone: shopForm.timezone.trim() || "Asia/Bangkok",
          })
          .eq("id", initialShop.id),
        supabase
          .from("app_settings")
          .update({
            costing_method: settingsForm.costing_method,
            target_monthly_bottles: Math.max(
              1,
              Math.round(Number(settingsForm.target_monthly_bottles) || 1500)
            ),
            target_profit_margin_pct:
              Number(settingsForm.target_profit_margin_pct) || 40,
            target_food_cost_pct:
              Number(settingsForm.target_food_cost_pct) || 35,
            default_waste_buffer_pct:
              Number(settingsForm.default_waste_buffer_pct) || 0,
            default_delivery_gp_pct:
              Number(settingsForm.default_delivery_gp_pct) || 0,
            default_payment_fee_pct:
              Number(settingsForm.default_payment_fee_pct) || 0,
            default_direct_labor_per_bottle:
              Number(settingsForm.default_direct_labor_per_bottle) || 0,
            default_overhead_per_bottle:
              Number(settingsForm.default_overhead_per_bottle) || 0,
            initial_capital: Number(settingsForm.initial_capital) || 0,
          })
          .eq("shop_id", initialShop.id),
      ]);

      if (shopRes.error) {
        setMainErr(shopRes.error.message);
        return;
      }
      if (settingsRes.error) {
        setMainErr(settingsRes.error.message);
        return;
      }

      setMainMsg("บันทึกการตั้งค่าร้านและนโยบายต้นทุนเรียบร้อยแล้ว");
    } catch (err) {
      setMainErr(
        err instanceof Error ? err.message : "ไม่สามารถบันทึกการตั้งค่าได้"
      );
    } finally {
      setSavingMain(false);
    }
  }

  async function handleAddUnit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingUnit(true);
    setUnitErr(null);

    if (!unitForm.code.trim() || !unitForm.name.trim()) {
      setUnitErr("กรุณากรอกรหัสหน่วยและชื่อหน่วย");
      setSavingUnit(false);
      return;
    }

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("units")
        .insert({
          shop_id: initialShop.id,
          code: unitForm.code.trim(),
          name: unitForm.name.trim(),
          unit_type: unitForm.unit_type,
        })
        .select()
        .single();

      if (error) {
        setUnitErr(error.message);
        return;
      }

      setUnits((prev) => [...prev, data as Unit]);
      setUnitForm({ code: "", name: "", unit_type: "weight" });
    } finally {
      setSavingUnit(false);
    }
  }

  async function handleDeleteUnit(id: string) {
    setUnitErr(null);
    const supabase = createClient();
    const { error } = await supabase.from("units").delete().eq("id", id);
    if (error) {
      setUnitErr(
        error.code === "23503"
          ? "ไม่สามารถลบหน่วยนี้ได้ เนื่องจากมีวัตถุดิบหรือบรรจุภัณฑ์ใช้งานอยู่"
          : error.message
      );
      return;
    }
    setUnits((prev) => prev.filter((u) => u.id !== id));
    setConversions((prev) =>
      prev.filter((c) => c.from_unit_id !== id && c.to_unit_id !== id)
    );
  }

  async function handleAddConversion(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingConv(true);
    setConvErr(null);

    const mult = Number(convForm.multiplier);
    if (
      !convForm.from_unit_id ||
      !convForm.to_unit_id ||
      convForm.from_unit_id === convForm.to_unit_id ||
      Number.isNaN(mult) ||
      mult <= 0
    ) {
      setConvErr("กรุณาเลือกหน่วยต้นทาง–ปลายทางที่ต่างกัน และใส่ตัวคูณ > 0");
      setSavingConv(false);
      return;
    }

    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("unit_conversions")
        .insert({
          shop_id: initialShop.id,
          from_unit_id: convForm.from_unit_id,
          to_unit_id: convForm.to_unit_id,
          multiplier: mult,
        })
        .select()
        .single();

      if (error) {
        setConvErr(error.message);
        return;
      }

      setConversions((prev) => [...prev, data as UnitConversion]);
      setConvForm((prev) => ({ ...prev, multiplier: "" }));
    } finally {
      setSavingConv(false);
    }
  }

  async function handleDeleteConversion(id: string) {
    const supabase = createClient();
    const { error } = await supabase
      .from("unit_conversions")
      .delete()
      .eq("id", id);
    if (!error) {
      setConversions((prev) => prev.filter((c) => c.id !== id));
    }
  }

  async function handleCopyJoinCode() {
    if (!joinCode) return;
    try {
      await navigator.clipboard.writeText(joinCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleRegenerateCode() {
    if (!window.confirm("ต้องการสุ่มรหัสเข้าร้านใหม่ใช่ไหม? รหัสเดิมจะใช้ไม่ได้อีก")) {
      return;
    }
    setRegenLoading(true);
    setAccessErr(null);
    setAccessMsg(null);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("regenerate_shop_join_code", {
        p_shop_id: initialShop.id,
      });
      if (error) {
        setAccessErr(error.message);
        return;
      }
      if (typeof data === "string") {
        setJoinCode(data);
        setAccessMsg(`เปลี่ยนรหัสเข้าร้านใหม่เป็น ${data} เรียบร้อยแล้ว`);
      }
    } finally {
      setRegenLoading(false);
    }
  }

  async function handleJoinShop(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = joinInput.trim().toUpperCase();
    if (!code) return;
    setJoiningShop(true);
    setAccessErr(null);
    setAccessMsg(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("join_shop_by_code", {
        p_join_code: code,
      });
      if (error) {
        setAccessErr(error.message);
        return;
      }
      setJoinInput("");
      setAccessMsg("เข้าร่วมร้านและสลับไปยังร้านนั้นเรียบร้อยแล้ว กำลังโหลดข้อมูล...");
      window.location.href = "/";
    } finally {
      setJoiningShop(false);
    }
  }

  async function handleSwitchShop(targetShopId: string) {
    if (targetShopId === initialShop.id) return;
    setSwitchingShopId(targetShopId);
    setAccessErr(null);
    setAccessMsg(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("switch_active_shop", {
        p_shop_id: targetShopId,
      });
      if (error) {
        setAccessErr(error.message);
        return;
      }
      window.location.href = "/";
    } finally {
      setSwitchingShopId(null);
    }
  }

  async function handleRemoveMember(member: ShopMember) {
    if (
      !window.confirm(
        `ยืนยันนำ ${member.user_email ?? "สมาชิก"} ออกจากร้านนี้?`
      )
    ) {
      return;
    }
    setRemovingUserId(member.user_id);
    setAccessErr(null);
    setAccessMsg(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("remove_shop_member", {
        p_shop_id: initialShop.id,
        p_member_user_id: member.user_id,
      });
      if (error) {
        setAccessErr(error.message);
        return;
      }
      setMembers((prev) => prev.filter((m) => m.user_id !== member.user_id));
      setAccessMsg("นำสมาชิกออกจากร้านเรียบร้อยแล้ว");
      router.refresh();
    } finally {
      setRemovingUserId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">
          ตั้งค่าร้าน &amp; หน่วยวัด
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          กำหนดข้อมูลร้าน (ขนาดขวดเริ่มต้น 380 ml), นโยบายต้นทุน FIFO, ค่าตั้งต้นการตั้งราคา และอัตราแปลงหน่วย
        </p>
      </div>

      {/* Multi-User Shop Access & Join Code */}
      <div className="rounded-xl border border-stone-200 bg-white p-6">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-emerald-600" />
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              ระบบเข้าร้านร่วมกัน &amp; สมาชิกร้าน (Shop Access)
            </h2>
            <p className="text-xs text-stone-500">
              ใช้รหัสเข้าร้านเพื่อให้หลายบัญชีอีเมล (เช่น หุ้นส่วนหรือพนักงาน) เข้าดูและบันทึกข้อมูลในร้านเดียวกันได้
            </p>
          </div>
        </div>

        {!membersReady ? (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            กรุณารันไฟล์{" "}
            <code className="font-mono font-semibold">
              supabase/migrations/008_shop_members_and_join_code.sql
            </code>{" "}
            ใน Supabase SQL Editor ก่อนเพื่อเปิดใช้งานระบบรหัสเข้าร้านและสมาชิกร้านครับ
          </div>
        ) : (
          <div className="mt-4 space-y-5">
            <div className="grid gap-4 lg:grid-cols-2">
              {/* Current Shop Join Code */}
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                <p className="text-xs font-medium text-emerald-900">
                  รหัสเข้าร้านนี้ ({initialShop.name})
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="rounded-lg border border-emerald-300 bg-white px-3.5 py-2 font-mono text-lg font-bold tracking-wider text-emerald-900">
                    {joinCode || "-"}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyJoinCode}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100"
                  >
                    {copiedCode ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedCode ? "คัดลอกแล้ว" : "คัดลอกรหัส"}
                  </button>
                  <button
                    type="button"
                    onClick={handleRegenerateCode}
                    disabled={regenLoading}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-600 hover:bg-stone-100 disabled:opacity-50"
                  >
                    {regenLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    สุ่มรหัสใหม่
                  </button>
                </div>
                <p className="mt-2 text-[11px] text-emerald-800/80">
                  ส่งรหัสนี้ให้อีกบัญชีอีเมลนำไปกรอกในช่อง &ldquo;เข้าร่วมร้านด้วยรหัส&rdquo; ด้านขวา
                </p>
              </div>

              {/* Join Another Shop */}
              <form
                onSubmit={handleJoinShop}
                className="rounded-xl border border-stone-200 bg-stone-50/70 p-4"
              >
                <p className="text-xs font-medium text-stone-700">
                  เข้าร่วมร้านอื่นด้วยรหัส (Join Shop)
                </p>
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    required
                    placeholder="กรอกรหัส เช่น ALT-7K3M"
                    value={joinInput}
                    onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                    className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-sm uppercase outline-none focus:border-emerald-600"
                  />
                  <button
                    type="submit"
                    disabled={joiningShop || !joinInput.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50"
                  >
                    {joiningShop ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="h-3.5 w-3.5" />
                    )}
                    เข้าร่วมร้าน
                  </button>
                </div>
                <p className="mt-2 text-[11px] text-stone-500">
                  เมื่อเข้าร่วมแล้ว บัญชีนี้จะสลับไปใช้งานข้อมูลของร้านนั้นทันที
                </p>
              </form>
            </div>

            {accessErr && <p className="text-xs text-red-600">{accessErr}</p>}
            {accessMsg && (
              <p className="flex items-center gap-1.5 text-xs text-emerald-700">
                <Check className="h-3.5 w-3.5" />
                {accessMsg}
              </p>
            )}

            {/* Switch Shop (if user belongs to > 1 shop) */}
            {accessibleShops.length > 1 && (
              <div className="rounded-lg border border-stone-200 bg-stone-50 p-3.5">
                <p className="text-xs font-semibold text-stone-700">
                  สลับร้านที่ใช้งาน ({accessibleShops.length} ร้าน)
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {accessibleShops.map((s) => {
                    const isCurrent = s.id === initialShop.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        disabled={isCurrent || switchingShopId === s.id}
                        onClick={() => handleSwitchShop(s.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                          isCurrent
                            ? "bg-emerald-600 text-white"
                            : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
                        }`}
                      >
                        {switchingShopId === s.id && (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        )}
                        {s.name}
                        {s.join_code ? ` (${s.join_code})` : ""}
                        {isCurrent ? " • ใช้งานอยู่" : ""}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Members List */}
            {members.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold text-stone-700">
                  สมาชิกในร้านนี้ ({members.length} คน)
                </p>
                <div className="divide-y divide-stone-100 rounded-lg border border-stone-200">
                  {members.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-stone-900">
                          {m.user_email ?? m.user_id}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            m.role === "owner"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-stone-100 text-stone-600"
                          }`}
                        >
                          {m.role === "owner" ? "เจ้าของร้าน" : "สมาชิก"}
                        </span>
                      </div>
                      {isOwner && m.role !== "owner" && (
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(m)}
                          disabled={removingUserId === m.user_id}
                          className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2 py-1 text-[11px] font-medium text-stone-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                        >
                          {removingUserId === m.user_id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                          นำออก
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Shop & Pricing Settings */}
      <form
        onSubmit={handleSaveShopAndSettings}
        className="rounded-xl border border-stone-200 bg-white p-6"
      >
        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              ข้อมูลร้าน &amp; นโยบายต้นทุน
            </h2>
            <p className="text-xs text-stone-500">
              สกุลเงินเริ่มต้น THB (บาท) • นโยบายสต็อก FIFO (เข้าก่อนออกก่อน)
            </p>
          </div>
          <button
            type="submit"
            disabled={savingMain}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {savingMain ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            บันทึกการตั้งค่า
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ชื่อร้าน
            </label>
            <input
              type="text"
              value={shopForm.name}
              onChange={(e) =>
                setShopForm((s) => ({ ...s, name: e.target.value }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ขนาดบรรจุภัณฑ์เริ่มต้น (ml)
            </label>
            <input
              type="number"
              min={50}
              value={shopForm.default_bottle_ml}
              onChange={(e) =>
                setShopForm((s) => ({
                  ...s,
                  default_bottle_ml: e.target.value,
                }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              นโยบายคิดต้นทุนสต็อก
            </label>
            <select
              value={settingsForm.costing_method}
              onChange={(e) =>
                setSettingsForm((s) => ({
                  ...s,
                  costing_method: e.target.value as CostingMethod,
                }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            >
              <option value="fifo">FIFO (เข้าก่อนออกก่อน — แนะนำ)</option>
              <option value="weighted_average">
                Weighted Average (ต้นทุนถัวเฉลี่ย)
              </option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              เป้ายอดขายต่อเดือน (ขวด)
            </label>
            <input
              type="number"
              min={1}
              value={settingsForm.target_monthly_bottles}
              onChange={(e) =>
                setSettingsForm((s) => ({
                  ...s,
                  target_monthly_bottles: e.target.value,
                }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              เป้ากำไรสุทธิ (Profit Margin %)
            </label>
            <input
              type="number"
              min={1}
              max={95}
              step="0.5"
              value={settingsForm.target_profit_margin_pct}
              onChange={(e) =>
                setSettingsForm((s) => ({
                  ...s,
                  target_profit_margin_pct: e.target.value,
                }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              เป้าต้นทุนวัตถุดิบ (Food Cost %)
            </label>
            <input
              type="number"
              min={1}
              max={95}
              step="0.5"
              value={settingsForm.target_food_cost_pct}
              onChange={(e) =>
                setSettingsForm((s) => ({
                  ...s,
                  target_food_cost_pct: e.target.value,
                }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ต้นทุนแฝง / ค่าเผื่อเริ่มต้น (% เช่น 20–25%)
            </label>
            <input
              type="number"
              min={0}
              max={80}
              step="1"
              value={settingsForm.default_waste_buffer_pct}
              onChange={(e) =>
                setSettingsForm((s) => ({
                  ...s,
                  default_waste_buffer_pct: e.target.value,
                }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ค่า GP เดลิเวอรี่เริ่มต้น (%)
            </label>
            <input
              type="number"
              min={0}
              max={60}
              step="0.1"
              value={settingsForm.default_delivery_gp_pct}
              onChange={(e) =>
                setSettingsForm((s) => ({
                  ...s,
                  default_delivery_gp_pct: e.target.value,
                }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ค่าแรงทางตรงตั้งต้น (บาท/ขวด)
            </label>
            <input
              type="number"
              min={0}
              step="0.5"
              value={settingsForm.default_direct_labor_per_bottle}
              onChange={(e) =>
                setSettingsForm((s) => ({
                  ...s,
                  default_direct_labor_per_bottle: e.target.value,
                }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              ค่าใช้จ่ายการผลิตตั้งต้น (Overhead บาท/ขวด)
            </label>
            <input
              type="number"
              min={0}
              step="0.5"
              value={settingsForm.default_overhead_per_bottle}
              onChange={(e) =>
                setSettingsForm((s) => ({
                  ...s,
                  default_overhead_per_bottle: e.target.value,
                }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              เงินทุนเริ่มต้น (บาท — สำหรับติดตามกระแสเงินสด)
            </label>
            <input
              type="number"
              min={0}
              step="100"
              value={settingsForm.initial_capital}
              onChange={(e) =>
                setSettingsForm((s) => ({
                  ...s,
                  initial_capital: e.target.value,
                }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>
        </div>

        {mainMsg && (
          <p className="mt-3 flex items-center gap-1.5 text-sm text-emerald-700">
            <Check className="h-4 w-4" />
            {mainMsg}
          </p>
        )}
        {mainErr && <p className="mt-3 text-sm text-red-600">{mainErr}</p>}
      </form>

      {/* Units & Unit Conversions */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Units */}
        <div className="rounded-xl border border-stone-200 bg-white p-6">
          <h2 className="text-base font-semibold text-stone-900">
            หน่วยวัด (Units)
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            ใช้กำหนดหน่วยซื้อและหน่วยใช้จริงของวัตถุดิบและบรรจุภัณฑ์
          </p>

          <form
            onSubmit={handleAddUnit}
            className="mt-4 grid grid-cols-12 gap-2"
          >
            <input
              type="text"
              placeholder="รหัส เช่น bag"
              value={unitForm.code}
              onChange={(e) =>
                setUnitForm((u) => ({ ...u, code: e.target.value }))
              }
              className="col-span-3 rounded-lg border border-stone-300 px-2.5 py-2 text-xs outline-none focus:border-emerald-600"
            />
            <input
              type="text"
              placeholder="ชื่อหน่วย เช่น ถุง (bag)"
              value={unitForm.name}
              onChange={(e) =>
                setUnitForm((u) => ({ ...u, name: e.target.value }))
              }
              className="col-span-4 rounded-lg border border-stone-300 px-2.5 py-2 text-xs outline-none focus:border-emerald-600"
            />
            <select
              value={unitForm.unit_type}
              onChange={(e) =>
                setUnitForm((u) => ({
                  ...u,
                  unit_type: e.target.value as UnitType,
                }))
              }
              className="col-span-3 rounded-lg border border-stone-300 px-2 py-2 text-xs outline-none focus:border-emerald-600"
            >
              <option value="weight">น้ำหนัก</option>
              <option value="volume">ปริมาตร</option>
              <option value="count">จำนวนนับ</option>
            </select>
            <button
              type="submit"
              disabled={savingUnit}
              className="col-span-2 inline-flex items-center justify-center rounded-lg bg-stone-900 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
            </button>
          </form>

          {unitErr && <p className="mt-2 text-xs text-red-600">{unitErr}</p>}

          <div className="mt-4 divide-y divide-stone-100">
            {units.map((u) => (
              <div
                key={u.id}
                className="flex items-center justify-between py-2.5 text-sm"
              >
                <div>
                  <span className="font-semibold text-stone-900">{u.code}</span>
                  <span className="ml-2 text-stone-600">{u.name}</span>
                  <span className="ml-2 rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-500">
                    {UNIT_TYPE_LABELS[u.unit_type]}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteUnit(u.id)}
                  className="rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-600"
                  title="ลบหน่วย"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Unit Conversions */}
        <div className="rounded-xl border border-stone-200 bg-white p-6">
          <h2 className="text-base font-semibold text-stone-900">
            อัตราแปลงหน่วย (Unit Conversions)
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            เช่น ซื้อเป็น kg แต่ชั่งใช้ในสูตรเป็น g (1 kg = 1,000 g)
          </p>

          <form
            onSubmit={handleAddConversion}
            className="mt-4 grid grid-cols-12 items-center gap-2"
          >
            <select
              value={convForm.from_unit_id}
              onChange={(e) =>
                setConvForm((c) => ({ ...c, from_unit_id: e.target.value }))
              }
              className="col-span-4 rounded-lg border border-stone-300 px-2 py-2 text-xs outline-none focus:border-emerald-600"
            >
              <option value="">หน่วยต้นทาง</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  1 {u.code}
                </option>
              ))}
            </select>

            <input
              type="number"
              min={0.000001}
              step="any"
              placeholder="เท่ากับ..."
              value={convForm.multiplier}
              onChange={(e) =>
                setConvForm((c) => ({ ...c, multiplier: e.target.value }))
              }
              className="col-span-3 rounded-lg border border-stone-300 px-2.5 py-2 text-xs outline-none focus:border-emerald-600"
            />

            <select
              value={convForm.to_unit_id}
              onChange={(e) =>
                setConvForm((c) => ({ ...c, to_unit_id: e.target.value }))
              }
              className="col-span-3 rounded-lg border border-stone-300 px-2 py-2 text-xs outline-none focus:border-emerald-600"
            >
              <option value="">หน่วยปลายทาง</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.code}
                </option>
              ))}
            </select>

            <button
              type="submit"
              disabled={savingConv}
              className="col-span-2 inline-flex h-8.5 items-center justify-center rounded-lg bg-stone-900 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
            </button>
          </form>

          {convErr && <p className="mt-2 text-xs text-red-600">{convErr}</p>}

          <div className="mt-4 divide-y divide-stone-100">
            {conversions.length === 0 ? (
              <p className="py-6 text-center text-xs text-stone-500">
                ยังไม่มีอัตราแปลงหน่วย
              </p>
            ) : (
              conversions.map((c) => {
                const fromU = unitsMap.get(c.from_unit_id);
                const toU = unitsMap.get(c.to_unit_id);
                return (
                  <div
                    key={c.id}
                    className="flex items-center justify-between py-2.5 text-sm"
                  >
                    <div className="flex items-center gap-2 text-stone-800">
                      <span className="font-semibold">
                        1 {fromU?.code ?? "?"}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-stone-400" />
                      <span className="font-semibold text-emerald-700">
                        {Number(c.multiplier).toLocaleString("th-TH")}{" "}
                        {toU?.code ?? "?"}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteConversion(c.id)}
                      className="rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-600"
                      title="ลบอัตราแปลง"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
