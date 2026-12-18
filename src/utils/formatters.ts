export function formatRupiah(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safeAmount);
}

export function formatWIB(input: Date | number | { toDate?: () => Date; seconds?: number } | undefined | null): string {
  if (!input) return '-';
  let date: Date;
  if (input instanceof Date) {
    date = input;
  } else if (typeof input === 'number') {
    date = new Date(input);
  } else if (typeof input === 'object' && typeof input.toDate === 'function') {
    date = input.toDate();
  } else if (typeof input === 'object' && typeof input.seconds === 'number') {
    date = new Date(input.seconds * 1000);
  } else {
    return '-';
  }

  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date) + ' WIB';
}

function getWibCalendarKey(ms: number): string {
  const wib = new Date(ms + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wib.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatWibLongDate(ms: number): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(ms));
}

function formatWibClock(ms: number): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ms));
}

export function formatShortWIB(ms: number | undefined | null): string {
  if (!ms || !Number.isFinite(ms)) return '-';
  const d = new Date(ms);
  const dayMonth = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
  }).format(d);
  return `${dayMonth} ${formatWibClock(ms)} WIB`;
}

export function formatScheduleRangeWIB(
  startAtMs?: number | null,
  endAtMs?: number | null
): string {
  const hasStart = typeof startAtMs === 'number' && Number.isFinite(startAtMs) && startAtMs > 0;
  const hasEnd = typeof endAtMs === 'number' && Number.isFinite(endAtMs) && endAtMs > 0;

  if (hasStart && hasEnd) {
    if (getWibCalendarKey(startAtMs) === getWibCalendarKey(endAtMs)) {
      return `${formatWibLongDate(startAtMs)} · ${formatWibClock(startAtMs)} – ${formatWibClock(endAtMs)} WIB`;
    }
    return `${formatWibLongDate(startAtMs)}, ${formatWibClock(startAtMs)} WIB – ${formatWibLongDate(endAtMs)}, ${formatWibClock(endAtMs)} WIB`;
  }

  if (hasStart) {
    return `Mulai ${formatWibLongDate(startAtMs)} · ${formatWibClock(startAtMs)} WIB`;
  }

  if (hasEnd) {
    return `Ditutup ${formatWibLongDate(endAtMs)} · ${formatWibClock(endAtMs)} WIB`;
  }

  return 'Terbuka Sepanjang Waktu';
}

export function syncAkbarScheduleDescription(
  description: string | undefined | null,
  startAtMs?: number | null,
  endAtMs?: number | null
): string {
  const text = description || '';
  if (!text) return '';
  const hasStart = typeof startAtMs === 'number' && Number.isFinite(startAtMs) && startAtMs > 0;
  const hasEnd = typeof endAtMs === 'number' && Number.isFinite(endAtMs) && endAtMs > 0;
  if (!hasStart && !hasEnd) return text;

  const isLegacyDec17 =
    (!hasStart || getWibCalendarKey(startAtMs) === '2026-12-17') &&
    (!hasEnd || getWibCalendarKey(endAtMs) === '2026-12-17');

  if (!isLegacyDec17 && /17\s+Desember\s+2026/i.test(text)) {
    const dynamicSchedule = formatScheduleRangeWIB(startAtMs, endAtMs);
    if (/17\s+Desember\s+2026\s+pukul\s+08\.00\s*[-–]\s*20\.00\s*WIB/i.test(text)) {
      return text.replace(
        /17\s+Desember\s+2026\s+pukul\s+08\.00\s*[-–]\s*20\.00\s*WIB/gi,
        dynamicSchedule
      );
    }
    return text.replace(/17\s+Desember\s+2026/gi, formatWibLongDate(hasStart ? startAtMs! : endAtMs!));
  }

  return text;
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return [hours, minutes, seconds].map((n) => String(n).padStart(2, '0')).join(':');
}

export function formatDurationID(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs} detik`;
  return `${mins} mnt ${secs} dtk`;
}

export function calculateDiscountPercent(normalPrice: number, promoPrice: number): number {
  if (!normalPrice || normalPrice <= promoPrice || promoPrice < 0) return 0;
  return Math.round(((normalPrice - promoPrice) / normalPrice) * 100);
}

export function formatCountdownLongID(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const hms = [hours, minutes, seconds].map((n) => String(n).padStart(2, '0')).join(':');
  return days > 0 ? `${days} hari ${hms}` : hms;
}

export function formatWibDateTimeInput(ms?: number | null): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const wibDate = new Date(ms + 7 * 60 * 60 * 1000);
  const y = wibDate.getUTCFullYear();
  const m = String(wibDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wibDate.getUTCDate()).padStart(2, '0');
  const hh = String(wibDate.getUTCHours()).padStart(2, '0');
  const mm = String(wibDate.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export function parseWibDateTimeInput(val: string): number | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(`${trimmed}:00+07:00`);
  return Number.isFinite(parsed) ? parsed : null;
}

export function generateInvoiceCode(): string {
  const now = new Date();
  const y = now.getFullYear().toString().slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.random().toString(36).substring(2, 7).toUpperCase();
  return `INV-ERKA-${y}${m}${d}-${rand}`;
}
