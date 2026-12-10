const form = document.querySelector('#access-form');
const password = document.querySelector('#password');
const button = form.querySelector('button');
const message = document.querySelector('#message');

function openStudy(result) {
  const url = new URL(location.href);
  const home = result.rootHome ? '/' : '/study/';
  const direct = url.pathname.startsWith('/study/') && url.pathname !== '/study/' ?
    url.pathname + url.search : home;
  const next = url.searchParams.get('next') || direct;
  let requested;
  try { requested = new URL(next, location.origin); }
  catch { requested = new URL(home, location.origin); }
  if (requested.origin !== location.origin ||
      (!result.rootHome && !requested.pathname.startsWith('/study/'))) {
    requested = new URL(home, location.origin);
  }
  requested.hash = url.hash;
  if (requested.href === url.href) location.reload();
  else location.replace(requested.href);
}

function listenForWorker() {
  if (navigator.serviceWorker.controller) return Promise.resolve(navigator.serviceWorker.controller);
  return new Promise(resolve => {
    navigator.serviceWorker.addEventListener('controllerchange', () => resolve(navigator.serviceWorker.controller), {once:true});
  });
}

function ask(worker, payload) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => { channel.port1.close(); reject(new Error('Timeout')); }, 15000);
    channel.port1.onmessage = event => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(event.data);
    };
    worker.postMessage(payload, [channel.port2]);
  });
}

async function setup() {
  await navigator.serviceWorker.register('/access-sw.js', { updateViaCache: 'none' });
  await navigator.serviceWorker.ready;
  await listenForWorker();
  const status = await ask(navigator.serviceWorker.controller, { type: 'status', rootHome: true });
  if (status === true || status?.allowed) {
    openStudy(status);
    return;
  }
  button.disabled = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    button.disabled = true;
    message.textContent = '';
    try {
      const result = await ask(navigator.serviceWorker.controller, { type: 'unlock', password: password.value, rootHome: true });
      if (result === true || result?.allowed) {
        password.value = '';
        openStudy(result);
        return;
      }
      message.textContent = 'Ο κωδικός δεν αναγνωρίστηκε.';
    } catch {
      message.textContent = 'Η είσοδος δεν ολοκληρώθηκε. Δοκίμασε ξανά.';
    }
    button.disabled = false;
    password.focus();
  });
}

form.addEventListener('submit', event => event.preventDefault());
setup().catch(() => { message.textContent = 'Η είσοδος δεν είναι διαθέσιμη σε αυτόν τον browser.'; });
