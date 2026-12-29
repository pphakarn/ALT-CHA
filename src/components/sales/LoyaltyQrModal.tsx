"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { CheckCircle2, Download, Eye, Printer, QrCode, Share2, X } from "lucide-react";
import { saveOrShareReceiptImage } from "@/lib/receiptImage";

export interface IssuedLoyaltyToken {
  id: string;
  code: string;
  receipt_no?: string | null;
  items?: Array<{ name: string; qty: number; price: number }>;
  amount_thb: number;
  discount_thb?: number;
  coupon_code?: string | null;
  points: number;
  note?: string | null;
  expires_at: string;
  created_at: string;
  claim_url: string;
}

export interface LoyaltyReceiptSettings {
  shop_name: string;
  shop_subtitle: string;
  line_oa_id: string;
  receipt_footer: string;
  receipt_paper_size?: "58mm" | "80mm";
  shop_phone?: string;
  social_handle?: string;
  instagram_handle?: string;
  facebook_handle?: string;
  tiktok_handle?: string;
}

interface LoyaltyQrModalProps {
  token: IssuedLoyaltyToken;
  settings: LoyaltyReceiptSettings;
  onClose: () => void;
}

function formatThaiUtc(sqliteDate: string): string {
  const normalized = sqliteDate.includes("T")
    ? sqliteDate
    : `${sqliteDate.replace(" ", "T")}Z`;
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok",
    day: "numeric",
    month: "short",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(normalized));
}

function fmtNum(n: number): string {
  return new Intl.NumberFormat("th-TH").format(n);
}

