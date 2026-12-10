// Telegram Mini App integration with graceful fallback in a plain browser.
export const tg = typeof window !== "undefined" ? window.Telegram?.WebApp : null;

export function initTelegram() {
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    tg.setHeaderColor?.("#0b1220");
    tg.setBackgroundColor?.("#0b1220");
  } catch {
    /* older clients: ignore */
  }
}

export function getInitData() {
  return tg?.initData || "";
}

export function getTelegramUser() {
  return tg?.initDataUnsafe?.user || null;
}

export function haptic(kind = "light") {
  try {
    tg?.HapticFeedback?.impactOccurred(kind);
  } catch {
    /* ignore */
  }
}
