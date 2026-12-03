/** Browser storage key prefix for the unfinished new listing on Post Property. */
export const DRAFT_PREFIX = 'nexus:new-listing';

/** Removes every saved unfinished listing in this browser (on logout). */
export function clearListingDrafts() {
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const k = window.localStorage.key(i);
      if (k && (k === DRAFT_PREFIX || k.startsWith(`${DRAFT_PREFIX}:`)))
        window.localStorage.removeItem(k);
    }
  } catch {
    /* storage unavailable */
  }
}
