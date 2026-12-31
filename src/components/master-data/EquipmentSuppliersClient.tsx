"use client";

import { useMemo, useState } from "react";
import {
  Loader2,
  Pencil,
  Plus,
  Save,
  Store,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { formatBaht, formatThaiDate, getBangkokTodayStr } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { Equipment, Supplier } from "@/types/database";

interface EquipmentSuppliersClientProps {
  shopId: string;
  initialEquipment: Equipment[];
  initialSuppliers: Supplier[];
}

export function EquipmentSuppliersClient({
  shopId,
  initialEquipment,
  initialSuppliers,
}: EquipmentSuppliersClientProps) {
  const [tab, setTab] = useState<"equipment" | "suppliers">("equipment");

  // Equipment state
  const [equipment, setEquipment] = useState<Equipment[]>(initialEquipment);
  const [eqEditId, setEqEditId] = useState<string | null>(null);
  const [eqForm, setEqForm] = useState({
    name: "",
    purchase_price: "",
    purchased_at: getBangkokTodayStr(),
    useful_life_months: "12",
    salvage_value: "0",
    note: "",
  });
  const [deductCashOnCreate, setDeductCashOnCreate] = useState(true);
  const [eqPayChannel, setEqPayChannel] = useState<"cash" | "qr_transfer">(
    "qr_transfer"
  );
  const [savingEq, setSavingEq] = useState(false);
  const [eqErr, setEqErr] = useState<string | null>(null);

  // Suppliers state
  const [suppliers, setSuppliers] = useState<Supplier[]>(initialSuppliers);
  const [supEditId, setSupEditId] = useState<string | null>(null);
  const [supForm, setSupForm] = useState({
    name: "",
    contact_name: "",
    phone: "",
    address: "",
    note: "",
  });
  const [savingSup, setSavingSup] = useState(false);
  const [supErr, setSupErr] = useState<string | null>(null);

  const totalMonthlyDepreciation = useMemo(
    () =>
      equipment
        .filter((e) => e.is_active)
        .reduce((sum, e) => sum + Number(e.monthly_depreciation), 0),
    [equipment]
  );

  const totalEquipmentValue = useMemo(
    () =>
      equipment
        .filter((e) => e.is_active)
        .reduce((sum, e) => sum + Number(e.purchase_price), 0),
    [equipment]
  );

  function resetEqForm() {
    setEqEditId(null);
    setEqForm({
      name: "",
      purchase_price: "",
      purchased_at: getBangkokTodayStr(),
      useful_life_months: "12",
      salvage_value: "0",
      note: "",
    });
    setDeductCashOnCreate(true);
    setEqErr(null);
  }

  async function handleSaveEquipment(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingEq(true);
    setEqErr(null);

    const price = Number(eqForm.purchase_price);
    const months = Math.round(Number(eqForm.useful_life_months));
    const salvage = Number(eqForm.salvage_value) || 0;

    if (!eqForm.name.trim() || Number.isNaN(price) || price < 0 || months <= 0) {
      setEqErr("กรุณากรอกชื่ออุปกรณ์ ราคาซื้อ และอายุการใช้งาน (เดือน)");
      setSavingEq(false);
      return;
    }

    const payload = {
      shop_id: shopId,
      name: eqForm.name.trim(),
      purchase_price: price,
      purchased_at: eqForm.purchased_at,
      useful_life_months: months,
      salvage_value: Math.max(0, salvage),
      note: eqForm.note.trim() || null,
    };

    try {
      const supabase = createClient();
      if (eqEditId) {
        const { data, error } = await supabase
          .from("equipment")
          .update(payload)
          .eq("id", eqEditId)
          .select()
          .single();
        if (error) {
          setEqErr(error.message);
          return;
        }
        const updatedEq = data as Equipment;
        // Keep linked cash_transactions row in sync when equipment price/name/date is edited
        await supabase
          .from("cash_transactions")
          .update({
            amount: price,
            occurred_at: new Date(`${eqForm.purchased_at}T12:00:00`).toISOString(),
            note: `ซื้ออุปกรณ์: ${updatedEq.name}`,
          })
          .eq("shop_id", shopId)
          .eq("reference_type", "equipment")
          .eq("reference_id", eqEditId);

        setEquipment((prev) =>
          prev.map((r) => (r.id === eqEditId ? updatedEq : r))
        );
        resetEqForm();
      } else {
        const { data, error } = await supabase
          .from("equipment")
          .insert(payload)
          .select()
          .single();
        if (error) {
          setEqErr(error.message);
          return;
        }
        const createdEq = data as Equipment;
        setEquipment((prev) => [createdEq, ...prev]);

        if (deductCashOnCreate && price > 0) {
          await supabase.from("cash_transactions").insert({
            shop_id: shopId,
            occurred_at: new Date(`${eqForm.purchased_at}T12:00:00`).toISOString(),
            direction: "out",
            channel: eqPayChannel,
            amount: price,
            reference_type: "equipment",
            reference_id: createdEq.id,
            note: `ซื้ออุปกรณ์: ${createdEq.name}`,
          });
        }

        resetEqForm();
      }
    } finally {
      setSavingEq(false);
    }
  }

  async function handleDeleteEquipment(id: string) {
    const supabase = createClient();
    const { error } = await supabase.from("equipment").delete().eq("id", id);
    if (!error) {
      await supabase
        .from("cash_transactions")
        .delete()
        .eq("shop_id", shopId)
        .eq("reference_type", "equipment")
        .eq("reference_id", id);
      setEquipment((prev) => prev.filter((r) => r.id !== id));
      if (eqEditId === id) resetEqForm();
    }
  }

  function resetSupForm() {
    setSupEditId(null);
    setSupForm({
      name: "",
      contact_name: "",
      phone: "",
      address: "",
      note: "",
    });
    setSupErr(null);
  }

  async function handleSaveSupplier(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingSup(true);
    setSupErr(null);

    if (!supForm.name.trim()) {
      setSupErr("กรุณากรอกชื่อผู้จำหน่าย");
      setSavingSup(false);
      return;
    }

    const payload = {
      shop_id: shopId,
      name: supForm.name.trim(),
      contact_name: supForm.contact_name.trim() || null,
      phone: supForm.phone.trim() || null,
      address: supForm.address.trim() || null,
      note: supForm.note.trim() || null,
    };

    try {
      const supabase = createClient();
      if (supEditId) {
        const { data, error } = await supabase
          .from("suppliers")
          .update(payload)
          .eq("id", supEditId)
          .select()
          .single();
        if (error) {
          setSupErr(error.message);
          return;
        }
        setSuppliers((prev) =>
          prev.map((r) => (r.id === supEditId ? (data as Supplier) : r))
        );
        resetSupForm();
      } else {
        const { data, error } = await supabase
          .from("suppliers")
          .insert(payload)
          .select()
          .single();
        if (error) {
          setSupErr(error.message);
          return;
        }
        setSuppliers((prev) => [data as Supplier, ...prev]);
        resetSupForm();
      }
    } finally {
      setSavingSup(false);
    }
  }

  async function handleDeleteSupplier(id: string) {
    const supabase = createClient();
    const { error } = await supabase.from("suppliers").delete().eq("id", id);
    if (!error) {
      setSuppliers((prev) => prev.filter((r) => r.id !== id));
      if (supEditId === id) resetSupForm();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            อุปกรณ์ &amp; ผู้จำหน่าย
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            บันทึกอุปกรณ์ใช้ซ้ำเพื่อคิดค่าเสื่อมรายเดือน และจัดการรายชื่อผู้จำหน่ายวัตถุดิบ/บรรจุภัณฑ์
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-stone-200/70 p-1 text-sm font-medium">
          <button
            type="button"
            onClick={() => setTab("equipment")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 transition ${
              tab === "equipment"
                ? "bg-white text-stone-900 shadow-xs"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <Wrench className="h-4 w-4" />
            อุปกรณ์ ({equipment.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("suppliers")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 transition ${
              tab === "suppliers"
                ? "bg-white text-stone-900 shadow-xs"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <Store className="h-4 w-4" />
            ผู้จำหน่าย ({suppliers.length})
          </button>
        </div>
      </div>

      {tab === "equipment" ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-stone-200 bg-white p-5">
              <p className="text-xs font-medium text-stone-500">
                มูลค่าอุปกรณ์ทั้งหมด (ที่ใช้งานอยู่)
              </p>
              <p className="mt-1 text-2xl font-bold text-stone-900">
                {formatBaht(totalEquipmentValue)}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5">
              <p className="text-xs font-semibold text-emerald-800">
                ค่าเสื่อมราคาอุปกรณ์รวมต่อเดือน
              </p>
              <p className="mt-1 text-2xl font-bold text-emerald-900">
                {formatBaht(totalMonthlyDepreciation)} / เดือน
              </p>
            </div>
          </div>

          <form
            onSubmit={handleSaveEquipment}
            className="rounded-xl border border-stone-200 bg-white p-6"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-stone-900">
                {eqEditId ? "แก้ไขอุปกรณ์" : "เพิ่มอุปกรณ์ที่ใช้ซ้ำ"}
              </h2>
              {eqEditId && (
                <button
                  type="button"
                  onClick={resetEqForm}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs text-stone-600"
                >
                  <X className="h-3.5 w-3.5" />
                  ยกเลิก
                </button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ชื่ออุปกรณ์
                </label>
                <input
                  type="text"
                  required
                  placeholder="เช่น ตู้แช่ 2 ประตู, เครื่องปั่น, ตาชั่งดิจิทัล"
                  value={eqForm.name}
                  onChange={(e) =>
                    setEqForm((f) => ({ ...f, name: e.target.value }))
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ราคาซื้อ (บาท)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  step="0.01"
                  value={eqForm.purchase_price}
                  onChange={(e) =>
                    setEqForm((f) => ({ ...f, purchase_price: e.target.value }))
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  วันที่ซื้อ
                </label>
                <input
                  type="date"
                  required
                  value={eqForm.purchased_at}
                  onChange={(e) =>
                    setEqForm((f) => ({ ...f, purchased_at: e.target.value }))
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  อายุการใช้งาน (เดือน)
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={eqForm.useful_life_months}
                  onChange={(e) =>
                    setEqForm((f) => ({
                      ...f,
                      useful_life_months: e.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  มูลค่าซาก (บาท — ปกติ 0)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={eqForm.salvage_value}
                  onChange={(e) =>
                    setEqForm((f) => ({ ...f, salvage_value: e.target.value }))
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={savingEq}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {savingEq ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : eqEditId ? (
                    <Save className="h-4 w-4" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  {eqEditId ? "บันทึก" : "เพิ่มอุปกรณ์"}
                </button>
              </div>
            </div>

            {!eqEditId && (
              <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 text-xs text-emerald-900">
                <label className="flex cursor-pointer items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={deductCashOnCreate}
                    onChange={(e) => setDeductCashOnCreate(e.target.checked)}
                    className="h-4 w-4 rounded border-emerald-400 text-emerald-600"
                  />
                  ตัดเงินออกจากกระแสเงินสดทันที (Cash Flow)
                </label>
                {deductCashOnCreate && (
                  <select
                    value={eqPayChannel}
                    onChange={(e) =>
                      setEqPayChannel(e.target.value as "cash" | "qr_transfer")
                    }
                    className="rounded-md border border-emerald-300 bg-white px-2 py-1 text-xs outline-none"
                  >
                    <option value="qr_transfer">โอน / QR</option>
                    <option value="cash">เงินสด</option>
                  </select>
                )}
              </div>
            )}

            {eqErr && <p className="mt-3 text-sm text-red-600">{eqErr}</p>}
          </form>

          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <div className="overflow-x-auto">
              {equipment.length === 0 ? (
                <div className="rounded-lg border border-dashed border-stone-300 py-8 text-center text-sm text-stone-500">
                  ยังไม่มีรายการอุปกรณ์
                </div>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                      <th className="pb-2.5 pr-4">อุปกรณ์</th>
                      <th className="pb-2.5 pr-4">วันที่ซื้อ</th>
                      <th className="pb-2.5 pr-4 text-right">ราคาซื้อ</th>
                      <th className="pb-2.5 pr-4 text-right">อายุ (เดือน)</th>
                      <th className="pb-2.5 pr-4 text-right">ค่าเสื่อม/เดือน</th>
                      <th className="pb-2.5 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {equipment.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3 pr-4 font-medium text-stone-900">
                          {item.name}
                        </td>
                        <td className="py-3 pr-4 text-xs text-stone-600">
                          {formatThaiDate(item.purchased_at)}
                        </td>
                        <td className="py-3 pr-4 text-right text-stone-800">
                          {formatBaht(Number(item.purchase_price))}
                        </td>
                        <td className="py-3 pr-4 text-right text-xs text-stone-600">
                          {item.useful_life_months} เดือน
                        </td>
                        <td className="py-3 pr-4 text-right font-semibold text-emerald-800">
                          {formatBaht(Number(item.monthly_depreciation))}
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEqEditId(item.id);
                                setEqForm({
                                  name: item.name,
                                  purchase_price: String(item.purchase_price),
                                  purchased_at: item.purchased_at,
                                  useful_life_months: String(
                                    item.useful_life_months
                                  ),
                                  salvage_value: String(item.salvage_value),
                                  note: item.note ?? "",
                                });
                              }}
                              className="rounded p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteEquipment(item.id)}
                              className="rounded p-1.5 text-stone-500 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          <form
            onSubmit={handleSaveSupplier}
            className="rounded-xl border border-stone-200 bg-white p-6"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-stone-900">
                {supEditId ? "แก้ไขผู้จำหน่าย" : "เพิ่มผู้จำหน่ายใหม่"}
              </h2>
              {supEditId && (
                <button
                  type="button"
                  onClick={resetSupForm}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs text-stone-600"
                >
                  <X className="h-3.5 w-3.5" />
                  ยกเลิก
                </button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ชื่อร้าน / ผู้จำหน่าย
                </label>
                <input
                  type="text"
                  required
                  placeholder="เช่น ตลาดไท, แม็คโคร, ร้านขวด Shopee"
                  value={supForm.name}
                  onChange={(e) =>
                    setSupForm((f) => ({ ...f, name: e.target.value }))
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ชื่อผู้ติดต่อ (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  value={supForm.contact_name}
                  onChange={(e) =>
                    setSupForm((f) => ({ ...f, contact_name: e.target.value }))
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  เบอร์โทร / LINE (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  value={supForm.phone}
                  onChange={(e) =>
                    setSupForm((f) => ({ ...f, phone: e.target.value }))
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ที่อยู่ / ช่องทางสั่งซื้อ / หมายเหตุ
                </label>
                <input
                  type="text"
                  value={supForm.note}
                  onChange={(e) =>
                    setSupForm((f) => ({ ...f, note: e.target.value }))
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={savingSup}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {savingSup ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : supEditId ? (
                    <Save className="h-4 w-4" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  {supEditId ? "บันทึก" : "เพิ่มผู้จำหน่าย"}
                </button>
              </div>
            </div>
            {supErr && <p className="mt-3 text-sm text-red-600">{supErr}</p>}
          </form>

          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <div className="overflow-x-auto">
              {suppliers.length === 0 ? (
                <div className="rounded-lg border border-dashed border-stone-300 py-8 text-center text-sm text-stone-500">
                  ยังไม่มีรายชื่อผู้จำหน่าย
                </div>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                      <th className="pb-2.5 pr-4">ผู้จำหน่าย</th>
                      <th className="pb-2.5 pr-4">ผู้ติดต่อ</th>
                      <th className="pb-2.5 pr-4">เบอร์โทร / LINE</th>
                      <th className="pb-2.5 pr-4">หมายเหตุ</th>
                      <th className="pb-2.5 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {suppliers.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3 pr-4 font-medium text-stone-900">
                          {item.name}
                        </td>
                        <td className="py-3 pr-4 text-xs text-stone-600">
                          {item.contact_name ?? "-"}
                        </td>
                        <td className="py-3 pr-4 text-xs text-stone-600">
                          {item.phone ?? "-"}
                        </td>
                        <td className="py-3 pr-4 text-xs text-stone-500">
                          {item.note ?? "-"}
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSupEditId(item.id);
                                setSupForm({
                                  name: item.name,
                                  contact_name: item.contact_name ?? "",
                                  phone: item.phone ?? "",
                                  address: item.address ?? "",
                                  note: item.note ?? "",
                                });
                              }}
                              className="rounded p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSupplier(item.id)}
                              className="rounded p-1.5 text-stone-500 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
