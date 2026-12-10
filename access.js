const form = document.querySelector('#access-form');
const password = document.querySelector('#password');
const button = form.querySelector('button');
const message = document.querySelector('#message');

function destination() {
  const url = new URL(location.href);
  const direct = url.pathname.startsWith('/study/') ? url.pathname + url.search : '/study/';
  let requested;
  try { requested = new URL(url.searchParams.get('next') || direct, location.origin); }
  catch { return '/study/' + location.hash; }
  return requested.origin === location.origin && requested.pathname.startsWith('/study/') ?
    requested.pathname + requested.search + location.hash : '/study/' + location.hash;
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
  const worker = await listenForWorker();
  if (await ask(worker, { type: 'status' })) {
    location.replace(destination());
    return;
  }
  button.disabled = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    button.disabled = true;
    message.textContent = '';
    try {
      if (await ask(worker, { type: 'unlock', password: password.value })) {
        password.value = '';
        location.replace(destination());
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
