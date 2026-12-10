const prefix = '/study/';
const database = 'gestalt-access';
const sessionDays = 400;
let session;
let manifestPromise;

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

function catalog() {
  if (!manifestPromise) {
    manifestPromise = fetch('/payload/manifest.json', { cache: 'no-cache' })
      .then(response => {
        if (!response.ok) throw new Error('Missing publication');
        return response.json();
      })
      .catch(error => { manifestPromise = undefined; throw error; });
  }
  return manifestPromise;
}

function storedSession(value) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('session');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('session', value ? 'readwrite' : 'readonly');
      const store = tx.objectStore('session');
      const request = value ? store.put(value, 'current') : store.get('current');
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}

function decode64(value) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

async function decrypt(entry, key, path) {
  const response = await fetch('/payload/' + entry.file);
  if (!response.ok) throw new Error('Missing asset');
  return crypto.subtle.decrypt({
    name: 'AES-GCM', iv: decode64(entry.iv), additionalData: new TextEncoder().encode(path)
  }, key, await response.arrayBuffer());
}

async function currentSession(manifest) {
  const known = session || await storedSession().catch(() => undefined);
  return known?.salt === manifest.salt && known.expires > Date.now() ? known : undefined;
}

async function unlock(manifest, password) {
  if (typeof password !== 'string' || password.length > 256 || !password) return false;
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({
    name: 'PBKDF2', hash: 'SHA-256', salt: decode64(manifest.salt), iterations: manifest.iterations
  }, raw, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  try {
    await decrypt(manifest.files['index.html'], key, 'index.html');
  } catch {
    return false;
  }
  session = { key, salt: manifest.salt, expires: Date.now() + sessionDays * 86400000 };
  await storedSession(session).catch(() => {});
  return true;
}

self.addEventListener('message', event => {
  const { type, password, rootHome } = event.data || {};
  const port = event.ports[0];
  if (!port || (type !== 'status' && type !== 'unlock')) return;
  event.waitUntil((async () => {
    const manifest = await catalog();
    const allowed = type === 'status' ? Boolean(await currentSession(manifest)) : await unlock(manifest, password);
    port.postMessage(rootHome ? { allowed, rootHome: true } : allowed);
  })().catch(() => port.postMessage(false)));
});

async function serve(request, url) {
  const legacy = url.pathname.startsWith(prefix);
  if (url.pathname === '/study' || url.pathname === prefix) return Response.redirect(new URL('/', url), 302);
  const manifest = await catalog();
  const path = decodeURIComponent(url.pathname.slice(legacy ? prefix.length : 1)) || 'index.html';
  const entry = Object.hasOwn(manifest.files, path) ? manifest.files[path] : null;
  if (!entry) return legacy ? new Response(null, {status:404}) : fetch(request);
  const known = await currentSession(manifest);
  if (!known) {
    if (path === 'index.html' && !legacy) return fetch(request);
    if (request.mode !== 'navigate') return new Response(null, {status:401});
    const login = new URL('/', url);
    login.searchParams.set('next', url.pathname + url.search);
    return Response.redirect(login.href, 302);
  }
  const headers = {
    'Content-Type': entry.type,
    'Content-Length': String(entry.size),
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet, noimageindex'
  };
  if (request.method === 'HEAD') return new Response(null, {headers});
  const data = await decrypt(entry, known.key, path);
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('Range') || '');
  if (!range) return new Response(data, { headers });
  const from = Number(range[1]);
  const to = range[2] ? Math.min(Number(range[2]), data.byteLength - 1) : data.byteLength - 1;
  if (from > to) return new Response(null, {status:416, headers:{'Content-Range':'bytes */' + data.byteLength}});
  return new Response(data.slice(from,to + 1), { status: 206, headers: {
    ...headers, 'Content-Range': 'bytes ' + from + '-' + to + '/' + data.byteLength, 'Content-Length': String(to + 1 - from)
  } });
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/payload/') ||
      url.pathname === '/access.js' || url.pathname === '/access-sw.js' ||
      url.pathname === '/favicon.png' || url.pathname === '/robots.txt') return;
  event.respondWith(serve(event.request, url).catch(() => new Response('Το αρχείο δεν είναι διαθέσιμο.', {status:503})));
});

// Publication 1ebf25f731f1d80c795b1a282c8893d65a04967d827e5e837581f8b233ba1403