export function LoyaltyQrModal({
  token,
  settings,
  onClose,
}: LoyaltyQrModalProps) {
  const [qrUrl, setQrUrl] = useState("");
  const [showReceiptPreview, setShowReceiptPreview] = useState(false);
  const [savingImg, setSavingImg] = useState(false);

  async function handleSaveImg(preferShare: boolean) {
    setSavingImg(true);
    try {
      await saveOrShareReceiptImage(token, settings, preferShare);
    } finally {
      setSavingImg(false);
    }
  }

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(token.claim_url, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#000000", light: "#FFFFFF" },
    })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {
        if (active) setQrUrl("");
      });
    return () => {
      active = false;
    };
  }, [token.claim_url]);

  const items = token.items ?? [];
  const totalQty = items.reduce((sum, it) => sum + it.qty, 0);
  const is80 = settings.receipt_paper_size === "80mm";

  const receiptBody = (
    <>
      {/* Header: Monochrome Mascot + Brand */}
      <div className="text-center">
        <img
          src="/mascot-mono.png"
          alt={settings.shop_name}
          className={`mx-auto mb-1.5 object-contain ${is80 ? "h-14 w-14" : "h-11 w-11"}`}
        />
        <p
          className={`leading-tight font-extrabold tracking-wider uppercase ${
            is80 ? "text-xl" : "text-lg"
          }`}
        >
          {settings.shop_name}
        </p>
        {settings.shop_subtitle && (
          <p className="mt-0.5 text-[10px] tracking-wider uppercase">
            {settings.shop_subtitle}
          </p>
        )}
        <div className="mt-1.5 inline-block border border-black px-2.5 py-0.5 text-[10px] font-bold">
          ใบเสร็จรับเงิน / สะสมแต้ม
        </div>
      </div>

      <div className="my-2.5 border-t border-dashed border-black" />

      {/* Meta */}
      <div className={`space-y-0.5 ${is80 ? "text-[11px]" : "text-[10px]"}`}>
        {token.receipt_no && (
          <div className="flex justify-between">
            <span>เลขที่บิล:</span>
            <span className="font-mono font-bold">#{token.receipt_no}</span>
          </div>
        )}
        <div className="flex justify-between">
          <span>วันที่:</span>
          <span>{formatThaiUtc(token.created_at)}</span>
        </div>
      </div>

      {/* Itemized Table */}
      <div className="my-2.5 border-t border-dashed border-black" />
      {items.length > 0 ? (
        <div className={is80 ? "text-xs" : "text-[11px]"}>
          <div className="mb-1 grid grid-cols-12 border-b border-black pb-1 text-[10px] font-bold">
            <span className="col-span-7 text-left">รายการ</span>
            <span className="col-span-2 text-center">จำนวน</span>
            <span className="col-span-3 text-right">ราคา</span>
          </div>
          <div className="space-y-1">
            {items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 items-start gap-1">
                <span className="col-span-7 text-left leading-tight break-words">
                  {it.name}
                </span>
                <span className="col-span-2 text-center font-medium">
                  x{it.qty}
                </span>
                <span className="col-span-3 text-right font-semibold">
                  {fmtNum(it.qty * it.price)}
                </span>
              </div>
            ))}
          </div>
          {token.note && (
            <p className="mt-1.5 border-t border-dotted border-black pt-1 text-left text-[10px]">
              หมายเหตุ: {token.note}
            </p>
          )}
        </div>
      ) : (
        <div className={`text-left ${is80 ? "text-xs" : "text-[11px]"}`}>
          <p className="font-semibold">
            รายการ: {token.note || "เครื่องดื่ม / สินค้า"}
          </p>
        </div>
      )}

      {/* Totals */}
      <div className="my-2.5 border-t border-black" />
      <div className="space-y-1">
        {totalQty > 0 && (
          <div className="flex justify-between text-[11px]">
            <span>จำนวนรวมทั้งหมด</span>
            <span className="font-semibold">{fmtNum(totalQty)} รายการ</span>
          </div>
        )}
        {Number(token.discount_thb) > 0 && (
          <>
            <div className="flex justify-between text-[11px]">
              <span>ยอดก่อนส่วนลด</span>
              <span>
                ฿{fmtNum(token.amount_thb + Number(token.discount_thb))}
              </span>
            </div>
            <div className="flex justify-between text-[11px] font-semibold">
              <span>
                ส่วนลด{token.coupon_code ? ` (${token.coupon_code})` : ""}
              </span>
              <span>-฿{fmtNum(Number(token.discount_thb))}</span>
            </div>
          </>
        )}
        <div
          className={`flex justify-between font-extrabold ${
            is80 ? "text-base" : "text-sm"
          }`}
        >
          <span>ยอดรวมสุทธิ</span>
          <span>฿{fmtNum(token.amount_thb)}</span>
        </div>
      </div>

      {/* Highlighted Loyalty QR Box */}
      {token.points > 0 ? (
        <div className="mt-3 rounded-lg border-2 border-dashed border-black p-2.5 text-center">
          <p className={`leading-tight font-extrabold ${is80 ? "text-sm" : "text-xs"}`}>
            ★ สแกนรับ +{fmtNum(token.points)} แต้ม ★
          </p>
          <p className="mt-0.5 text-[10px]">สแกนผ่าน LINE (ทุก 10 บาท = 1 แต้ม)</p>

          <div className="my-2 flex justify-center">
            {qrUrl && (
              <img
                src={qrUrl}
                alt="Loyalty QR"
                width={is80 ? 168 : 144}
                height={is80 ? 168 : 144}
              />
            )}
          </div>

          <div className="inline-block border border-black px-2.5 py-0.5 font-mono text-[11px] font-bold tracking-widest">
            {token.code}
          </div>
          <p className="mt-1.5 text-[10px] font-semibold">
            ใช้ได้ 1 ครั้ง • ภายใน 3 วัน
          </p>
          <p className="text-[9px]">หมดอายุ: {formatThaiUtc(token.expires_at)}</p>
        </div>
      ) : (
        <div className="mt-3 rounded-lg border border-dashed border-black p-2 text-center text-[10px] font-semibold">
          ใช้สิทธิ์คูปองเรียบร้อยแล้ว
        </div>
      )}

      {/* Footer */}
      <div className="mt-3 space-y-0.5 border-t border-dashed border-black pt-2 text-center">
        {settings.line_oa_id && (
          <p className="text-[10px] font-bold">
            LINE OA: {settings.line_oa_id}
          </p>
        )}
        {settings.instagram_handle && (
          <p className="text-[10px]">IG: {settings.instagram_handle}</p>
        )}
        {settings.facebook_handle && (
          <p className="text-[10px]">FB: {settings.facebook_handle}</p>
        )}
        {settings.tiktok_handle && (
          <p className="text-[10px]">TikTok: {settings.tiktok_handle}</p>
        )}
        {settings.shop_phone && (
          <p className="text-[10px]">โทร: {settings.shop_phone}</p>
        )}
        {settings.social_handle &&
          !settings.instagram_handle &&
          !settings.facebook_handle &&
          !settings.tiktok_handle && (
            <p className="text-[10px]">{settings.social_handle}</p>
          )}
        {settings.receipt_footer && (
          <p className="pt-1 text-[10px] font-medium">
            {settings.receipt_footer}
          </p>
        )}
      </div>
    </>
  );

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
        <div className="relative max-h-[92vh] w-full max-w-sm overflow-y-auto rounded-3xl bg-white p-6 text-center shadow-xl">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 rounded-full bg-stone-100 p-1.5 text-stone-600 hover:bg-stone-200"
          >
            <X className="h-4 w-4" />
          </button>

          {/* Toggle between Screen QR & Receipt Preview */}
          <div className="mb-4 inline-flex rounded-xl bg-stone-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setShowReceiptPreview(false)}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 ${
                !showReceiptPreview
                  ? "bg-white text-emerald-800 shadow-xs"
                  : "text-stone-500"
              }`}
            >
              <QrCode className="h-3.5 w-3.5" />
              QR บนจอ
            </button>
            <button
              type="button"
              onClick={() => setShowReceiptPreview(true)}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 ${
                showReceiptPreview
                  ? "bg-white text-emerald-800 shadow-xs"
                  : "text-stone-500"
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              ตัวอย่างใบเสร็จ ({is80 ? "80mm" : "58mm"})
            </button>
          </div>

          {!showReceiptPreview ? (
            <>
              <p className="text-xs font-semibold tracking-wider text-[#0055FF] uppercase">
                {settings.shop_name} • QR สะสมแต้ม
              </p>
              {token.receipt_no && (
                <p className="mt-0.5 font-mono text-[11px] text-stone-400">
                  #{token.receipt_no}
                </p>
              )}
              <p className="mt-1 text-3xl font-bold text-stone-900">
                +{fmtNum(token.points)} แต้ม
              </p>
              <p className="text-xs text-stone-500">
                ยอดซื้อ ฿{fmtNum(token.amount_thb)}
                {token.note ? ` • ${token.note}` : ""}
              </p>

              <div className="my-4 flex justify-center">
                <div className="rounded-2xl border-2 border-[#0055FF]/25 bg-white p-3">
                  {qrUrl ? (
                    <img
                      src={qrUrl}
                      alt="Loyalty QR Code"
                      width={220}
                      height={220}
                    />
                  ) : (
                    <div className="h-[220px] w-[220px] animate-pulse rounded-xl bg-stone-100" />
                  )}
                </div>
              </div>

              <p className="font-mono text-sm font-bold tracking-widest text-stone-700">
                {token.code}
              </p>
              <p className="mt-1 text-[11px] text-stone-400">
                ใช้ได้ครั้งเดียว • หมดอายุ {formatThaiUtc(token.expires_at)}
              </p>
            </>
          ) : (
            <div className="rounded-2xl bg-stone-100 p-3">
              <div
                className={`mx-auto rounded-sm border border-stone-300 bg-white font-sans text-black shadow-sm ${
                  is80 ? "w-[290px] p-4" : "w-[235px] p-3"
                }`}
              >
                {receiptBody}
              </div>
            </div>
          )}

          <div className="mt-5 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={savingImg}
              onClick={() => handleSaveImg(true)}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#0055FF] py-2.5 text-xs font-semibold text-white hover:bg-[#0044CC] disabled:opacity-50 sm:text-sm"
            >
              <Share2 className="h-4 w-4" />
              แชร์รูปใบเสร็จ
            </button>
            <button
              type="button"
              disabled={savingImg}
              onClick={() => handleSaveImg(false)}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#EEF4FF] py-2.5 text-xs font-semibold text-[#0055FF] hover:bg-[#DCE8FF] disabled:opacity-50 sm:text-sm"
            >
              <Download className="h-4 w-4" />
              บันทึกรูป PNG
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#FED74F] py-2.5 text-xs font-bold text-[#003EC2] hover:bg-[#F5CA38] sm:text-sm"
            >
              <Printer className="h-4 w-4" />
              พิมพ์ใบเสร็จ
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-stone-200 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-300 sm:text-sm"
            >
              <CheckCircle2 className="h-4 w-4" />
              เสร็จสิ้น
            </button>
          </div>
        </div>
      </div>

      {/* Printable 58mm / 80mm Thermal Receipt */}
      <div
        className={`loyalty-receipt-print-area hidden font-sans text-black ${
          is80 ? "receipt-80mm" : "receipt-58mm"
        }`}
      >
        {receiptBody}
      </div>
    </>
  );
}
