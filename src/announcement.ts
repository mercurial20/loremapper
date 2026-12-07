/**
 * The release announced to those who used Loremapper before it (the "What's new" dialog): shown
 * once after the update, not on a first visit. Bump it, and write the dialog's news, for the next.
 */
export const ANNOUNCEMENT = '1.5.0';
/** Settings key: the announcement last seen in this browser. */
export const ANNOUNCEMENT_KEY = 'announcementSeen';
/**
 * The release whose news is told quietly: a smaller release has cards of its own at the head of
 * the dialog, and the dialog is not opened for it; a dot on the top bar's button says there is
 * something new, until the dialog is opened. Bump it, and write the dialog's LATEST, for the next.
 */
export const NEWS_SINCE = '1.5.3';
/** Settings key: the quiet news last seen in this browser. */
export const NEWS_KEY = 'newsSeen';
