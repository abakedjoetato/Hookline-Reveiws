/**
 * Leaving for Stripe's payment page.
 *
 * Phones keep the page in memory when someone leaves it (the back/forward
 * cache). If they tap Back on Stripe's page, Safari and Chrome show the page
 * exactly as it was left: a spinner saying "Redirecting to payment" and
 * buttons that stay disabled. A note in sessionStorage tells the page to load
 * fresh when it comes back that way (see useFreshAfterCheckout).
 */
const KEY = "qt-left-for-checkout";

export function goToCheckout(url: string) {
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {
    /* private mode: the page just won't refresh itself */
  }
  window.location.assign(url);
}

/** Reloads a page that was restored from the back/forward cache after leaving for checkout */
export function reloadIfBackFromCheckout(event: PageTransitionEvent) {
  let left = false;
  try {
    left = sessionStorage.getItem(KEY) === "1";
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  if (event.persisted && left) window.location.reload();
}
