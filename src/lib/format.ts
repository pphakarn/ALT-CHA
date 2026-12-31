export function formatBaht(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return "฿0.00";
  return `฿${value.toLocaleString("th-TH", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatNumber(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return "0";
  return value.toLocaleString("th-TH", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatThaiDate(dateStr: string): string {
  if (!dateStr) return "-";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("th-TH", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatThaiDateTime(dateStr: string): string {
  if (!dateStr) return "-";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  const datePart = d.toLocaleDateString("th-TH", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  const timePart = d.toLocaleTimeString("th-TH", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${datePart} ${timePart}`;
}

const bkkDateFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Bangkok",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Returns today's date as YYYY-MM-DD in Asia/Bangkok (UTC+7). */
export function getBangkokTodayStr(date: Date = new Date()): string {
  return bkkDateFmt.format(date);
}

/** Returns the first day of the current month as YYYY-MM-01 in Asia/Bangkok. */
export function getBangkokFirstOfMonthStr(date: Date = new Date()): string {
  const today = getBangkokTodayStr(date);
  return `${today.slice(0, 7)}-01`;
}

/** Converts an ISO timestamp or YYYY-MM-DD string to YYYY-MM-DD in Asia/Bangkok. */
export function toBangkokDateStr(dateStr: string): string {
  if (!dateStr) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr.slice(0, 10);
  return bkkDateFmt.format(d);
}
