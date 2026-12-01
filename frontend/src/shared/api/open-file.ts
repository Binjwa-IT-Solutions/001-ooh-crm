import { api } from './client';

/**
 * Opens a protected file (e.g. /api/files/...) in a new tab.
 *
 * A plain <a href target="_blank"> can't send the login token, so the API
 * answers 401. Instead we fetch the file with the Authorization header and
 * open it as a local blob URL — the token never ends up in the URL.
 *
 * The tab is opened synchronously (inside the click) so popup blockers allow it.
 */
export async function openProtectedFile(url: string): Promise<void> {
  const tab = window.open('', '_blank');
  if (tab) {
    tab.document.title = 'Opening…';
    tab.document.body.style.fontFamily = 'sans-serif';
    tab.document.body.textContent = 'Opening file…';
  }

  try {
    const blob = await api.getBlob(url);
    const objectUrl = URL.createObjectURL(blob);
    if (tab) tab.location.href = objectUrl;
    else window.location.href = objectUrl; // popup blocked: open in this tab
    // Give the new tab time to load before releasing the blob
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  } catch (err) {
    if (tab) tab.close();
    alert(err instanceof Error ? `Could not open file: ${err.message}` : 'Could not open file.');
  }
}
