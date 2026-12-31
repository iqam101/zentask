/** The bridge the Android app adds to the page (android/ in this repo). Undefined in a normal browser. */
interface ZenApp { saveFile(name: string, type: string, base64: string): void }
export const native = (window as unknown as { ZenApp?: ZenApp }).ZenApp;

/** Browsers save files themselves; the Android app needs the bytes handed over. Returns false outside the app. */
export async function saveInApp(blob: Blob, name: string) {
  if (!native) return false;
  const uri = await new Promise<string>((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => bad(r.error);
    r.readAsDataURL(blob);
  });
  native.saveFile(name, blob.type || 'application/octet-stream', uri.slice(uri.indexOf(',') + 1));
  return true;
}
