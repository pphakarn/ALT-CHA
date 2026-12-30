import QRCode from "qrcode";
import type {
  IssuedLoyaltyToken,
  LoyaltyReceiptSettings,
} from "@/components/sales/LoyaltyQrModal";

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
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

function drawDashedLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number
) {
  ctx.save();
  ctx.strokeStyle = "#111111";
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawSolidLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  width = 2
) {
  ctx.save();
  ctx.strokeStyle = "#111111";
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function renderReceiptPngBlob(
  token: IssuedLoyaltyToken,
  settings: LoyaltyReceiptSettings
): Promise<Blob> {
  const is80 = settings.receipt_paper_size === "80mm";
  const width = is80 ? 760 : 620;
  const padX = 44;
  const innerW = width - padX * 2;
  const fontFamily =
    "'Noto Sans Thai', -apple-system, BlinkMacSystemFont, sans-serif";

  const [mascotImg, qrDataUrl] = await Promise.all([
    loadImage("/mascot-mono.png"),
    QRCode.toDataURL(token.claim_url, {
      width: is80 ? 320 : 280,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#000000", light: "#FFFFFF" },
    }),
  ]);
  const qrImg = await loadImage(qrDataUrl);

  const items = token.items ?? [];
  const totalQty = items.reduce((s, it) => s + it.qty, 0);

  const footerLines: Array<{ text: string; bold?: boolean }> = [];
  if (settings.line_oa_id)
    footerLines.push({ text: `LINE OA: ${settings.line_oa_id}`, bold: true });
  if (settings.instagram_handle)
    footerLines.push({ text: `IG: ${settings.instagram_handle}` });
  if (settings.facebook_handle)
    footerLines.push({ text: `FB: ${settings.facebook_handle}` });
  if (settings.tiktok_handle)
    footerLines.push({ text: `TikTok: ${settings.tiktok_handle}` });
  if (settings.shop_phone)
    footerLines.push({ text: `โทร: ${settings.shop_phone}` });
  if (
    settings.social_handle &&
    !settings.instagram_handle &&
    !settings.facebook_handle &&
    !settings.tiktok_handle
  ) {
    footerLines.push({ text: settings.social_handle });
  }
  if (settings.receipt_footer)
    footerLines.push({ text: settings.receipt_footer });

  const qrSize = is80 ? 290 : 250;
  let estHeight = 46;
  if (mascotImg) estHeight += 116;
  estHeight += 48;
  if (settings.shop_subtitle) estHeight += 28;
  estHeight += 54;
  estHeight += token.receipt_no ? 66 : 36;
  estHeight += 36;
  if (items.length > 0) {
    estHeight += 38 + items.length * 40;
    if (token.note) estHeight += 38;
  } else {
    estHeight += 42;
  }
  estHeight += 32;
  if (totalQty > 0) estHeight += 34;
  if (Number(token.discount_thb) > 0) estHeight += 68;
  estHeight += 48;
  estHeight += 40 + qrSize + 165;
  estHeight += 36 + footerLines.length * 30 + 52;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = estHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, width, estHeight);
  ctx.fillStyle = "#111111";
  ctx.textBaseline = "top";

  let y = 42;

  if (mascotImg) {
    const mSize = 96;
    ctx.drawImage(mascotImg, (width - mSize) / 2, y, mSize, mSize);
    y += mSize + 16;
  }

  ctx.textAlign = "center";
  ctx.font = `800 ${is80 ? 38 : 34}px ${fontFamily}`;
  ctx.fillText(settings.shop_name.toUpperCase(), width / 2, y);
  y += is80 ? 48 : 44;

  if (settings.shop_subtitle) {
    ctx.font = `600 18px ${fontFamily}`;
    ctx.fillStyle = "#444444";
    ctx.fillText(settings.shop_subtitle.toUpperCase(), width / 2, y);
    ctx.fillStyle = "#111111";
    y += 28;
  }

  y += 6;
  const badgeText = "ใบเสร็จรับเงิน / สะสมแต้ม";
  ctx.font = `700 19px ${fontFamily}`;
  const badgeW = ctx.measureText(badgeText).width + 36;
  ctx.strokeStyle = "#111111";
  ctx.lineWidth = 2;
  ctx.strokeRect((width - badgeW) / 2, y, badgeW, 34);
  ctx.fillText(badgeText, width / 2, y + 6);
  y += 54;

  drawDashedLine(ctx, padX, width - padX, y);
  y += 20;

  ctx.font = `500 20px ${fontFamily}`;
  if (token.receipt_no) {
    ctx.textAlign = "left";
    ctx.fillText("เลขที่บิล:", padX, y);
    ctx.textAlign = "right";
    ctx.font = `700 20px monospace`;
    ctx.fillText(`#${token.receipt_no}`, width - padX, y);
    y += 30;
  }
  ctx.font = `500 20px ${fontFamily}`;
  ctx.textAlign = "left";
  ctx.fillText("วันที่:", padX, y);
  ctx.textAlign = "right";
  ctx.fillText(formatThaiUtc(token.created_at), width - padX, y);
  y += 36;

  drawDashedLine(ctx, padX, width - padX, y);
  y += 20;

  if (items.length > 0) {
    ctx.font = `700 19px ${fontFamily}`;
    ctx.textAlign = "left";
    ctx.fillText("รายการ", padX, y);
    ctx.textAlign = "center";
    ctx.fillText("จำนวน", width - padX - 150, y);
    ctx.textAlign = "right";
    ctx.fillText("ราคา", width - padX, y);
    y += 30;
    drawSolidLine(ctx, padX, width - padX, y, 2);
    y += 14;

    for (const it of items) {
      ctx.font = `500 22px ${fontFamily}`;
      ctx.textAlign = "left";
      const maxNameW = innerW - 210;
      let displayName = it.name;
      while (
        ctx.measureText(displayName).width > maxNameW &&
        displayName.length > 3
      ) {
        displayName = displayName.slice(0, -1);
      }
      if (displayName !== it.name) displayName = `${displayName.trim()}…`;
      ctx.fillText(displayName, padX, y);

      ctx.textAlign = "center";
      ctx.fillText(`x${it.qty}`, width - padX - 150, y);

      ctx.font = `700 22px ${fontFamily}`;
      ctx.textAlign = "right";
      ctx.fillText(fmtNum(it.qty * it.price), width - padX, y);
      y += 38;
    }

    if (token.note) {
      y += 4;
      ctx.font = `500 18px ${fontFamily}`;
      ctx.fillStyle = "#444444";
      ctx.textAlign = "left";
      ctx.fillText(`หมายเหตุ: ${token.note}`, padX, y);
      ctx.fillStyle = "#111111";
      y += 32;
    }
  } else {
    ctx.font = `600 22px ${fontFamily}`;
    ctx.textAlign = "left";
    ctx.fillText(`รายการ: ${token.note || "เครื่องดื่ม / สินค้า"}`, padX, y);
    y += 38;
  }

  y += 6;
  drawSolidLine(ctx, padX, width - padX, y, 2.5);
  y += 18;

  if (totalQty > 0) {
    ctx.font = `500 21px ${fontFamily}`;
    ctx.textAlign = "left";
    ctx.fillText("จำนวนรวมทั้งหมด", padX, y);
    ctx.textAlign = "right";
    ctx.font = `700 21px ${fontFamily}`;
    ctx.fillText(`${fmtNum(totalQty)} รายการ`, width - padX, y);
    y += 34;
  }

  if (Number(token.discount_thb) > 0) {
    const disc = Number(token.discount_thb);
    ctx.font = `500 20px ${fontFamily}`;
    ctx.textAlign = "left";
    ctx.fillText("ยอดก่อนส่วนลด", padX, y);
    ctx.textAlign = "right";
    ctx.fillText(`฿${fmtNum(token.amount_thb + disc)}`, width - padX, y);
    y += 30;

    ctx.font = `700 20px ${fontFamily}`;
    ctx.textAlign = "left";
    ctx.fillText(
      `ส่วนลด${token.coupon_code ? ` (${token.coupon_code})` : ""}`,
      padX,
      y
    );
    ctx.textAlign = "right";
    ctx.fillText(`-฿${fmtNum(disc)}`, width - padX, y);
    y += 34;
  }

  ctx.font = `800 30px ${fontFamily}`;
  ctx.textAlign = "left";
  ctx.fillText("ยอดรวมสุทธิ", padX, y);
  ctx.textAlign = "right";
  ctx.fillText(`฿${fmtNum(token.amount_thb)}`, width - padX, y);
  y += 50;

  const boxH = qrSize + 158;
  ctx.save();
  ctx.strokeStyle = "#111111";
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 7]);
  drawRoundedRect(ctx, padX, y, innerW, boxH, 18);
  ctx.stroke();
  ctx.restore();

  let qy = y + 20;
  ctx.textAlign = "center";
  ctx.font = `800 26px ${fontFamily}`;
  ctx.fillText(`★ สแกนรับ +${fmtNum(token.points)} แต้ม ★`, width / 2, qy);
  qy += 36;

  ctx.font = `500 18px ${fontFamily}`;
  ctx.fillStyle = "#444444";
  ctx.fillText("สแกนผ่าน LINE (ทุก 20 บาท = 1 แต้ม)", width / 2, qy);
  ctx.fillStyle = "#111111";
  qy += 28;

  if (qrImg) {
    ctx.drawImage(qrImg, (width - qrSize) / 2, qy, qrSize, qrSize);
    qy += qrSize + 12;
  }

  ctx.font = `700 22px monospace`;
  const codeW = ctx.measureText(token.code).width + 36;
  ctx.strokeStyle = "#111111";
  ctx.lineWidth = 2;
  ctx.strokeRect((width - codeW) / 2, qy, codeW, 34);
  ctx.fillText(token.code, width / 2, qy + 6);
  qy += 44;

  ctx.font = `600 17px ${fontFamily}`;
  ctx.fillText(
    `ใช้ได้ 1 ครั้ง • หมดอายุ ${formatThaiUtc(token.expires_at)}`,
    width / 2,
    qy
  );

  y += boxH + 26;

  if (footerLines.length > 0) {
    drawDashedLine(ctx, padX, width - padX, y);
    y += 18;
    ctx.textAlign = "center";
    for (const line of footerLines) {
      ctx.font = `${line.bold ? "700" : "500"} 19px ${fontFamily}`;
      ctx.fillText(line.text, width / 2, y);
      y += 29;
    }
  }

  const finalH = Math.min(estHeight, y + 36);
  const out = document.createElement("canvas");
  out.width = width;
  out.height = finalH;
  const outCtx = out.getContext("2d");
  if (!outCtx) throw new Error("Canvas not supported");
  outCtx.fillStyle = "#FFFFFF";
  outCtx.fillRect(0, 0, width, finalH);
  outCtx.drawImage(canvas, 0, 0, width, finalH, 0, 0, width, finalH);

  return new Promise((resolve, reject) => {
    out.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("ไม่สามารถสร้างรูปใบเสร็จได้"));
    }, "image/png");
  });
}

export async function saveOrShareReceiptImage(
  token: IssuedLoyaltyToken,
  settings: LoyaltyReceiptSettings,
  preferShare = false
): Promise<"shared" | "downloaded"> {
  const blob = await renderReceiptPngBlob(token, settings);
  const safeName = (token.receipt_no || token.code).replace(
    /[^a-zA-Z0-9-_]/g,
    ""
  );
  const filename = `alt-cha-receipt-${safeName}.png`;

  if (preferShare && typeof navigator !== "undefined" && "share" in navigator) {
    const file = new File([blob], filename, { type: "image/png" });
    const nav = navigator as Navigator & {
      canShare?: (data: { files?: File[] }) => boolean;
    };
    if (!nav.canShare || nav.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: `ใบเสร็จ ${settings.shop_name}`,
          text: `ใบเสร็จรับเงินและ QR รับ +${token.points} แต้ม จาก ${settings.shop_name}`,
          files: [file],
        });
        return "shared";
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return "shared";
        }
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  return "downloaded";
}
