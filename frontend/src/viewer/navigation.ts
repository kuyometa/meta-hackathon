// Where the viewer page lives and where it may navigate (#58, #36). Pure, so it is
// testable without the native WebView module.

// A real origin (not about:blank) so blob: module URLs resolve on both platforms. It is
// http, not https: the page fetches live GLBs from the backend over http on the LAN
// (GET /api/v1/assets/{id}), which an https page would block as mixed content. The
// backend's CORS regex allows http://localhost.
export const VIEWER_BASE_URL = 'http://localhost/';

/** The page may only stay on its own document: no link or script can navigate it away. */
export function isAllowedViewerNavigation(url: string): boolean {
  return (
    url === VIEWER_BASE_URL ||
    url.startsWith('about:') ||
    url.startsWith('blob:') ||
    url.startsWith('data:')
  );
}
