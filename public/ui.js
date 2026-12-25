// Shared helpers: theme, animations, pop-ups, login, page switching.
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rs = n => '₹' + Math.round(n).toLocaleString('en-IN');
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off */ } };

async function api(url, body) {
  const r = await fetch('/api/' + url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { toast(data.error || 'Something went wrong'); throw new Error(data.error); }
  return data;
}
function toast(msg) {
  $$('.toast').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 3200);
}
function modal(html) {
  closeModal();
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card"><div class="row between"><span></span><button class="icon" aria-label="Close">✕</button></div>${html}</div>`;
  m.onclick = e => { if (e.target === m || e.target.closest('.icon')) closeModal(); };
  document.body.append(m); return m;
}
const closeModal = () => $('.modal')?.remove();
function confetti() {
  for (let i = 0; i < 90; i++) {
    const c = document.createElement('i'); c.className = 'confetti';
    c.style.cssText = `left:${Math.random() * 100}vw;background:hsl(${Math.random() * 360} 90% 60%);animation-duration:${2 + Math.random() * 2}s;animation-delay:${Math.random() * .6}s`;
    document.body.append(c); setTimeout(() => c.remove(), 5000);
  }
}
const watcher = new IntersectionObserver(es => es.filter(e => e.isIntersecting).forEach((e, i) => {
  setTimeout(() => e.target.classList.add('in'), i * 60); watcher.unobserve(e.target);
}), { threshold: .04 });
function animate(root = document) {
  $$('.reveal:not(.in)', root).forEach(el => watcher.observe(el));
  $$('[data-count]', root).forEach(el => {
    const end = +el.dataset.count, t0 = performance.now(); el.removeAttribute('data-count');
    (function step(t) { const k = Math.max(0, Math.min(1, (t - t0) / 1100)); el.textContent = Math.round(end * (1 - (1 - k) ** 3)).toLocaleString('en-IN'); if (k < 1) requestAnimationFrame(step); })(t0);
  });
}
function setTheme(t) { document.documentElement.dataset.theme = t; keep('theme', t); }
setTheme(load('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

let me = null;
// pages = {name: {label, render(element), hidden(), role}}
function startApp({ name, icon, pages, auth = true, demo = '' }) {
  const header = document.createElement('header'), main = document.createElement('main');
  document.body.append(header, main);
  const route = async () => {
    closeModal();
    let id = location.hash.slice(1); if (!pages[id]) id = Object.keys(pages)[0];
    header.innerHTML = `<a class="logo" href="#"><i>${icon}</i>${name}</a><nav>${Object.entries(pages)
      .filter(([, p]) => !p.role || me?.role === p.role)
      .map(([k, p]) => `<a href="#${k}" class="${k === id ? 'on' : ''}">${p.label}</a>`).join('')}</nav>
      ${auth ? `<button class="btn small ghost" id="who">${me ? 'Logout ' + esc(me.name.split(' ')[0]) : 'Sign in'}</button>` : ''}
      <button class="icon" id="theme" aria-label="Light or dark">◐</button>`;
    $('#theme').onclick = () => { setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); };
    if (auth) $('#who').onclick = async () => { if (!me) return signIn(); await api('logout', {}); me = null; route(); };
    const view = document.createElement('div'); view.className = 'view'; main.replaceChildren(view);
    const page = pages[id];
    if (page.role && me?.role !== page.role) view.innerHTML = '<div class="card">Sign in with the right account to see this page.</div>';
    else await page.render(view);
    animate(view);
  };
  window.signIn = (register = false) => {
    const m = modal(`<form class="form"><h2>${register ? 'Create account' : 'Welcome back'}</h2>
      ${register ? '<input name="name" placeholder="Your name" required>' : ''}<input name="email" type="email" placeholder="Email" required>
      <input name="password" type="password" placeholder="Password" minlength="6" required><button class="btn">${register ? 'Sign up' : 'Sign in'}</button>
      <a href="javascript:void 0" class="tag">${register ? 'I already have an account' : 'Create a new account'}</a>
      ${register ? '' : `<p class="muted">${demo}</p>`}</form>`);
    $('a', m).onclick = () => signIn(!register);
    $('form', m).onsubmit = async e => { e.preventDefault(); me = await api(register ? 'register' : 'login', Object.fromEntries(new FormData(e.target))); toast('Hello, ' + me.name); route(); };
  };
  window.refresh = route;
  window.onhashchange = route;
  (auth ? api('me').then(r => { me = r.user; }) : Promise.resolve()).then(route);
}
const mustSignIn = () => { if (me) return false; signIn(); return true; };
const formData = f => Object.fromEntries(new FormData(f));
