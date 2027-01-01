"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  Check,
  ClipboardCheck,
  Landmark,
  Loader2,
  Pencil,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import {
  LoyaltyQrModal,
  type IssuedLoyaltyToken,
  type LoyaltyReceiptSettings,
} from "./LoyaltyQrModal";
import {
  formatBaht,
  formatThaiDate,
  formatThaiDateTime,
  getBangkokTodayStr,
  toBangkokDateStr,
} from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type {
  CashTransaction,
  DailyClosing,
  Expense,
  ExpenseCategory,
  Menu,
  PaymentMethodType,
  PlatformSettlement,
  Sale,
  SaleChannel,
  SaleFee,
  SaleItem,
  WasteRecord,
} from "@/types/database";

interface SalesClientProps {
  shopId: string;
  defaultGpPct: number;
  initialCapital: number;
  menus: Menu[];
  sales: Sale[];
  saleItems: SaleItem[];
  saleFees: SaleFee[];
  expenses: Expense[];
  cashTransactions: CashTransaction[];
  settlements: PlatformSettlement[];
  wasteRecords: WasteRecord[];
  dailyClosings: DailyClosing[];
  purchaseItemNames: Record<string, string[]>;
}

const CHANNEL_LABELS: Record<SaleChannel, string> = {
  storefront: "หน้าร้าน",
  grab: "GrabFood",
  lineman: "LINE MAN",
  shopeefood: "ShopeeFood",
  robinhood: "Robinhood",
  other_delivery: "Delivery อื่นๆ",
};

const PAYMENT_LABELS: Record<PaymentMethodType, string> = {
  cash: "เงินสด",
  qr_transfer: "โอน / QR",
  platform_wallet: "Platform Wallet",
  card: "บัตรเครดิต/เดบิต",
  other: "อื่นๆ",
};

const EXPENSE_CAT_LABELS: Record<ExpenseCategory, string> = {
  rent: "ค่าเช่าที่",
  utilities: "ค่าน้ำ / ค่าไฟ / เน็ต",
  labor: "ค่าแรง / เงินเดือน",
  marketing: "ค่าการตลาด / โฆษณา",
  transport: "ค่าเดินทาง / ขนส่ง",
  maintenance: "ค่าซ่อมบำรุง",
  supplies: "วัสดุสิ้นเปลือง",
  other: "ค่าใช้จ่ายอื่นๆ",
};

