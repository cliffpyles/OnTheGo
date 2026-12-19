/**
 * Adds a classic <script> for url. Scripts inserted with async=false download
 * in parallel but run in insertion order, so the wrapper runs before the
 * tools, and tabs follow the order of the tools parameter.
 */
export function loadScript(doc: Document, name: string, url: string, onError: () => void): HTMLScriptElement {
  const script = doc.createElement('script');
  script.src = url;
  script.async = false;
  script.setAttribute('data-onthego', name);
  script.addEventListener('error', onError);
  (doc.head || doc.documentElement).appendChild(script);
  return script;
}
