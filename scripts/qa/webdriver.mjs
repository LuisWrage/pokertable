/**
 * Minimal W3C WebDriver client for the WebKitGTK check (Playwright's WebKit build is not installed here).
 * Needs `webkit2gtk-driver` and `xvfb`:  xvfb-run -a -s "-screen 0 1920x1200x24" WebKitWebDriver --port=4444
 */
const DRIVER = process.env.WEBDRIVER ?? 'http://127.0.0.1:4444';
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';

async function call(method, url, body) {
  const res = await fetch(`${DRIVER}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json();
  if (json.value && json.value.error) throw new Error(`${json.value.error}: ${json.value.message}`);
  return json.value;
}

export async function openSession() {
  const caps = { capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary: process.env.WEBKIT_BROWSER ?? '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation'] } } } };
  const s = await call('POST', '/session', caps);
  const base = `/session/${s.sessionId}`;
  const api = {
    version: s.capabilities.browserVersion,
    goto: (url) => call('POST', `${base}/url`, { url }),
    js: (fn, ...args) => call('POST', `${base}/execute/sync`, { script: `return (${fn}).apply(null, arguments)`, args }),
    resize: (width, height) => call('POST', `${base}/window/rect`, { width, height }),
    shot: async (file) => { const fs = await import('node:fs'); const path = await import('node:path'); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(await call('GET', `${base}/screenshot`), 'base64')); return file; },
    find: async (css) => (await call('POST', `${base}/elements`, { using: 'css selector', value: css })).map((e) => e[ELEMENT]),
    click: (id) => call('POST', `${base}/element/${id}/click`, {}),
    type: (id, text) => call('POST', `${base}/element/${id}/value`, { text }),
    /** Click the first visible element matching `css` whose text contains `text`. */
    clickText: async (css, text) => {
      const ids = await api.find(css);
      for (const id of ids) {
        const t = await call('GET', `${base}/element/${id}/text`);
        const shown = await call('GET', `${base}/element/${id}/displayed`).catch(() => true);
        if (shown && (!text || t.includes(text))) { await api.click(id); return true; }
      }
      return false;
    },
    wait: async (fn, ms = 10000, ...args) => { const t0 = Date.now(); for (;;) { const v = await api.js(fn, ...args); if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 150)); } },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    close: () => call('DELETE', base),
  };
  return api;
}