function generateKey() {
  return `sale-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface DraftSaleRow {
  key: string;
  menu_id: string;
  quantity: string;
  unit_price: string;
}

export function SalesClient({
  shopId,
  defaultGpPct,
  initialCapital,
  menus,
  sales,
  saleItems,
  saleFees,
  expenses,
  cashTransactions,
  settlements,
  wasteRecords,
  dailyClosings,
  purchaseItemNames,
}: SalesClientProps) {
  const router = useRouter();
  const [tab, setTab] = useState<
    "sales" | "expenses" | "cashflow" | "closing" | "settlements"
  >("sales");
  const [cashFilter, setCashFilter] = useState<
    "all" | "in" | "out" | "purchase" | "expense" | "equipment"
  >("all");
  const [cashStartDate, setCashStartDate] = useState("");
  const [cashEndDate, setCashEndDate] = useState("");
  const [initialCapChannel, setInitialCapChannel] = useState<
    "qr_transfer" | "cash" | "none"
  >("qr_transfer");
  const [orderSearch, setOrderSearch] = useState("");
  const [orderDateFilter, setOrderDateFilter] = useState("");
  const [deletingExpId, setDeletingExpId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("altcha_initial_capital_channel");
      if (saved === "qr_transfer" || saved === "cash" || saved === "none") {
        setInitialCapChannel(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  function handleChangeInitialCapChannel(next: "qr_transfer" | "cash" | "none") {
    setInitialCapChannel(next);
    try {
      window.localStorage.setItem("altcha_initial_capital_channel", next);
    } catch {
      // ignore storage errors
    }
  }

  // --- Daily Closing State ---
  const [closingDate, setClosingDate] = useState(() => getBangkokTodayStr());
  const [actualCashInput, setActualCashInput] = useState("");
  const [closingNote, setClosingNote] = useState("");
  const [savingClosing, setSavingClosing] = useState(false);
  const [closingErr, setClosingErr] = useState<string | null>(null);
  const [closingMsg, setClosingMsg] = useState<string | null>(null);

  // --- Sales Form State ---
  const [channel, setChannel] = useState<SaleChannel>("storefront");
  const [soldAt, setSoldAt] = useState(() => getBangkokTodayStr());
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethodType>("qr_transfer");
  const [gpRatePct, setGpRatePct] = useState("0");
  const [billDiscount, setBillDiscount] = useState("0");
  const [adFee, setAdFee] = useState("0");
  const [saleNote, setSaleNote] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateKey());
  const [saleRows, setSaleRows] = useState<DraftSaleRow[]>([
    { key: "s-1", menu_id: "", quantity: "1", unit_price: "" },
  ]);
  const [savingSale, setSavingSale] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [saleErr, setSaleErr] = useState<string | null>(null);
  const [saleMsg, setSaleMsg] = useState<string | null>(null);
  const [autoIssueQr, setAutoIssueQr] = useState(true);
  const [issuingQrSaleId, setIssuingQrSaleId] = useState<string | null>(null);
  const [syncingMenu, setSyncingMenu] = useState(false);
  const [couponCodeInput, setCouponCodeInput] = useState("");
  const [checkingCoupon, setCheckingCoupon] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    reward_title: string;
    customer_name: string | null;
    discount_thb: number;
  } | null>(null);
  const [loyaltyModal, setLoyaltyModal] = useState<{
    token: IssuedLoyaltyToken;
    settings: LoyaltyReceiptSettings;
  } | null>(null);

  // --- Edit Sale State ---
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [editChannel, setEditChannel] = useState<SaleChannel>("storefront");
  const [editSoldAt, setEditSoldAt] = useState("");
  const [editPaymentMethod, setEditPaymentMethod] =
    useState<PaymentMethodType>("qr_transfer");
  const [editGpRatePct, setEditGpRatePct] = useState("0");
  const [editBillDiscount, setEditBillDiscount] = useState("0");
  const [editAdFee, setEditAdFee] = useState("0");
  const [editSaleNote, setEditSaleNote] = useState("");
  const [editReason, setEditReason] = useState("");
  const [editSaleRows, setEditSaleRows] = useState<DraftSaleRow[]>([]);
  const [savingEditSale, setSavingEditSale] = useState(false);
  const [editSaleErr, setEditSaleErr] = useState<string | null>(null);

  // --- Expense Form State ---
  const [expDate, setExpDate] = useState(() => getBangkokTodayStr());
  const [expCategory, setExpCategory] = useState<ExpenseCategory>("utilities");
  const [expTitle, setExpTitle] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expPayMethod, setExpPayMethod] = useState<
    "cash" | "qr_transfer" | "card" | "other"
  >("qr_transfer");
  const [expIsFixed, setExpIsFixed] = useState(false);
  const [expNote, setExpNote] = useState("");
  const [savingExp, setSavingExp] = useState(false);
  const [expErr, setExpErr] = useState<string | null>(null);
  const [expMsg, setExpMsg] = useState<string | null>(null);

  // --- Settlement Form State ---
  const [setPlatform, setSetPlatform] =
    useState<Exclude<SaleChannel, "storefront">>("grab");
  const [setStart, setSetStart] = useState(() => getBangkokTodayStr());
  const [setEnd, setSetEnd] = useState(() => getBangkokTodayStr());
  const [setGross, setSetGross] = useState("");
  const [setFees, setSetFees] = useState("");
  const [setNote, setSetNote] = useState("");
  const [savingSet, setSavingSet] = useState(false);

  // --- Cash <-> QR Internal Transfer State ---
  const [transferDir, setTransferDir] = useState<"cash_to_qr" | "qr_to_cash">(
    "cash_to_qr"
  );
  const [transferAmount, setTransferAmount] = useState("");
  const [transferNote, setTransferNote] = useState("");
  const [savingTransfer, setSavingTransfer] = useState(false);
  const [transferErr, setTransferErr] = useState<string | null>(null);
  const [transferMsg, setTransferMsg] = useState<string | null>(null);

  const menusMap = useMemo(
    () => new Map(menus.map((m) => [m.id, m])),
    [menus]
  );
  const drinkMenus = useMemo(
    () => menus.filter((m) => m.category !== "topping"),
    [menus]
  );
  const toppingMenus = useMemo(
    () => menus.filter((m) => m.category === "topping"),
    [menus]
  );

  const itemsBySaleId = useMemo(() => {
    const map = new Map<string, SaleItem[]>();
    for (const it of saleItems) {
      const arr = map.get(it.sale_id) ?? [];
      arr.push(it);
      map.set(it.sale_id, arr);
    }
    return map;
  }, [saleItems]);

  const feesBySaleId = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of saleFees) {
      map.set(f.sale_id, (map.get(f.sale_id) ?? 0) + Number(f.amount));
    }
    return map;
  }, [saleFees]);

  function handleChannelChange(next: SaleChannel) {
    setChannel(next);
    if (next === "storefront") {
      setGpRatePct("0");
      setPaymentMethod("qr_transfer");
    } else {
      setGpRatePct(String(defaultGpPct));
      setPaymentMethod("platform_wallet");
    }
    // Update default prices on selected rows
    setSaleRows((prev) =>
      prev.map((row) => {
        const m = menusMap.get(row.menu_id);
        if (!m) return row;
        const p =
          next === "storefront"
            ? m.storefront_price ?? m.delivery_price ?? 0
            : m.delivery_price ?? m.storefront_price ?? 0;
        return { ...row, unit_price: p > 0 ? String(p) : row.unit_price };
      })
    );
  }

  const saleSubtotal = useMemo(
    () =>
      saleRows.reduce(
        (sum, r) => sum + (Number(r.quantity) || 0) * (Number(r.unit_price) || 0),
        0
      ),
    [saleRows]
  );
  const saleNet = Math.max(0, saleSubtotal - (Number(billDiscount) || 0));
  const saleGpAmount = saleNet * ((Number(gpRatePct) || 0) / 100);
  const saleAdFee = Math.max(0, Number(adFee) || 0);
  const saleCashReceived = Math.max(0, saleNet - saleGpAmount - saleAdFee);

  const editSaleSubtotal = useMemo(
    () =>
      editSaleRows.reduce(
        (sum, r) => sum + (Number(r.quantity) || 0) * (Number(r.unit_price) || 0),
        0
      ),
    [editSaleRows]
  );
  const editSaleNet = Math.max(
    0,
    editSaleSubtotal - (Number(editBillDiscount) || 0)
  );
  const editSaleGpAmount = editSaleNet * ((Number(editGpRatePct) || 0) / 100);
  const editSaleAdFee = Math.max(0, Number(editAdFee) || 0);
  const editSaleCashReceived = Math.max(
    0,
    editSaleNet - editSaleGpAmount - editSaleAdFee
  );

  function startEditSale(sale: Sale) {
    const items = itemsBySaleId.get(sale.id) ?? [];
    const feesForSale = saleFees.filter((f) => f.sale_id === sale.id);
    const gpRow = feesForSale.find((f) => f.fee_type === "gp");
    const otherFeeTotal = feesForSale
      .filter((f) => f.fee_type !== "gp")
      .reduce((sum, f) => sum + Number(f.amount), 0);
    const txRow = cashTransactions.find(
      (tx) => tx.reference_type === "sale" && tx.reference_id === sale.id
    );

    setEditingSale(sale);
    setEditChannel(sale.channel);
    setEditSoldAt(sale.sold_at.slice(0, 10));
    setEditPaymentMethod(
      txRow?.channel ??
        (sale.channel === "storefront" ? "qr_transfer" : "platform_wallet")
    );
    setEditGpRatePct(
      gpRow?.rate_percent != null
        ? String(Number(gpRow.rate_percent))
        : sale.channel === "storefront"
          ? "0"
          : String(defaultGpPct)
    );
    setEditBillDiscount(String(Number(sale.discount_amount) || 0));
    setEditAdFee(String(otherFeeTotal));
    setEditSaleNote(sale.note ?? "");
    setEditReason("");
    setEditSaleRows(
      items.length > 0
        ? items.map((it, idx) => ({
            key: `es-${idx}-${it.id}`,
            menu_id: it.menu_id,
            quantity: String(Number(it.quantity)),
            unit_price: String(Number(it.unit_price)),
          }))
        : [{ key: `es-${Date.now()}`, menu_id: "", quantity: "1", unit_price: "" }]
    );
    setEditSaleErr(null);
    setSaleErr(null);
    setSaleMsg(null);
  }

  function handleEditChannelChange(next: SaleChannel) {
    setEditChannel(next);
    if (next === "storefront") {
      setEditGpRatePct("0");
      setEditPaymentMethod("qr_transfer");
    } else {
      setEditGpRatePct(String(defaultGpPct));
      setEditPaymentMethod("platform_wallet");
    }
  }

  async function handleSaveEditSale(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingSale) return;

    const reasonText = editReason.trim();
    if (!reasonText) {
      setEditSaleErr("กรุณาระบุเหตุผลการแก้ไขรายการขายก่อนบันทึก");
      return;
    }

    const validItems = editSaleRows
      .filter((r) => r.menu_id && Number(r.quantity) > 0)
      .map((r) => ({
        menu_id: r.menu_id,
        quantity: Math.round(Number(r.quantity)),
        unit_price: Number(r.unit_price) || 0,
        discount_amount: 0,
      }));

    if (validItems.length === 0) {
      setEditSaleErr("กรุณาเลือกเมนูและจำนวนอย่างน้อย 1 รายการ");
      return;
    }

    setSavingEditSale(true);
    setEditSaleErr(null);
    setSaleErr(null);
    setSaleMsg(null);

    try {
      const supabase = createClient();

      // 1. Cancel the original sale (restores FIFO stock + reverses cash + logs reason)
      const { error: cancelErr } = await supabase.rpc("cancel_sale_atomic", {
        p_shop_id: shopId,
        p_sale_id: editingSale.id,
        p_reason: `แก้ไขบิล: ${reasonText}`,
      });

      if (cancelErr) {
        setEditSaleErr(`ยกเลิกบิลเดิมไม่สำเร็จ: ${cancelErr.message}`);
        return;
      }

      // 2. Create the replacement sale with updated values and audit note
      const baseNote = editSaleNote.trim();
      const combinedNote = `[แก้ไขจาก ${editingSale.order_number}: ${reasonText}]${
        baseNote ? ` ${baseNote}` : ""
      }`;

      const { data: newSaleId, error: createErr } = await supabase.rpc(
        "create_sale_atomic",
        {
          p_shop_id: shopId,
          p_channel: editChannel,
          p_sold_at: new Date(`${editSoldAt}T12:00:00`).toISOString(),
          p_discount_amount: Number(editBillDiscount) || 0,
          p_gp_rate_pct: Number(editGpRatePct) || 0,
          p_payment_method: editPaymentMethod,
          p_idempotency_key: generateKey(),
          p_note: combinedNote,
          p_items: validItems,
        }
      );

      if (createErr) {
        setEditSaleErr(
          `บิลเดิม (${editingSale.order_number}) ถูกยกเลิกและคืนสต็อกแล้ว แต่สร้างบิลใหม่ไม่สำเร็จ: ${createErr.message}`
        );
        router.refresh();
        return;
      }

      if (newSaleId && editSaleAdFee > 0) {
        const roundedGp = Math.round(editSaleGpAmount * 100) / 100;
        const roundedAd = Math.round(editSaleAdFee * 100) / 100;
        const adjustedCashIn = Math.max(
          0,
          Math.round((editSaleNet - roundedGp - roundedAd) * 100) / 100
        );

        await supabase.from("sale_fees").insert({
          shop_id: shopId,
          sale_id: newSaleId,
          fee_type: "promo_subsidy",
          rate_percent: null,
          amount: roundedAd,
          note: "ค่าโฆษณาต่อออเดอร์",
        });

        await supabase
          .from("payments")
          .update({ amount: adjustedCashIn })
          .eq("shop_id", shopId)
          .eq("sale_id", newSaleId);

        if (adjustedCashIn > 0) {
          await supabase
            .from("cash_transactions")
            .update({ amount: adjustedCashIn })
            .eq("shop_id", shopId)
            .eq("reference_type", "sale")
            .eq("reference_id", newSaleId);
        } else {
          await supabase
            .from("cash_transactions")
            .delete()
            .eq("shop_id", shopId)
            .eq("reference_type", "sale")
            .eq("reference_id", newSaleId);
        }
      }

      if (newSaleId) {
        await supabase.from("audit_logs").insert({
          shop_id: shopId,
          action: "edit_sale",
          entity_type: "sale",
          entity_id: newSaleId,
          payload: {
            replaced_sale_id: editingSale.id,
            replaced_order_number: editingSale.order_number,
            reason: reasonText,
          },
        });
      }

      setSaleMsg(
        `แก้ไขบิล ${editingSale.order_number} เรียบร้อยแล้ว (คืนสต็อกเดิม ตัดสต็อกใหม่ และบันทึกเหตุผลแล้ว)`
      );
      setEditingSale(null);
      setEditReason("");
      router.refresh();
    } finally {
      setSavingEditSale(false);
    }
  }

  async function handleLookupCoupon() {
    const clean = couponCodeInput.trim().toUpperCase();
    if (!clean) return;
    setCheckingCoupon(true);
    setSaleErr(null);
    try {
      const res = await fetch("/api/loyalty/lookup-coupon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: clean }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "ตรวจสอบคูปองไม่สำเร็จ");
      }
      const rdm = data.redemption as {
        code: string;
        reward_title: string;
        customer_name: string | null;
        discount_thb: number;
      };
      setAppliedCoupon(rdm);
      if (rdm.discount_thb > 0) {
        setBillDiscount(String(rdm.discount_thb));
      }
      if (!saleNote.trim()) {
        setSaleNote(`คูปอง ${rdm.code} (${rdm.reward_title})`);
      }
      setSaleMsg(
        `พบคูปอง "${rdm.reward_title}" ลด ฿${rdm.discount_thb} (จะตัดสิทธิ์ให้อัตโนมัติตอนกดยืนยันการขาย)`
      );
    } catch (err) {
      setSaleErr(err instanceof Error ? err.message : "ตรวจสอบคูปองไม่สำเร็จ");
    } finally {
      setCheckingCoupon(false);
    }
  }

  async function issueLoyaltyQr(params: {
    amountThb: number;
    discountThb?: number;
    couponCode?: string;
    items?: Array<{ name: string; qty: number; price: number }>;
    note?: string;
    externalRef?: string;
  }) {
    const res = await fetch("/api/loyalty/issue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amount_thb: Math.floor(params.amountThb),
        discount_thb: Math.floor(params.discountThb || 0),
        coupon_code: params.couponCode,
        mode: "screen",
        note: params.note,
        external_ref: params.externalRef,
        items: params.items,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "ออก QR สะสมแต้มไม่สำเร็จ");
    }
    setLoyaltyModal({ token: data.token, settings: data.settings });
  }

  async function handleSyncMenuToLoyalty() {
    setSyncingMenu(true);
    setSaleErr(null);
    setSaleMsg(null);
    try {
      const res = await fetch("/api/loyalty/sync-menu", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "ซิงก์เมนูไม่สำเร็จ");
      }
      setSaleMsg(
        `ซิงก์เมนู ${data.synced_count} รายการไปยัง Alt Cha Loyalty POS เรียบร้อยแล้ว`
      );
    } catch (err) {
      setSaleErr(err instanceof Error ? err.message : "ซิงก์เมนูไม่สำเร็จ");
    } finally {
      setSyncingMenu(false);
    }
  }

  async function handleIssueQrForExistingSale(sale: Sale) {
    const amount = Math.floor(Number(sale.net_sales));
    if (amount < 20) {
      setSaleErr("ยอดสุทธิบิลนี้ต่ำกว่า 20 บาท ไม่สามารถออก QR แต้มได้");
      return;
    }
    setIssuingQrSaleId(sale.id);
    setSaleErr(null);
    try {
      const items = (itemsBySaleId.get(sale.id) ?? []).map((it) => ({
        name: menusMap.get(it.menu_id)?.name ?? "เครื่องดื่ม",
        qty: Math.round(Number(it.quantity)),
        price: Math.round(Number(it.unit_price)),
      }));
      await issueLoyaltyQr({
        amountThb: amount,
        items,
        note: sale.note || sale.order_number,
        externalRef: sale.id,
      });
    } catch (err) {
      setSaleErr(err instanceof Error ? err.message : "ออก QR สะสมแต้มไม่สำเร็จ");
    } finally {
      setIssuingQrSaleId(null);
    }
  }

  async function handleCreateSale(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingSale(true);
    setSaleErr(null);
    setSaleMsg(null);

    const validItems = saleRows
      .filter((r) => r.menu_id && Number(r.quantity) > 0)
      .map((r) => ({
        menu_id: r.menu_id,
        quantity: Math.round(Number(r.quantity)),
        unit_price: Number(r.unit_price) || 0,
        discount_amount: 0,
      }));

    if (validItems.length === 0) {
      setSaleErr("กรุณาเลือกเมนูและจำนวนอย่างน้อย 1 รายการ");
      setSavingSale(false);
      return;
    }

    try {
      const supabase = createClient();
      const { data: saleId, error } = await supabase.rpc("create_sale_atomic", {
        p_shop_id: shopId,
        p_channel: channel,
        p_sold_at: new Date(`${soldAt}T12:00:00`).toISOString(),
        p_discount_amount: Number(billDiscount) || 0,
        p_gp_rate_pct: Number(gpRatePct) || 0,
        p_payment_method: paymentMethod,
        p_idempotency_key: idempotencyKey,
        p_note: saleNote.trim() || null,
        p_items: validItems,
      });

      if (error) {
        setSaleErr(error.message);
        return;
      }

      if (saleId && saleAdFee > 0) {
        const roundedGp = Math.round(saleGpAmount * 100) / 100;
        const roundedAd = Math.round(saleAdFee * 100) / 100;
        const adjustedCashIn = Math.max(
          0,
          Math.round((saleNet - roundedGp - roundedAd) * 100) / 100
        );

        await supabase.from("sale_fees").insert({
          shop_id: shopId,
          sale_id: saleId,
          fee_type: "promo_subsidy",
          rate_percent: null,
          amount: roundedAd,
          note: "ค่าโฆษณาต่อออเดอร์",
        });

        await supabase
          .from("payments")
          .update({ amount: adjustedCashIn })
          .eq("shop_id", shopId)
          .eq("sale_id", saleId);

        if (adjustedCashIn > 0) {
          await supabase
            .from("cash_transactions")
            .update({ amount: adjustedCashIn })
            .eq("shop_id", shopId)
            .eq("reference_type", "sale")
            .eq("reference_id", saleId);
        } else {
          await supabase
            .from("cash_transactions")
            .delete()
            .eq("shop_id", shopId)
            .eq("reference_type", "sale")
            .eq("reference_id", saleId);
        }
      }

      const savedNetAmount = Math.floor(saleNet);
      const savedDiscount = Math.max(0, Math.floor(Number(billDiscount) || 0));
      const savedCouponCode = appliedCoupon?.code;
      const savedNote = saleNote.trim() || undefined;
      const receiptItems = validItems.map((it) => ({
        name: menusMap.get(it.menu_id)?.name ?? "เครื่องดื่ม",
        qty: it.quantity,
        price: Math.round(it.unit_price),
      }));

      setSaleMsg("บันทึกการขาย ตัดสต็อก FIFO และล็อก Cost Snapshot เรียบร้อยแล้ว");
      setBillDiscount("0");
      setAdFee("0");
      setSaleNote("");
      setAppliedCoupon(null);
      setCouponCodeInput("");
      setIdempotencyKey(generateKey());
      setSaleRows([{ key: `s-${Date.now()}`, menu_id: "", quantity: "1", unit_price: "" }]);
      router.refresh();

      if ((autoIssueQr && savedNetAmount >= 20) || savedCouponCode) {
        try {
          await issueLoyaltyQr({
            amountThb: savedNetAmount,
            discountThb: savedDiscount,
            couponCode: savedCouponCode,
            items: receiptItems,
            note: savedNote,
            externalRef: saleId ? String(saleId) : undefined,
          });
        } catch (qrErr) {
          setSaleErr(
            `บันทึกขายสำเร็จแล้ว แต่ออก QR/ตัดสิทธิ์คูปองไม่สำเร็จ: ${
              qrErr instanceof Error ? qrErr.message : "เกิดข้อผิดพลาด"
            }`
          );
        }
      }
    } finally {
      setSavingSale(false);
    }
  }

  async function handleCancelSale(sale: Sale) {
    if (
      !window.confirm(
        `ยืนยันยกเลิกบิล ${sale.order_number}?\nระบบจะคืนสต็อกวัตถุดิบและบรรจุภัณฑ์กลับเข้าล็อตพร้อมบันทึกประวัติย้อนหลัง`
      )
    ) {
      return;
    }

    setCancellingId(sale.id);
    setSaleErr(null);
    setSaleMsg(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("cancel_sale_atomic", {
        p_shop_id: shopId,
        p_sale_id: sale.id,
        p_reason: "ยกเลิกโดยเจ้าของร้าน",
      });
      if (error) {
        setSaleErr(error.message);
        return;
      }
      setSaleMsg(`ยกเลิกบิล ${sale.order_number} และคืนสต็อกเรียบร้อยแล้ว`);
      router.refresh();
    } finally {
      setCancellingId(null);
    }
  }

  async function handleRecordExpense(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingExp(true);
    setExpErr(null);
    setExpMsg(null);

    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("record_expense_atomic", {
        p_shop_id: shopId,
        p_expense_date: expDate,
        p_category: expCategory,
        p_title: expTitle.trim(),
        p_amount: Number(expAmount) || 0,
        p_payment_method: expPayMethod,
        p_is_fixed_cost: expIsFixed,
        p_note: expNote.trim() || null,
      });

      if (error) {
        setExpErr(error.message);
        return;
      }

      setExpMsg("บันทึกค่าใช้จ่ายและตัดกระแสเงินสดเรียบร้อยแล้ว");
      setExpTitle("");
      setExpAmount("");
      setExpNote("");
      router.refresh();
    } finally {
      setSavingExp(false);
    }
  }

  async function handleDeleteExpense(ex: Expense) {
    if (
      !window.confirm(
        `ยืนยันลบค่าใช้จ่าย "${ex.title}" (${formatBaht(Number(ex.amount))})?\nระบบจะลบรายการเงินออกที่ผูกกันในกระแสเงินสดด้วย`
      )
    ) {
      return;
    }

    setDeletingExpId(ex.id);
    setExpErr(null);
    setExpMsg(null);
    try {
      const supabase = createClient();
      await supabase
        .from("cash_transactions")
        .delete()
        .eq("shop_id", shopId)
        .eq("reference_type", "expense")
        .eq("reference_id", ex.id);

      const { error } = await supabase
        .from("expenses")
        .delete()
        .eq("shop_id", shopId)
        .eq("id", ex.id);

      if (error) {
        setExpErr(error.message);
        return;
      }

      await supabase.from("audit_logs").insert({
        shop_id: shopId,
        action: "delete_expense",
        entity_type: "expense",
        entity_id: ex.id,
        payload: { title: ex.title, amount: ex.amount },
      });

      setExpMsg(`ลบค่าใช้จ่าย "${ex.title}" เรียบร้อยแล้ว`);
      router.refresh();
    } finally {
      setDeletingExpId(null);
    }
  }

  async function handleAddSettlement(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingSet(true);
    const gross = Number(setGross) || 0;
    const fees = Number(setFees) || 0;
    const net = Math.max(0, gross - fees);
    try {
      const supabase = createClient();
      const { data: settlementRow, error } = await supabase
        .from("platform_settlements")
        .insert({
          shop_id: shopId,
          platform: setPlatform,
          period_start: setStart,
          period_end: setEnd,
          gross_amount: gross,
          total_fees: fees,
          net_payout: net,
          status: "settled",
          settled_at: new Date().toISOString(),
          note: setNote.trim() || null,
        })
        .select("id")
        .single();

      if (!error && settlementRow && net > 0) {
        // Move settled payout from Platform Wallet -> QR/Bank Transfer so balances match reality
        const label = `รับยอดโอนจาก ${CHANNEL_LABELS[setPlatform]}`;
        await supabase.from("cash_transactions").insert([
          {
            shop_id: shopId,
            occurred_at: new Date().toISOString(),
            direction: "out",
            channel: "platform_wallet",
            amount: net,
            reference_type: "platform_settlement",
            reference_id: settlementRow.id,
            note: `${label} (ตัดยอดรอโอน)`,
          },
          {
            shop_id: shopId,
            occurred_at: new Date().toISOString(),
            direction: "in",
            channel: "qr_transfer",
            amount: net,
            reference_type: "platform_settlement",
            reference_id: settlementRow.id,
            note: `${label} (เข้าบัญชีธนาคาร)`,
          },
        ]);

        setSetGross("");
        setSetFees("");
        setSetNote("");
        router.refresh();
      }
    } finally {
      setSavingSet(false);
    }
  }

  async function handleChannelTransfer(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTransferErr(null);
    setTransferMsg(null);

    const amt = Math.round((Number(transferAmount) || 0) * 100) / 100;
    if (!Number.isFinite(amt) || amt <= 0) {
      setTransferErr("กรุณากรอกจำนวนเงินที่ต้องการย้ายให้มากกว่า 0");
      return;
    }

    const fromChannel: PaymentMethodType =
      transferDir === "cash_to_qr" ? "cash" : "qr_transfer";
    const toChannel: PaymentMethodType =
      transferDir === "cash_to_qr" ? "qr_transfer" : "cash";
    const dirLabel =
      transferDir === "cash_to_qr"
        ? "ย้ายเงินสด → โอน/QR"
        : "ย้ายโอน/QR → เงินสด";
    const suffix = transferNote.trim() ? ` (${transferNote.trim()})` : "";
    const nowIso = new Date().toISOString();
    const transferRefId = crypto.randomUUID();

    setSavingTransfer(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.from("cash_transactions").insert([
        {
          shop_id: shopId,
          occurred_at: nowIso,
          direction: "out",
          channel: fromChannel,
          amount: amt,
          reference_type: "cash_transfer",
          reference_id: transferRefId,
          note: `${dirLabel} [โอนออก]${suffix}`,
        },
        {
          shop_id: shopId,
          occurred_at: nowIso,
          direction: "in",
          channel: toChannel,
          amount: amt,
          reference_type: "cash_transfer",
          reference_id: transferRefId,
          note: `${dirLabel} [รับเข้า]${suffix}`,
        },
      ]);

      if (error) {
        setTransferErr(error.message);
        return;
      }

      setTransferAmount("");
      setTransferNote("");
      setTransferMsg(`${dirLabel} จำนวน ${formatBaht(amt)} เรียบร้อยแล้ว`);
      router.refresh();
    } finally {
      setSavingTransfer(false);
    }
  }

  const salesMap = useMemo(() => new Map(sales.map((s) => [s.id, s])), [sales]);
  const settlementsMap = useMemo(
    () => new Map(settlements.map((st) => [st.id, st])),
    [settlements]
  );

  // Date-filtered Cash Transactions (for Cash Flow tab)
  const dateFilteredCashTx = useMemo(() => {
    if (!cashStartDate && !cashEndDate) return cashTransactions;
    return cashTransactions.filter((tx) => {
      const d = toBangkokDateStr(tx.occurred_at);
      return (
        (!cashStartDate || d >= cashStartDate) &&
        (!cashEndDate || d <= cashEndDate)
      );
    });
  }, [cashTransactions, cashStartDate, cashEndDate]);

  // Cashflow calculations (exclude internal wallet transfers & net out cancelled sales from inflow)
  const cashStats = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    let cancelledTotal = 0;
    const outByType = {
      purchase: 0,
      expense: 0,
      equipment: 0,
      other: 0,
    };
    const byChannel: Record<string, number> = {
      cash: 0,
      qr_transfer: 0,
      platform_wallet: 0,
      card: 0,
    };
    const platformWalletByApp: Partial<
      Record<Exclude<SaleChannel, "storefront">, number>
    > = {};

    for (const tx of dateFilteredCashTx) {
      const amt = Number(tx.amount);
      if (tx.direction === "in") {
        byChannel[tx.channel] = (byChannel[tx.channel] ?? 0) + amt;
        if (
          tx.reference_type !== "platform_settlement" &&
          tx.reference_type !== "cash_transfer"
        ) {
          totalIn += amt;
        }
      } else {
        byChannel[tx.channel] = (byChannel[tx.channel] ?? 0) - amt;
        if (
          tx.reference_type === "platform_settlement" ||
          tx.reference_type === "cash_transfer"
        ) {
          // Internal transfer between wallets/channels — not a real outflow
        } else if (tx.reference_type === "sale_cancel") {
          // Cancelled sale reversal — deduct from inflow instead of inflating outflow
          totalIn -= amt;
          cancelledTotal += amt;
        } else {
          totalOut += amt;
          if (tx.reference_type === "purchase") {
            outByType.purchase += amt;
          } else if (tx.reference_type === "expense") {
            outByType.expense += amt;
          } else if (tx.reference_type === "equipment") {
            outByType.equipment += amt;
          } else {
            outByType.other += amt;
          }
        }
      }

      if (tx.channel === "platform_wallet") {
        const signed = tx.direction === "in" ? amt : -amt;
        let app: Exclude<SaleChannel, "storefront"> | null = null;
        if (
          (tx.reference_type === "sale" || tx.reference_type === "sale_cancel") &&
          tx.reference_id
        ) {
          const saleCh = salesMap.get(tx.reference_id)?.channel;
          if (saleCh && saleCh !== "storefront") {
            app = saleCh;
          }
        } else if (
          tx.reference_type === "platform_settlement" &&
          tx.reference_id
        ) {
          const stPlatform = settlementsMap.get(tx.reference_id)?.platform;
          if (stPlatform) app = stPlatform;
        }
        if (app) {
          platformWalletByApp[app] = (platformWalletByApp[app] ?? 0) + signed;
        }
      }
    }

    const isAllTime = !cashStartDate && !cashEndDate;
    const cashChannelBalance =
      (byChannel.cash ?? 0) +
      (isAllTime && initialCapChannel === "cash" ? initialCapital : 0);
    const qrChannelBalance =
      (byChannel.qr_transfer ?? 0) +
      (isAllTime && initialCapChannel === "qr_transfer" ? initialCapital : 0);

    return {
      totalIn,
      totalOut,
      cancelledTotal,
      outByType,
      netFlow: totalIn - totalOut,
      endingBalance: initialCapital + totalIn - totalOut,
      byChannel,
      cashChannelBalance,
      qrChannelBalance,
      platformWalletByApp,
      isAllTime,
    };
  }, [
    dateFilteredCashTx,
    initialCapital,
    initialCapChannel,
    cashStartDate,
    cashEndDate,
    salesMap,
    settlementsMap,
  ]);

  const filteredCashTransactions = useMemo(() => {
    return dateFilteredCashTx.filter((tx) => {
      if (cashFilter === "all") return true;
      if (cashFilter === "in") {
        return (
          (tx.direction === "in" &&
            tx.reference_type !== "platform_settlement" &&
            tx.reference_type !== "cash_transfer") ||
          tx.reference_type === "sale_cancel"
        );
      }
      if (cashFilter === "out") {
        return (
          tx.direction === "out" &&
          tx.reference_type !== "platform_settlement" &&
          tx.reference_type !== "cash_transfer" &&
          tx.reference_type !== "sale_cancel"
        );
      }
      return tx.direction === "out" && tx.reference_type === cashFilter;
    });
  }, [dateFilteredCashTx, cashFilter]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return sales
      .filter((s) => {
        if (orderDateFilter && toBangkokDateStr(s.sold_at) !== orderDateFilter) {
          return false;
        }
        if (!q) return true;
        const items = itemsBySaleId.get(s.id) ?? [];
        const menuText = items
          .map((it) => menusMap.get(it.menu_id)?.name ?? "")
          .join(" ")
          .toLowerCase();
        return (
          s.order_number.toLowerCase().includes(q) ||
          CHANNEL_LABELS[s.channel].toLowerCase().includes(q) ||
          (s.note ?? "").toLowerCase().includes(q) ||
          menuText.includes(q)
        );
      })
      .sort((a, b) => {
        const diffSold =
          new Date(b.sold_at).getTime() - new Date(a.sold_at).getTime();
        if (diffSold !== 0) return diffSold;
        return (
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
      });
  }, [sales, orderSearch, orderDateFilter, itemsBySaleId, menusMap]);

  const filteredCashSubtotal = useMemo(() => {
    if (cashFilter === "in") return cashStats.totalIn;
    if (cashFilter === "out") return -cashStats.totalOut;
    if (cashFilter === "purchase") return -cashStats.outByType.purchase;
    if (cashFilter === "expense") return -cashStats.outByType.expense;
    if (cashFilter === "equipment") return -cashStats.outByType.equipment;
    return cashStats.netFlow;
  }, [cashFilter, cashStats]);

  function getCashTxDisplay(tx: CashTransaction) {
    const baseNote = tx.note ?? tx.reference_type ?? "-";
    if (tx.reference_type === "purchase" && tx.reference_id) {
      const names = purchaseItemNames[tx.reference_id];
      if (names && names.length > 0) {
        return {
          title: names.join(", "),
          subtitle: baseNote,
        };
      }
    }
    if (
      (tx.reference_type === "sale" || tx.reference_type === "sale_cancel") &&
      tx.reference_id
    ) {
      const items = itemsBySaleId.get(tx.reference_id);
      if (items && items.length > 0) {
        const summary = items
          .map(
            (it) =>
              `${menusMap.get(it.menu_id)?.name ?? "เมนู"} x${it.quantity}`
          )
          .join(", ");
        return {
          title: summary,
          subtitle: baseNote,
        };
      }
    }
    return { title: baseNote, subtitle: null };
  }

  function getCashTxBadge(tx: CashTransaction) {
    if (tx.reference_type === "platform_settlement") {
      return {
        label: "โอนภายใน",
        className: "bg-sky-50 text-sky-700",
        isNeutral: true,
      };
    }
    if (tx.reference_type === "sale_cancel") {
      return {
        label: "ยกเลิกบิล (หักเงินเข้า)",
        className: "bg-stone-100 text-stone-600",
        isNeutral: true,
      };
    }
    if (tx.reference_type === "sale" || tx.direction === "in") {
      return {
        label: "ขายสินค้า",
        className: "bg-emerald-50 text-emerald-700",
        isNeutral: false,
      };
    }
    if (tx.reference_type === "purchase") {
      return {
        label: "ซื้อสต็อก",
        className: "bg-amber-50 text-amber-800",
        isNeutral: false,
      };
    }
    if (tx.reference_type === "expense") {
      return {
        label: "ค่าใช้จ่าย",
        className: "bg-rose-50 text-rose-700",
        isNeutral: false,
      };
    }
    if (tx.reference_type === "equipment") {
      return {
        label: "ซื้ออุปกรณ์",
        className: "bg-purple-50 text-purple-700",
        isNeutral: false,
      };
    }
    return {
      label: "เงินออกอื่นๆ",
      className: "bg-stone-100 text-stone-600",
      isNeutral: false,
    };
  }

  // Daily Closing calculation for selected closingDate (Asia/Bangkok)
  const dailySummary = useMemo(() => {
    const daySales = sales.filter(
      (s) =>
        s.status === "completed" && toBangkokDateStr(s.sold_at) === closingDate
    );
    const daySaleIds = new Set(daySales.map((s) => s.id));
    const dayItems = saleItems.filter((it) => daySaleIds.has(it.sale_id));
    const dayFees = saleFees.filter((f) => daySaleIds.has(f.sale_id));
    const dayExpenses = expenses.filter(
      (e) => toBangkokDateStr(e.expense_date) === closingDate
    );
    const dayWaste = wasteRecords.filter(
      (w) => toBangkokDateStr(w.recorded_at) === closingDate
    );
    const dayCashTx = cashTransactions.filter(
      (tx) => toBangkokDateStr(tx.occurred_at) === closingDate
    );

    const storefrontSales = daySales
      .filter((s) => s.channel === "storefront")
      .reduce((sum, s) => sum + Number(s.net_sales), 0);
    const deliverySales = daySales
      .filter((s) => s.channel !== "storefront")
      .reduce((sum, s) => sum + Number(s.net_sales), 0);
    const totalBottles = dayItems.reduce((sum, it) => sum + Number(it.quantity), 0);
    const totalCogs = dayItems.reduce((sum, it) => sum + Number(it.total_cost), 0);
    const totalGpFees = dayFees.reduce((sum, f) => sum + Number(f.amount), 0);
    const totalExpenses = dayExpenses.reduce((sum, e) => sum + Number(e.amount), 0);
    const totalWaste = dayWaste.reduce((sum, w) => sum + Number(w.total_cost), 0);
    const totalSales = storefrontSales + deliverySales;
    const estimatedProfit =
      totalSales - totalCogs - totalGpFees - totalExpenses - totalWaste;

    let expectedCash = 0;
    let cashTransferNet = 0;
    let qrTransferNet = 0;
    let qrSalesIn = 0;
    let qrSettlementIn = 0;
    let qrTransferFromCash = 0;
    let qrOut = 0;
    for (const tx of dayCashTx) {
      const amt = Number(tx.amount);
      const signed = tx.direction === "in" ? amt : -amt;
      if (tx.channel === "cash") {
        if (tx.reference_type === "cash_transfer") {
          cashTransferNet += signed;
        } else {
          expectedCash += signed;
        }
      }
      if (tx.channel === "qr_transfer") {
        qrTransferNet += signed;
        if (tx.reference_type === "cash_transfer") {
          qrTransferFromCash += signed;
        } else if (tx.reference_type === "platform_settlement" && tx.direction === "in") {
          qrSettlementIn += amt;
        } else if (tx.reference_type === "sale" && tx.direction === "in") {
          qrSalesIn += amt;
        } else if (tx.reference_type === "sale_cancel" && tx.direction === "out") {
          qrSalesIn -= amt;
        } else if (tx.direction === "out") {
          qrOut += amt;
        }
      }
    }

    const cumulativeCashBalance = cashTransactions
      .filter(
        (tx) =>
          tx.channel === "cash" &&
          toBangkokDateStr(tx.occurred_at) <= closingDate
      )
      .reduce(
        (sum, tx) => sum + (tx.direction === "in" ? Number(tx.amount) : -Number(tx.amount)),
        0
      );

    const netSalesAfterFees = Math.max(0, totalSales - totalGpFees);

    return {
      totalOrders: daySales.length,
      totalBottles,
      storefrontSales,
      deliverySales,
      totalSales,
      netSalesAfterFees,
      totalCogs,
      totalGpFees,
      totalExpenses,
      totalWaste,
      estimatedProfit,
      expectedCash,
      cashTransferNet,
      cumulativeCashBalance,
      qrTransferNet,
      qrSalesIn,
      qrSettlementIn,
      qrTransferFromCash,
      qrOut,
    };
  }, [
    closingDate,
    sales,
    saleItems,
    saleFees,
    expenses,
    wasteRecords,
    cashTransactions,
  ]);

  const actualCashNum =
    actualCashInput.trim() !== ""
      ? Number(actualCashInput)
      : dailySummary.expectedCash;
  const cashDifference = actualCashNum - dailySummary.expectedCash;

  async function handleSaveDailyClosing(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingClosing(true);
    setClosingErr(null);
    setClosingMsg(null);

    try {
      const supabase = createClient();
      const { error } = await supabase.from("daily_closings").upsert(
        {
          shop_id: shopId,
          closing_date: closingDate,
          total_orders: dailySummary.totalOrders,
          total_bottles: dailySummary.totalBottles,
          storefront_sales: dailySummary.storefrontSales,
          delivery_sales: dailySummary.deliverySales,
          total_gp_fees: dailySummary.totalGpFees,
          total_cogs: dailySummary.totalCogs,
          total_expenses: dailySummary.totalExpenses,
          total_waste: dailySummary.totalWaste,
          estimated_profit: dailySummary.estimatedProfit,
          expected_cash: dailySummary.expectedCash,
          actual_cash: actualCashNum,
          note: closingNote.trim() || null,
          closed_at: new Date().toISOString(),
        },
        { onConflict: "shop_id,closing_date" }
      );

      if (error) {
        setClosingErr(error.message);
        return;
      }

      setClosingMsg(`บันทึกปิดยอดวันที่ ${formatThaiDate(closingDate)} เรียบร้อยแล้ว`);
      setClosingNote("");
      router.refresh();
    } finally {
      setSavingClosing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">
          ขายสินค้า &amp; การเงิน (Sales, Expenses &amp; Cash Flow)
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          บันทึกยอดขายพร้อมตัดสต็อก FIFO อัตโนมัติแบบ Atomic, บันทึกค่าใช้จ่ายร้าน, และติดตามกระแสเงินสดแยกช่องทาง
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl bg-stone-200/70 p-1 text-sm font-medium">
        {[
          { id: "sales", label: "บันทึกขาย & ออเดอร์", icon: Receipt },
          { id: "expenses", label: "ค่าใช้จ่ายร้าน", icon: Banknote },
          { id: "cashflow", label: "กระแสเงินสด (Cash Flow)", icon: Wallet },
          { id: "closing", label: "ปิดยอดประจำวัน", icon: ClipboardCheck },
          { id: "settlements", label: "ยอดโอนแพลตฟอร์ม", icon: Landmark },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition ${
                tab === t.id
                  ? "bg-white text-stone-900 shadow-xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Manual Sales */}
      {tab === "sales" && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateSale}
            className="space-y-4 rounded-xl border border-stone-200 bg-white p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-stone-900">
                บันทึกออเดอร์ขาย (ตัดสต็อก FIFO + ล็อกต้นทุนทันที)
              </h2>
              <button
                type="button"
                onClick={handleSyncMenuToLoyalty}
                disabled={syncingMenu}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncingMenu ? "animate-spin" : ""}`}
                />
                {syncingMenu ? "กำลังซิงก์เมนู..." : "ซิงก์เมนูไป Loyalty POS"}
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ช่องทางขาย
                </label>
                <select
                  value={channel}
                  onChange={(e) =>
                    handleChannelChange(e.target.value as SaleChannel)
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  {(
                    Object.entries(CHANNEL_LABELS) as [SaleChannel, string][]
                  ).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  วันที่ขาย
                </label>
                <input
                  type="date"
                  required
                  value={soldAt}
                  onChange={(e) => setSoldAt(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  วิธีรับชำระเงิน
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as PaymentMethodType)
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  {(
                    Object.entries(PAYMENT_LABELS) as [
                      PaymentMethodType,
                      string,
                    ][]
                  ).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ค่า GP ช่องทางนี้ (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  step="0.1"
                  value={gpRatePct}
                  onChange={(e) => setGpRatePct(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            {/* Sale Line Items */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label className="text-xs font-semibold text-stone-700">
                  รายการเมนูในบิล
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setSaleRows((prev) => [
                      ...prev,
                      {
                        key: `s-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                        menu_id: "",
                        quantity: "1",
                        unit_price: "",
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                  เพิ่มเมนู
                </button>
              </div>

              <div className="space-y-2">
                {saleRows.map((row) => (
                  <div
                    key={row.key}
                    className="grid grid-cols-12 items-center gap-2 rounded-lg border border-stone-200 bg-stone-50/60 p-2"
                  >
                    <select
                      value={row.menu_id}
                      onChange={(e) => {
                        const id = e.target.value;
                        const m = menusMap.get(id);
                        const defaultP =
                          channel === "storefront"
                            ? m?.storefront_price ?? m?.delivery_price ?? 0
                            : m?.delivery_price ?? m?.storefront_price ?? 0;
                        setSaleRows((prev) =>
                          prev.map((r) =>
                            r.key === row.key
                              ? {
                                  ...r,
                                  menu_id: id,
                                  unit_price: defaultP ? String(defaultP) : "",
                                }
                              : r
                          )
                        );
                      }}
                      className="col-span-6 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                    >
                      <option value="">-- เลือกเมนู / ท็อปปิ้ง --</option>
                      {drinkMenus.length > 0 && (
                        <optgroup label="เครื่องดื่ม">
                          {drinkMenus.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.bottle_size_ml} ml)
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {toppingMenus.length > 0 && (
                        <optgroup label="ท็อปปิ้ง">
                          {toppingMenus.map((m) => (
                            <option key={m.id} value={m.id}>
                              [ท็อปปิ้ง] {m.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>

                    <input
                      type="number"
                      min={1}
                      step={1}
                      placeholder="จำนวน"
                      value={row.quantity}
                      onChange={(e) =>
                        setSaleRows((prev) =>
                          prev.map((r) =>
                            r.key === row.key
                              ? { ...r, quantity: e.target.value }
                              : r
                          )
                        )
                      }
                      className="col-span-2 rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />

                    <input
                      type="number"
                      min={0}
                      step="1"
                      placeholder="ราคา/ขวด"
                      value={row.unit_price}
                      onChange={(e) =>
                        setSaleRows((prev) =>
                          prev.map((r) =>
                            r.key === row.key
                              ? { ...r, unit_price: e.target.value }
                              : r
                          )
                        )
                      }
                      className="col-span-3 rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-emerald-600"
                    />

                    <div className="col-span-1 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setSaleRows((prev) =>
                            prev.length <= 1
                              ? prev
                              : prev.filter((r) => r.key !== row.key)
                          )
                        }
                        className="rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Quick Add Topping Bar */}
              {toppingMenus.length > 0 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-stone-500">
                    เพิ่มท็อปปิ้งด่วน:
                  </span>
                  {toppingMenus.map((tp) => {
                    const price =
                      channel === "storefront"
                        ? tp.storefront_price ?? tp.delivery_price ?? 0
                        : tp.delivery_price ?? tp.storefront_price ?? 0;
                    return (
                      <button
                        key={tp.id}
                        type="button"
                        onClick={() =>
                          setSaleRows((prev) => {
                            const existingIdx = prev.findIndex(
                              (r) => r.menu_id === tp.id
                            );
                            if (existingIdx >= 0) {
                              return prev.map((r, i) =>
                                i === existingIdx
                                  ? {
                                      ...r,
                                      quantity: String(
                                        (Number(r.quantity) || 0) + 1
                                      ),
                                    }
                                  : r
                              );
                            }
                            const emptyIdx = prev.findIndex((r) => !r.menu_id);
                            if (emptyIdx >= 0) {
                              return prev.map((r, i) =>
                                i === emptyIdx
                                  ? {
                                      ...r,
                                      menu_id: tp.id,
                                      quantity: "1",
                                      unit_price: price ? String(price) : "",
                                    }
                                  : r
                              );
                            }
                            return [
                              ...prev,
                              {
                                key: `sale-tp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                                menu_id: tp.id,
                                quantity: "1",
                                unit_price: price ? String(price) : "",
                              },
                            ];
                          })
                        }
                        className="rounded-full border border-[#E5DCBC] bg-[#FFFBF0] px-2.5 py-1 text-[11px] font-semibold text-[#003EC2] transition hover:bg-[#FED74F]/50"
                      >
                        + {tp.name}
                        {price > 0 ? ` (+฿${price})` : ""}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Loyalty Coupon Apply Bar */}
            <div className="rounded-xl border border-[#EDE4C5] bg-[#FFFBF0] p-3.5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs">
                  <p className="font-semibold text-[#0055FF]">
                    ใช้คูปองสะสมแต้มลดราคาในบิลนี้ (ถ้ามี)
                  </p>
                  {appliedCoupon ? (
                    <p className="mt-0.5 text-stone-700">
                      กำลังใช้ <strong>{appliedCoupon.reward_title}</strong> ({appliedCoupon.code}) •{" "}
                      {appliedCoupon.customer_name || "สมาชิก"}
                    </p>
                  ) : (
                    <p className="text-[11px] text-stone-500">
                      กรอกรหัสคูปองจากมือถือลูกค้าเพื่อหักส่วนลดท้ายบิลและตัดสิทธิ์อัตโนมัติ
                    </p>
                  )}
                </div>

                {appliedCoupon ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedCoupon(null);
                      setCouponCodeInput("");
                      setBillDiscount("0");
                    }}
                    className="inline-flex items-center gap-1 self-start rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 sm:self-auto"
                  >
                    <X className="h-3.5 w-3.5" />
                    เอาคูปองออก
                  </button>
                ) : (
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={couponCodeInput}
                      onChange={(e) => setCouponCodeInput(e.target.value.toUpperCase())}
                      placeholder="รหัส เช่น ALT-4829AB"
                      className="w-40 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-xs uppercase outline-none focus:border-[#0055FF]"
                    />
                    <button
                      type="button"
                      disabled={checkingCoupon || !couponCodeInput.trim()}
                      onClick={handleLookupCoupon}
                      className="rounded-lg bg-[#0055FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0044CC] disabled:opacity-40"
                    >
                      {checkingCoupon ? "..." : "ใช้คูปอง"}
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ส่วนลดท้ายบิล (บาท)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={billDiscount}
                  onChange={(e) => setBillDiscount(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ค่าโฆษณาต่อออเดอร์ (บาท)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  placeholder="เช่น 15"
                  value={adFee}
                  onChange={(e) => setAdFee(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  หมายเหตุบิล (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  placeholder="เช่น หวานน้อย, ลูกค้าประจำ"
                  value={saleNote}
                  onChange={(e) => setSaleNote(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="flex flex-col justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 sm:flex-row sm:items-center">
              <div className="space-y-0.5 text-xs text-stone-700">
                <p>
                  ยอดขายสุทธิ: <strong>{formatBaht(saleNet)}</strong> • ค่า GP:{" "}
                  <span className="text-red-600">-{formatBaht(saleGpAmount)}</span>
                  {saleAdFee > 0 && (
                    <>
                      {" "}
                      • ค่าโฆษณา:{" "}
                      <span className="text-red-600">
                        -{formatBaht(saleAdFee)}
                      </span>
                    </>
                  )}
                </p>
                <p className="text-lg font-bold text-emerald-900">
                  เงินรับสุทธิเข้ากระเป๋า: {formatBaht(saleCashReceived)}
                </p>
              </div>
              <div className="flex flex-col items-stretch gap-2 sm:items-end">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-emerald-900">
                  <input
                    type="checkbox"
                    checked={autoIssueQr}
                    onChange={(e) => setAutoIssueQr(e.target.checked)}
                    className="h-4 w-4 rounded border-emerald-400 accent-emerald-700"
                  />
                  <span>
                    ออก QR สะสมแต้มทันที
                    {Math.floor(saleNet) >= 20
                      ? ` (+${Math.floor(saleNet / 20)} แต้ม)`
                      : ""}
                  </span>
                </label>
                <button
                  type="submit"
                  disabled={savingSale}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {savingSale ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  ยืนยันการขาย &amp; ตัดสต็อก
                </button>
              </div>
            </div>

            {saleErr && <p className="text-sm text-red-600">{saleErr}</p>}
            {saleMsg && (
              <p className="flex items-center gap-1.5 text-sm text-emerald-700">
                <Check className="h-4 w-4" />
                {saleMsg}
              </p>
            )}
          </form>

          {/* Order History */}
          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="text-base font-semibold text-stone-900">
                ประวัติออเดอร์ล่าสุด ({filteredOrders.length}
                {filteredOrders.length !== sales.length
                  ? ` / ${sales.length}`
                  : ""}
                )
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                  <input
                    type="text"
                    placeholder="ค้นหาเลขออเดอร์, เมนู, หมายเหตุ..."
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    className="w-52 rounded-lg border border-stone-300 bg-white py-1.5 pr-2.5 pl-8 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <input
                  type="date"
                  value={orderDateFilter}
                  onChange={(e) => setOrderDateFilter(e.target.value)}
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                />
                {(orderSearch || orderDateFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setOrderSearch("");
                      setOrderDateFilter("");
                    }}
                    className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs text-stone-600 hover:bg-stone-100"
                  >
                    ล้างตัวกรอง
                  </button>
                )}
              </div>
            </div>

            {editingSale && (
              <form
                onSubmit={handleSaveEditSale}
                className="mt-4 space-y-4 rounded-xl border border-amber-300 bg-amber-50/50 p-5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-stone-900">
                      แก้ไขรายการขาย:{" "}
                      <span className="font-mono">{editingSale.order_number}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-stone-600">
                      ระบบจะยกเลิกบิลเดิม (คืนสต็อก FIFO และคืนยอดเงิน) แล้วบันทึกบิลใหม่ตามข้อมูลที่แก้ไข พร้อมเก็บเหตุผลไว้ในประวัติ
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSale(null);
                      setEditSaleErr(null);
                    }}
                    className="rounded-lg p-1 text-stone-500 hover:bg-white hover:text-stone-800"
                    aria-label="ปิดหน้าต่างแก้ไขบิล"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      ช่องทางขาย
                    </label>
                    <select
                      value={editChannel}
                      onChange={(e) =>
                        handleEditChannelChange(e.target.value as SaleChannel)
                      }
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                    >
                      {(
                        Object.entries(CHANNEL_LABELS) as [SaleChannel, string][]
                      ).map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      วันที่ขาย
                    </label>
                    <input
                      type="date"
                      required
                      value={editSoldAt}
                      onChange={(e) => setEditSoldAt(e.target.value)}
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      วิธีรับชำระเงิน
                    </label>
                    <select
                      value={editPaymentMethod}
                      onChange={(e) =>
                        setEditPaymentMethod(e.target.value as PaymentMethodType)
                      }
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                    >
                      {(
                        Object.entries(PAYMENT_LABELS) as [
                          PaymentMethodType,
                          string,
                        ][]
                      ).map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      ค่า GP ช่องทางนี้ (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      step="0.1"
                      value={editGpRatePct}
                      onChange={(e) => setEditGpRatePct(e.target.value)}
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="text-xs font-semibold text-stone-700">
                      รายการเมนูในบิล
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setEditSaleRows((prev) => [
                          ...prev,
                          {
                            key: `es-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                            menu_id: "",
                            quantity: "1",
                            unit_price: "",
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 text-xs font-medium text-stone-700 shadow-2xs hover:bg-stone-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      เพิ่มเมนู
                    </button>
                  </div>

                  <div className="space-y-2">
                    {editSaleRows.map((row) => (
                      <div
                        key={row.key}
                        className="grid grid-cols-12 items-center gap-2 rounded-lg border border-stone-200 bg-white p-2"
                      >
                        <select
                          required
                          value={row.menu_id}
                          onChange={(e) => {
                            const id = e.target.value;
                            const m = menusMap.get(id);
                            const defaultP =
                              editChannel === "storefront"
                                ? m?.storefront_price ?? m?.delivery_price ?? 0
                                : m?.delivery_price ?? m?.storefront_price ?? 0;
                            setEditSaleRows((prev) =>
                              prev.map((r) =>
                                r.key === row.key
                                  ? {
                                      ...r,
                                      menu_id: id,
                                      unit_price: defaultP ? String(defaultP) : "",
                                    }
                                  : r
                              )
                            );
                          }}
                          className="col-span-6 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                        >
                          <option value="">-- เลือกเมนู / ท็อปปิ้ง --</option>
                          {drinkMenus.length > 0 && (
                            <optgroup label="เครื่องดื่ม">
                              {drinkMenus.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name} ({m.bottle_size_ml} ml)
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {toppingMenus.length > 0 && (
                            <optgroup label="ท็อปปิ้ง">
                              {toppingMenus.map((m) => (
                                <option key={m.id} value={m.id}>
                                  [ท็อปปิ้ง] {m.name}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>

                        <input
                          type="number"
                          min={1}
                          step={1}
                          placeholder="จำนวน"
                          value={row.quantity}
                          onChange={(e) =>
                            setEditSaleRows((prev) =>
                              prev.map((r) =>
                                r.key === row.key
                                  ? { ...r, quantity: e.target.value }
                                  : r
                              )
                            )
                          }
                          className="col-span-2 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                        />

                        <input
                          type="number"
                          min={0}
                          step="1"
                          placeholder="ราคา/ขวด"
                          value={row.unit_price}
                          onChange={(e) =>
                            setEditSaleRows((prev) =>
                              prev.map((r) =>
                                r.key === row.key
                                  ? { ...r, unit_price: e.target.value }
                                  : r
                              )
                            )
                          }
                          className="col-span-3 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
                        />

                        <div className="col-span-1 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setEditSaleRows((prev) =>
                                prev.length <= 1
                                  ? prev
                                  : prev.filter((r) => r.key !== row.key)
                              )
                            }
                            className="rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      ส่วนลดท้ายบิล (บาท)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={editBillDiscount}
                      onChange={(e) => setEditBillDiscount(e.target.value)}
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      ค่าโฆษณาต่อออเดอร์ (บาท)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={editAdFee}
                      onChange={(e) => setEditAdFee(e.target.value)}
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-stone-700">
                      หมายเหตุบิล (ไม่บังคับ)
                    </label>
                    <input
                      type="text"
                      value={editSaleNote}
                      onChange={(e) => setEditSaleNote(e.target.value)}
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-amber-900">
                    เหตุผลการแก้ไข <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="บังคับกรอก เช่น ลืมใส่ค่าโฆษณา, ลงจำนวนผิด, เปลี่ยนช่องทางรับเงิน"
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600"
                  />
                </div>

                {editSaleErr && (
                  <p className="text-xs text-red-600">{editSaleErr}</p>
                )}

                <div className="flex flex-col justify-between gap-3 rounded-lg bg-white p-3.5 sm:flex-row sm:items-center">
                  <div className="space-y-0.5 text-xs text-stone-700">
                    <p>
                      ยอดขายใหม่: <strong>{formatBaht(editSaleNet)}</strong> • ค่า GP:{" "}
                      <span className="text-red-600">
                        -{formatBaht(editSaleGpAmount)}
                      </span>
                      {editSaleAdFee > 0 && (
                        <>
                          {" "}
                          • ค่าโฆษณา:{" "}
                          <span className="text-red-600">
                            -{formatBaht(editSaleAdFee)}
                          </span>
                        </>
                      )}
                    </p>
                    <p className="text-base font-bold text-emerald-900">
                      เงินรับสุทธิใหม่: {formatBaht(editSaleCashReceived)}
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSale(null);
                        setEditSaleErr(null);
                      }}
                      className="rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="submit"
                      disabled={savingEditSale || !editReason.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      {savingEditSale ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      ยืนยันแก้ไขบิล
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="mt-4 overflow-x-auto">
              {filteredOrders.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone-500">
                  {orderSearch || orderDateFilter
                    ? "ไม่พบออเดอร์ที่ตรงกับเงื่อนไข"
                    : "ยังไม่มีประวัติการขาย"}
                </p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                      <th className="pb-2.5 pr-4">เลขออเดอร์ / วันที่-เวลา</th>
                      <th className="pb-2.5 pr-4">ช่องทาง</th>
                      <th className="pb-2.5 pr-4">รายการ</th>
                      <th className="pb-2.5 pr-4 text-right">ยอดขาย / GP</th>
                      <th className="pb-2.5 pr-4 text-right">ต้นทุน (COGS)</th>
                      <th className="pb-2.5 pr-4 text-right">กำไรสุทธิบิล</th>
                      <th className="pb-2.5 text-right">สถานะ / จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {filteredOrders.map((s) => {
                      const items = itemsBySaleId.get(s.id) ?? [];
                      const totalCogs = items.reduce(
                        (sum, it) => sum + Number(it.total_cost),
                        0
                      );
                      const gp = feesBySaleId.get(s.id) ?? 0;
                      const netSales = Number(s.net_sales);
                      const orderProfit = netSales - gp - totalCogs;
                      const orderMarginPct =
                        netSales > 0 ? (orderProfit / netSales) * 100 : 0;

                      return (
                        <tr
                          key={s.id}
                          className={s.status === "cancelled" ? "opacity-50" : ""}
                        >
                          <td className="py-3 pr-4">
                            <p className="font-mono text-xs font-semibold text-stone-900">
                              {s.order_number}
                            </p>
                            <p className="text-xs text-stone-500">
                              {formatThaiDateTime(s.sold_at)}
                            </p>
                          </td>
                          <td className="py-3 pr-4 text-xs text-stone-700">
                            {CHANNEL_LABELS[s.channel]}
                          </td>
                          <td className="py-3 pr-4 text-xs text-stone-700">
                            {items.map((it) => (
                              <div key={it.id}>
                                {menusMap.get(it.menu_id)?.name ?? "เมนู"} ×{" "}
                                {it.quantity}
                              </div>
                            ))}
                            {s.note && (
                              <p className="mt-0.5 text-[11px] text-stone-500">
                                {s.note}
                              </p>
                            )}
                          </td>
                          <td className="py-3 pr-4 text-right">
                            <p className="font-semibold text-stone-900">
                              {formatBaht(netSales)}
                            </p>
                            {gp > 0 && (
                              <p className="text-xs text-red-600">
                                GP/ค่าธรรมเนียม -{formatBaht(gp)}
                              </p>
                            )}
                          </td>
                          <td className="py-3 pr-4 text-right text-xs text-stone-700">
                            {formatBaht(totalCogs)}
                          </td>
                          <td className="py-3 pr-4 text-right">
                            <p
                              className={`font-semibold ${
                                orderProfit >= 0
                                  ? "text-emerald-700"
                                  : "text-red-600"
                              }`}
                            >
                              {orderProfit >= 0 ? "+" : ""}
                              {formatBaht(orderProfit)}
                            </p>
                            <p className="text-[11px] text-stone-500">
                              {orderMarginPct.toFixed(1)}%
                            </p>
                          </td>
                          <td className="py-3 text-right">
                            {s.status === "cancelled" ? (
                              <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-700">
                                ยกเลิกแล้ว
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                {Math.floor(Number(s.net_sales)) >= 20 && (
                                  <button
                                    type="button"
                                    onClick={() => handleIssueQrForExistingSale(s)}
                                    disabled={issuingQrSaleId === s.id}
                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                                    title="ออก QR สะสมแต้ม / พิมพ์ใบเสร็จ"
                                  >
                                    {issuingQrSaleId === s.id ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <QrCode className="h-3 w-3" />
                                    )}
                                    QR แต้ม
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => startEditSale(s)}
                                  className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100"
                                >
                                  <Pencil className="h-3 w-3" />
                                  แก้ไข
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCancelSale(s)}
                                  disabled={cancellingId === s.id}
                                  className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-medium text-stone-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  ยกเลิกคืนสต็อก
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Expenses */}
      {tab === "expenses" && (
        <div className="space-y-6">
          <form
            onSubmit={handleRecordExpense}
            className="space-y-4 rounded-xl border border-stone-200 bg-white p-6"
          >
            <h2 className="text-base font-semibold text-stone-900">
              บันทึกค่าใช้จ่ายร้าน (Expenses)
            </h2>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  วันที่จ่าย
                </label>
                <input
                  type="date"
                  required
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  หมวดหมู่
                </label>
                <select
                  value={expCategory}
                  onChange={(e) =>
                    setExpCategory(e.target.value as ExpenseCategory)
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  {(
                    Object.entries(EXPENSE_CAT_LABELS) as [
                      ExpenseCategory,
                      string,
                    ][]
                  ).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ชื่อรายการค่าใช้จ่าย
                </label>
                <input
                  type="text"
                  required
                  placeholder="เช่น ค่าเช่าเดือน ธ.ค., ค่าไฟ, ค่าน้ำมันไปตลาด"
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  จำนวนเงิน (บาท)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  step="0.01"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ช่องทางจ่ายเงิน
                </label>
                <select
                  value={expPayMethod}
                  onChange={(e) =>
                    setExpPayMethod(
                      e.target.value as "cash" | "qr_transfer" | "card" | "other"
                    )
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="qr_transfer">โอน / QR</option>
                  <option value="cash">เงินสด</option>
                  <option value="card">บัตร</option>
                  <option value="other">อื่นๆ</option>
                </select>
              </div>

              <div className="flex items-end justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-medium text-stone-700">
                  <input
                    type="checkbox"
                    checked={expIsFixed}
                    onChange={(e) => setExpIsFixed(e.target.checked)}
                    className="h-4 w-4 rounded border-stone-300 text-emerald-600"
                  />
                  เป็นค่าใช้จ่ายคงที่ (Fixed Cost)
                </label>

                <button
                  type="submit"
                  disabled={savingExp}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-60"
                >
                  {savingExp ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  บันทึก
                </button>
              </div>
            </div>

            {expErr && <p className="text-sm text-red-600">{expErr}</p>}
            {expMsg && (
              <p className="flex items-center gap-1.5 text-sm text-emerald-700">
                <Check className="h-4 w-4" />
                {expMsg}
              </p>
            )}
          </form>

          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <h2 className="text-base font-semibold text-stone-900">
              ประวัติค่าใช้จ่ายล่าสุด ({expenses.length})
            </h2>
            <div className="mt-4 overflow-x-auto">
              {expenses.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone-500">
                  ยังไม่มีรายการค่าใช้จ่าย
                </p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                      <th className="pb-2.5 pr-4">วันที่</th>
                      <th className="pb-2.5 pr-4">รายการ</th>
                      <th className="pb-2.5 pr-4">หมวดหมู่</th>
                      <th className="pb-2.5 pr-4">ประเภท</th>
                      <th className="pb-2.5 pr-4 text-right">จำนวนเงิน</th>
                      <th className="pb-2.5 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {expenses.map((ex) => (
                      <tr key={ex.id}>
                        <td className="py-2.5 pr-4 text-xs text-stone-600">
                          {formatThaiDate(ex.expense_date)}
                        </td>
                        <td className="py-2.5 pr-4 font-medium text-stone-900">
                          {ex.title}
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-stone-600">
                          {EXPENSE_CAT_LABELS[ex.category]}
                        </td>
                        <td className="py-2.5 pr-4 text-xs">
                          <span
                            className={`rounded-full px-2 py-0.5 font-medium ${
                              ex.is_fixed_cost
                                ? "bg-purple-50 text-purple-800"
                                : "bg-stone-100 text-stone-600"
                            }`}
                          >
                            {ex.is_fixed_cost ? "Fixed" : "Variable"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-right font-semibold text-red-600">
                          -{formatBaht(Number(ex.amount))}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteExpense(ex)}
                            disabled={deletingExpId === ex.id}
                            className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2 py-1 text-xs font-medium text-stone-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                          >
                            {deletingExpId === ex.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Trash2 className="h-3 w-3" />
                            )}
                            ลบ
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Cash Flow */}
      {tab === "cashflow" && (
        <div className="space-y-6">
          {/* Date Range Filter & Initial Capital Channel Binding */}
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3 sm:flex-row sm:items-center">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-stone-600">ช่วงวันที่:</span>
              <input
                type="date"
                value={cashStartDate}
                onChange={(e) => setCashStartDate(e.target.value)}
                className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
              />
              <span className="text-stone-400">ถึง</span>
              <input
                type="date"
                value={cashEndDate}
                onChange={(e) => setCashEndDate(e.target.value)}
                className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600"
              />
              {(cashStartDate || cashEndDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setCashStartDate("");
                    setCashEndDate("");
                  }}
                  className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100"
                >
                  ทั้งหมด
                </button>
              )}
            </div>

            {initialCapital > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-stone-500">
                  ทุนเริ่มต้น ({formatBaht(initialCapital)}) อยู่ที่:
                </span>
                <select
                  value={initialCapChannel}
                  onChange={(e) =>
                    handleChangeInitialCapChannel(
                      e.target.value as "qr_transfer" | "cash" | "none"
                    )
                  }
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 outline-none focus:border-emerald-600"
                >
                  <option value="qr_transfer">บัญชีโอน / QR</option>
                  <option value="cash">เงินสด</option>
                  <option value="none">แยกต่างหาก (ไม่รวมในช่องทาง)</option>
                </select>
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-stone-200 bg-white p-5">
              <p className="text-xs font-medium text-stone-500">เงินเข้าทั้งหมด</p>
              <p className="mt-1 text-xl font-bold text-emerald-700">
                +{formatBaht(cashStats.totalIn)}
              </p>
              <p className="mt-1 text-[11px] text-stone-500">
                {cashStats.cancelledTotal > 0
                  ? `หักบิลยกเลิกแล้ว ${formatBaht(cashStats.cancelledTotal)}`
                  : "ยอดรับจริงจากขายสินค้า (สะสมทั้งหมด)"}
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-5">
              <p className="text-xs font-medium text-stone-500">เงินออกทั้งหมด</p>
              <p className="mt-1 text-xl font-bold text-red-600">
                -{formatBaht(cashStats.totalOut)}
              </p>
              <div className="mt-1.5 space-y-0.5 text-[11px] text-stone-500">
                <p>
                  ซื้อสต็อก{" "}
                  <span className="font-medium text-stone-700">
                    {formatBaht(cashStats.outByType.purchase)}
                  </span>{" "}
                  • ค่าใช้จ่าย{" "}
                  <span className="font-medium text-stone-700">
                    {formatBaht(cashStats.outByType.expense)}
                  </span>
                </p>
                {(cashStats.outByType.equipment > 0 ||
                  cashStats.outByType.other > 0) && (
                  <p>
                    {cashStats.outByType.equipment > 0 && (
                      <>
                        ซื้ออุปกรณ์{" "}
                        <span className="font-medium text-stone-700">
                          {formatBaht(cashStats.outByType.equipment)}
                        </span>
                      </>
                    )}
                    {cashStats.outByType.equipment > 0 &&
                      cashStats.outByType.other > 0 &&
                      " • "}
                    {cashStats.outByType.other > 0 && (
                      <>
                        อื่นๆ{" "}
                        <span className="font-medium text-stone-700">
                          {formatBaht(cashStats.outByType.other)}
                        </span>
                      </>
                    )}
                  </p>
                )}
              </div>
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-5">
              <p className="text-xs font-medium text-stone-500">
                กระแสเงินสดสุทธิ
              </p>
              <p className="mt-1 text-xl font-bold text-stone-900">
                {formatBaht(cashStats.netFlow)}
              </p>
              <p className="mt-1 text-[11px] text-stone-500">
                เงินเข้า − เงินออก (สะสมทั้งหมด)
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5">
              <p className="text-xs font-semibold text-emerald-800">
                เงินสดคงเหลือรวมทุนเริ่มต้น
              </p>
              <p className="mt-1 text-xl font-bold text-emerald-900">
                {formatBaht(cashStats.endingBalance)}
              </p>
              <p className="mt-1 text-[11px] text-emerald-800/80">
                ทุนเริ่มต้น {formatBaht(initialCapital)} + สุทธิ
              </p>
            </div>
          </div>

          {/* Breakdown by Channel */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-stone-200 bg-white px-4 py-3 text-xs">
              <p className="text-stone-500">ยอดสุทธิช่องทาง เงินสด</p>
              <p className="mt-0.5 text-base font-bold text-stone-900">
                {formatBaht(cashStats.cashChannelBalance)}
              </p>
              {cashStats.isAllTime &&
                initialCapital > 0 &&
                initialCapChannel === "cash" && (
                  <p className="mt-0.5 text-[11px] text-emerald-700">
                    รวมทุนเริ่มต้น {formatBaht(initialCapital)} แล้ว
                  </p>
                )}
            </div>
            <div className="rounded-xl border border-stone-200 bg-white px-4 py-3 text-xs">
              <p className="text-stone-500">ยอดสุทธิช่องทาง โอน / QR</p>
              <p className="mt-0.5 text-base font-bold text-stone-900">
                {formatBaht(cashStats.qrChannelBalance)}
              </p>
              {cashStats.isAllTime &&
                initialCapital > 0 &&
                initialCapChannel === "qr_transfer" && (
                  <p className="mt-0.5 text-[11px] text-emerald-700">
                    รวมทุนเริ่มต้น {formatBaht(initialCapital)} แล้ว
                  </p>
                )}
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3 text-xs">
              <p className="font-medium text-amber-900">
                Platform Wallet (รอ Grab / แอปโอน)
              </p>
              <p className="mt-0.5 text-base font-bold text-amber-900">
                {formatBaht(cashStats.byChannel.platform_wallet ?? 0)}
              </p>
              {Object.entries(cashStats.platformWalletByApp).filter(
                ([, val]) => Math.abs(val ?? 0) > 0.005
              ).length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-amber-800">
                  {Object.entries(cashStats.platformWalletByApp)
                    .filter(([, val]) => Math.abs(val ?? 0) > 0.005)
                    .map(([app, val]) => (
                      <span key={app}>
                        {CHANNEL_LABELS[app as SaleChannel]}:{" "}
                        <strong>{formatBaht(val ?? 0)}</strong>
                      </span>
                    ))}
                </div>
              )}
            </div>
          </div>

          {/* Internal Cash <-> QR Transfer Form */}
          <form
            onSubmit={handleChannelTransfer}
            className="rounded-xl border border-[#EDE4C5] bg-[#FFFBF0] p-4"
          >
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ArrowLeftRight className="h-4 w-4 text-[#0055FF]" />
                  <h3 className="text-sm font-bold text-[#101B33]">
                    ย้ายเงินระหว่างช่องทาง (เงินสด ↔ โอน / QR)
                  </h3>
                </div>
                <p className="text-xs text-stone-500">
                  ใช้เมื่อนำเงินสดฝากเข้าบัญชีธนาคาร หรือถอนเงินโอนมาเก็บเป็นเงินสด (ไม่กระทบยอดขาย/กำไร)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setTransferDir("cash_to_qr")}
                    className={`rounded-md px-3 py-1.5 transition ${
                      transferDir === "cash_to_qr"
                        ? "bg-[#0055FF] text-white"
                        : "text-stone-600 hover:text-stone-900"
                    }`}
                  >
                    เงินสด → โอน/QR
                  </button>
                  <button
                    type="button"
                    onClick={() => setTransferDir("qr_to_cash")}
                    className={`rounded-md px-3 py-1.5 transition ${
                      transferDir === "qr_to_cash"
                        ? "bg-[#0055FF] text-white"
                        : "text-stone-600 hover:text-stone-900"
                    }`}
                  >
                    โอน/QR → เงินสด
                  </button>
                </div>

                <input
                  type="number"
                  required
                  min={0.01}
                  step="any"
                  placeholder="จำนวนเงิน (บาท)"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  className="w-36 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-[#0055FF]"
                />

                <input
                  type="text"
                  placeholder="หมายเหตุ เช่น ฝากเข้าบัญชี"
                  value={transferNote}
                  onChange={(e) => setTransferNote(e.target.value)}
                  className="w-44 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-[#0055FF]"
                />

                <button
                  type="submit"
                  disabled={savingTransfer || !transferAmount}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0055FF] px-4 py-2 text-xs font-bold text-white hover:bg-[#0044CC] disabled:opacity-50"
                >
                  {savingTransfer ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                  )}
                  ยืนยันย้ายเงิน
                </button>
              </div>
            </div>

            {transferErr && (
              <p className="mt-2 text-xs font-medium text-red-600">
                {transferErr}
              </p>
            )}
            {transferMsg && (
              <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                <Check className="h-3.5 w-3.5" />
                {transferMsg}
              </p>
            )}
          </form>

          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  รายการเคลื่อนไหวเงินสด (Cash Transactions)
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  กดเลือกหมวดเพื่อตรวจสอบที่มาของยอดเงินเข้า-ออกได้ทันที
                </p>
              </div>
              <div className="rounded-lg bg-stone-50 px-3 py-1.5 text-xs text-stone-600">
                แสดง{" "}
                <span className="font-semibold text-stone-900">
                  {filteredCashTransactions.length}
                </span>{" "}
                รายการ • ยอดรวม{" "}
                <span
                  className={`font-bold ${
                    filteredCashSubtotal >= 0 ? "text-emerald-700" : "text-red-600"
                  }`}
                >
                  {filteredCashSubtotal > 0 ? "+" : ""}
                  {formatBaht(filteredCashSubtotal)}
                </span>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {(
                [
                  { id: "all", label: "ทั้งหมด" },
                  { id: "out", label: `เงินออกทั้งหมด (${formatBaht(cashStats.totalOut)})` },
                  { id: "purchase", label: `ซื้อสต็อก (${formatBaht(cashStats.outByType.purchase)})` },
                  { id: "expense", label: `ค่าใช้จ่าย (${formatBaht(cashStats.outByType.expense)})` },
                  { id: "equipment", label: `ซื้ออุปกรณ์ (${formatBaht(cashStats.outByType.equipment)})` },
                  { id: "in", label: `เงินเข้า (${formatBaht(cashStats.totalIn)})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setCashFilter(f.id)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    cashFilter === f.id
                      ? "bg-stone-900 text-white"
                      : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="mt-4 overflow-x-auto">
              {filteredCashTransactions.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone-500">
                  ไม่มีรายการเคลื่อนไหวเงินสดในหมวดที่เลือก
                </p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                      <th className="pb-2.5 pr-4">วันที่</th>
                      <th className="pb-2.5 pr-4">ประเภท</th>
                      <th className="pb-2.5 pr-4">รายการ</th>
                      <th className="pb-2.5 pr-4">ช่องทาง</th>
                      <th className="pb-2.5 text-right">จำนวนเงิน</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {filteredCashTransactions.map((tx) => {
                      const badge = getCashTxBadge(tx);
                      const display = getCashTxDisplay(tx);
                      return (
                        <tr key={tx.id}>
                          <td className="py-2.5 pr-4 text-xs text-stone-600">
                            {formatThaiDate(tx.occurred_at)}
                          </td>
                          <td className="py-2.5 pr-4 text-xs">
                            <span
                              className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 font-medium ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4 font-medium text-stone-900">
                            <div className="flex items-start gap-1.5">
                              {tx.direction === "in" ? (
                                <ArrowDownLeft className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                              ) : (
                                <ArrowUpRight
                                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                    badge.isNeutral
                                      ? "text-stone-400"
                                      : "text-red-500"
                                  }`}
                                />
                              )}
                              <div>
                                <div>{display.title}</div>
                                {display.subtitle && (
                                  <div className="text-[11px] font-normal text-stone-500">
                                    {display.subtitle}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 pr-4 text-xs text-stone-600">
                            {PAYMENT_LABELS[tx.channel]}
                          </td>
                          <td
                            className={`py-2.5 text-right font-semibold ${
                              badge.isNeutral
                                ? "text-stone-500"
                                : tx.direction === "in"
                                  ? "text-emerald-700"
                                  : "text-red-600"
                            }`}
                          >
                            {tx.direction === "in" ? "+" : "-"}
                            {formatBaht(Number(tx.amount))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Daily Closing */}
      {tab === "closing" && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveDailyClosing}
            className="space-y-5 rounded-xl border border-stone-200 bg-white p-6"
          >
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  ปิดยอดประจำวัน &amp; กระทบยอดเงินสด (Daily Closing)
                </h2>
                <p className="text-xs text-stone-500">
                  สรุปยอดขาย ต้นทุน กำไร และตรวจนับเงินสดจริงเทียบกับระบบตอนปิดร้าน
                </p>
              </div>
              <input
                type="date"
                value={closingDate}
                onChange={(e) => {
                  setClosingDate(e.target.value);
                  setActualCashInput("");
                  setClosingMsg(null);
                  setClosingErr(null);
                }}
                className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-medium outline-none focus:border-emerald-600"
              />
            </div>

            {/* Daily Summary Cards */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg bg-stone-50 p-3.5">
                <p className="text-[11px] text-stone-500">ยอดขายรวมวันนี้</p>
                <p className="mt-0.5 text-lg font-bold text-stone-900">
                  {formatBaht(dailySummary.totalSales)}
                </p>
                <p className="text-[11px] text-stone-500">
                  {dailySummary.totalOrders} ออเดอร์ •{" "}
                  {dailySummary.totalBottles} ขวด
                </p>
              </div>

              <div className="rounded-lg bg-stone-50 p-3.5">
                <p className="text-[11px] text-stone-500">หน้าร้าน / Delivery</p>
                <p className="mt-0.5 text-sm font-bold text-stone-900">
                  {formatBaht(dailySummary.storefrontSales)} /{" "}
                  {formatBaht(dailySummary.deliverySales)}
                </p>
                <p className="text-[11px] text-red-600">
                  GP/ค่าธรรมเนียม -{formatBaht(dailySummary.totalGpFees)}
                </p>
                <p className="mt-0.5 text-[11px] font-semibold text-emerald-800">
                  รับสุทธิหลังหัก GP: {formatBaht(dailySummary.netSalesAfterFees)}
                </p>
              </div>

              <div className="rounded-lg bg-stone-50 p-3.5">
                <p className="text-[11px] text-stone-500">
                  ต้นทุนขาย + ค่าใช้จ่าย + ของเสีย
                </p>
                <p className="mt-0.5 text-lg font-bold text-stone-900">
                  {formatBaht(
                    dailySummary.totalCogs +
                      dailySummary.totalExpenses +
                      dailySummary.totalWaste
                  )}
                </p>
                <p className="text-[11px] text-stone-500">
                  COGS {formatBaht(dailySummary.totalCogs)} • จ่าย{" "}
                  {formatBaht(dailySummary.totalExpenses)}
                </p>
              </div>

              <div
                className={`rounded-lg p-3.5 ${
                  dailySummary.estimatedProfit >= 0
                    ? "bg-emerald-50"
                    : "bg-red-50"
                }`}
              >
                <p className="text-[11px] font-medium text-stone-600">
                  กำไรสุทธิเบื้องต้นวันนี้
                </p>
                <p
                  className={`mt-0.5 text-lg font-bold ${
                    dailySummary.estimatedProfit >= 0
                      ? "text-emerald-800"
                      : "text-red-700"
                  }`}
                >
                  {dailySummary.estimatedProfit >= 0 ? "+" : ""}
                  {formatBaht(dailySummary.estimatedProfit)}
                </p>
                <p className="text-[11px] text-stone-500">
                  โอน/QR สุทธิ {formatBaht(dailySummary.qrTransferNet)}
                </p>
                {(dailySummary.qrSettlementIn > 0 ||
                  dailySummary.qrOut > 0 ||
                  dailySummary.qrTransferFromCash !== 0) && (
                  <p className="mt-0.5 text-[10px] text-stone-500">
                    ขาย {formatBaht(dailySummary.qrSalesIn)}
                    {dailySummary.qrSettlementIn > 0
                      ? ` + แอปโอน ${formatBaht(dailySummary.qrSettlementIn)}`
                      : ""}
                    {dailySummary.qrTransferFromCash > 0
                      ? ` + ย้ายจากเงินสด ${formatBaht(dailySummary.qrTransferFromCash)}`
                      : dailySummary.qrTransferFromCash < 0
                        ? ` − ย้ายไปเงินสด ${formatBaht(Math.abs(dailySummary.qrTransferFromCash))}`
                        : ""}
                    {dailySummary.qrOut > 0
                      ? ` − จ่าย ${formatBaht(dailySummary.qrOut)}`
                      : ""}
                  </p>
                )}
              </div>
            </div>

            {/* Cash Reconciliation */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
              <p className="text-xs font-semibold text-emerald-900">
                กระทบยอดเงินสดในกระเป๋า / ลิ้นชัก (Cash Check)
              </p>
              <div className="mt-3 grid gap-4 sm:grid-cols-3">
                <div className="rounded-lg bg-white p-3 text-xs">
                  <span className="text-stone-500">เงินสดสุทธิตามระบบวันนี้</span>
                  <p className="mt-0.5 text-lg font-bold text-stone-900">
                    {formatBaht(dailySummary.expectedCash)}
                  </p>
                  <p className="mt-1 text-[11px] text-stone-500">
                    สะสมในลิ้นชักถึงวันนี้:{" "}
                    <span className="font-semibold text-stone-700">
                      {formatBaht(dailySummary.cumulativeCashBalance)}
                    </span>
                  </p>
                  {dailySummary.cashTransferNet !== 0 && (
                    <p className="mt-0.5 text-[10px] text-sky-700">
                      ย้ายช่องทางวันนี้:{" "}
                      {dailySummary.cashTransferNet > 0 ? "+" : ""}
                      {formatBaht(dailySummary.cashTransferNet)} (ไม่หักจากยอดขายวันนี้)
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-emerald-900">
                    เงินสดที่นับได้จริง (บาท)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder={dailySummary.expectedCash.toFixed(2)}
                    value={actualCashInput}
                    onChange={(e) => setActualCashInput(e.target.value)}
                    className="w-full rounded-lg border border-emerald-300 bg-white px-3 py-2 text-base font-bold text-stone-900 outline-none focus:border-emerald-600"
                  />
                </div>

                <div className="rounded-lg bg-white p-3 text-xs">
                  <span className="text-stone-500">ผลต่างเงินสด</span>
                  <p
                    className={`mt-0.5 text-lg font-bold ${
                      Math.abs(cashDifference) < 0.01
                        ? "text-emerald-700"
                        : cashDifference > 0
                          ? "text-sky-700"
                          : "text-red-600"
                    }`}
                  >
                    {Math.abs(cashDifference) < 0.01
                      ? "ครบเป๊ะ ✓"
                      : `${cashDifference > 0 ? "เกิน +" : "ขาด "}${formatBaht(cashDifference)}`}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                placeholder="หมายเหตุปิดร้านวันนี้ (เช่น ส้มเหลือ 2 ลูก, เก็บเงินคืนทุน 200 บาท)"
                value={closingNote}
                onChange={(e) => setClosingNote(e.target.value)}
                className="flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
              <button
                type="submit"
                disabled={savingClosing}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {savingClosing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ClipboardCheck className="h-4 w-4" />
                )}
                บันทึกปิดยอดวันนี้
              </button>
            </div>

            {closingErr && <p className="text-sm text-red-600">{closingErr}</p>}
            {closingMsg && (
              <p className="flex items-center gap-1.5 text-sm text-emerald-700">
                <Check className="h-4 w-4" />
                {closingMsg}
              </p>
            )}
          </form>

          {/* Daily Closing History */}
          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <h2 className="text-base font-semibold text-stone-900">
              ประวัติการปิดยอดรายวัน ({dailyClosings.length})
            </h2>
            <div className="mt-4 overflow-x-auto">
              {dailyClosings.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone-500">
                  ยังไม่มีประวัติการปิดยอดประจำวัน
                </p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                      <th className="pb-2.5 pr-4">วันที่</th>
                      <th className="pb-2.5 pr-4 text-right">ขวด / ยอดขาย</th>
                      <th className="pb-2.5 pr-4 text-right">กำไรวันนี้</th>
                      <th className="pb-2.5 pr-4 text-right">เงินสด (ระบบ/จริง)</th>
                      <th className="pb-2.5 text-right">ผลต่าง</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {dailyClosings.map((dc) => {
                      const diff = Number(dc.cash_difference);
                      return (
                        <tr key={dc.id}>
                          <td className="py-2.5 pr-4">
                            <p className="font-medium text-stone-900">
                              {formatThaiDate(dc.closing_date)}
                            </p>
                            {dc.note && (
                              <p className="text-xs text-stone-500">{dc.note}</p>
                            )}
                          </td>
                          <td className="py-2.5 pr-4 text-right text-xs">
                            <p className="font-semibold text-stone-900">
                              {formatBaht(
                                Number(dc.storefront_sales) +
                                  Number(dc.delivery_sales)
                              )}
                            </p>
                            <p className="text-stone-500">
                              {dc.total_bottles} ขวด ({dc.total_orders} บิล)
                            </p>
                          </td>
                          <td
                            className={`py-2.5 pr-4 text-right font-semibold ${
                              Number(dc.estimated_profit) >= 0
                                ? "text-emerald-700"
                                : "text-red-600"
                            }`}
                          >
                            {Number(dc.estimated_profit) >= 0 ? "+" : ""}
                            {formatBaht(Number(dc.estimated_profit))}
                          </td>
                          <td className="py-2.5 pr-4 text-right text-xs text-stone-600">
                            {formatBaht(Number(dc.expected_cash))} /{" "}
                            <strong className="text-stone-900">
                              {formatBaht(Number(dc.actual_cash))}
                            </strong>
                          </td>
                          <td
                            className={`py-2.5 text-right text-xs font-semibold ${
                              Math.abs(diff) < 0.01
                                ? "text-emerald-700"
                                : diff > 0
                                  ? "text-sky-700"
                                  : "text-red-600"
                            }`}
                          >
                            {Math.abs(diff) < 0.01
                              ? "ครบ ✓"
                              : `${diff > 0 ? "+" : ""}${formatBaht(diff)}`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: Platform Settlements */}
      {tab === "settlements" && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddSettlement}
            className="space-y-4 rounded-xl border border-stone-200 bg-white p-6"
          >
            <h2 className="text-base font-semibold text-stone-900">
              บันทึกยอดโอนเข้าบัญชีจากแพลตฟอร์ม Delivery
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  แพลตฟอร์ม
                </label>
                <select
                  value={setPlatform}
                  onChange={(e) =>
                    setSetPlatform(
                      e.target.value as Exclude<SaleChannel, "storefront">
                    )
                  }
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  <option value="grab">GrabFood</option>
                  <option value="lineman">LINE MAN</option>
                  <option value="shopeefood">ShopeeFood</option>
                  <option value="robinhood">Robinhood</option>
                  <option value="other_delivery">Delivery อื่นๆ</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  รอบวันที่เริ่ม
                </label>
                <input
                  type="date"
                  required
                  value={setStart}
                  onChange={(e) => setSetStart(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  รอบวันที่สิ้นสุด
                </label>
                <input
                  type="date"
                  required
                  value={setEnd}
                  onChange={(e) => setSetEnd(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ยอดขายรวมในรอบ (บาท)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  step="0.01"
                  value={setGross}
                  onChange={(e) => setSetGross(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  ค่าธรรมเนียม / GP รวม (บาท)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  step="0.01"
                  value={setFees}
                  onChange={(e) => setSetFees(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={savingSet}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {savingSet ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  บันทึกยอดโอนรับแล้ว
                </button>
              </div>
            </div>
            <input
              type="text"
              placeholder="หมายเหตุ / เลขอ้างอิงการโอน (ไม่บังคับ)"
              value={setNote}
              onChange={(e) => setSetNote(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-xs outline-none focus:border-emerald-600"
            />
          </form>

          <div className="rounded-xl border border-stone-200 bg-white p-6">
            <h2 className="text-base font-semibold text-stone-900">
              ประวัติยอดโอนจากแพลตฟอร์ม ({settlements.length})
            </h2>
            <div className="mt-4 overflow-x-auto">
              {settlements.length === 0 ? (
                <p className="py-6 text-center text-sm text-stone-500">
                  ยังไม่มีประวัติการรับยอดโอน
                </p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-200 text-xs font-medium text-stone-500">
                      <th className="pb-2.5 pr-4">แพลตฟอร์ม</th>
                      <th className="pb-2.5 pr-4">รอบวันที่</th>
                      <th className="pb-2.5 pr-4 text-right">ยอดขายรวม</th>
                      <th className="pb-2.5 pr-4 text-right">ค่าธรรมเนียม</th>
                      <th className="pb-2.5 text-right">ยอดโอนสุทธิ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {settlements.map((st) => (
                      <tr key={st.id}>
                        <td className="py-2.5 pr-4 font-medium text-stone-900">
                          {CHANNEL_LABELS[st.platform]}
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-stone-600">
                          {formatThaiDate(st.period_start)} –{" "}
                          {formatThaiDate(st.period_end)}
                        </td>
                        <td className="py-2.5 pr-4 text-right text-stone-700">
                          {formatBaht(Number(st.gross_amount))}
                        </td>
                        <td className="py-2.5 pr-4 text-right text-red-600">
                          -{formatBaht(Number(st.total_fees))}
                        </td>
                        <td className="py-2.5 text-right font-semibold text-emerald-700">
                          {formatBaht(Number(st.net_payout))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
      {loyaltyModal && (
        <LoyaltyQrModal
          token={loyaltyModal.token}
          settings={loyaltyModal.settings}
          onClose={() => setLoyaltyModal(null)}
        />
      )}
    </div>
  );
}
