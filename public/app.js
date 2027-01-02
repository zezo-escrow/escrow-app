'use strict';

const state = {
  me: null,
  feePct: 5,
  view: 'home',
  authMode: 'login',
  offers: [],
  orders: [],
  order: null,
  messages: [],
  sendingChat: false,
  orderMethod: null,
  currency: 'all',
  sort: 'newest',
  usdEgp: 50,
  pub: null,
  selectedOffer: null,
  query: '',
  kind: 'all',
  server: null,
  alerts: { pending: 0, orders: [] },
  servers: [],
  adminServers: [],
  renameServer: null,
  adminUsers: [],
  stats: null,
  favorites: [],
  favoriteIds: [],
  notifOn: false,
  seenStatus: {},
  warnFor: null,
  deleteFor: null,
  noteFor: null,
  notices: [],
  photo: null,
  payments: [],
  vodafone: '',
  binance: '',
  editing: null,
  removePhoto: false,
  lang: 'ar',
  theme: 'dark',
  item: 'all',
  newItem: 'silk',
  goldUnit: 'b',
  error: '',
  busy: false,
  transferForm: false,
  transferError: '',
  transferSending: false,
  referral: null,
  prices: null,
  priceServer: null,
  twofa: null,
  twofaRec: null,
  paySettings: null,
  login2fa: null,
  middleId: null,
};

const STATUS_STEPS = [
  { key: 'requested', label: 'طلب جديد، مستني السلك' },
  { key: 'silk', label: 'السلك محجوز عند الوسيط' },
  { key: 'paid', label: 'الفلوس اتأكدت' },
  { key: 'done', label: 'تم التسليم' },
];
const STATUS_LABEL = { requested: 'طلب جديد', silk: 'السلك محجوز', paid: 'الدفع اتأكد', done: 'تم التسليم', canceled: 'ملغي', disputed: 'نزاع مفتوح' };
const NEXT = { requested: 'silk', silk: 'paid', paid: 'done' };
const NEXT_LABEL = { silk: 'استلمت السلك في اللعبة', paid: 'الفلوس اتأكدت', done: 'سلّمت السلك للمشتري' };

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
let pollTimer = null;

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (value) => `${Number(value).toLocaleString('en-US')} ${state.lang === 'ar' ? 'ج.م' : 'EGP'}`;
const PAY_LABEL = { vodafone: 'فودافون كاش', binance: 'بينانس' };
const CUR_OF = { vodafone: 'EGP', binance: 'USD' };
const moneyIn = (value, cur) => {
  const n = Number(value) || 0;
  if (cur === 'USD') return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${state.lang === 'ar' ? 'ج.م' : 'EGP'}`;
};
const unitFor = (offer, cur) => (cur === 'USD' ? Number(offer.unitPriceUsd || 0) : unitOf(offer));
const payBadges = (list) => (list && list.length
  ? `<div class="pay-badges">${list.map((m) => `<span class="pay-badge">${PAY_LABEL[m] || m}</span>`).join('')}</div>`
  : '');
const silk = (value) => `${Number(value).toLocaleString('en-US')} ${state.lang === 'ar' ? 'سلك' : 'silk'}`;
// الأصناف: السلك بالـ1k، والجولد بالـ1b. كمية الجولد بتتخزن بالمليون (100m = 100، 1b = 1000).
const itemOf = (value) => (value === 'gold' ? 'gold' : 'silk');
const itemLabel = (item) => (itemOf(item) === 'gold' ? (state.lang === 'ar' ? 'جولد' : 'gold') : (state.lang === 'ar' ? 'سلك' : 'silk'));
const perLabel = (item) => (itemOf(item) === 'gold' ? '1b' : '1k');
const qtyStep = (item) => 100;
const qtyText = (item, value, withUnit = true) => {
  const n = Number(value) || 0;
  if (itemOf(item) === 'gold') {
    const txt = n < 1000
      ? `${n.toLocaleString('en-US')}m`
      : `${(Math.round(n / 10) / 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}b`;
    return withUnit ? `${txt} ${itemLabel('gold')}` : txt;
  }
  return withUnit ? `${n.toLocaleString('en-US')} ${itemLabel('silk')}` : n.toLocaleString('en-US');
};
const localeOf = () => (state.lang === 'ar' ? 'ar-EG' : state.lang === 'tr' ? 'tr-TR' : 'en-GB');
const dayOf = (iso) => new Intl.DateTimeFormat(localeOf(), { day: 'numeric', month: 'long' }).format(new Date(iso));
const kindLabel = (kind, item) => (kind === 'buy' ? `بيشتري ${itemLabel(item)}` : `بيبيع ${itemLabel(item)}`);

function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  const l = state.lang || 'ar';
  const unit = (n, ar, en, tr) => (l === 'ar' ? `قبل ${n} ${ar}` : l === 'tr' ? `${n} ${tr} önce` : `${n} ${en} ago`);
  if (minutes < 1) return l === 'ar' ? 'دلوقتي' : l === 'tr' ? 'şimdi' : 'just now';
  if (minutes < 60) return unit(minutes, 'دقيقة', 'min', 'dk');
  const hours = Math.round(minutes / 60);
  if (hours < 24) return unit(hours, 'ساعة', 'h', 'sa');
  const days = Math.round(hours / 24);
  if (days < 30) return unit(days, 'يوم', 'd', 'g');
  return dayOf(iso);
}


/* ===== اللغة والثيم ===== */
let APP_VERSION = '';

const LANGS = [
  { key: 'ar', label: 'العربي' },
  { key: 'en', label: 'English' },
  { key: 'tr', label: 'Türkçe' },
];
const THEMES = [
  { key: 'dark', label: 'غامق' },
  { key: 'light', label: 'فاتح' },
];

const PERM_CAPS = {
  full: ['orders', 'ads', 'settings', 'accounts', 'accounts_admin', 'support'],
  full_nodel: ['orders', 'ads', 'settings', 'accounts', 'support'],
  middle: ['orders'],
  support: ['accounts', 'support'],
};
const PERM_LABELS = {
  full: 'صلاحية كاملة',
  full_nodel: 'كاملة بدون حذف الحسابات',
  middle: 'وساطة فقط',
  support: 'دعم فني',
};
function myPerm() {
  const me = state.me;
  if (!me || me.role !== 'middle') return null;
  return PERM_CAPS[me.perm] ? me.perm : 'full';
}
function canDo(cap) {
  const p = myPerm();
  return !!p && (PERM_CAPS[p] || []).includes(cap);
}

function dict() {
  return (window.I18N && window.I18N[state.lang]) || null;
}

function translateText(raw) {
  const table = dict();
  if (!table || state.lang === 'ar') return raw;
  const text = String(raw);
  const trimmed = text.trim();
  if (!trimmed) return raw;
  if (table[trimmed]) return text.replace(trimmed, table[trimmed]);
  // ممنوع استبدال كلمات جوه جملة: بيطلع نص مخلوط نص عربي ونص إنجليزي.
  // الترجمة بتحصل للنص الكامل بس (أو لسطر قصير من غير علامات ترقيم).
  if (trimmed.length > 32 || /[،.؟!;:]/.test(trimmed)) return raw;
  let out = text;
  const keys = Object.keys(table)
    .filter((k) => k.length >= 3 && out.includes(k))
    .sort((a, b) => b.length - a.length);
  if (!keys.length) return raw;
  for (const key of keys) {
    const safe = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^\\u0600-\\u06FF])${safe}(?=[^\\u0600-\\u06FF]|$)`, 'g');
    out = out.replace(re, (match, before) => before + table[key]);
  }
  return out;
}

function applyI18nDom(root) {
  if (!root) return;
  if (state.lang === 'ar') return;
  const table = dict();
  if (!table) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const next = translateText(node.nodeValue);
    if (next !== node.nodeValue) node.nodeValue = next;
  }
  root.querySelectorAll('[placeholder],[aria-label],[title]').forEach((el) => {
    for (const attr of ['placeholder', 'aria-label', 'title']) {
      const value = el.getAttribute(attr);
      if (!value) continue;
      const next = translateText(value);
      if (next !== value) el.setAttribute(attr, next);
    }
  });
}

// عنوان الصفحة ووصفها بيتغيروا مع التنقل، عشان التاب والمشاركة يبقوا صح.
const VIEW_SEO = {
  home: ['Sro Market · وساطة سلك وجولد في سيرفرات سيلك رود', 'اشتري وبيع سلك وجولد في سيرفرات سيلك رود بأمان مع وساطة Sro Market. عمولة 5% بس.'],
  offers: ['سوق السلك والجولد · أسعار سيرفرات سيلك رود · Sro Market', 'كل إعلانات السلك والجولد على سيرفرات سيلك رود في مكان واحد، بأسعار محدثة ووساطة مضمونة.'],
  faq: ['أسئلة شائعة عن الوساطة · Sro Market', 'إزاي الوساطة بتشتغل، العمولة كام، وإيه اللي يحصل لو حصل خلاف على أوردر.'],
  about: ['عن Sro Market · وساطة سيرفرات سيلك رود', 'تطبيق وساطة لسيرفرات سيلك رود: السلك والفلوس بيتقفلوا عند الوسيط لحد ما الصفقة تخلص.'],
  agreement: ['اتفاقية الاستخدام · Sro Market', 'شروط استخدام Sro Market ومسؤوليات البايع والمشتري والوسيط.'],
  reviews: ['تقييمات المستخدمين · Sro Market', 'تقييمات اللي اشتروا وباعوا على Sro Market.'],
  stats: ['أرقام السوق · Sro Market', 'أرقام السوق: عدد السيرفرات والإعلانات والصفقات.'],
  auth: ['تسجيل الدخول · Sro Market', 'ادخل على حسابك في Sro Market.'],
};

function setPageSeo() {
  try {
    const item = VIEW_SEO[state.view];
    if (!item) return;
    if (document.title !== item[0]) document.title = item[0];
    const tag = document.querySelector('meta[name="description"]');
    if (tag && tag.getAttribute('content') !== item[1]) tag.setAttribute('content', item[1]);
  } catch (error) {
  }
}

function applyChrome() {
  const l = state.lang || 'ar';
  document.documentElement.lang = l;
  document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
  document.body.dataset.theme = state.theme || 'dark';
}

async function savePrefs(patch) {
  if (patch.lang) state.lang = patch.lang;
  if (patch.theme) state.theme = patch.theme;
  try { localStorage.setItem('sm.lang', state.lang); localStorage.setItem('sm.theme', state.theme); } catch {}
  applyChrome();
  render();
  if (!state.me) return;
  try {
    const { user } = await api('/api/prefs', { method: 'POST', body: patch });
    state.me = { ...state.me, ...user };
  } catch (error) {
    toast(error.message || 'حصل خطأ، جرب تاني.');
  }
}

function toast(text) {
  text = translateText(text);
  toastEl.textContent = text;
  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), 2600);
}

async function api(path, { method = 'GET', body, timeoutMs = 15000 } = {}) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res;
  try {
    const devTok = state.deviceToken || (function () {
      try { return window.localStorage.getItem('sro_device') || ''; } catch (error) { return ''; }
    })();
    res = await fetch(path, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(devTok ? { authorization: `Bearer ${devTok}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      signal: controller ? controller.signal : undefined,
    });
  } catch (error) {
    // الشبكة وقعت أو السيرفر مش راد: بنقولها صريحة بدل ما الشاشة تفضل سودا.
    const offline = new Error('مفيش اتصال بالسيرفر. اتأكد من النت وجرّب تاني.');
    offline.network = true;
    throw offline;
  } finally {
    if (timer) clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'حصل خطأ، جرب تاني.');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

const TABS = [
  { view: 'home', label: 'الرئيسية', icon: 'home' },
  { view: 'how', label: 'الشرح', icon: 'book' },
  { view: 'offers', label: 'الإعلانات', icon: 'list' },
  { view: 'servers', label: 'السيرفرات', icon: 'server' },
  { view: 'menu', label: 'القائمة', icon: 'menu' },
];

const ICONS = {
  home: '<path d="M4 11 12 4l8 7"/><path d="M6 10v9h12v-9"/>',
  book: '<path d="M5 5h6a3 3 0 0 1 3 3v11a2 2 0 0 0-2-2H5z"/><path d="M19 5h-5"/>',
  list: '<path d="M8 6h11"/><path d="M8 12h11"/><path d="M8 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
  server: '<rect x="4" y="5" width="16" height="6" rx="2"/><rect x="4" y="13" width="16" height="6" rx="2"/><path d="M8 8h.01M8 16h.01"/>',
  menu: '<path d="M5 7h14"/><path d="M5 12h14"/><path d="M5 17h14"/>',
};

function tabbar() {
  return `<nav class="tabbar" aria-label="أقسام التطبيق">${TABS.map((tab) => `
    <button class="tab ${state.view === tab.view ? 'is-active' : ''}" data-go="${tab.view}" aria-label="${tab.label}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[tab.icon]}</svg>
      <span>${tab.label}</span>
      ${tab.view === 'menu' && state.alerts.pending ? `<span class="tab-badge">${state.alerts.pending}</span>` : ''}
    </button>`).join('')}</nav>`;
}

// شريط التنقل العلوي اتشال: نفس الأقسام موجودة دايمًا في الشريط السفلي.
function chips() {
  return '';
}

const MENU_ICONS = {
  heart: '<path d="M12 20s-7-4.4-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.6-7 9-7 9Z"/>',
  doc: '<path d="M7 4h7l4 4v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z"/><path d="M14 4v4h4M9 13h6M9 17h6"/>',
  user: '<circle cx="12" cy="9" r="3.2"/><path d="M5 20c1.2-3.4 3.7-5 7-5s5.8 1.6 7 5"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14h2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.2c-.8.5-1.2 1-1.2 1.9"/><path d="M12 17h.01"/>',
  star: '<path d="m12 4 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 9.7l5.4-.8Z"/>',
  bell: '<path d="M6 9a6 6 0 1 1 12 0c0 4 1.4 5.4 2 6H4c.6-.6 2-2 2-6Z"/><path d="M10 18a2 2 0 0 0 4 0"/>',
  back: '<path d="M9 5l7 7-7 7"/>',
  server: '<rect x="4" y="5" width="16" height="6" rx="2"/><rect x="4" y="13" width="16" height="6" rx="2"/><path d="M8 8h.01M8 16h.01"/>',
};

function menuIcon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MENU_ICONS[name] || ''}</svg>`;
}

const TAB_VIEWS = ['home', 'how', 'offers', 'servers', 'menu'];

function header() {
  const name = state.me?.name || '';
  const initial = name ? name.trim().charAt(0).toUpperCase() : 'ز';
  const unread = Number(state.alerts?.notices || 0);
  const bell = state.me
    ? `<button class="iconbtn bell" data-go="notices" aria-label="الإشعارات">${menuIcon('bell')}${unread > 0 ? `<span class="tab-badge">${unread > 9 ? '9+' : unread}</span>` : ''}</button>`
    : '<span></span>';
  const backBtn = `<button class="iconbtn" data-back="1" aria-label="رجوع">${menuIcon('back')}</button>`;
  const left = TAB_VIEWS.includes(state.view) ? bell : backBtn;
  const avatarHtml = state.me?.photoUrl
    ? `<img class="avatar avatar-img" src="${esc(state.me.photoUrl)}" alt="" />`
    : `<span class="avatar">${esc(initial)}</span>`;
  return `<header class="topbar">
    ${left}
    <span class="brand" aria-label="Sro Market">
      <img class="brand-mark" src="/logo-mark.png" width="26" height="26" alt="" />
      <span class="brand-word"><b>SRO</b><i>MARKET</i></span>
    </span>
    <div class="who">
      ${state.me ? `<span class="who-name">${esc(name)}</span>${avatarHtml}` : '<button class="chip" data-go="auth">دخول / حساب جديد</button>'}
    </div>
  </header>`;
}

function menuRow(go, icon, title, sub) {
  return `<button class="row-item" data-go="${go}">
    <span class="row-icon">${menuIcon(icon)}</span>
    <span class="row-body"><span class="row-title">${title}</span><span class="row-sub">${esc(sub || '')}</span></span>
    <span class="row-chevron">‹</span>
  </button>`;
}

function authView() {
  if (state.login2fa) {
    return `<div class="auth">
      <h3 style="text-align:center;margin:6px 0 10px">كود التحقق بخطوتين</h3>
      <p class="muted" style="text-align:center">افتح تطبيق المصادقة على موبايلك واكتب الكود المكوّن من 6 أرقام.</p>
      <p class="info-note" style="text-align:center">لو التطبيق ضاع منك، اكتب واحد من أكواد الاسترجاع اللي حفظتها بدل الكود.</p>
      <form id="twofaForm">
        <div class="field"><label for="twofaCode">الكود</label>
          <input id="twofaCode" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" dir="ltr" placeholder="000000" required /></div>
        ${state.login2fa.error ? `<p class="error">${esc(state.login2fa.error)}</p>` : ''}
        <div class="actions"><button class="btn primary" type="submit">دخول</button></div>
      </form>
      <div class="actions"><button class="btn ghost" type="button" data-cancel-2fa="1">رجوع</button></div>
    </div>`;
  }
  const isLogin = state.authMode === 'login';
  const google = state.googleClientId;
  return `<div class="auth">
    <div class="auth-brand" aria-label="Sro Market">
      <img class="brand-mark" src="/logo-mark.png" width="26" height="26" alt="" />
      <span class="brand-word"><b>SRO</b><i>MARKET</i></span>
    </div>
    <p class="muted" style="text-align:center">سجل حسابك عشان تنشر إعلانك، وتتابع معاملاتك، وتكلم البايع والمشتري والوسيط في نفس الأوردر.</p>
    <div class="seg" style="margin-top:18px">
      <button class="${isLogin ? 'on' : ''}" data-auth="login">تسجيل دخول</button>
      <button class="${isLogin ? '' : 'on'}" data-auth="register">حساب جديد</button>
    </div>
    ${isLogin && state.signupStage === 'forgot' ? `<div class="code-box">
      <h3 style="text-align:center;margin:6px 0 10px">نسيت الباسورد</h3>
      <p class="muted" style="text-align:center">اكتب إيميل حسابك وهنبعتلك لينك تحط منه باسورد جديد. اللينك صالح ساعة.</p>
      <form id="forgotForm">
        <div class="field"><label for="femail">الإيميل</label>
          <input id="femail" name="femail" type="email" inputmode="email" autocomplete="email" required /></div>
        ${state.error ? `<p class="error">${esc(state.error)}</p>` : ''}
        <div class="actions"><button class="btn primary" type="submit" ${state.busy ? 'disabled' : ''}>ابعت اللينك</button></div>
      </form>
      <div class="actions"><button class="btn ghost" type="button" data-auth="login">رجوع للدخول</button></div>
      ${state.forgotSent ? '<p class="info-note" style="text-align:center">لو الإيميل ده متسجل عندنا، بعتنالك لينك. بص في الوارد والسبام.</p>' : ''}
    </div>` : ''}
    ${!isLogin && state.signupStage === 'verify' ? `<div class="code-box">
      <h3 style="text-align:center;margin:6px 0 10px">اتأكد من إيميلك</h3>
      <p class="muted" style="text-align:center">بعتنا لينك تأكيد على <bdi>${esc(state.signupEmail || '')}</bdi>. افتح الإيميل واضغط على اللينك، وبعد كده سجل دخول عادي.</p>
      <p class="info-note" style="text-align:center">مش هتقدر تنشر إعلان أو تطلب أوردر قبل ما تأكد الإيميل.</p>
      <div class="actions"><button class="btn primary" type="button" data-resend-verify-public="1" ${state.busy ? 'disabled' : ''}>ابعت اللينك تاني</button></div>
      <div class="actions"><button class="btn ghost" type="button" data-auth="login">عندي حساب — سجل دخول</button></div>
      ${state.verifySent ? '<p class="info-note" style="text-align:center">بعتنا لينك جديد على نفس الإيميل.</p>' : ''}
    </div>` : ''}
    ${!isLogin && !google && state.emailSignup && state.signupStage === 'code' ? `<div class="code-box">
      <p class="muted" style="text-align:center">بعتنا كود 6 أرقام على <bdi>${esc(state.signupEmail || '')}</bdi>. اكتبه هنا.</p>
      <form id="codeForm">
        <div class="field"><label for="code">كود التفعيل</label>
          <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" dir="ltr" required />
        </div>
        ${state.error ? `<p class="error">${esc(state.error)}</p>` : ''}
        <div class="actions"><button class="btn primary" type="submit" ${state.busy ? 'disabled' : ''}>أكّد الحساب</button></div>
      </form>
      <div class="actions">
        <button class="btn" type="button" data-resend-code="1" ${state.busy ? 'disabled' : ''}>ابعت الكود تاني</button>
        <button class="btn ghost" type="button" data-signup-edit="1">غيّر الإيميل</button>
      </div>
      ${state.codeSent ? `<p class="info-note" style="text-align:center">الكود صالح 15 دقيقة.</p>` : ''}
    </div>` : ''}
    ${!isLogin && google && !state.emailSignup ? `<label class="agree-check">
      <input type="checkbox" id="agree" name="agree" ${state.agreeTicked ? 'checked' : ''} />
      <span>أوافق على <button type="button" class="linklike" data-go="agreement">اتفاقية الاستخدام</button>، وبايع ومشتري كل معاملة موافقين عليها.</span>
    </label>
    <p class="info-note g-note" id="gNote">سجل بحساب جوجل، أو بالإيميل والكود تحت.</p>
    <a class="gbtn-own ${state.agreeTicked ? '' : 'locked'}" href="/auth/google/start"><span class="gicon" aria-hidden="true">G</span>المتابعة بحساب جوجل</a>` : ''}
    ${(!isLogin && !state.emailSignup && google) || (!isLogin && state.emailSignup && state.signupStage === 'code') || state.signupStage === 'verify' || (isLogin && state.signupStage === 'forgot') ? '' : `<form id="authForm">
      ${isLogin
        ? `<div class="field">
        <label for="name">الإيميل أو الرقم أو الاسم</label>
        <input id="name" name="name" autocomplete="username" required />
      </div>`
        : state.emailSignup
        ? `<div class="field">
        <label for="email">الإيميل</label>
        <input id="email" name="email" type="email" inputmode="email" autocomplete="email" placeholder="name@gmail.com" dir="ltr" required />
        <p class="info-note">هيبعتلك كود تفعيل على الإيميل ده، والحساب مش هيتفتح غير لما تكتب الكود.</p>
      </div>
      <div class="field">
        <label for="name">اسمك في اللعبة (اختياري)</label>
        <input id="name" name="name" autocomplete="nickname" placeholder="لو سيبته فاضي هنسميك بإيميلك" />
      </div>`
        : `<div class="field">
        <label for="phone">رقم الموبايل</label>
        <input id="phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="01xxxxxxxxx" required />
      </div>
      <div class="field">
        <label for="name">اسمك في اللعبة (اختياري)</label>
        <input id="name" name="name" autocomplete="nickname" placeholder="لو سيبته فاضي هنسميك بلاعب وآخر 4 أرقام" />
      </div>`}
      <div class="field">
        <label for="password">الباسورد</label>
        <input id="password" name="password" type="password" autocomplete="${isLogin ? 'current-password' : 'new-password'}" required />
      </div>
      ${isLogin ? '<div class="actions" style="justify-content:flex-end"><button class="linklike" type="button" data-forgot-password="1">نسيت الباسورد؟</button></div>' : ''}
      ${isLogin ? '' : `<label class="agree-check">
        <input type="checkbox" id="agree" name="agree" ${state.agreeTicked ? 'checked' : ''} />
        <span>أوافق على <button type="button" class="linklike" data-go="agreement">اتفاقية الاستخدام</button>، وبايع ومشتري كل معاملة موافقين عليها.</span>
      </label>`}
      ${state.error ? `<p class="error">${esc(state.error)}</p>` : ''}
      ${state.verifyEmail ? `<div class="verify-login">
        <p class="muted">التأكيد بيتبعت على <bdi dir="ltr">${esc(state.verifyEmail)}</bdi>. لو مش لاقي الرسالة، شوف السبام أو ابعت اللينك تاني.</p>
        <button class="btn small" type="button" data-resend-verify-public="1" ${state.busy ? 'disabled' : ''}>ابعت لينك التأكيد تاني</button>
      </div>` : ''}
      <div class="actions">
        <button class="btn primary" type="submit" ${state.busy ? 'disabled' : ''}>${isLogin ? 'دخول' : 'إنشاء الحساب'}</button>
      </div>
    </form>
    ${google && !(!isLogin && !state.emailSignup) ? `<div class="or-line"><span>أو</span></div>
    <a class="gbtn-own" href="/auth/google/start"><span class="gicon" aria-hidden="true">G</span>المتابعة بحساب جوجل</a>
    <p class="info-note" style="text-align:center">بضغطك على المتابعة بجوجل انت موافق على اتفاقية الاستخدام.</p>` : ''}`}
    <p class="muted">أول حساب بيتعمل بيبقى الوسيط المسؤول عن التطبيق.</p>
    <div class="actions"><button class="btn" data-go="home">رجوع للسوق</button></div>
  </div>`;
}

function thumb(offer) {
  return offer.photoUrl
    ? `<span class="thumb"><img src="${esc(offer.photoUrl)}" alt="صورة الإعلان" loading="lazy" /></span>`
    : `<span class="thumb ph" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="m5 17 5-4 3 2 3-3 3 3"/></svg></span>`;
}

function orderCur(offer) {
  const methods = offer.payments || [];
  const pick = state.orderMethod && methods.includes(state.orderMethod) ? state.orderMethod : (methods[0] || 'vodafone');
  return CUR_OF[pick] || 'EGP';
}

function orderMethod(offer) {
  const methods = offer.payments || [];
  return state.orderMethod && methods.includes(state.orderMethod) ? state.orderMethod : (methods[0] || 'vodafone');
}

function availableOf(offer) {
  return offer.remaining == null ? offer.amount : offer.remaining;
}

function unitOf(offer) {
  if (offer.unitPrice != null) return offer.unitPrice;
  return Math.round((offer.price / offer.amount) * 1000);
}

function orderUnitOf(item) {
  if (itemOf(item) !== 'gold') return 'u';
  return state.orderUnit === 'm' ? 'm' : 'b';
}

function qtyToAmount(item, value, unit) {
  const n = Number(value);
  if (!Number.isFinite(n)) return NaN;
  if (itemOf(item) === 'gold') return Math.round(n * (unit === 'm' ? 1 : 1000));
  return Math.round(n);
}

function amountToQty(item, amount, unit) {
  if (!amount) return '';
  if (itemOf(item) === 'gold') return String(unit === 'm' ? amount : Math.round(amount / 10) / 100);
  return String(Math.round(amount));
}

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
function normalizePhone(raw) {
  let d = String(raw == null ? '' : raw)
    .replace(/[٠-٩]/g, (c) => String(AR_DIGITS.indexOf(c)))
    .replace(/[\s\-()]/g, '');
  if (d.startsWith('+20')) d = '0' + d.slice(3);
  else if (d.startsWith('0020')) d = '0' + d.slice(4);
  else if (d.startsWith('20') && d.length === 12) d = '0' + d.slice(2);
  return d;
}
function isEgMobile(d) { return /^01[0125]\d{8}$/.test(d); }
function contactLooksNumeric(v) {
  const t = String(v == null ? '' : v).trim();
  return !!t && /^[+\d\s\-()٠-٩]+$/.test(t);
}

function orderQtyValue(item, available) {
  const amount = Number(state.orderQty || 0);
  if (!amount || amount > available) return '';
  return amountToQty(item, amount, orderUnitOf(item));
}

function kOf(qty) {
  return `${Math.round(qty / 1000).toLocaleString('en-US')}k`;
}

function presenceText(lastSeen) {
  if (!lastSeen) return '';
  const t = new Date(lastSeen).getTime();
  if (!Number.isFinite(t)) return '';
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins <= 5) return 'متصل الآن';
  return `آخر ظهور ${timeAgo(lastSeen)}`;
}

function presenceDot(lastSeen) {
  const t = lastSeen ? new Date(lastSeen).getTime() : 0;
  const online = t && Date.now() - t <= 5 * 60000;
  return `<span class="presence ${online ? 'on' : ''}"><i></i>${presenceText(lastSeen)}</span>`;
}

function listingCard(offer) {
  const available = availableOf(offer);
  const unit = unitOf(offer);
  const partial = available < offer.amount;
  return `<button class="listing" data-offer="${offer.id}">
    ${thumb(offer)}
    <span class="listing-body">
      <span class="listing-amount">${qtyText(offer.item, available)}${itemOf(offer.item) === 'gold' ? '<span class="item-tag">جولد</span>' : ''}</span>
      <span class="listing-price">${(offer.payments || []).length
        ? (offer.payments || []).map((m) => `<bdi class="price-chunk">${moneyIn(unitFor(offer, CUR_OF[m]), CUR_OF[m])}<span class="per-k"> / ${perLabel(offer.item)}</span></bdi>`).join(' <span class="price-sep">·</span> ')
        : `<bdi class="price-chunk">${money(unit)}<span class="per-k"> / ${perLabel(offer.item)}</span></bdi>`}</span>
      <span class="listing-meta">${esc(offer.server)} · ${esc(kindLabel(offer.kind, offer.item))}</span>
      ${payBadges(offer.payments)}
      <span class="listing-meta seller-line">${offer.sellerPhoto ? `<img class="mini-avatar" src="${esc(offer.sellerPhoto)}" alt="" />` : ''}${partial ? `متبقي من ${qtyText(offer.item, offer.amount, false)} · ` : ''}${esc(offer.seller)} · ${esc(timeAgo(offer.createdAt))}</span>
      ${offer.sellerLastSeen ? `<span class="listing-meta">${presenceDot(offer.sellerLastSeen)}</span>` : ''}
    </span>
  </button>`;
}

function adsLabel(n) {
  if (n === 1) return 'إعلان واحد';
  if (n === 2) return 'إعلانين';
  if (n <= 10) return `${n} إعلانات`;
  return `${n} إعلان`;
}

function matches(offer) {
  if (offer.paused) return false;
  if (offer.soldOut || availableOf(offer) <= 0) return false;
  if (state.kind !== 'all' && offer.kind !== state.kind) return false;
  if (state.item && state.item !== 'all' && itemOf(offer.item) !== state.item) return false;
  const cur = state.currency || 'all';
  if (cur !== 'all') {
    const need = cur === 'USD' ? 'binance' : 'vodafone';
    if (!(offer.payments || []).includes(need)) return false;
  }
  if (state.server && offer.server !== state.server) return false;
  const query = state.query.trim().toLowerCase();
  if (!query) return true;
  return [offer.server, offer.seller, String(offer.amount), String(offer.price), offer.contact]
    .join(' ').toLowerCase().includes(query);
}

function filterBar() {
  const servers = [...new Set(state.offers.map((o) => o.server))];
  return `<div class="filters">
    <button class="fchip ${state.item === 'all' ? 'on' : ''}" data-filter-item="all">كل الأصناف</button>
    <button class="fchip ${state.item === 'silk' ? 'on' : ''}" data-filter-item="silk">سلك</button>
    <button class="fchip ${state.item === 'gold' ? 'on' : ''}" data-filter-item="gold">جولد</button>
    <button class="fchip ${state.kind === 'all' ? 'on' : ''}" data-filter-kind="all">بيع وشراء</button>
    <button class="fchip ${state.kind === 'sell' ? 'on' : ''}" data-filter-kind="sell">بيع</button>
    <button class="fchip ${state.kind === 'buy' ? 'on' : ''}" data-filter-kind="buy">شراء</button>
    ${servers.map((server) => `<button class="fchip ${state.server === server ? 'on' : ''}" data-filter-server="${esc(server)}">${esc(server)}</button>`).join('')}
  </div>`;
}

// سعر الألف بالدولار: بنقارن بيه بين إعلان بالجنيه وإعلان بالدولار.
function priceInUsd(offer) {
  const usd = Number(offer.unitPriceUsd || 0);
  if (usd > 0) return usd;
  const egp = Number(unitOf(offer) || 0);
  const rate = Number(state.usdEgp) > 0 ? Number(state.usdEgp) : 50;
  return egp > 0 ? egp / rate : Number.MAX_SAFE_INTEGER;
}

const SORTS = [
  { key: 'newest', label: 'الأحدث' },
  { key: 'price_asc', label: 'أقل سعر' },
  { key: 'amount_desc', label: 'الكمية' },
];

function sortOffers(items) {
  const list = [...items];
  if (state.sort === 'price_asc') {
    list.sort((a, b) => priceInUsd(a) - priceInUsd(b) || b.id - a.id);
  } else if (state.sort === 'amount_desc') {
    list.sort((a, b) => (availableOf(b) - availableOf(a)) || b.id - a.id);
  } else {
    list.sort((a, b) => b.id - a.id);
  }
  return list;
}

function sortBar() {
  return `<div class="sort-bar" role="group" aria-label="ترتيب الإعلانات">
    <span class="sort-label">ترتيب</span>
    ${SORTS.map((item) => `<button type="button" class="sort-chip ${(state.sort || 'newest') === item.key ? 'on' : ''}" data-sort="${item.key}">${item.label}</button>`).join('')}
  </div>`;
}

function listBlock() {
  const items = sortOffers(state.offers.filter(matches));
  return `${filterBar()}
    ${sortBar()}
    <p class="result-count">${adsLabel(items.length)}</p>
    <div class="listings">${items.length ? items.map(listingCard).join('') : `<p class="muted">${state.offers.length ? 'مفيش إعلانات مطابقة. جرب كلمة تانية أو غيّر الفلتر.' : 'مفيش إعلانات لسه. انشر إعلانك وابدا الوساطة.'}</p>`}</div>`;
}

function searchBlock() {
  return `<div class="search">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m16 16 4 4"/></svg>
    <input id="searchInput" type="search" placeholder="دور على سيرفر أو سعر أو بايع" value="${esc(state.query)}" />
  </div>
  <div class="cur-filter" role="group" aria-label="العملة">
    ${[['all', 'الكل'], ['EGP', 'بالجنيه'], ['USD', 'بالدولار']].map(([key, label]) => `<button type="button" class="cur-chip ${(state.currency || 'all') === key ? 'on' : ''}" data-cur="${key}">${label}</button>`).join('')}
  </div>`;
}

function fab() {
  return `<button class="fab center" data-go="new" aria-label="أضف إعلان">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
    <span>أضف إعلان</span>
  </button>`;
}


function homeInfo() {
  const fee = state.feePct || 5;
  const servers = (state.servers || []).slice(0, 8);
  return `${emailVerifyBanner()}${pushPromptBlock()}<section class="hero">
    <h2 class="hero-title">اول تطبيق وساطة لسيرفرات سيلك رود</h2>
    <p class="hero-text">السلك بيتقفل عند الوسيط، والفلوس بتتقفل عنده كمان، ومحدش بيستلم حقه غير لما التاني يخلّص. الوسيط بياخد عمولة ${fee}% بس على كل أوردر.</p>
    <div class="hero-stats">
      <div class="hero-stat"><b>${fee}%</b><span>العمولة</span></div>
      <div class="hero-stat"><b>٤</b><span>خطوات</span></div>
      <div class="hero-stat"><b>${servers.length || 8}</b><span>سيرفرات</span></div>
    </div>
    ${proofRow()}
  </section>
  ${contactBlock()}


  <section class="app-dl">
    <img class="app-dl-icon" src="/logo-mark.png" alt="Sro Market" />
    <div class="app-dl-body">
      <div class="app-dl-head"><b>حمّل تطبيق Sro Market</b><span class="app-dl-ver">v${APP_VERSION}</span></div>
      <p class="app-dl-line">اول تطبيق وساطة لسيرفرات سيلك رود</p>
      <p class="app-dl-note">أندرويد: نزّل ملف APK وثبّته. آيفون: افتح الموقع من سفاري واختار «إضافة إلى الشاشة الرئيسية». <a href="/download" data-link style="color:inherit;text-decoration:underline">طريقة التحميل والتثبيت</a></p>
    </div>
    <a class="btn primary app-dl-btn" href="/sromarket.apk" download>تحميل التطبيق</a>
  </section>

  <section class="info-card">
    <h3 class="info-title">إزاي الأوردر بيمشي</h3>
    <ol class="steps">
      <li><b>١</b><span>اختار إعلان بيع أو شراء من السوق، أو انشر إعلانك انت.</span></li>
      <li><b>٢</b><span>افتح أوردر وحدد الكمية، وسعر الألف بيتحسب لوحده قبل ما تأكد.</span></li>
      <li><b>٣</b><span>الوسيط بيستلم السلك من البايع والفلوس من الشاري، والاتنين بيتطمنوا من الشات.</span></li>
      <li><b>٤</b><span>الوسيط بيسلّم السلك للشاري والفلوس للبايع، والأوردر بيتقفل.</span></li>
    </ol>
  </section>

  <section class="info-card">
    <h3 class="info-title">العمولة بتتخصم من مين؟</h3>
    <p class="info-line"><b>العمولة بتتخصم من اللي بيستلم الفلوس</b>، مش من اللي بيدفع. اللي بيستلم الفلوس دايمًا هو اللي بيسلّم السلك، والمشتري بيدفع المبلغ اللي شافه في الأوردر بالظبط.</p>
    <ol class="steps">
      <li><b>١</b><span>عندك إعلان بيع سلك؟ اللي هيشتري منك بيدفع، وانت بتستلم بعد خصم العمولة.</span></li>
      <li><b>٢</b><span>عندك إعلان شراء سلك؟ انت اللي بتدفع، والعمولة بتتخصم من اللي بيبيعلك السلك.</span></li>
      <li><b>٣</b><span>داخل تشتري من إعلان حد تاني؟ انت بتدفع، والعمولة على صاحب الإعلان.</span></li>
      <li><b>٤</b><span>داخل تبيع لحد عنده إعلان شراء؟ الفلوس توصلك انت ناقصة العمولة.</span></li>
    </ol>
    <p class="info-note">العمولة بتتحسب وقت فتح الأوردر وبتفضل ثابتة عليه، والمشتري مش بيدفع أي زيادة عليها.</p>
  </section>

  <section class="info-card">
    <h3 class="info-title">أسعار السيرفرات</h3>
    <p class="info-line">أرخص سعر معروض في كل سيرفر، وتاريخ الأسعار يوم بيوم.</p>
    <div class="actions"><button class="btn ghost" data-go="prices">شوف أسعار السيرفرات</button></div>
  </section>

  <section class="info-card">
    <h3 class="info-title">سيرفرات بنشتغل عليها</h3>
    <div class="srv-chips">${servers.map((name) => `<span class="srv-chip">${esc(name)}</span>`).join('')}</div>
    <p class="info-note">سيرفرك مش في الليستة؟ كلّم الوسيط من صفحة المساعدة والدعم ونضيفه.</p>
  </section>

  <section class="info-card">
    <h3 class="info-title">التواصل والتعامل</h3>
    <p class="info-line">كل أوردر فيه شات خاص بالبايع والشاري والوسيط، وكل خطوة بتتسجل فيه، فمش محتاج تبعت بياناتك على الخاص.</p>
    <p class="info-line">لو عندك سؤال قبل ما تبدأ: القائمة ← المساعدة والدعم، والوسيط بيرد عليك من هناك.</p>
    <p class="info-line">ممنوع تحوّل فلوس أو تسلّم سلك بره الأوردر، الوسيط مش بيضمن أي اتفاق بره التطبيق.</p>
  </section>`;
}

function homeView() {
  const open = state.orders.filter((o) => o.status !== 'done' && o.status !== 'canceled');
  return `${header()}
    ${state.me?.role === 'middle' && state.alerts.pending ? `<button class="alert-card" data-go="myorders">
      <span class="alert-dot" aria-hidden="true"></span>
      <span class="alert-text">عندك ${state.alerts.pending} أوردر مستني وساطتك</span>
      <span class="alert-cta">افتح</span>
    </button>` : ''}
    ${state.me && (state.alerts.requests || 0) > 0 ? `<button class="alert-card" data-go="myorders">
      <span class="alert-dot" aria-hidden="true"></span>
      <span class="alert-text">عندك ${state.alerts.requests} طلب مستني موافقتك</span>
      <span class="alert-cta">افتح</span>
    </button>` : ''}
    ${homeInfo()}
    <h2 class="sr-title">السوق</h2>
    ${searchBlock()}
    ${open.length ? `<button class="strip" data-go="orders">
        <span>عندك ${open.length} أوردر مفتوح</span>
        <span class="strip-cta">تابع</span>
      </button>` : ''}
    <div id="listBlock">${listBlock()}</div>
    ${fab()}`;
}

function offersView() {
  return `${header()}${chips()}
    <h2 class="sr-title">كل الإعلانات</h2>
    ${searchBlock()}
    <div id="listBlock">${listBlock()}</div>
    ${fab()}`;
}

function updateList() {
  const block = document.getElementById('listBlock');
  if (block) block.innerHTML = listBlock();
}

function serversView() {
  const known = [...new Set([...state.servers, ...state.offers.map((o) => o.server)])].filter(Boolean);
  return `${header()}${chips()}
    <h2>السيرفرات اللي هنتعامل فيها</h2>
    <p>السيرفرات اللي الوساطة شغالة عليها دلوقتي.</p>
    ${state.me?.role === 'middle' ? '<div class="actions"><button class="btn" data-go="adminservers">إدارة السيرفرات</button></div>' : ''}
    ${known.length
      ? known.map((name) => {
        const count = state.offers.filter((o) => o.server === name).length;
        return `<button class="card" data-filter-server-jump="${esc(name)}">
          <span class="row"><span class="title">${esc(name)}</span><span class="status">${adsLabel(count)}</span></span>
          <span class="meta">${count ? 'شغال عليه إعلانات' : 'متاح للوساطة'}</span>
        </button>`;
      }).join('')
      : `<div class="empty">
          <span class="empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="4" y="5" width="16" height="6" rx="2"/><rect x="4" y="13" width="16" height="6" rx="2"/><path d="M8 8h.01M8 16h.01"/></svg>
          </span>
          <p class="empty-title">مفيش سيرفرات مضافة لسه</p>
          <p class="muted">أسماء السيرفرات هتتضاف قريب، وبعدها أي إعلان جديد يختار منها.</p>
        </div>`}`;
}

let adminServersSeq = 0;

async function loadAdminServers(opts) {
  if (!state.me || state.me.role !== 'middle') { state.adminServers = []; return; }
  const seq = ++adminServersSeq;
  try {
    const res = await api('/api/admin/servers');
    if (seq !== adminServersSeq && !(opts && opts.force)) return;
    state.adminServers = res.servers || [];
  } catch {
    if (seq === adminServersSeq || (opts && opts.force)) state.adminServers = [];
  }
}

let adminUsersSeq = 0;

async function loadAdminUsers(opts) {
  if (!state.me || state.me.role !== 'middle') { state.adminUsers = []; return; }
  const seq = ++adminUsersSeq;
  try {
    const res = await api('/api/admin/users');
    // رد قديم وصل متأخر مايكتبش فوق الأحدث؛ إلا لو التحديث ده هو الأحدث فعلًا
    if (seq !== adminUsersSeq && !(opts && opts.force)) return;
    state.adminUsers = res.users || [];
  } catch {
    if (seq === adminUsersSeq || (opts && opts.force)) state.adminUsers = [];
  }
}

function adminUsersView() {
  const list = state.adminUsers || [];
  const rows = list.map((u) => {
    const isAdmin = u.role === 'middle';
    const flags = [
      u.suspended ? '<span class="flag danger">موقوف</span>' : '',
      u.blockedAds ? '<span class="flag">ممنوع من الإعلانات</span>' : '',
      u.warnCount ? `<span class="flag warn">${u.warnCount} تحذير</span>` : '',
    ].join('');
    const warnForm = state.warnFor === u.id
      ? `<form class="admin-inline" data-warn-form="${u.id}">
          <textarea name="body" maxlength="400" rows="3" placeholder="اكتب التحذير اللي هيوصل للحساب"></textarea>
          <div class="admin-inline-actions">
            <button class="btn small primary" type="submit">ابعت التحذير</button>
            <button class="btn small ghost" type="button" data-cancel-warn="1">إلغاء</button>
          </div>
        </form>`
      : '';
    const noteForm = state.noteFor === u.id
      ? `<form class="admin-inline" data-note-form="${u.id}">
          <input name="note" maxlength="300" value="${esc(u.note || '')}" placeholder="ملاحظة داخلية للمسؤول بس" />
          <div class="admin-inline-actions">
            <button class="btn small primary" type="submit">احفظ الملاحظة</button>
            <button class="btn small ghost" type="button" data-cancel-note="1">إلغاء</button>
          </div>
        </form>`
      : '';
    return `<div class="acct-row${u.suspended ? ' is-suspended' : ''}">
        <div class="acct-head">
          <span class="avatar small">${esc((u.name || '?').trim().charAt(0).toUpperCase())}</span>
          <div class="acct-main">
            <b>${esc(u.name)}${isAdmin ? ` <span class="acct-role">${esc(PERM_LABELS[u.perm] || PERM_LABELS.full)}</span>` : ''}</b>
            <span class="muted">${u.ads} إعلان · ${u.orders} أوردر</span>
          </div>
        </div>
        ${flags ? `<div class="acct-flags">${flags}</div>` : ''}
        ${u.note ? `<p class="acct-note">ملاحظتك: ${esc(u.note)}</p>` : ''}
        ${warnForm}${noteForm}
        ${state.deleteFor === u.id ? `<form class="admin-inline danger-box" data-delete-form="${u.id}">
          <p class="danger-note">مسح الحساب نهائي: بياناته وإعلاناته بتتمسح، وباسوردده بيتبطل، والإيميل والرقم بيرجعوا فاضيين فينفع يتعمل حساب جديد بيهم. اكتب اسم الحساب (${esc(u.name)}) عشان نأكد.</p>
          <input name="confirm" placeholder="اكتب اسم الحساب هنا" autocomplete="off" required />
          <div class="admin-inline-actions">
            <button class="btn small danger" type="submit">امسح الحساب نهائي</button>
            <button class="btn small ghost" type="button" data-cancel-delete="1">إلغاء</button>
          </div>
        </form>` : ''}
        ${isAdmin && canDo('accounts_admin') ? `<div class="perm-pick">
          <span class="perm-label">صلاحية الحساب</span>
          <div class="seg small perm-seg">
            ${['full', 'full_nodel', 'middle', 'support'].map((p) => `<button type="button" class="${(u.perm || 'full') === p ? 'on' : ''}" data-set-perm="${p}" data-perm-user="${u.id}">${esc(PERM_LABELS[p])}</button>`).join('')}
          </div>
          ${u.id !== state.me?.id ? `<button class="btn small ghost" data-remove-admin="${u.id}">شيل صلاحية المسؤول</button>` : ''}
        </div>` : ''}
        ${isAdmin ? '' : `<div class="acct-actions">
          <button class="btn small" data-warn-user="${u.id}">تحذير</button>
          <button class="btn small" data-block-user="${u.id}" data-blocked="${u.blockedAds ? '1' : '0'}">${u.blockedAds ? 'اسمح بالإعلانات' : 'منع الإعلانات'}</button>
          <button class="btn small danger" data-suspend-user="${u.id}" data-suspended="${u.suspended ? '1' : '0'}">${u.suspended ? 'رجّعه' : 'وقف الحساب'}</button>
          <button class="btn small ghost" data-make-middle="${u.id}">خليه وسيط</button>
          <button class="btn small ghost" data-note-user="${u.id}">ملاحظة</button>
          <button class="btn small ghost" data-delete-user="${u.id}">امسح الحساب</button>
          ${u.warnCount ? `<button class="btn small ghost" data-clear-warns="${u.id}">مسح التحذيرات</button>` : ''}
        </div>`}
      </div>`;
  }).join('');

  return `${header()}
    <h2>إدارة الحسابات</h2>
    <p class="muted">من هنا تتابع كل حساب: تبعتله تحذير، تمنعه من تنزيل إعلانات، أو توقف حسابه خالص. التحذير بيوصل للحساب في الرئيسية وفي شات المساعدة والدعم.</p>
    <p class="info-note">«خليه وسيط» بيدي الحساب صلاحية تحريك خطوات الأوردر بس. لو انت مش موجود، الوسيط التاني بيقدر يكمل الأوردرات، والأوردرات الجديدة بتتوزع على اللي عليه أقل شغل.</p>
    ${list.length ? `<div class="acct-list">${rows}</div>` : '<p class="muted">مفيش حسابات لسه.</p>'}
  `;
}

async function loadAdminStats() {
  if (!state.me || state.me.role !== 'middle') { state.stats = null; return; }
  try {
    state.stats = await api('/api/admin/stats');
  } catch {
    state.stats = null;
  }
}

function moneyBoth(amount, cur) {
  const n = Number(amount) || 0;
  if (cur === 'USD') return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  return `${n.toLocaleString('en-US')} ج.م`;
}

function adminStatsView() {
  const st = state.stats;
  if (!st) return `${header()}<h2>أرقام التطبيق</h2><p class="muted">بيتحمّل…</p>`;
  const done = (st.byStatus || []).find((x) => x.status === 'done');
  const all = (st.byStatus || []).reduce((sum, x) => sum + x.count, 0);
  const egp = (st.money || []).find((m) => m.currency !== 'USD') || { orders: 0, volume: 0, fee: 0 };
  const usd = (st.money || []).find((m) => m.currency === 'USD') || { orders: 0, volume: 0, fee: 0 };
  const avg = st.avgMinutes == null ? '—' : (st.avgMinutes >= 60 ? `${Math.round(st.avgMinutes / 60)} ساعة` : `${st.avgMinutes} دقيقة`);
  return `${header()}
    <h2>أرقام التطبيق</h2>
    <p class="muted">كل الأرقام من الأوردرات الحقيقية. التداول والعمولة بيتحسبوا على الأوردرات اللي تمت بس.</p>
    <div class="stat-grid">
      <div class="stat-card"><b>${all}</b><span>إجمالي الأوردرات</span></div>
      <div class="stat-card"><b>${done ? done.count : 0}</b><span>أوردرات تمت</span></div>
      <div class="stat-card"><b>${moneyBoth(egp.volume, 'EGP')}</b><span>تداول بالجنيه</span></div>
      <div class="stat-card"><b>${moneyBoth(usd.volume, 'USD')}</b><span>تداول بالدولار</span></div>
      <div class="stat-card"><b>${moneyBoth(egp.fee, 'EGP')}</b><span>عمولتك بالجنيه</span></div>
      <div class="stat-card"><b>${moneyBoth(usd.fee, 'USD')}</b><span>عمولتك بالدولار</span></div>
      <div class="stat-card"><b>${avg}</b><span>متوسط وقت التسليم</span></div>
    </div>

    <h3>حسب السيرفر</h3>
    ${(st.byServer || []).length ? `<div class="table-wrap"><table class="stat-table">
      <thead><tr><th>السيرفر</th><th>أوردرات</th><th>تمت</th><th>تداول</th><th>عمولة</th></tr></thead>
      <tbody>${st.byServer.map((r) => `<tr><td>${esc(r.server)}</td><td>${r.orders}</td><td>${r.done}</td><td>${r.volume.toLocaleString('en-US')}</td><td>${r.fee.toLocaleString('en-US')}</td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="muted">مفيش أوردرات لسه.</p>'}

    <h3>أكتر بايعة اشتغلت</h3>
    ${(st.topSellers || []).length ? `<div class="table-wrap"><table class="stat-table">
      <thead><tr><th>الحساب</th><th>صفقات تمت</th><th>تداول</th></tr></thead>
      <tbody>${st.topSellers.map((r) => `<tr><td>${esc(r.name)}</td><td>${r.deals}</td><td>${r.volume.toLocaleString('en-US')}</td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="muted">لسه مفيش صفقات مكتملة.</p>'}

    <section class="info-card">
      <h3 class="info-title">سعر الدولار للمقارنة</h3>
      <p class="info-note">بيستخدم في ترتيب الإعلانات "أقل سعر" لما تبقى فيه إعلانات بالجنيه وإعلانات بالدولار.</p>
      <div class="field"><label for="usdEgp">الدولار = كام جنيه</label><input id="usdEgp" inputmode="numeric" value="${st.usdEgp}" /></div>
      <div class="actions"><button class="btn primary" data-save-rate="1">احفظ سعر الدولار</button></div>
    </section>

    <section class="info-card">
      <h3 class="info-title">التواصل مع الوسيط</h3>
      <p class="info-note">اللي تكتبه هنا بيظهر على الرئيسية وصفحة المساعدة وصفحة كل أوردر. سيب أي خانة فاضية وخلاص.</p>
      <div class="field"><label for="supHoursFrom">ساعات العمل — من</label><input id="supHoursFrom" type="time" value="${esc(((state.pub && state.pub.supportHours) || '').split('-')[0] || '13:00')}" /></div>
      <div class="field"><label for="supHoursTo">ساعات العمل — لـ</label><input id="supHoursTo" type="time" value="${esc(((state.pub && state.pub.supportHours) || '').split('-')[1] || '22:00')}" /></div>
      <p class="info-note">التوقيت بتوقيت مصر (القاهرة). الزائر من بره مصر هيشوفها محوّلة لتوقيته هو كمان.</p>
      <div class="field"><label for="supDiscord">لينك دعوة الديسكورد</label><input id="supDiscord" dir="ltr" maxlength="200" placeholder="https://discord.gg/xxxx" value="${esc((state.pub && state.pub.supportDiscord) || '')}" /></div>
      <div class="actions"><button class="btn primary" data-save-contact="1">احفظ بيانات التواصل</button></div>
    </section>

    <div class="actions">
      <a class="btn" href="/api/admin/export" download>نزّل كل الأوردرات CSV</a>
    </div>
  `;
}

function adminServersView() {
  const list = state.adminServers || [];
  const rows = list.map((s) => (state.renameServer === s.name
    ? `<form class="srv-admin-row editing" data-rename-server-form="${esc(s.name)}">
        <input name="name" value="${esc(s.name)}" maxlength="40" required />
        <button class="btn small primary" type="submit">احفظ</button>
        <button class="btn small ghost" type="button" data-cancel-rename="1">إلغاء</button>
      </form>`
    : `<div class="srv-admin-row${s.hidden ? ' is-hidden' : ''}">
        <div class="srv-admin-main">
          <b>${esc(s.name)}</b>
          <span class="muted">${s.ads ? `${s.ads} إعلان` : 'مفيش إعلانات'}${s.hidden ? ' · مخفي' : ''}</span>
        </div>
        <div class="srv-admin-actions">
          <button class="btn small" data-rename-server="${esc(s.name)}">تعديل</button>
          <button class="btn small" data-hide-server="${esc(s.name)}" data-hidden="${s.hidden ? '1' : '0'}">${s.hidden ? 'أظهر' : 'خفّي'}</button>
          <button class="btn small danger" data-remove-server="${esc(s.name)}">امسح</button>
        </div>
      </div>`)).join('');

  return `${header()}
    <h2>إدارة السيرفرات</h2>
    <p class="muted">أي تغيير هنا بيظهر فورًا في لستة السيرفرات اللي المستخدمين بيختاروا منها.</p>
    <form id="addServerForm" class="info-card">
      <h3 class="info-title">ضيف سيرفر</h3>
      <div class="field"><label for="newServerName">اسم السيرفر</label><input id="newServerName" name="name" maxlength="40" placeholder="اسم السيرفر زي ما هو في اللعبة" required /></div>
      <div class="actions"><button class="btn primary" type="submit">ضيف السيرفر</button></div>
    </form>
    <h3>السيرفرات (${list.length})</h3>
    ${list.length ? `<div class="srv-admin">${rows}</div>` : '<p class="muted">مفيش سيرفرات لسه. ضيف أول واحد من الفورم فوق.</p>'}
  `;
}

function needsAgreement() {
  return !!(state.me && (!state.me.agreedAt || state.needAgreement));
}

async function acceptAgreement() {
  try {
    const { agreedAt } = await api('/api/agree', { method: 'POST' });
    if (state.me) state.me.agreedAt = agreedAt || new Date().toISOString();
    state.needAgreement = false;
    toast('تم تسجيل موافقتك على الاتفاقية.');
    return true;
  } catch (error) {
    toast(error.message || 'حصل خطأ، جرب تاني.');
    return false;
  }
}

async function submitOrder(last) {
  await api('/api/orders', { method: 'POST', body: { offerId: last.offerId, amount: last.amount, method: last.method } });
  await loadAll();
  await loadRequests();
  toast('الطلب اتبعت لصاحب الإعلان، ومستني موافقته.');
  go('myorders');
}

async function decideRequest(id, accept) {
  try {
    const res = await api(`/api/requests/${id}/${accept ? 'accept' : 'reject'}`, { method: 'POST', body: {} });
    await loadRequests();
    await loadAll();
    toast(accept ? 'تمت الموافقة، والوسيط بدأ الأوردر.' : 'تم رفض الطلب.');
    if (accept && res.order) {
      state.order = res.order;
      state.messages = [];
  state.chatPhoto = null;
      go('order');
      await refreshMessages();
      return;
    }
  } catch (error) {
    if (error.data && error.data.needAgreement) {
      state.needAgreement = true;
      render();
      return;
    }
    toast(error.message || 'حصل خطأ، جرب تاني.');
  }
  render();
}

function agreementView() {
  const fee = state.feePct || 5;
  return `${header()}${chips()}
    <h2>اتفاقية الاستخدام</h2>
    <p>استخدامك لـ Sro Market معناه إنك موافق على الاتفاقية دي. البايع والمشتري في أي معاملة بيتسجل إنهم موافقين عليها، ومحدش بيقدر يفتح أوردر ولا يوافق على طلب غير لما يكون موافق عليها.</p>

    <h3>١. دور التطبيق</h3>
    <p>التطبيق وسيط بس: بيقفل السلك عند الوسيط والفلوس عند الوسيط، ومحدش بيستلم حقه غير لما الطرف التاني يخلّص. الوسيط مش مالك للسلك ومش طرف في البيع والشراء.</p>

    <h3>٢. موافقة البايع والمشتري</h3>
    <p>أي معاملة بتحصل جوه التطبيق، البايع والمشتري الاتنين موافقين على الاتفاقية دي وعلى الكمية والسعر اللي في الأوردر. الموافقة بتتسجل على الأوردر نفسه، والطرفين بيشوفوا إن التاني وافق.</p>

    <h3>٣. التعامل بره الوسيط أو بره التطبيق</h3>
    <p><b>أي معاملة بتتم خارج الوسيط أو خارج التطبيق، احنا غير مسؤولين عنها نهائيًا.</b> لو حوّلت فلوس أو سلّمت سلك لواحد بره الأوردر، أو اتفقتوا على حاجة في الخاص، التطبيق مش بيضمن حاجة منها ومش مسؤول عن أي خسارة تحصل فيها.</p>

    <h3>٤. العمولة</h3>
    <p>العمولة ${fee} بالميّة وبتتخصم من اللي بيستلم الفلوس، وبتتحسب وقت فتح الأوردر وبتفضل ثابتة عليه.</p>

    <h3>٥. ترتيب الأوردر</h3>
    <p>طلب جديد ← السلك محجوز ← الدفع اتأكد ← تم التسليم. الوسيط هو اللي بيحرك الخطوات، والكود اللي في الأوردر هو اللي بيتقال في الشات.</p>

    <h3>٦. الإلغاء</h3>
    <p>لو الأوردر اتلغى قبل التسليم، السلك يرجع للبايع والفلوس ترجع للمشتري.</p>

    <h3>٧. الحساب والبيانات</h3>
    <p>انت مسؤول عن رقم الموبايل والباسورد بتوعك وعن أي كلام تكتبه في الشات. بيانات الاستلام (فودافون كاش أو بينانس) بيشوفها الوسيط المسؤول بس، عشان يحوّل الفلوس.</p>

    <h3>٨. المخالفات</h3>
    <p>أي مخالفة أو حظر جوه اللعبة مسؤولية اللاعب نفسه، والتطبيق مش مسؤول عنها. وأي محاولة نصب أو تحايل بتعرّض الحساب للإيقاف.</p>

    <p class="info-note">الكلام ده مكتوب بلغة بسيطة عشان يكون واضح لكل الناس، ومش استشارة قانونية.</p>
    <div class="actions">
      <button class="btn primary" data-go="home">فهمت، رجوع للسوق</button>
    </div>`;
}

function howView() {
  return `${header()}${chips()}
    <h2>شرح طريقة البيع والشراء</h2>
    <p>الشغل كله بيمشي في أوردر واحد بكود، والأوردر ده بيجمع تلاتة: البايع، المشتري، والوسيط. كل خطوة بتتعلّم على الأوردر عشان الكل يشوفها.</p>

    <h3>اللي بيعمل البايع</h3>
    <ol class="steps">
      <li class="done"><span class="dot"></span><span>ينشر إعلان: بيع أو شراء، السيرفر، كمية السلك، السعر الكلي، ووسيلة تواصل.</span></li>
      <li class="done"><span class="dot"></span><span>يستنى الطرف التاني يفتح أوردر على إعلانه.</span></li>
      <li class="done"><span class="dot"></span><span>يسلّم السلك للوسيط جوه اللعبة على اسمه، ويقول الكود في الشات.</span></li>
      <li class="done"><span class="dot"></span><span>يستنى الوسيط يأكد الدفع والتسليم، ويستلم فلوسه بعد خصم العمولة.</span></li>
    </ol>

    <h3>اللي بيعمل المشتري</h3>
    <ol class="steps">
      <li class="done"><span class="dot"></span><span>يدور على إعلان بيع مناسب، أو ينشر إعلان شراء بالكمية والسعر اللي يريحه.</span></li>
      <li class="done"><span class="dot"></span><span>يفتح أوردر، وياخد كود، ويقوله للوسيط في الشات.</span></li>
      <li class="done"><span class="dot"></span><span>يستنى الوسيط يقول إن السلك اتحجز، بعدها يحوّل الفلوس ويبعت إثبات التحويل في الشات.</span></li>
      <li class="done"><span class="dot"></span><span>يستلم السلك جوه اللعبة، ويأكد إنه وصله.</span></li>
    </ol>

    <h3>اللي بيعمله الوسيط</h3>
    <ol class="steps">
      <li class="done"><span class="dot"></span><span>يفتح الأوردر، ويتأكد إن الطرفين متفقين على الكمية والسعر.</span></li>
      <li class="done"><span class="dot"></span><span>يستلم السلك من البايع جوه اللعبة، ويعلّم «السلك محجوز».</span></li>
      <li class="done"><span class="dot"></span><span>يتأكد إن فلوس المشتري وصلت، ويعلّم «الدفع اتأكد».</span></li>
      <li class="done"><span class="dot"></span><span>يسلّم السلك للمشتري، ويعلّم «تم التسليم»، وبعدها يبعت للبايع صافي المبلغ.</span></li>
    </ol>

    <h3>ترتيب الأوردر</h3>
    <p>طلب جديد ← السلك محجوز ← الدفع اتأكد ← تم التسليم. الكود زي <bdi>ZM-4K7Q</bdi> هو اللي بيتقال في الشات، وبيثبت إن الكلام على نفس الأوردر.</p>

    <h3>العمولة بتتخصم من مين؟</h3>
    <p>القاعدة واحدة في كل الحالات: <b>العمولة بتتخصم من اللي بيستلم الفلوس</b>، مش من اللي بيدفع. واللي بيستلم الفلوس هو اللي بيسلّم السلك.</p>
    <ol class="steps">
      <li class="done"><span class="dot"></span><span>حاطط إعلان بيع سلك؟ المشتري بيدفع، وانت بتستلم المبلغ ناقص العمولة.</span></li>
      <li class="done"><span class="dot"></span><span>حاطط إعلان شراء سلك؟ انت بتبعت الفلوس، والعمولة بتتخصم من اللي بيبيعلك السلك.</span></li>
      <li class="done"><span class="dot"></span><span>داخل على إعلان حد تاني تشتري منه؟ انت بتبعت الفلوس، والعمولة بتتخصم من صاحب الإعلان.</span></li>
      <li class="done"><span class="dot"></span><span>داخل على إعلان حد تاني تبيع له؟ الفلوس بتوصلك انت ناقصة العمولة.</span></li>
    </ol>
    <p>يعني اللي بيدفع بيدفع المبلغ اللي شافه في الأوردر بالظبط، واللي بياخد الفلوس هو اللي عليه العمولة. والعمولة بتتحسب وقت فتح الأوردر وبتفضل ثابتة عليه.</p>

    <div class="note"><strong>قواعد مهمة</strong>
      مفيش تسليم سلك ولا تحويل فلوس قبل ما الأوردر يتفتح. أي اتفاق بره الأوردر مش مغطي. العمولة ${state.feePct} بالميّة وبتتحسب وقت فتح الأوردر وبتفضل ثابتة عليه.
    </div>

    <div class="actions">
      <button class="btn primary" data-go="offers">شوف الإعلانات</button>
      <button class="btn" data-go="new">انشر إعلان</button>
    </div>`;
}

function menuView() {
  const open = state.orders.filter((o) => o.status !== 'done' && o.status !== 'canceled').length;
  return `${header()}${chips()}
    <button class="tile profile-tile" data-go="account">
      ${state.me?.photoUrl
        ? `<img class="avatar-img" src="${esc(state.me.photoUrl)}" alt="" />`
        : `<span class="avatar">${esc((state.me?.name || 'ز').trim().charAt(0).toUpperCase())}</span>`}
      <span class="tile-text">
        <span class="tile-name">${esc(state.me?.name || '')}</span>
        <span class="tile-sub">${state.me?.role === 'middle' ? 'وسيط مسؤول · ملفك الشخصي' : 'ملفك الشخصي'}</span>
      </span>
      <span class="row-chevron">‹</span>
    </button>
    <div class="tiles square">
      <button class="tile" data-go="myorders">${menuIcon('doc')}<span>طلباتي${open ? ` · ${open}` : ''}</span><span class="tile-sub">أوردراتي وإعلاناتي</span></button>
      <button class="tile" data-go="settings">${menuIcon('gear')}<span>الإعدادات</span><span class="tile-sub">العمولة ${state.feePct} بالميّة</span></button>
    </div>
    <div class="rows">
      ${menuRow('track', 'help', 'متابعة أوردر بكود', 'اكتب الكود وشوف حالته')}
      ${menuRow('myads', 'doc', 'إعلاناتي', 'الكمية الفاضلة وإيقاف وتعديل')}
      ${menuRow('notices', 'bell', 'الإشعارات', (state.alerts?.notices || 0) ? `${state.alerts.notices} جديد` : 'كل اللي حصل على حسابك')}
      ${menuRow('favorites', 'heart', 'المفضلة', (state.favoriteIds || []).length ? `${state.favoriteIds.length} إعلان محفوظ` : 'الإعلانات اللي حفظتها')}
      ${canDo('settings') ? menuRow('adminstats', 'doc', 'أرقام التطبيق', 'تداول، عمولات، أفضل السيرفرات') : ''}
      ${canDo('support') ? menuRow('adminsuggestions', 'star', 'المقترحات', 'أفكار المستخدمين للتطبيق') : ''}
      ${canDo('orders') ? menuRow('admindisputes', 'doc', 'النزاعات', 'أوردرات موقوفة لحد ما تحلها') : ''}
      ${canDo('support') ? menuRow('adminreports', 'help', 'البلاغات', 'بلاغات المستخدمين عن الإعلانات') : ''}
      ${canDo('accounts') ? menuRow('adminusers', 'user', 'إدارة الحسابات', 'تحذير، منع إعلانات، إيقاف حساب') : ''}
      ${canDo('settings') ? menuRow('adminservers', 'server', 'إدارة السيرفرات', 'ضيف أو شيل أو خفّي سيرفر') : ''}
      ${menuRow('prices', 'doc', 'أسعار السيرفرات', 'أرخص سعر وتاريخ الأسعار لكل سيرفر')}
      ${menuRow('reviews', 'star', 'تقييمات الوسيط', 'آراء اللي تعاملوا معاه')}
      ${canDo('settings') ? menuRow('adminpayments', 'gear', 'أرقام استلام الفلوس', 'فودافون كاش وبينانس اللي المشتري بيحوّل عليهم') : ''}
      ${menuRow('faq', 'help', 'الأسئلة الشائعة', 'أهم 10 أسئلة عن الصفقة')}
      ${canDo('settings') ? menuRow('stats', 'doc', 'أرقام السوق', 'تداول وعمولات وإعلانات') : ''}
      ${menuRow('about', 'star', 'عن التطبيق', 'الإصدار والعمولة والتواصل')}
      ${menuRow('privacy', 'doc', 'سياسة الخصوصية', 'بياناتك ومين بيشوفها')}
      ${menuRow('agreement', 'doc', 'اتفاقية الاستخدام', 'شروط المعاملة ومسؤولية كل طرف')}
      ${menuRow('support', 'help', 'المساعدة والدعم', 'شات مع المسؤول')}
      ${menuRow('suggest', 'star', 'اقترح', 'عندك فكرة؟ ابعتها للمسؤول')}
    </div>
  `;
}

function accountView() {
  const name = state.me?.name || '';
  const initial = name ? name.trim().charAt(0).toUpperCase() : 'ز';
  const middle = state.me?.role === 'middle';
  const since = state.me?.created_at ? dayOf(state.me.created_at) : '—';
  return `${header()}
    <section class="profile-card">
      ${state.me?.photoUrl
        ? `<img class="avatar lg avatar-img" src="${esc(state.me.photoUrl)}" alt="" />`
        : `<span class="avatar lg">${esc(initial)}</span>`}
      <div class="profile-meta">
        <strong>${esc(name)}</strong>
        <span class="profile-badge">${middle ? esc(PERM_LABELS[myPerm()] || PERM_LABELS.full) : 'مستخدم'}</span>
        <div class="photo-actions">
          <label class="btn small" for="avatarInput">${state.me?.photoUrl ? 'غيّر الصورة' : 'حط صورة'}</label>
          <input id="avatarInput" type="file" accept="image/*" hidden />
          ${state.me?.photoUrl ? '<button class="btn ghost small" data-remove-avatar="1">شيلها</button>' : ''}
        </div>
      </div>
    </section>
    ${state.avatarError ? `<p class="error">${esc(state.avatarError)}</p>` : ''}
    <div class="card static facts-card">
      <div class="fact-line"><span>الاسم</span><b>${esc(name)}</b></div>
      <div class="fact-line"><span>الدور</span><b>${middle ? 'وسيط مسؤول' : 'مستخدم'}</b></div>
      <div class="fact-line"><span>تاريخ التسجيل</span><b>${since}</b></div>
      ${state.me?.warnCount ? `<div class="fact-line"><span>التحذيرات</span><b class="warn-text">${state.me.warnCount}</b></div>` : ''}
      ${state.me?.blockedAds ? '<div class="fact-line"><span>تنزيل إعلانات</span><b class="warn-text">ممنوع</b></div>' : ''}
    </div>
    <div class="card static rows">
      ${menuRow('myorders', 'doc', 'أوردراتي', 'كل الأوردرات اللي ليك فيها')}
      ${myPerm() ? `<div class="fact-line"><span>صلاحيتك</span><b>${esc(PERM_LABELS[myPerm()])}</b></div>` : ''}
      ${menuRow('settings', 'gear', 'الإعدادات وكلمة المرور', 'غيّر الباسورد والعمولة')}
    </div>
    <section class="info-card">
      <h3 class="info-title">لينك الدعوة</h3>
      <p class="info-note">ابعت اللينك ده لأي حد محتاج يشتري أو يبيع. ${state.referral?.count ? `اتسجل عن طريقه ${state.referral.count} حساب.` : 'لسه محدش سجل عن طريقه.'}</p>
      <div class="fact-line"><span>اللينك</span><b dir="ltr" style="word-break:break-all">${esc(state.referral?.link || 'جاري التحميل…')}</b></div>
      <div class="actions"><button class="btn small" data-ref-copy="1">انسخ لينك الدعوة</button></div>
    </section>
    <div class="actions"><button class="btn" data-logout="1">تسجيل الخروج</button></div>`;
}

function monitorOn() {
  try {
    if (!window.SroNotif || typeof window.SroNotif.monitorState !== 'function') return false;
    return window.SroNotif.monitorState() === 'on';
  } catch (error) {
    return false;
  }
}

function nativeNotifOn() {
  try {
    if (typeof window.SroNotif === 'undefined' || !window.SroNotif) return null;
    return window.SroNotif.state() === 'granted';
  } catch (error) {
    return null;
  }
}

// أسماء أنواع الإشعارات بالعربي (والترجمة بتيجي من قاموس i18n على نفس النص)
const NOTICE_LABELS = {
  order_request: 'طلب أوردر جديد على إعلانك',
  admin_order_request: 'طلب أوردر جديد في السوق',
  middle: 'أوردر مستني وساطتك',
  order_request_sent: 'طلبك اتبعت لصاحب الإعلان',
  order_rejected: 'طلبك اترفض',
  order_open: 'أوردرك اتفتح',
  order_status: 'تحديث حالة أوردرك',
  message: 'رسائل الشات على الأوردر',
  support: 'ردود الدعم والمساعدة',
  info: 'أخبار وإعلانات السوق',
  warn: 'رسائل المسؤول',
};

function notifyTypesForRole() {
  const prefs = state.notifyPrefs;
  const middle = state.me?.role === 'middle';
  const list = (prefs && Array.isArray(prefs.types) ? prefs.types : Object.keys(NOTICE_LABELS).map((key) => ({ key, audience: 'all', locked: key === 'warn' })));
  return list.filter((item) => item.audience === 'all' || (middle ? item.audience === 'middle' : item.audience === 'user'));
}

function notifyOn(key) {
  const prefs = state.notifyPrefs;
  if (!prefs) return true;
  if (prefs.master === false) return false;
  return !(Array.isArray(prefs.off) && prefs.off.includes(key));
}

/** بيوقف اشتراك الويب الحقيقي، مش بس بيخفي الشارة. */
async function stopWebPush() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return;
    await fetch('/api/push/unsubscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  } catch (error) {
  }
}

function notifySettingsSection() {
  const prefs = state.notifyPrefs;
  const master = !prefs || prefs.master !== false;
  const rows = notifyTypesForRole().map((item) => {
    const label = NOTICE_LABELS[item.key] || item.key;
    if (item.locked) {
      return `<div class="notif-row"><span>${label}</span><b class="notif-locked">واصل دايمًا</b></div>`;
    }
    const on = master && notifyOn(item.key);
    return `<div class="notif-row"><span>${label}</span><button class="btn notif-sw ${on ? 'primary' : ''}" data-notify-type="${item.key}" ${master ? '' : 'disabled'}>${on ? 'شغال' : 'مقفول'}</button></div>`;
  }).join('');
  return `<section class="info-card">
      <h3 class="info-title">أنواع الإشعارات</h3>
      <p class="info-note">اختار اللي يوصلك. اللي تقفله مش هيتبعتلك أصلاً — لا إشعار على الموبايل ولا سطر في قائمة الإشعارات.</p>
      <div class="fact-line"><span>كل الإشعارات</span><b>${master ? 'شغالة' : 'مقفولة'}</b></div>
      <div class="actions"><button class="btn ${master ? 'ghost' : 'primary'}" data-notify-master="1">${master ? 'اقفل كل الإشعارات' : 'شغّل كل الإشعارات'}</button></div>
      <div class="notif-list">${rows}</div>
      <p class="info-note">رسائل المسؤول بتوصل دايمًا ومش بتتقفل، عشان لو الإدارة احتاجت تكلمك توصلَك.</p>
    </section>
    `;
}

// /api/me بيرجّع الصف الخام (totp_on) وعلامة جاهزة (totpOn). لو الحالة اتسندت من الصف الخام
// الشاشة كانت بتقرا totpOn وهو مش موجود فتظهر «مقفول» دايماً بعد أي تحميل جديد.
function meFrom(me) {
  if (!me || !me.user) return null;
  const on = typeof me.totpOn === 'boolean' ? me.totpOn : Number(me.user.totp_on) === 1;
  state.totpDebug = me.totpDebug || null;
  return { ...me.user, totpOn: on };
}

function settingsView() {
  if (state.me && typeof state.me.totpOn !== 'boolean') {
    state.me = { ...state.me, totpOn: Number(state.me.totp_on) === 1 };
  }
  const middle = state.me?.role === 'middle';
  return `${header()}
    <h2>إعدادات التطبيق</h2>
    <section class="info-card">
      <h3 class="info-title">شكل التطبيق</h3>
      <div class="seg" id="themeSeg">
        ${THEMES.map((item) => `<button class="${(state.theme || 'dark') === item.key ? 'on' : ''}" data-theme-set="${item.key}">${item.label}</button>`).join('')}
      </div>
    </section>
    <section class="info-card">
      <h3 class="info-title">لغة التطبيق</h3>
      <div class="seg" id="langSeg">
        ${LANGS.map((item) => `<button class="${(state.lang || 'ar') === item.key ? 'on' : ''}" data-lang-set="${item.key}">${item.label}</button>`).join('')}
      </div>
    </section>
    <section class="info-card">
      <h3 class="info-title">التحقق بخطوتين (2FA)</h3>
      ${state.twofa?.secret
        ? `<p class="info-note">ضيف المفتاح ده في تطبيق مصادقة (Google Authenticator أو أي تطبيق TOTP)، وبعدها اكتب الكود اللي هيظهر عشان تفعّله.</p>
           <div class="fact-line"><span>المفتاح</span><b dir="ltr" style="word-break:break-all">${esc(state.twofa.secret)}</b></div>
           <div class="actions"><button class="btn small" data-copy-text="${esc(state.twofa.secret)}">انسخ المفتاح</button></div>
           <div class="field"><label for="twofaCodeSet">الكود من التطبيق</label><input id="twofaCodeSet" inputmode="numeric" maxlength="6" dir="ltr" placeholder="000000" /></div>
           ${state.twofa.error ? `<p class="error">${esc(state.twofa.error)}</p>` : ''}
           <div class="actions"><button class="btn primary" data-twofa-enable="1">فعّل التحقق</button><button class="btn ghost" data-twofa-cancel="1">إلغاء</button></div>`
        : `<p class="info-note">${state.me?.totpOn ? 'التحقق بخطوتين شغال على حسابك: بعد الباسورد هيطلب منك كود من تطبيق المصادقة.' : 'التحقق بخطوتين بيحمي حسابك لو حد عرف الباسورد. محتاج تطبيق مصادقة على موبايلك.'}</p>
           <div class="fact-line"><span>الحالة</span><b>${state.me?.totpOn ? 'مفعّل' : 'مقفول'}</b></div>
           ${(state.me?.role === 'admin' || state.me?.role === 'middle') && state.totpDebug ? `<p class="info-note" style="font-size:12px;opacity:.8" dir="ltr">db: on=${state.totpDebug.on ? 1 : 0} · secret=${state.totpDebug.secret ? 'set' : 'empty'} · pending=${state.totpDebug.pending ? 'set' : 'empty'} · devices=${state.totpDebug.devices}${(state.totpDebug.events || []).length ? '<br>' + state.totpDebug.events.map(esc).join('<br>') : ''}</p>` : ''}
           ${state.me?.totpOn ? '<p class="info-note">بعد ما تدخل الكود مرة على الجهاز ده، مش هيطلبه منك تاني. بيطلبه بس لو دخلت من جهاز تاني، أو عملت استرجاع للحساب، أو قفلت التحقق وشغّلته تاني.</p>' : ''}
           ${state.twofa?.offForm
             ? `<div class="field"><label for="twofaPass">الباسورد عشان تأكد الإقفال</label><input id="twofaPass" type="password" autocomplete="current-password" /></div>
                ${state.twofa.error ? `<p class="error">${esc(state.twofa.error)}</p>` : ''}
                <div class="actions"><button class="btn ghost" data-twofa-disable="1">اقفل التحقق</button></div>`
             : `<div class="actions">${state.me?.totpOn
                 ? '<button class="btn ghost" data-twofa-off-form="1">اقفل التحقق بخطوتين</button>'
                 : '<button class="btn primary" data-twofa-start="1">شغّل التحقق بخطوتين</button>'}</div>`}`}
      ${state.me?.totpOn ? recoveryBlock() : ''}
    </section>
    ${notifySettingsSection()}
    <section class="info-card">
      <h3 class="info-title">إشعارات الموبايل</h3>
      ${nativeNotifOn() === null
        ? `<p class="info-note">لما تشغّلها، هتوصلك إشعارات في المتصفح عن طلبات جديدة، أوردرات مستنية وساطتك، وتغيير حالة أوردراتك، طول ما التطبيق شغال في الخلفية.</p>
           <div class="fact-line"><span>الحالة</span><b>${state.notifOn ? 'شغالة' : 'مقفولة'}</b></div>
           <div class="actions"><button class="btn primary" data-enable-notif="1">${state.notifOn ? 'الإشعارات شغالة' : 'شغّل الإشعارات'}</button></div>`
        : `<p class="info-note">التطبيق بيبلّغك في الخلفية عن طلبات جديدة، أوردرات مستنية وساطتك، وتغيير حالة أوردراتك — حتى لو التطبيق مقفول.</p>
           <div class="fact-line"><span>الحالة</span><b>${nativeNotifOn() ? 'مفتوحة' : 'مقفولة'}</b></div>
           <div class="actions">${nativeNotifOn()
             ? `<button class="btn primary" data-notif-test="1">جرّب الإشعار</button><button class="btn ghost" data-notif-settings="1">إعدادات إشعارات التطبيق</button>`
             : `<button class="btn primary" data-enable-notif="1">شغّل الإشعارات</button><button class="btn ghost" data-notif-settings="1">إعدادات الإشعارات</button>`}</div>
           <p class="info-note">لو مفيش إشعار وصلك، دوس «جرّب الإشعار» وتأكد إن إشعارات SRO MARKET مسموحة من إعدادات الموبايل.</p>
           <div class="fact-line"><span>مراقب الخلفية</span><b>${monitorOn() ? 'شغال' : 'مقفول'}</b></div>
           <div class="actions">
             <button class="btn ${monitorOn() ? 'ghost' : 'primary'}" data-monitor-toggle="1">${monitorOn() ? 'اقفل مراقب الخلفية' : 'شغّل مراقب الخلفية'}</button>
             <button class="btn ghost" data-battery-settings="1">إعدادات البطارية</button>
           </div>
           <p class="info-note">مراقب الخلفية بيسأل السيرفر كل دقيقة طول ما هو شغال، وبيبان معاه إشعار صغير «مراقب الإشعارات شغال». من غيره أندرويد بيأجل الفحص أو بيوقفه لما تقفل التطبيق.</p>
           <details class="honor-steps"><summary>لو موبايلك HONOR / Magic OS</summary>
             <ol class="steps">
               <li class="done"><span class="dot"></span><span>الإعدادات ← البطارية ← تشغيل التطبيقات في الخلفية: خلي SRO MARKET «إدارة يدوية» واسمح بكل البنود.</span></li>
               <li class="done"><span class="dot"></span><span>الإعدادات ← البطارية ← تحسين البطارية: اختار SRO MARKET ← «بدون قيود» (No restrictions).</span></li>
               <li class="done"><span class="dot"></span><span>في «التطبيقات» ← SRO MARKET ← استهلاك الطاقة: اقفل «إدارة تلقائية» وسماح النشاط في الخلفية.</span></li>
               <li class="done"><span class="dot"></span><span>من قائمة التطبيقات الأخيرة: اسحب كارت SRO MARKET لتحت واقفل القفل 🔒 عشان النظام ما يقفلهوش.</span></li>
             </ol>
           </details>`}
    </section>
    ${state.me?.email ? `<section class="info-card">
      <h3 class="info-title">الإيميل والاسترجاع</h3>
      <p class="info-note">استرجاع الباسورد بالإيميل بيشتغل للإيميل المتأكد بس. ولو التحقق بخطوتين شغال، الاسترجاع بالإيميل بيقفله ويبعتلك تأكيد على الإيميل.</p>
      <div class="fact-line"><span>الإيميل</span><b dir="ltr">${esc(state.me.email)}</b></div>
      <div class="fact-line"><span>تأكيد الإيميل</span><b>${state.me.emailVerified ? 'متأكد' : 'لسه مش متأكد'}</b></div>
      ${state.me.emailVerified ? '' : '<div class="actions"><button class="btn small primary" data-resend-verify="1">ابعت لينك التأكيد</button></div>'}
      <div class="fact-line"><span>تنبيهات الإيميل</span><b>${state.me.emailAlerts === false ? 'مقفولة' : 'شغالة'}</b></div>
      <div class="actions"><button class="btn ${state.me.emailAlerts === false ? 'primary' : ''}" data-toggle-email-alerts="1">${state.me.emailAlerts === false ? 'شغّل تنبيهات الإيميل' : 'اقفل تنبيهات الإيميل'}</button></div>
    </section>` : ''}
    ${!state.me?.email ? `<section class="info-card">
      <h3 class="info-title">ضيف إيميل لحسابك</h3>
      <p class="info-note">من غير إيميل مفيش طريقة ترجّع باسوردك لو نسيته. ضيف إيميلك هنا، وهنبعتلك لينك تأكيد — حسابك بيفضل شغال عادي لحد ما تأكده.</p>
      <form id="addEmailForm">
        <div class="field"><label for="addEmail">الإيميل</label>
          <input id="addEmail" name="addEmail" type="email" inputmode="email" autocomplete="email" required /></div>
        <div class="actions"><button class="btn primary" type="submit" ${state.busy ? 'disabled' : ''}>حفظ وبعت لينك التأكيد</button></div>
      </form>
      ${state.emailAdded ? '<p class="info-note">تم. بص في إيميلك واضغط لينك التأكيد عشان الاسترجاع يشتغل.</p>' : ''}
    </section>` : ''}
    <section class="info-card">
      <h3 class="info-title">تحديث التطبيق</h3>
      <p class="info-note">التطبيق بيتأكد من نفسه لو فيه إصدار أحدث وينزّله ويطلب منك تأكيد التركيب. مفيش لينكات تتنزّل بإيدك.</p>
      <div class="actions"><button class="btn" data-check-update="1">اتأكد من التحديث</button></div>
    </section>
    ${middle ? '' : `<section class="info-card">
      <h3 class="info-title">حذف حسابي</h3>
      <p class="info-note">الحذف نهائي: إعلاناتك بتتشال، ومش هتقدر تدخل بالحساب تاني. لازم ميكونش عندك أوردر مفتوح.</p>
      ${state.deleteAccountOpen ? `<div class="field"><label for="delName">اكتب اسم حسابك للتأكيد</label><input id="delName" placeholder="${esc(state.me?.name || '')}" autocomplete="off" /></div>
        <div class="actions">
          <button class="btn danger" data-delete-account="1">احذف حسابي نهائي</button>
          <button class="btn ghost" data-cancel-delete-account="1">إلغاء</button>
        </div>` : `<div class="actions"><button class="btn ghost" data-open-delete-account="1">عايز أحذف حسابي</button></div>`}
    </section>`}
    <section class="info-card">
      <h3 class="info-title">عمولة الوسيط</h3>
      ${middle
        ? `<div class="field"><label for="fee">عمولة الوسيط، بالميّة</label><input id="fee" inputmode="numeric" value="${state.feePct}" /></div>
           <div class="actions"><button class="btn primary" data-save-fee="1">احفظ العمولة</button></div>`
        : `<div class="fact-line"><span>العمولة الحالية</span><b>${state.feePct}%</b></div>
           <p class="info-note">العمولة بيغيرها الوسيط المسؤول بس.</p>`}
    </section>
    ${middle ? `<section class="info-card">
      <h3 class="info-title">أرقام التطبيق</h3>
      <p class="info-note">التداول والعمولات ومتوسط وقت التسليم، وتنزيل كل الأوردرات.</p>
      <div class="actions"><button class="btn" data-go="adminstats">افتح الأرقام</button></div>
    </section>
    <section class="info-card">
      <h3 class="info-title">المقترحات</h3>
      <p class="info-note">أفكار وملاحظات المستخدمين عن التطبيق.</p>
      <div class="actions"><button class="btn" data-go="adminsuggestions">شوف المقترحات</button></div>
    </section>
    <section class="info-card">
      <h3 class="info-title">النزاعات</h3>
      <p class="info-note">أوردرات اتحبس فيها الشغل: رجّعها زي ما كانت أو الغيها.</p>
      <div class="actions"><button class="btn" data-go="admindisputes">شوف النزاعات</button></div>
    </section>
    <section class="info-card">
      <h3 class="info-title">البلاغات</h3>
      <p class="info-note">بلاغات المستخدمين عن الإعلانات: افتح الإعلان، اتصرف أو تجاهل.</p>
      <div class="actions"><button class="btn" data-go="adminreports">شوف البلاغات</button></div>
    </section>
    <section class="info-card">
      <h3 class="info-title">الحسابات</h3>
      <p class="info-note">شوف كل الحسابات، ابعت تحذير، امنع حساب من الإعلانات، أو وقّفه.</p>
      <div class="actions"><button class="btn" data-go="adminusers">إدارة الحسابات</button></div>
    </section>
    <section class="info-card">
      <h3 class="info-title">سيرفرات التطبيق</h3>
      <p class="info-note">ضيف سيرفر جديد أو شيل سيرفر من اللستة اللي المستخدمين بيختاروا منها.</p>
      <div class="actions"><button class="btn" data-go="adminservers">إدارة السيرفرات</button></div>
    </section>` : ''}
    <h2>تغيير الباسورد</h2>
    ${state.passwordPending ? `<div class="notice-card"><div class="notice-body"><b>التغيير مستني تأكيد</b><p>بعتنا لينك على <bdi dir="ltr">${esc(state.passwordPending)}</bdi>. الباسورد هيتغير بعد ما تدوس على اللينك، واللينك صالح ساعة.</p></div></div>` : ''}
    <form id="passwordForm">
      <div class="field"><label for="currentPassword">الباسورد الحالي</label><input id="currentPassword" name="current" type="password" autocomplete="current-password" required /></div>
      <div class="field"><label for="newPassword">الباسورد الجديد</label><input id="newPassword" name="next" type="password" autocomplete="new-password" required /></div>
      <div class="field"><label for="confirmPassword">تأكيد الباسورد الجديد</label><input id="confirmPassword" name="confirm" type="password" autocomplete="new-password" required /></div>
      ${state.passwordError ? `<p class="error">${esc(state.passwordError)}</p>` : ''}
      <div class="actions"><button class="btn primary" type="submit" ${state.busy ? 'disabled' : ''}>غيّر الباسورد</button></div>
    </form>
    <h2>معاملاتي</h2>
    ${ordersList(state.orders)}`;
}

function termsView() {
  return `${header()}${chips()}
    <h2>الشروط والأحكام</h2>
    <div class="note"><strong>مسودة للمراجعة</strong> الكلام ده مبدئي، مش شروط قانونية معتمدة.</div>
    <p>الوسيط بيستلم السلك والفلوس ويسلّم بعد التأكيد، ومش طرف في ملكية السلك.</p>
    <p>العمولة بتتحسب وقت فتح الأوردر وبتتخصم من مبلغ البايع. لو الأوردر اتلغى قبل التسليم، السلك يرجع للبايع والفلوس ترجع للمشتري.</p>
    <p>أي اتفاق بره الأوردر مش مسؤولية التطبيق، والحظر أو المخالفات جوه اللعبة مسؤولية اللاعب.</p>`;
}

function supportView() {
  const isAdmin = state.me?.role === 'middle';
  const open = state.supportUser;
  if (isAdmin && !open) {
    const threads = state.supportThreads || [];
    return `${header()}
      <h2>التواصل مع الدعم</h2>
      <p class="muted">كل المحادثات اللي جاية من الحسابات. ردك بيوصل لصاحب الحساب على طول.</p>
      ${threads.length
        ? `<div class="card static rows">${threads.map((t) => `
            <button class="row-item" data-support-open="${t.userId}">
              ${t.photoUrl ? `<img class="avatar small avatar-img" src="${esc(t.photoUrl)}" alt="" />` : `<span class="avatar small">${esc((t.name || '?').trim().charAt(0).toUpperCase())}</span>`}
              <span class="row-body">
                <span class="row-title">${esc(t.name)}</span>
                <span class="row-sub">${esc(t.lastBody || '')}</span>
              </span>
              ${t.unread ? `<span class="tab-badge inline">${t.unread}</span>` : ''}
            </button>`).join('')}</div>`
        : '<div class="empty"><p class="empty-title">مفيش رسايل دعم لسه</p><p class="muted">أي حساب يكتب من صفحة المساعدة والدعم هتلاقي محادثته هنا.</p></div>'}`;
  }

  const threadName = isAdmin ? (state.supportThread?.name || '') : '';
  const messages = state.supportMessages || [];
  return `${header()}
    ${isAdmin ? '' : contactBlock()}
    <h2>${isAdmin ? `دعم: ${esc(threadName)}` : 'التواصل مع الدعم'}</h2>
    <p class="muted">${isAdmin ? 'ردك بيوصل لصاحب الحساب في المحادثة دي.' : 'اكتب رسالتك للمسؤول، وهيوصلك رد هنا أول ما يفتح التطبيق.'}</p>
    ${isAdmin ? '<div class="actions"><button class="btn ghost" data-support-back="1">كل المحادثات</button></div>' : ''}
    <div class="messages support-messages" id="supportMessages">
      ${messages.length
        ? messages.map((m) => `<div class="msg ${isAdmin ? (m.fromAdmin ? 'mine' : '') : (m.fromAdmin ? '' : 'mine')}">
            <span class="who">${m.auto ? 'رد آلي' : m.fromAdmin ? 'المسؤول' : (isAdmin ? esc(threadName || 'صاحب الحساب') : 'انت')}</span>
            <span class="body">${esc(m.body)}</span>
          </div>`).join('')
        : '<p class="muted">مفيش رسايل لسه. اكتب أول رسالة.</p>'}
    </div>
    <form id="supportForm" class="support-form">
      <div class="field"><label for="supportBody">اكتب رسالة</label><input id="supportBody" name="body" placeholder="اكتب رسالة" autocomplete="off" required /></div>
      <div class="actions"><button class="btn primary" type="submit" ${state.busy ? 'disabled' : ''}>ابعت</button></div>
    </form>`;
}

async function loadSupport() {
  if (!state.me) return;
  const isAdmin = state.me.role === 'middle';
  if (isAdmin && !state.supportUser) {
    const data = await api('/api/support');
    state.supportThreads = data.threads || [];
    return;
  }
  const q = isAdmin ? `?user=${state.supportUser}` : '';
  const data = await api('/api/support' + q);
  state.supportMessages = data.messages || [];
  state.supportThread = data.thread || null;
}

function newOfferView() {
  const edit = state.editing || null;
  const formItem = edit ? itemOf(edit.item) : itemOf(state.newItem);
  const per = perLabel(formItem);
  if (!state.payments || !state.payments.length) state.payments = edit ? (edit.payments || []) : ['vodafone', 'binance'];
  const photoSrc = state.photo || (edit && !state.removePhoto ? edit.photoUrl : null);
  return `${header()}
    ${!edit && state.me?.blockedAds ? '<div class="notice-card block"><span class="notice-icon" aria-hidden="true">!</span><div class="notice-body"><b>ممنوع من تنزيل إعلانات</b><p>المسؤول قافل عليك تنزيل إعلانات جديدة. كلّمه من صفحة المساعدة والدعم.</p></div></div>' : ''}
    <h2>${edit ? 'عدّل الإعلان' : 'أضف إعلان'}</h2>
    <p class="muted">${edit
      ? 'عدّل اللي انت عايزه واحفظ. الكمية اللي هتكتبها هي المتاح دلوقتي زي ما هي. الأوردرات اللي مفتوحة بتحتفظ بالسعر اللي اتفق عليه وقتها.'
      : 'الإعلان ممكن يكون بيع أو شراء، سلك أو جولد، وصورة اختيارية بتفرق في الشكل. كل حساب مسموح له بإعلان واحد بيع وواحد شراء لكل صنف في كل سيرفر.'}</p>
    ${edit
      ? `<div class="fact-line"><span>النوع</span><b>${esc(kindLabel(edit.kind, formItem))}</b></div>`
      : `<div class="seg" id="itemSeg">
      <button class="${formItem === 'silk' ? 'on' : ''}" data-item="silk">سلك</button>
      <button class="${formItem === 'gold' ? 'on' : ''}" data-item="gold">جولد</button>
    </div>
    <div class="seg" id="kindSeg">
      <button class="on" data-kind="sell">بيبيع ${esc(itemLabel(formItem))}</button>
      <button data-kind="buy">بيشتري ${esc(itemLabel(formItem))}</button>
    </div>`}
    <form id="offerForm">
      <div class="photo-pick">
        <div id="photoPreview" class="photo-preview ${photoSrc ? 'has' : ''}">${photoSrc ? `<img src="${photoSrc}" alt="معاينة الصورة" />` : '<span>صورة الإعلان (اختياري)</span>'}</div>
        <label class="btn" for="photoInput">اختار صورة</label>
        <input id="photoInput" type="file" accept="image/*" hidden />
        ${photoSrc ? '<button type="button" class="btn ghost" data-remove-photo="1">شيل الصورة</button>' : ''}
      </div>
      <div class="field"><label for="server">السيرفر</label>${state.servers.length
        ? `<select id="server" name="server" required>${state.servers.map((name) => `<option value="${esc(name)}" ${edit && edit.server === name ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select>`
        : `<input id="server" name="server" placeholder="اكتب اسم السيرفر" value="${esc(edit ? edit.server : '')}" required />`}</div>
      <div class="field" id="silkQtyField" ${formItem === 'gold' ? 'hidden' : ''}><label for="amount">${edit ? 'الكمية المتاحة' : 'الكمية'} ${formItem === 'gold' ? '' : '، سلك'}</label>
        <input id="amount" name="amount" inputmode="numeric" step="1" placeholder="1000 · 2000 · 500" value="${edit && formItem === 'silk' ? availableOf(edit) : ''}" />
        <p class="info-note">مضاعفات 100 سلك: 100، 200، 500، 1000…</p>
        <p class="error" id="amountHint" hidden>الكمية لازم تكون مضاعفات 100 سلك (100، 200، 500…).</p>
      </div>
      <div class="field" id="goldQtyField" ${formItem === 'gold' ? '' : 'hidden'}>
        <label for="amountGold">${edit ? 'الكمية المتاحة' : 'الكمية'}، جولد</label>
        <div class="qty-pair">
          <input id="amountGold" inputmode="decimal" placeholder="1" value="${edit && formItem === 'gold' ? (availableOf(edit) / 1000) : ''}" />
          <div class="seg small" id="goldUnitSeg">
            <button type="button" data-gold-unit="m" class="${state.goldUnit === 'm' ? 'on' : ''}">m</button>
            <button type="button" data-gold-unit="b" class="${state.goldUnit === 'b' ? 'on' : ''}">b</button>
          </div>
        </div>
        <p class="info-note">الوحدة 100m: 100m، 200m … 900m، وبعدها 1b، 1.1b، 1.2b…</p>
        <p class="info-note" id="goldQtyHint"></p>
        <p class="error" id="goldQtyError" hidden>كمية الجولد لازم تكون مضاعفات 100m (100m أو أكتر).</p>
      </div>
      <div class="field pay-price" id="priceEgpField" ${(state.payments || []).includes('vodafone') ? '' : 'hidden'}>
        <label for="price">سعر الـ${per}، جنيه</label>
        <input id="price" name="price" inputmode="numeric" value="${edit ? unitOf(edit) : ''}" />
      </div>
      <div class="field pay-price" id="priceUsdField" ${(state.payments || []).includes('binance') ? '' : 'hidden'}>
        <label for="priceUsd">سعر الـ${per}، دولار</label>
        <input id="priceUsd" name="priceUsd" inputmode="decimal" value="${edit && edit.unitPriceUsd ? edit.unitPriceUsd : ''}" />
      </div>
      <div class="field">
        <label>طريقة الدفع</label>
        <div class="pay-pick" id="payPick">
          <button type="button" class="pay-opt ${(state.payments || []).includes('vodafone') ? 'on' : ''}" data-pay="vodafone" aria-pressed="${(state.payments || []).includes('vodafone')}"><span class="tick" aria-hidden="true">${(state.payments || []).includes('vodafone') ? '✓' : ''}</span>فودافون كاش</button>
          <button type="button" class="pay-opt ${(state.payments || []).includes('binance') ? 'on' : ''}" data-pay="binance" aria-pressed="${(state.payments || []).includes('binance')}"><span class="tick" aria-hidden="true">${(state.payments || []).includes('binance') ? '✓' : ''}</span>بينانس</button>
        </div>
        <p class="info-note">اختار طريقة واحدة أو الاتنين.</p>
      </div>
      <div class="field pay-handle" id="vodafoneField" ${(state.payments || []).includes('vodafone') ? '' : 'hidden'}>
        <label for="vodafone">رقم فودافون كاش</label>
        <input id="vodafone" name="vodafone" inputmode="tel" maxlength="11" placeholder="01012345678" value="${esc(state.vodafone || '')}" />
        <p class="info-note">11 رقم يبدأ بـ01. الرقم ده بيشوفه المسؤول بس، عشان يحوّل عليه الفلوس.</p>
      </div>
      <div class="field pay-handle" id="binanceField" ${(state.payments || []).includes('binance') ? '' : 'hidden'}>
        <label for="binance">معرف بينانس (Binance ID)</label>
        <input id="binance" name="binance" placeholder="Binance ID" value="${esc(state.binance || '')}" />
        <p class="info-note">المعرف ده بيشوفه المسؤول بس.</p>
      </div>
      <div class="field"><label for="contact">وسيلة التواصل</label><input id="contact" name="contact" inputmode="text" placeholder="ديسكورد أو رقم واتساب" value="${esc(edit ? edit.contact || '' : '')}" required />
        <p class="info-note">لو رقم واتساب اكتبه 11 رقم يبدأ بـ01، ولو ديسكورد اكتب اليوزر.</p></div>
      <div class="field"><label for="note">ملاحظة (اختياري)</label><textarea id="note" name="note" rows="2">${esc(edit ? edit.note || '' : '')}</textarea></div>
      ${state.error ? `<p class="error">${esc(state.error)}</p>` : ''}
      <p class="error" id="limitNote" hidden>عندك إعلان من النوع ده على السيرفر ده بالفعل. مسموح بإعلان واحد بيع وواحد شراء في كل سيرفر.</p>
      <div class="actions"><button class="btn primary" type="submit" id="offerSubmit" ${state.busy ? 'disabled' : ''}>${edit ? 'احفظ التعديل' : 'انشر الإعلان'}</button></div>
      ${edit ? '<div class="actions"><button class="btn ghost" type="button" data-cancel-edit="1">إلغاء التعديل</button></div>' : ''}
    </form>`;
}

function shareLink(kind, value) {
  const origin = location.origin;
  const url = kind === 'ad' ? `${origin}/ad/${value}` : `${origin}/u/${encodeURIComponent(value)}`;
  const text = kind === 'ad' ? 'شوف الإعلان ده على Sro Market' : 'صفحة البايع على Sro Market';
  if (navigator.share) {
    navigator.share({ title: 'Sro Market', text, url }).catch(() => {});
    return;
  }
  const copy = () => navigator.clipboard.writeText(url).then(() => toast('اللينك اتنسخ.')).catch(() => toast(url));
  copy();
}

function reportView() {
  const r = state.report;
  if (!r) return `${header()}<p class="muted">مفيش حاجة مبلّغ عنها.</p>`;
  const REASONS = ['سعر وهمي', 'نصّاب أو احتيال', 'كلام غير مناسب', 'إعلان مكرر', 'حاجة تانية'];
  return `${header()}
    <h2>بلّغ عن الإعلان</h2>
    <p class="muted">البلاغ بيروح للمسؤول بس. صاحب الإعلان مش هيشوف مين بلّغ، والمسؤول هو اللي يقرر.</p>
    ${r.label ? `<div class="note">${esc(r.label)}</div>` : ''}
    <div class="chips">${REASONS.map((x) => `<button type="button" class="chip${r.reason === x ? ' is-active' : ''}" data-report-reason="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <div class="field"><label for="reportNote">تفاصيل زيادة (اختياري)</label><textarea id="reportNote" maxlength="400" rows="3" placeholder="اكتب اللي حصل بالظبط">${esc(r.note || '')}</textarea></div>
    ${state.reportError ? `<p class="error">${esc(state.reportError)}</p>` : ''}
    <div class="actions">
      <button class="btn primary" data-send-report="1">ابعت البلاغ</button>
      <button class="btn ghost" data-cancel-report="1">إلغاء</button>
    </div>`;
}

function favoritesView() {
  const list = state.favorites || [];
  return `${header()}<h2>المفضلة</h2>
    <p class="muted">الإعلانات اللي حفظتها بسعرها الحالي، عشان ترجعلها من غير ما تلف في السوق.</p>
    ${list.length
      ? `<div class="listings">${list.map((offer) => `<div class="fav-item">${listingCard(offer)}<button class="btn small" data-fav-remove="${offer.id}">شيل من المفضلة</button></div>`).join('')}</div>`
      : '<p class="muted">لسه مفيش حاجة في المفضلة. افتح أي إعلان واضغط "احفظ في المفضلة".</p>'}`;
}

async function loadFavorites() {
  if (!state.me) { state.favorites = []; state.favoriteIds = []; return; }
  try {
    const res = await api('/api/favorites');
    state.favorites = res.favorites || [];
    state.favoriteIds = res.ids || [];
  } catch { state.favorites = []; state.favoriteIds = []; }
}

async function toggleFavorite(offerId) {
  try {
    const res = await api('/api/favorites', { method: 'POST', body: { offerId: Number(offerId) } });
    await loadFavorites();
    toast(res.saved ? 'اتحفظ في المفضلة.' : 'اتشال من المفضلة.');
    render();
  } catch (e) {
    toast(e.message || 'مش قادرين نحفظ دلوقتي.');
  }
}

function adminReportsView() {
  const list = state.adminReports || [];
  const open = list.filter((r) => r.status === 'open').length;
  if (!list.length) return `${header()}<h2>البلاغات</h2><p class="muted">مفيش بلاغات لسه.</p>`;
  const rows = list.map((r) => `<div class="acct-row">
      <div class="acct-head">
        <span class="avatar small">${esc((r.reason || '?').charAt(0))}</span>
        <div class="acct-main">
          <b>${esc(r.reason)}</b>
          <span class="muted">${esc(r.type === 'offer' ? `إعلان ${r.target || r.targetId}` : `حساب ${r.target || r.targetId}`)} · بلّغ: ${esc(r.reporter)} · ${esc(timeAgo(r.createdAt))}</span>
        </div>
      </div>
      ${r.note ? `<p class="acct-note">${esc(r.note)}</p>` : ''}
      ${r.status === 'open'
        ? `<div class="admin-inline-actions">
             ${r.type === 'offer' ? `<button class="btn small" data-open-report-offer="${r.targetId}">افتح الإعلان</button>` : ''}
             <button class="btn small primary" data-close-report="${r.id}" data-outcome="handled">اتصرف</button>
             <button class="btn small ghost" data-close-report="${r.id}" data-outcome="dismiss">اتجاهل</button>
           </div>`
        : `<p class="muted">${r.outcome === 'dismiss' ? 'اتجاهل' : 'اتصرف فيه'} · ${esc(timeAgo(r.createdAt))}</p>`}
    </div>`).join('');
  return `${header()}<h2>البلاغات${open ? ` · ${open} مفتوح` : ''}</h2>
    <p class="muted">بلاغات المستخدمين عن الإعلانات. تقدر تفتح الإعلان، وبعدها تتصرف من إدارة الحسابات (تحذير، منع إعلانات، إيقاف) أو تتجاهل البلاغ.</p>
    ${rows}`;
}

async function sendReport() {
  const r = state.report;
  if (!r) return;
  if (!r.reason) { state.reportError = 'اختار سبب البلاغ الأول.'; render(); return; }
  const note = document.getElementById('reportNote');
  try {
    const res = await api('/api/reports', { method: 'POST', body: { targetType: r.type, targetId: r.id, reason: r.reason, note: note ? note.value : '' } });
    state.report = null;
    state.reportError = '';
    toast(res.duplicate ? 'عندنا بلاغ منك على ده بالفعل، شكرًا.' : 'وصل البلاغ للمسؤول، شكرًا.');
    go('offer');
  } catch (e) {
    state.reportError = e.message || 'البلاغ مروحش، جرب تاني.';
    render();
  }
}

async function closeReport(id, outcome) {
  try {
    await api('/api/admin/reports/' + id, { method: 'POST', body: { outcome } });
    await loadAdminReports();
    toast(outcome === 'dismiss' ? 'البلاغ اتجاهل.' : 'البلاغ اتقفل.');
    render();
  } catch (e) {
    toast(e.message || 'مش قادرين نقفل البلاغ.');
  }
}

async function loadAdminReports() {
  if (!state.me || state.me.role !== 'middle') { state.adminReports = []; return; }
  try {
    const res = await api('/api/admin/reports');
    state.adminReports = res.reports || [];
  } catch { state.adminReports = []; }
}

function offerView() {
  const offer = state.selectedOffer;
  if (!offer) return `${header()}<p class="muted">اختار إعلان الأول.</p>`;
  const mine = offer.ownerId === state.me?.id;
  const available = availableOf(offer);
  const oItem = itemOf(offer.item);
  const per = perLabel(oItem);
  return `${header()}
    <h2>${esc(kindLabel(offer.kind, oItem))} · ${esc(offer.server)}</h2>
    ${offer.photoUrl ? `<div class="offer-photo"><img src="${esc(offer.photoUrl)}" alt="صورة الإعلان" /></div>` : ''}
    <dl class="facts">
      <div><dt>السيرفر</dt><dd>${esc(offer.server)}</dd></div>
      <div><dt>الصنف</dt><dd>${esc(itemLabel(oItem))}</dd></div>
      <div><dt>الكمية المتاحة</dt><dd>${qtyText(oItem, available)}</dd></div>
      ${(offer.payments || []).includes('vodafone') || !(offer.payments || []).length ? `<div><dt>سعر الـ${per} (جنيه)</dt><dd>${moneyIn(unitOf(offer), 'EGP')}</dd></div>` : ''}
      ${(offer.payments || []).includes('binance') ? `<div><dt>سعر الـ${per} (دولار)</dt><dd>${moneyIn(offer.unitPriceUsd || 0, 'USD')}</dd></div>` : ''}
      <div><dt>صاحب الإعلان</dt><dd><a class="linklike" href="/u/${encodeURIComponent(offer.seller || '')}">${esc(offer.seller)}</a></dd></div>
      <div><dt>تقييماته</dt><dd><button class="linklike" data-reviews="${offer.ownerId}" data-reviews-name="${esc(offer.seller || '')}">شوف تقييمات البايع</button></dd></div>
      <div><dt>تاريخ أسعار ${esc(offer.server)}</dt><dd><button class="linklike" data-go="prices" data-price-server="${esc(offer.server)}">أسعار السيرفر</button></dd></div>
      <div><dt>طريقة الدفع</dt><dd>${(offer.payments || []).map((m) => PAY_LABEL[m] || m).join(' · ') || '—'}</dd></div>
      <div><dt>التواصل</dt><dd>${offer.contactHidden ? 'بيظهر بعد موافقة صاحب الإعلان' : esc(offer.contact || '—')}</dd></div>
      ${offer.payout ? `<div><dt>بيانات الاستلام</dt><dd>${[
          offer.payout.vodafone ? `<span class="pay-line">فودافون كاش: <bdi>${esc(offer.payout.vodafone)}</bdi></span>` : '',
          offer.payout.binance ? `<span class="pay-line">بينانس: <bdi>${esc(offer.payout.binance)}</bdi></span>` : '',
        ].filter(Boolean).join('')}</dd></div>
      <div><dt>مين يشوفها</dt><dd>${mine ? 'انت والمسؤول بس' : 'المسؤول بس'}</dd></div>` : ''}
      <div><dt>آخر ظهور للبايع</dt><dd>${presenceDot(offer.sellerLastSeen)}</dd></div>
      <div><dt>نزل</dt><dd>${esc(timeAgo(offer.createdAt))}</dd></div>
    </dl>
    ${offer.note ? `<p class="muted">${esc(offer.note)}</p>` : ''}
    <div class="actions">
      <button class="btn ghost" data-share-ad="${offer.id}">شارك الإعلان بلينك</button>
      ${state.me && !mine ? `<button class="btn ghost" data-fav-toggle="${offer.id}">${(state.favoriteIds || []).includes(offer.id) ? '★ في المفضلة' : '☆ احفظ في المفضلة'}</button>` : ''}
    </div>
    ${mine ? '' : `<div class="actions"><button class="btn ghost" data-report-offer="${offer.id}">بلّغ عن الإعلان</button></div>`}
    ${mine
      ? `<div class="note">ده إعلانك.${available < offer.amount ? ` فاضل ${qtyText(oItem, available)}، والأصل ${qtyText(oItem, offer.amount)}.` : ' مستني حد يفتح عليه أوردر.'}</div>
      <div class="actions">
        <button class="btn" data-edit-offer="${offer.id}">عدّل الإعلان</button>
        <button class="btn danger" data-delete-offer="${offer.id}">امسح الإعلان</button>
      </div>`
      : !state.me
        ? '<div class="actions"><button class="btn primary" data-go="auth">سجل دخول عشان تفتح أوردر</button></div>'
        : state.me?.role === 'middle'
        ? `<div class="note">انت الوسيط، فمش بتفتح أوردرات. افتحها من حساب البايع أو المشتري.</div>
        <div class="actions">
          <button class="btn" data-edit-offer="${offer.id}">عدّل الإعلان (مسؤول)</button>
          <button class="btn danger" data-delete-offer="${offer.id}">امسح الإعلان (مسؤول)</button>
        </div>`
        : offer.ownerIsMiddle
        ? '<div class="note">الإعلان ده على حساب الوسيط نفسه، فمينفعش عليه أوردر. لازم ينزل من حساب بايع أو مشتري.</div>'
        : available <= 0
        ? '<div class="note">الإعلان خلص، مفيش كمية متاحة.</div>'
        : `${(offer.payments || []).length > 1 ? `<div class="field">
          <label>هتدفع إزاي؟</label>
          <div class="pay-pick" id="orderMethodPick">
            ${(offer.payments || []).map((m) => `<button type="button" class="pay-opt ${orderCur(offer) === CUR_OF[m] ? 'on' : ''}" data-order-method="${m}" aria-pressed="${orderCur(offer) === CUR_OF[m]}"><span class="tick" aria-hidden="true">${orderCur(offer) === CUR_OF[m] ? '✓' : ''}</span>${PAY_LABEL[m] || m}</button>`).join('')}
          </div>
        </div>` : ''}
        <div class="field">
          <label for="orderQty">عايز كام؟ <span class="muted">· المتاح ${qtyText(oItem, available)}</span></label>
          <div class="qty-pair">
            <input id="orderQty" inputmode="${oItem === 'gold' ? 'decimal' : 'numeric'}" placeholder="${oItem === 'gold' ? '100' : '1000'}" value="${orderQtyValue(oItem, available)}" />
            ${oItem === 'gold'
              ? `<div class="seg small" id="orderUnitSeg">
                  <button type="button" data-order-unit="m" class="${orderUnitOf(oItem) === 'm' ? 'on' : ''}">m</button><button type="button" data-order-unit="b" class="${orderUnitOf(oItem) === 'b' ? 'on' : ''}">b</button>
                </div>`
              : '<span class="qty-unit">سلك</span>'}
          </div>
          <p class="info-note" id="orderQtyHint"></p>
          <p class="error" id="orderQtyError" hidden>${oItem === 'gold' ? 'الكمية لازم تكون مضاعفات 100m ومش أكتر من المتاح.' : 'الكمية لازم تكون مضاعفات 100 سلك (100، 200، 500…) ومش أكتر من المتاح.'}</p>
        </div>
        <div class="fee-calc" id="orderTotal"></div>
        ${needsAgreement() ? `<div class="note agree-need">
          <span>قبل ما تطلب أوردر لازم توافق على اتفاقية الاستخدام. الموافقة بتتسجل على حسابك مرة واحدة وبعدها كل حاجة تفتح.</span>
          <div class="actions">
            <button class="btn ghost" type="button" data-go="agreement">اقرا الاتفاقية</button>
            <button class="btn primary" data-agree-then="order">أوافق على الاتفاقية وأكمل الطلب</button>
          </div>
        </div>` : ''}
        <div class="actions"><button class="btn primary" data-open-order="${offer.id}" ${state.busy ? 'disabled' : ''}>اطلب أوردر</button>
        <p class="info-note">بضغطك على «اطلب أوردر» انت موافق على <button type="button" class="linklike" data-go="agreement">اتفاقية الاستخدام</button>. الطلب بيروح لصاحب الإعلان يوافق أو يرفض. مفيش شات ولا وسيلة تواصل غير بعد الموافقة.</p></div>`}
    ${state.error ? `<p class="error">${esc(state.error)}</p>` : ''}`;
}

const ORDER_CLOSED = ['done', 'canceled'];

/** المفتوح الأول دايمًا، وبعده المقفول — بنفس الترتيب في أي قائمة أوردرات. */
function openFirst(items) {
  return (items || []).slice().sort((a, b) => {
    const aClosed = ORDER_CLOSED.includes(a.status) ? 1 : 0;
    const bClosed = ORDER_CLOSED.includes(b.status) ? 1 : 0;
    if (aClosed !== bClosed) return aClosed - bClosed;
    return Number(b.id || 0) - Number(a.id || 0);
  });
}

function ordersList(items) {
  if (!items.length) return '<p class="muted">مفيش أوردرات لسه.</p>';
  return openFirst(items).map((order) => `
    <button class="card" data-order="${order.id}">
      <span class="row">
        <span class="title">${esc(order.code)} · ${qtyText(order.item, order.amount)}</span>
        <span class="${order.status === 'done' ? 'price' : 'status'}">${STATUS_LABEL[order.status]}</span>
      </span>
      <span class="meta">${esc(order.server)} · ${moneyIn(order.price, order.currency)} · ${esc(kindLabel(order.kind, order.item))}</span>
    </button>`).join('');
}

function ordersView() {
  return `${header()}${chips()}
    <h2>كل الأوردرات</h2>
    ${ordersList(state.orders)}`;
}

function roleLabel(order) {
  const me = state.me?.id;
  if (order.middle && order.middle.id === me) return 'انت الوسيط';
  if (order.seller && order.seller.id === me) return 'انت البايع';
  if (order.buyer && order.buyer.id === me) return 'انت الشاري';
  return '';
}

function myOrderCard(order) {
  const active = order.status !== 'done' && order.status !== 'canceled';
  return `<button class="card" data-order="${order.id}">
    <span class="row">
      <span class="title">${esc(order.code)} · ${qtyText(order.item, order.amount)}</span>
      <span class="${active ? 'status' : 'price'}">${STATUS_LABEL[order.status]}</span>
    </span>
    <span class="meta">${esc(order.server)} · ${moneyIn(order.price, order.currency)} · <span class="role-tag">${esc(roleLabel(order))}</span></span>
    <span class="meta">اتفتح ${esc(timeAgo(order.createdAt))}</span>
  </button>`;
}

function offerNoOrderCard(offer, hasOrder) {
  const left = availableOf(offer);
  const partial = left < offer.amount;
  const leftPrice = Math.round((left / 1000) * unitOf(offer));
  return `<button class="listing" data-offer="${offer.id}">
    ${thumb(offer)}
    <span class="listing-body">
      <span class="listing-amount">${qtyText(offer.item, left)}</span>
      <span class="listing-price">${(offer.payments || []).length
        ? (offer.payments || []).map((m) => `${moneyIn(unitFor(offer, CUR_OF[m]), CUR_OF[m])}<span class="per-k"> / ${perLabel(offer.item)}</span>`).join(' · ')
        : `${money(unitOf(offer))} <span class="per-k">/ ${perLabel(offer.item)}</span>`}</span>
      <span class="listing-meta">${esc(offer.server)} · ${esc(kindLabel(offer.kind, offer.item))}</span>
      <span class="listing-meta">${partial ? `فاضل من ${qtyText(offer.item, offer.amount, false)}` : 'الكمية كاملة'} · ${hasOrder ? 'عليه أوردر' : 'مفيش عليه أوردر'}</span>
    </span>
  </button>`;
}

function sectionHead(title, count) {
  return `<div class="sec-head"><h3>${title}</h3><span class="count-pill">${count}</span></div>`;
}

/** عنوان قسم بيدوس عليه المستخدم عشان يفتح الصفحة الكاملة. */
function sectionHeadLink(title, count, go) {
  return `<button class="sec-head sec-head-link" data-go="${go}">
    <h3>${title}</h3>
    <span class="sec-head-side"><span class="count-pill">${count}</span><span class="sec-head-more">شوف الكل ‹</span></span>
  </button>`;
}

function requestsBlock() {
  const incoming = state.requests?.incoming || [];
  const outgoing = (state.requests?.outgoing || []).filter((r) => r.status === 'pending');
  if (!incoming.length && !outgoing.length) return '';
  return `
    ${incoming.length ? `<h2>طلبات مستنية موافقتك</h2>
      <div class="card static rows">${incoming.map((r) => `
        <div class="row-item static">
          <span class="row-body">
            <span class="row-title"><bdi>${esc(r.requester.name)}</bdi> عايز ${qtyText(r.item, r.amount)} على <bdi>${esc(r.server)}</bdi></span>
            <span class="row-sub">${moneyIn(r.price, r.currency)} · ${(r.payments || []).map((m) => PAY_LABEL[m] || m).join(' · ') || '—'}</span>
            <span class="row-sub">بالموافقة انت موافق على <button type="button" class="linklike" data-go="agreement">اتفاقية الاستخدام</button>.</span>
            <span class="req-actions">
              ${needsAgreement()
                ? `<button class="btn primary small" data-agree-then="request" data-agree-id="${r.id}">أوافق على الاتفاقية وأقبل</button>`
                : `<button class="btn primary small" data-request-accept="${r.id}">موافق</button>`}
              <button class="btn ghost small" data-request-reject="${r.id}">رفض</button>
            </span>
          </span>
        </div>`).join('')}</div>` : ''}
    ${outgoing.length ? `<h2>طلباتك المستنية</h2>
      <div class="card static rows">${outgoing.map((r) => `
        <div class="row-item static">
          <span class="row-body">
            <span class="row-title">${qtyText(r.item, r.amount)} على <bdi>${esc(r.server)}</bdi> · <bdi>${esc(r.owner.name)}</bdi></span>
            <span class="row-sub">مستني موافقة صاحب الإعلان · ${moneyIn(r.price, r.currency)}</span>
          </span>
        </div>`).join('')}</div>` : ''}`;
}

function myOrdersView() {
  const orders = state.orders || [];
  const active = orders.filter((o) => o.status !== 'done' && o.status !== 'canceled');
  const finished = orders.filter((o) => o.status === 'done' || o.status === 'canceled');
  const withOrder = new Set(orders.map((o) => o.offerId));
  const myOffers = (state.offers || []).filter((o) => o.ownerId === state.me?.id);
  const waiting = myOffers.filter((o) => availableOf(o) > 0);
  return `${header()}
    <h2>أوردراتي</h2>
    ${requestsBlock()}
    <div class="stats">
      <div class="stat"><span class="n">${active.length}</span><span class="l">نشطة</span></div>
      <div class="stat"><span class="n">${finished.length}</span><span class="l">تمت</span></div>
      <div class="stat"><span class="n">${waiting.length}</span><span class="l">إعلانات متاحة</span></div>
    </div>
    ${sectionHead('أوردرات نشطة', active.length)}
    ${active.length ? active.map(myOrderCard).join('') : '<p class="muted">مفيش أوردرات نشطة دلوقتي.</p>'}
    ${sectionHeadLink('أوردرات تمت', finished.length, 'finishedorders')}
    ${finished.length ? finished.slice(0, 5).map(myOrderCard).join('') : '<p class="muted">لسه مفيش أوردر اتقفل.</p>'}
    ${finished.length > 5 ? '<p class="info-note">في أوردرات تانية في صفحة «أوردرات تمت».</p>' : ''}
    ${sectionHead('إعلاناتي المتاحة', waiting.length)}
    ${waiting.length ? `<div class="listings">${waiting.map((o) => offerNoOrderCard(o, withOrder.has(o.id))).join('')}</div>` : '<p class="muted">مفيش إعلانات فيها كمية متاحة دلوقتي.</p>'}
  `;
}

function resetPasswordView() {
  const token = new URLSearchParams(location.search).get('t') || '';
  return `<div class="auth">
    <div class="auth-brand" aria-label="Sro Market">
      <img class="brand-mark" src="/logo-mark.png" width="26" height="26" alt="" />
      <span class="brand-word"><b>SRO</b><i>MARKET</i></span>
    </div>
    <h2 style="text-align:center">باسورد جديد</h2>
    <p class="muted" style="text-align:center">اكتب الباسورد الجديد مرتين. كل الجلسات القديمة هتتقفل بعد الحفظ.</p>
    ${!token ? '<p class="error">اللينك ناقص. اطلب لينك جديد من صفحة الدخول.</p>' : ''}
    <form id="resetForm" data-token="${esc(token)}">
      <div class="field"><label for="np">الباسورد الجديد</label>
        <input id="np" name="np" type="password" autocomplete="new-password" minlength="6" required /></div>
      <div class="field"><label for="np2">تأكيد الباسورد</label>
        <input id="np2" name="np2" type="password" autocomplete="new-password" minlength="6" required /></div>
      ${state.error ? `<p class="error">${esc(state.error)}</p>` : ''}
      <div class="actions"><button class="btn primary" type="submit" ${state.busy || !token ? 'disabled' : ''}>احفظ الباسورد</button></div>
    </form>
    <div class="actions"><button class="btn ghost" type="button" data-go="auth">رجوع للدخول</button></div>
  </div>`;
}

function finishedOrdersView() {
  const orders = state.orders || [];
  const finished = orders.filter((o) => o.status === 'done' || o.status === 'canceled');
  const shown = finished.slice(0, state.finishedLimit || 20);
  return `${header()}
    <h2>أوردرات تمت</h2>
    <p class="muted">كل الأوردرات اللي اتقفلت.</p>
    ${finished.length ? shown.map(myOrderCard).join('') : '<p class="muted">لسه مفيش أوردر اتقفل.</p>'}
    ${finished.length > shown.length
      ? `<div class="actions"><button class="btn ghost" data-finished-more="1">شوف المزيد</button></div>`
      : ''}
  `;
}

function agreementState(order) {
  const s = order.agreement || {};
  if (s.seller && s.buyer) return 'البايع والمشتري موافقين';
  const missing = [!s.seller ? 'البايع' : '', !s.buyer ? 'المشتري' : ''].filter(Boolean).join(' و');
  return `لسه ${missing} موافقش عليها`;
}

function orderView() {
  const order = state.order;
  if (!order) return `${header()}<p class="muted">اختار أوردر الأول.</p>`;
  const stepKey = order.status === 'disputed' && state.orderDispute?.previousStatus ? state.orderDispute.previousStatus : order.status;
  const stepIndex = STATUS_STEPS.findIndex((s) => s.key === stepKey);
  const isMiddle = order.middle.id === state.me?.id;
  const canMove = state.me?.role === 'middle';
  const next = NEXT[order.status];
  const mine = (id) => id === state.me?.id;
  return `${header()}
    <h2>أوردر ${esc(order.code)}</h2>
    <p class="code" dir="ltr">${esc(order.code)}</p>
    <p class="muted">${esc(kindLabel(order.kind, order.item))} · ${esc(order.server)} · اتفتح ${dayOf(order.createdAt)}</p>
    ${(state.pub && (state.pub.supportDiscord || state.pub.supportHours)) ? `<div class="order-contact">${hoursHtml()}${state.pub.supportDiscord ? `<div class="actions"><a class="btn small ghost" href="${esc(state.pub.supportDiscord)}" target="_blank" rel="noopener">افتح ديسكورد Sro Market</a></div>` : ''}</div>` : ''}
    <ol class="steps">
      ${order.status === 'canceled'
        ? '<li class="done"><span class="dot"></span><span>الأوردر ملغي</span></li>'
        : STATUS_STEPS.map((step, index) => `<li class="${index <= stepIndex ? 'done' : ''}"><span class="dot"></span><span>${step.label}</span></li>`).join('')}
    </ol>
    <dl class="facts">
      <div><dt>الصنف</dt><dd>${esc(itemLabel(order.item))}</dd></div>
      <div><dt>الكمية</dt><dd>${qtyText(order.item, order.amount)}</dd></div>
      <div><dt>السعر</dt><dd>${moneyIn(order.price, order.currency)}</dd></div>
      <div><dt>العمولة (${order.feePct} بالميّة)</dt><dd>${moneyIn(order.fee, order.currency)}</dd></div>
      <div><dt>صافي البايع</dt><dd>${moneyIn(order.netToSeller, order.currency)}</dd></div>
      <div><dt>طريقة الدفع</dt><dd>${(order.payments || []).map((m) => PAY_LABEL[m] || m).join(' · ') || '—'}</dd></div>
      ${order.payout ? `<div><dt>بيانات الاستلام</dt><dd>${[
          order.payout.vodafone ? `<span class="pay-line">فودافون كاش: <bdi>${esc(order.payout.vodafone)}</bdi></span>` : '',
          order.payout.binance ? `<span class="pay-line">بينانس: <bdi>${esc(order.payout.binance)}</bdi></span>` : '',
        ].filter(Boolean).join('')}</dd></div>` : ''}
      <div><dt>البايع</dt><dd class="party">${order.seller.photoUrl ? `<img class="mini-avatar" src="${esc(order.seller.photoUrl)}" alt="" />` : ''}${esc(order.seller.name)}${mine(order.seller.id) ? ' (انت)' : ''}</dd></div>
      <div><dt>المشتري</dt><dd class="party">${order.buyer.photoUrl ? `<img class="mini-avatar" src="${esc(order.buyer.photoUrl)}" alt="" />` : ''}${esc(order.buyer.name)}${mine(order.buyer.id) ? ' (انت)' : ''}</dd></div>
      <div><dt>الوسيط</dt><dd class="party">${order.middle.photoUrl ? `<img class="mini-avatar" src="${esc(order.middle.photoUrl)}" alt="" />` : ''}${esc(order.middle.name)}${isMiddle ? ' (انت)' : ''}</dd></div>
      <div><dt>اتفاقية الاستخدام</dt><dd>${agreementState(order)}</dd></div>
    </dl>
    ${!state.me?.agreedAt ? `<div class="note">انت لسه موافقتش على <button type="button" class="linklike" data-go="agreement">اتفاقية الاستخدام</button>.
      <div class="actions"><button class="btn primary" data-agree="1">أوافق على الاتفاقية</button></div></div>` : ''}
    ${canMove && !isMiddle && order.status !== 'done' && order.status !== 'canceled' ? `<div class="note">الأوردر ده مع ${esc(order.middle.name)}. تقدر تستلمه وتكمل عليه انت.
      <div class="actions"><button class="btn" data-take-order="${order.id}">استلم الأوردر ده</button></div></div>` : ''}
    ${next && canMove ? `<div class="actions"><button class="btn primary" data-status="${next}">${NEXT_LABEL[next]}</button></div>` : ''}
    ${next && !canMove ? '<p class="muted">الوسيط هو اللي بيحرك الخطوات.</p>' : ''}
    ${order.status === 'done' ? `<p>الأوردر خلص. عمولة الوسيط ${moneyIn(order.fee, order.currency)} وصافي البايع ${moneyIn(order.netToSeller, order.currency)}.</p>` : ''}
    ${order.status !== 'done' && order.status !== 'canceled'
      ? `<div class="actions"><button class="btn ghost" data-status="canceled">إلغاء الأوردر</button></div>` : ''}
    ${order.status === 'disputed' ? `<div class="note danger-note">الأوردر ده عليه نزاع مفتوح، والخطوات واقفة لحد ما المسؤول يحله. ${state.orderDispute ? `السبب: ${esc(state.orderDispute.reason)}` : ''}</div>` : ''}
    ${payBlock(order)}
    ${disputeBlock(order)}
    ${order.status === 'done' ? `<div class="actions"><a class="btn" href="/r/${encodeURIComponent(order.code)}" target="_blank" rel="noopener">إيصال الأوردر</a><button class="btn ghost" data-share-receipt="${esc(order.code)}">شارك الإيصال</button></div>` : ''}
    ${ratingBlock(order, mine)}
    ${chatBlock()}
    <div class="actions"><button class="btn" data-go="orders">كل الأوردرات</button></div>`;
}

function payBlock(order) {
  const me = state.me;
  if (!me || !order || !order.payTo) return '';
  const isBuyer = order.buyer.id === me.id;
  const isMiddle = order.middle.id === me.id;
  if (!isBuyer && !isMiddle) return '';
  if (order.status === 'done' || order.status === 'canceled' || order.status === 'disputed') return '';
  const tr = order.transfer || null;
  const method = order.payTo.method === 'binance' ? 'binance' : 'vodafone';
  const cash = order.payTo.cash || [];
  const binance = order.payTo.binance || '';
  const amount = moneyIn(order.price, order.currency);
  const trBox = tr ? `<div class="fact-line"><span>التحويل المسجل</span><b>${moneyIn(tr.amount, tr.currency)} · <bdi dir="ltr">${esc(tr.reference || '—')}</bdi></b></div>
      <div class="fact-line"><span>حوّلت على</span><b dir="ltr">${esc(tr.dest || '—')}</b></div>
      <div class="fact-line"><span>وقت التحويل</span><b dir="ltr">${esc(String(tr.paidAt || '').slice(0, 16).replace('T', ' '))}</b></div>
      <div class="fact-line"><span>حالة التحويل</span><b>${tr.status === 'confirmed' ? 'اتأكد من الوسيط' : tr.status === 'rejected' ? 'مرفوض — ابعت تاني' : 'مستني تأكيد الوسيط'}</b></div>` : '';
  const decide = isMiddle && tr && tr.status === 'submitted'
    ? `<div class="actions">
        <button class="btn primary" data-confirm-transfer="${tr.id}">الفلوس وصلت</button>
        <button class="btn ghost" data-reject-transfer="${tr.id}">مش وصلت</button>
      </div>` : '';
  if (isMiddle) {
    return `<section class="info-card">
      <h3 class="info-title">تحويل المشتري</h3>
      <p class="info-note">${tr ? 'المشتري سجّل تحويل. راجع المبلغ والمرجع وأكد إن الفلوس وصلت.' : 'لسه المشتري مسجلش تحويل. التحويل المسجل بيظهر هنا تلقائيًا.'}</p>
      ${trBox}
      ${decide}
    </section>`;
  }
  if (order.status === 'paid') {
    return `<section class="info-card">
      <h3 class="info-title">الدفع</h3>
      ${trBox || '<p class="info-note">الفلوس اتأكدت عند الوسيط.</p>'}
    </section>`;
  }
  const lines = method === 'binance'
    ? `<div class="fact-line"><span>بينانس</span><b dir="ltr">${esc(binance)}</b></div>
       <div class="actions"><button class="btn small" data-copy-text="${esc(binance)}">انسخ معرف بينانس</button></div>`
    : cash.map((n) => `<div class="fact-line"><span>فودافون كاش</span><b dir="ltr">${esc(n)}</b></div>`).join('')
      + `<div class="actions">${cash.map((n) => `<button class="btn small" data-copy-text="${esc(n)}">انسخ ${esc(n)}</button>`).join('')}</div>`;
  const form = state.transferForm ? `<div class="field"><label for="trAmount">المبلغ اللي حوّلته</label>
      <input id="trAmount" inputmode="decimal" value="${esc(String(order.price))}" /></div>
    <div class="field"><label for="trRef">رقم العملية أو آخر 4 أرقام</label><input id="trRef" dir="ltr" placeholder="1234" maxlength="40" /></div>
    <div class="field"><label for="trDest">حوّلت على</label>
      <select id="trDest">${(method === 'binance' ? [binance] : cash).map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('')}</select></div>
    <div class="field"><label for="trNote">ملاحظة (اختياري)</label><input id="trNote" maxlength="120" /></div>
    ${state.transferError ? `<p class="error">${esc(state.transferError)}</p>` : ''}
    <div class="actions">
      <button class="btn primary" data-send-transfer="1" ${state.transferSending ? 'disabled' : ''}>سجّل التحويل</button>
      <button class="btn ghost" data-cancel-transfer="1">إلغاء</button>
    </div>`
    : `<div class="actions"><button class="btn primary" data-open-transfer="1">حوّلت الفلوس — سجّل التحويل</button></div>`;
  return `<section class="info-card">
    <h3 class="info-title">حوّل ${amount} على</h3>
    <p class="info-note">حوّل قيمة الأوردر بالظبط على أي رقم من اللي تحت، وبعدها سجّل التحويل عشان الوسيط يأكده.</p>
    ${lines}
    ${trBox}
    ${tr && tr.status === 'submitted' ? '' : form}
  </section>`;
}

function disputeBlock(order) {
  if (order.status === 'disputed' || order.status === 'done' || order.status === 'canceled') return '';
  const mine = (id) => id === state.me?.id;
  if (!(mine(order.seller.id) || mine(order.buyer.id) || mine(order.middle.id))) return '';
  if (state.disputeForm) {
    const REASONS = ['السلك مش وصل', 'الفلوس مش وصلت', 'الطرف التاني مش بيرد', 'الكمية أو السعر مش زي الاتفاق', 'حاجة تانية'];
    return `<section class="info-card">
      <h3 class="info-title">افتح نزاع</h3>
      <p class="info-note">النزاع بيوقف الأوردر لحد ما المسؤول يراجعه ويقرر. استخدمه لما الاتفاق يتعطل بجد.</p>
      <div class="chips">${REASONS.map((x) => `<button type="button" class="chip${state.disputeReason === x ? ' is-active' : ''}" data-dispute-reason="${esc(x)}">${esc(x)}</button>`).join('')}</div>
      <div class="field"><label for="disputeDetails">احكي اللي حصل</label><textarea id="disputeDetails" maxlength="600" rows="3" placeholder="اكتب التفاصيل اللي تساعد المسؤول يقرر">${esc(state.disputeDetails || '')}</textarea></div>
      ${state.disputeError ? `<p class="error">${esc(state.disputeError)}</p>` : ''}
      <div class="actions">
        <button class="btn primary" data-send-dispute="1">ابعت النزاع للمسؤول</button>
        <button class="btn ghost" data-cancel-dispute="1">إلغاء</button>
      </div>
    </section>`;
  }
  return `<div class="actions"><button class="btn ghost" data-open-dispute="1">افتح نزاع على الأوردر</button></div>`;
}

function suggestView() {
  if (!state.me) return `${header()}<p class="muted">سجل دخول عشان تبعت مقترح.</p>`;
  return `${header()}
    <h2>اقترح</h2>
    <p class="muted">عندك فكرة أو حاجة مضايقاك في التطبيق؟ اكتبها هنا وبتوصل للمسؤول على طول. مش شرط تكون عارف تحلها، اكتب اللي شايفه وبس.</p>
    <div class="field"><label for="suggestBody">مقترحك</label><textarea id="suggestBody" maxlength="600" rows="5" placeholder="مثال: عايز أعرف مين أنزل إعلان قبل كده على نفس السيرفر">${esc(state.suggestBody || '')}</textarea></div>
    ${state.suggestError ? `<p class="error">${esc(state.suggestError)}</p>` : ''}
    <div class="actions"><button class="btn primary" data-send-suggest="1">ابعت المقترح</button></div>
    <p class="info-note">الحد 5 مقترحات في اليوم، والمقترح بيوصل للمسؤول بس.</p>`;
}

function adminSuggestionsView() {
  const list = state.adminSuggestions || [];
  const open = list.filter((x) => x.status === 'open').length;
  if (!list.length) return `${header()}<h2>المقترحات</h2><p class="muted">مفيش مقترحات لسه.</p>`;
  const rows = list.map((x) => `<div class="acct-row">
      <div class="acct-head">
        <span class="avatar small">${esc((x.user || '?').charAt(0))}</span>
        <div class="acct-main">
          <b>${esc(x.user)}</b>
          <span class="muted">${esc(timeAgo(x.createdAt))}${x.page ? ` · من صفحة ${esc(x.page)}` : ''}</span>
        </div>
      </div>
      <p class="acct-note">${esc(x.body)}</p>
      ${x.status === 'open'
        ? `<div class="admin-inline-actions">
             <button class="btn small primary" data-close-suggest="${x.id}" data-outcome="done">اتعمل</button>
             <button class="btn small ghost" data-close-suggest="${x.id}" data-outcome="dismiss">مش وقته</button>
           </div>`
        : `<p class="muted">${x.outcome === 'dismiss' ? 'اتأجل' : 'اتعمل'}</p>`}
    </div>`).join('');
  return `${header()}<h2>المقترحات${open ? ` · ${open} جديد` : ''}</h2>
    <p class="muted">كل اللي المستخدمين بيقترحوه. "اتعمل" و"مش وقته" بيقفلوا المقترح ويفضلوا في السجل.</p>
    ${rows}`;
}

async function loadAdminSuggestions() {
  if (!state.me || state.me.role !== 'middle') { state.adminSuggestions = []; return; }
  try {
    const res = await api('/api/admin/suggestions');
    state.adminSuggestions = res.suggestions || [];
  } catch { state.adminSuggestions = []; }
}

async function sendSuggestion() {
  const box = document.getElementById('suggestBody');
  const text = box ? box.value.trim() : '';
  if (text.length < 5) { state.suggestError = 'اكتب المقترح في سطرين على الأقل.'; state.suggestBody = text; render(); return; }
  try {
    await api('/api/suggestions', { method: 'POST', body: { body: text, page: state.view } });
    state.suggestBody = '';
    state.suggestError = '';
    toast('وصل مقترحك للمسؤول، شكرًا.');
    go('menu');
  } catch (e) {
    state.suggestError = e.message || 'المقترح مروحش، جرب تاني.';
    state.suggestBody = text;
    render();
  }
}

async function closeSuggestion(id, outcome) {
  try {
    await api('/api/admin/suggestions/' + id, { method: 'POST', body: { outcome } });
    await loadAdminSuggestions();
    toast(outcome === 'dismiss' ? 'المقترح اتأجل.' : 'المقترح اتقفل كمنفّذ.');
    render();
  } catch (e) {
    toast(e.message || 'مش قادرين نقفل المقترح.');
  }
}

function adminDisputesView() {
  const list = state.adminDisputes || [];
  const open = list.filter((d) => d.status === 'open').length;
  if (!list.length) return `${header()}<h2>النزاعات</h2><p class="muted">مفيش نزاعات لسه.</p>`;
  const rows = list.map((d) => `<div class="acct-row">
      <div class="acct-head">
        <span class="avatar small">${esc((d.reason || '?').charAt(0))}</span>
        <div class="acct-main">
          <b>${esc(d.reason)}</b>
          <span class="muted">أوردر ${esc(d.code)} · ${esc(d.server)} · ${esc(d.opener)} · ${esc(timeAgo(d.createdAt))}</span>
        </div>
      </div>
      ${d.details ? `<p class="acct-note">${esc(d.details)}</p>` : ''}
      ${d.status === 'open'
        ? `<div class="admin-inline-actions">
             <button class="btn small primary" data-resolve-dispute="${d.id}" data-action="resume">رجّع الأوردر زي ما كان</button>
             <button class="btn small danger" data-resolve-dispute="${d.id}" data-action="cancel">الغي الأوردر</button>
           </div>`
        : `<p class="muted">${esc(d.resolution || 'اتقفل')}</p>`}
    </div>`).join('');
  return `${header()}<h2>النزاعات${open ? ` · ${open} مفتوح` : ''}</h2>
    <p class="muted">أوردرات اتحبس فيها الشغل لحد ما تقرر. "رجّع زي ما كان" بيكمّل من نفس الخطوة، و"الغي الأوردر" بيرجّع الكمية للإعلان.</p>
    ${rows}`;
}

async function loadAdminDisputes() {
  if (!state.me || state.me.role !== 'middle') { state.adminDisputes = []; return; }
  try {
    const res = await api('/api/admin/disputes');
    state.adminDisputes = res.disputes || [];
  } catch { state.adminDisputes = []; }
}

async function sendDispute() {
  const order = state.order;
  if (!order) return;
  if (!state.disputeReason) { state.disputeError = 'اختار سبب النزاع.'; render(); return; }
  const box = document.getElementById('disputeDetails');
  try {
    await api(`/api/orders/${order.id}/dispute`, { method: 'POST', body: { reason: state.disputeReason, details: box ? box.value : '' } });
    state.disputeForm = false;
    state.disputeReason = '';
    state.disputeError = '';
    toast('النزاع وصل للمسؤول، والأوردر اتوقف لحد ما يتراجع.');
    const res = await api('/api/orders/' + order.id);
    state.order = res.order;
    state.orderDispute = res.dispute || null;
    render();
  } catch (e) {
    state.disputeError = e.message || 'النزاع مروحش، جرب تاني.';
    render();
  }
}

async function resolveDispute(id, action) {
  try {
    await api('/api/admin/disputes/' + id, { method: 'POST', body: { action } });
    await loadAdminDisputes();
    toast(action === 'cancel' ? 'الأوردر اتلغى والكمية رجعت للإعلان.' : 'الأوردر رجع زي ما كان.');
    render();
  } catch (e) {
    toast(e.message || 'مش قادرين نحل النزاع دلوقتي.');
  }
}

function ratingBlock(order, mine) {
  if (order.status !== 'done') return '';
  const isParty = mine(order.seller.id) || mine(order.buyer.id);
  if (!isParty) return '';
  const all = state.orderRatings || [];
  const myRate = all.find((r) => r.raterId === state.me?.id);
  const theirRate = all.find((r) => r.raterId !== state.me?.id);
  const stars = (n) => `${'★'.repeat(n)}${'☆'.repeat(5 - n)}`;
  if (myRate) {
    return `<section class="info-card">
      <h3 class="info-title">تقييمك</h3>
      <div class="fact-line"><span>${stars(myRate.stars)}</span><b><bdi>${myRate.stars}</bdi> / 5</b></div>
      ${myRate.comment ? `<p class="info-note">${esc(myRate.comment)}</p>` : ''}
      ${theirRate ? `<p class="info-note">الطرف التاني قيّمك: ${stars(theirRate.stars)} (<bdi>${theirRate.stars}</bdi> / 5)</p>` : '<p class="info-note">الطرف التاني لسه مقيّمش.</p>'}
    </section>`;
  }
  const picked = state.rateStars || 0;
  return `<section class="info-card">
    <h3 class="info-title">قيّم الطرف التاني</h3>
    <p class="info-note">الأوردر خلص. التقييم بيساعد الناس تعرف مين بيتعامل صح، وبيظهر في صفحة البايع.</p>
    <div class="chips">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="chip${picked >= n ? ' is-active' : ''}" data-rate-star="${n}">${stars(n)}</button>`).join('')}</div>
    <div class="field"><label for="rateComment">كلمة عن التعامل (اختياري)</label><textarea id="rateComment" maxlength="300" rows="2" placeholder="سريع، محترم، التزم بالوقت..."></textarea></div>
    <div class="actions"><button class="btn primary" data-send-rate="1">ابعت التقييم</button></div>
  </section>`;
}

async function loadOrderRatings() {
  if (!state.order) { state.orderRatings = []; return; }
  try {
    const res = await api('/api/orders/' + state.order.id);
    state.orderRatings = res.ratings || [];
    state.orderDispute = res.dispute || null;
    if (res.order && res.order.status) state.order = { ...state.order, status: res.order.status };
  } catch { state.orderRatings = []; state.orderDispute = null; }
}

async function sendRating() {
  const order = state.order;
  const stars = Number(state.rateStars || 0);
  if (!order) return;
  if (!stars) { toast('اختار كام نجمة الأول.'); return; }
  const box = document.getElementById('rateComment');
  try {
    await api(`/api/orders/${order.id}/rate`, { method: 'POST', body: { stars, comment: box ? box.value : '' } });
    state.rateStars = 0;
    await loadOrderRatings();
    toast('شكرًا، التقييم اتسجل.');
    render();
  } catch (e) {
    toast(e.message || 'التقييم مروحش، جرب تاني.');
  }
}

function emailVerifyBanner() {
  const me = state.me;
  if (!me || !me.email || me.emailVerified) return '';
  return `<div class="verify-bar" role="status">
    <div class="verify-text">
      <b>إيميلك مش متأكد</b>
      <span>بعتنا لينك على <bdi dir="ltr">${esc(me.email)}</bdi>. افتحه وأكد حسابك.</span>
    </div>
    <button class="btn small primary" type="button" data-resend-verify="1" ${state.busy ? 'disabled' : ''}>ابعت اللينك تاني</button>
  </div>`;
}

function verifyToastFromUrl() {
  try {
    const params = new URLSearchParams(location.search);
    const v = params.get('verify');
    if (!v) return;
    history.replaceState({}, '', location.pathname + location.hash);
    const pw = params.get('password');
    if (pw) {
      history.replaceState({}, '', location.pathname + location.hash);
      toast(pw === 'ok' ? 'الباسورد اتغير. سجل دخول بالباسورد الجديد.' : 'لينك تغيير الباسورد مش صحيح أو انتهت صلاحيته.');
      return;
    }
    if (v === 'ok') toast('إيميلك اتأكد، حسابك اتفعّل.');
    else if (v === 'bad') toast('لينك التأكيد مش صحيح أو استخدم قبل كده.');
    else toast('لينك التأكيد ناقص.');
  } catch (error) {
  }
}

function chatTime(value) {
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  } catch (error) {
    return '';
  }
}

function scrollChatToEnd() {
  const box = document.getElementById('messages');
  if (box) box.scrollTop = box.scrollHeight;
}

/** بنصغّر الصورة قبل الإرسال عشان تتبعت بسرعة ومتعديش حد السيرفر. */
function readChatPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('مش قادرين نقرا الصورة.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('الصورة مش مقروءة.'));
      img.onload = () => {
        const max = 1280;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function chatBlock() {
  const me = state.me?.id;
  const rows = state.messages.length
    ? state.messages.map((m) => {
      const mine = m.userId === me;
      const photo = m.photo
        ? `<button type="button" class="msg-photo" data-zoom-photo="${esc(m.photo)}"><img src="${esc(m.photo)}" alt="صورة في الشات" loading="lazy" /></button>`
        : '';
      const text = m.body ? `<span class="body">${esc(m.body)}</span>` : '';
      return `<div class="msg ${mine ? 'mine' : ''}">
        <span class="who">${esc(m.user)}<span class="msg-time">${chatTime(m.createdAt)}</span></span>
        ${photo}${text}
      </div>`;
    }).join('')
    : '<p class="chat-empty">مفيش رسايل لسه. ابدأ بالكود والاتفاق.</p>';
  const pending = state.chatPhoto
    ? `<div class="chat-photo-pick"><img src="${esc(state.chatPhoto)}" alt="الصورة اللي هتتبعت" /><button type="button" class="btn small ghost" data-clear-chat-photo="1">شيل الصورة</button></div>`
    : '';
  return `<section class="chat" aria-label="شات الأوردر">
    <div class="chat-head">
      <h3>شات الأوردر</h3>
      <span class="chat-note">البايع والمشتري والوسيط بس</span>
    </div>
    <div class="chat-box">
      <div class="messages" id="messages">${rows}</div>
    </div>
    ${pending}
    <form id="chatForm" class="chat-form">
      <label class="chat-photo-btn" for="chatPhotoInput" title="ابعت صورة" aria-label="ابعت صورة"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M9 4l-1.5 2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-2.5L15 4H9zm3 5a4 4 0 1 1 0 8 4 4 0 0 1 0-8z"/></svg></label>
      <input id="chatPhotoInput" type="file" accept="image/*" hidden />
      <input id="chatInput" placeholder="اكتب رسالة" autocomplete="off" maxlength="1000" />
      <button class="btn primary" type="submit">ابعت</button>
    </form>
  </section>`;
}

const GATED_VIEWS = ['new', 'order', 'orders', 'myorders', 'account', 'settings', 'finishedorders', 'adminservers', 'adminusers', 'adminstats', 'adminreports', 'admindisputes', 'report', 'favorites', 'suggest', 'adminsuggestions', 'notices', 'myads', 'stats'];


/* ===================== الإشعارات ===================== */
async function loadNotices() {
  try {
    const data = await api('/api/notices');
    state.notices = data.notices || [];
    state.noticesUnread = data.unread || 0;
  } catch (error) {
    state.noticesError = error.message;
  }
}

async function markNoticesRead() {
  try {
    await api('/api/notices/read', { method: 'POST', body: {} });
    state.alerts = { ...(state.alerts || {}), notices: 0 };
  } catch {}
}

function noticeTarget(n) {
  const ref = String((n && n.ref) || '');
  if (ref.startsWith('order:')) {
    const id = Number(ref.slice(6));
    if (id) return { type: 'order', id };
  }
  if (ref.startsWith('request:')) return { type: 'request' };
  // إشعارات قديمة من غير مرجع: نستخرج كود الأوردر من نص الإشعار.
  const code = String((n && n.body) || '').match(/ZM-[A-Z0-9]{4}/);
  if (code) return { type: 'code', code: code[0] };
  if (n && (n.kind === 'order_request' || n.kind === 'admin_order_request')) return { type: 'request' };
  return null;
}

function noticesView() {
  const list = state.allNotices || state.notices || [];
  return `${header()}
    <h2>الإشعارات</h2>
    <p class="muted">كل اللي حصل على حسابك: طلبات، تغيير حالة أوردرات، تحذيرات، ونزاعات.</p>
    ${list.length ? `<div class="rows">${list.map((n) => `<button class="row-item notice-row" data-notice-open="${n.id}">
        <span class="row-icon">${n.kind === 'warn' ? '!' : (n.readAt ? '•' : '●')}</span>
        <span class="row-body">
          <span class="row-title">${esc(n.body)}</span>
          <span class="row-sub">${dayOf(n.createdAt)}${n.readAt ? '' : ' · جديد'}</span>
        </span>
        <span class="row-chevron">‹</span>
      </button>`).join('')}</div>` : '<p class="muted">مفيش إشعارات لسه. لما يحصل جديد على أوردراتك هيظهر هنا.</p>'}
    ${!state.allNotices && (state.notices || []).length >= 10
      ? '<div class="actions"><button class="btn ghost" data-notices-all="1">شوف كل الإشعارات القديمة</button></div>'
      : ''}
  `;
}

/* ===================== إعلاناتي ===================== */
function myAdsView() {
  const mine = (state.offers || []).filter((o) => o.ownerId === state.me?.id);
  const active = mine.filter((o) => !o.paused && availableOf(o) > 0);
  const paused = mine.filter((o) => o.paused);
  const gone = mine.filter((o) => !o.paused && availableOf(o) <= 0);
  const card = (o) => `<section class="info-card">
    <h3 class="info-title">${esc(kindLabel(o.kind, o.item))} · ${esc(o.server)}</h3>
    <div class="fact-line"><span>الكمية</span><b>${qtyText(o.item, o.amount)}</b></div>
    <div class="fact-line"><span>الفاضل</span><b>${qtyText(o.item, availableOf(o))}</b></div>
    <div class="fact-line"><span>سعر الـ${perLabel(o.item)}</span><b dir="ltr">${(o.payments || []).length ? (o.payments || []).map((m) => moneyIn(unitFor(o, CUR_OF[m]), CUR_OF[m])).join(' · ') : moneyIn(unitOf(o), 'EGP')}</b></div>
    <div class="fact-line"><span>الحالة</span><b class="${o.paused ? 'warn-text' : availableOf(o) > 0 ? 'ok-text' : ''}">${o.paused ? 'موقوف' : availableOf(o) > 0 ? 'متاح في السوق' : 'خلص'}</b></div>
    <div class="actions">
      <button class="btn small" data-offer="${o.id}">افتح</button>
      <button class="btn small ghost" data-edit-offer="${o.id}">تعديل</button>
      <button class="btn small ghost" data-pause-offer="${o.id}" data-paused="${o.paused ? '1' : '0'}">${o.paused ? 'رجّعه للسوق' : 'وقّفه'}</button>
      <button class="btn small danger" data-delete-offer="${o.id}">امسح</button>
    </div>
  </section>`;
  return `${header()}
    <h2>إعلاناتي</h2>
    <p class="muted">كل إعلاناتك في مكان واحد: الكمية الفاضلة، السعر، وتقدر توقف إعلان مؤقتًا من غير ما تمسحه.</p>
    <div class="stats">
      <div class="stat"><span class="n">${active.length}</span><span class="l">متاح</span></div>
      <div class="stat"><span class="n">${paused.length}</span><span class="l">موقوف</span></div>
      <div class="stat"><span class="n">${gone.length}</span><span class="l">خلص</span></div>
    </div>
    ${mine.length ? [...active, ...paused, ...gone].map(card).join('') : `<p class="muted">مفيش إعلانات لسه.</p><div class="actions"><button class="btn primary" data-go="new">اعمل إعلان</button></div>`}
  `;
}

/* ===================== متابعة أوردر بكود ===================== */
async function trackOrder() {
  const input = document.getElementById('trackCode');
  const code = (input?.value || '').trim().toUpperCase();
  state.trackError = '';
  state.trackOrder = null;
  try {
    const data = await api('/api/track?code=' + encodeURIComponent(code));
    state.trackOrder = data.order;
  } catch (error) {
    state.trackError = error.message || 'مش قادرين نلاقي الأوردر ده.';
  }
  render();
}

function trackView() {
  const o = state.trackOrder;
  const steps = ['requested', 'silk', 'paid', 'done'];
  const labels = { requested: 'الأوردر اتفتح', silk: 'السلك محجوز', paid: 'الفلوس وصلت', done: 'الأوردر خلص' };
  const index = o ? steps.indexOf(o.status) : -1;
  return `${header()}
    <h2>متابعة أوردر بكود</h2>
    <p class="muted">اكتب كود الأوردر (زي ZM-AB12) وشوف حالته من غير ما تحتاج تسجل دخول.</p>
    <div class="field">
      <label for="trackCode">كود الأوردر</label>
      <input id="trackCode" dir="ltr" placeholder="ZM-AB12" value="${esc(state.trackCodeValue || '')}" />
    </div>
    <div class="actions"><button class="btn primary" data-track-go="1">شوف الأوردر</button></div>
    ${state.trackError ? `<p class="error">${esc(state.trackError)}</p>` : ''}
    ${o ? `<section class="info-card">
      <h3 class="info-title">أوردر <bdi>${esc(o.code)}</bdi></h3>
      <div class="fact-line"><span>الحالة</span><b>${o.status === 'canceled' ? 'ملغي' : (labels[o.status] || o.status)}</b></div>
      <div class="fact-line"><span>السيرفر</span><b>${esc(o.server)}</b></div>
      <div class="fact-line"><span>الصنف</span><b>${esc(itemLabel(o.item))}</b></div>
      <div class="fact-line"><span>الكمية</span><b>${qtyText(o.item, o.amount)}</b></div>
      <div class="fact-line"><span>القيمة</span><b dir="ltr">${moneyIn(o.price, o.currency)}</b></div>
      <div class="fact-line"><span>البايع</span><b>${esc(o.seller)}</b></div>
      <div class="fact-line"><span>المشتري</span><b>${esc(o.buyer)}</b></div>
      <div class="fact-line"><span>الوسيط</span><b>${esc(o.middle)}</b></div>
      <div class="fact-line"><span>اتفتح</span><b>${dayOf(o.createdAt)}</b></div>
      <ol class="steps">${steps.map((k, i) => `<li class="${i <= index ? 'done' : ''}"><span class="dot"></span><span>${labels[k]}</span></li>`).join('')}</ol>
      <p class="info-note">تفاصيل الدفع وبيانات التواصل بتظهر لأطراف الأوردر بس.</p>
    </section>` : ''}
  `;
}

function privacyView() {
  return `${header()}
    <h2>سياسة الخصوصية</h2>
    <p class="muted">إيه البيانات اللي بنحفظها، ومين بيشوف إيه، وإزاي تحذف حسابك.</p>
    <div class="card static facts-card">
      <div class="fact-line"><span>الاسم والإيميل والموبايل</span><b>للدخول والتواصل بس</b></div>
      <div class="fact-line"><span>رقم الاستلام</span><b>للوسيط وصاحب الإعلان بس</b></div>
      <div class="fact-line"><span>الأوردر والشات</span><b>لأطراف الأوردر بس</b></div>
      <div class="fact-line"><span>الباسورد</span><b>مشفر، محدش يقراه</b></div>
    </div>
    <p class="info-note">مفيش بيع بيانات ولا مشاركة مع طرف تالت لأغراض تسويق، ومفيش تتبع موقع.</p>
    <div class="actions"><a class="btn primary" href="/privacy" target="_blank" rel="noopener">افتح الصفحة الكاملة</a></div>
  `;
}

/* ===================== صفحات: أسئلة، أرقام، عن التطبيق، تقييمات ===================== */
async function loadMarketStats() {
  try { state.marketStats = await api('/api/market/stats'); } catch { state.marketStats = null; }
}

async function loadReviews(userId) {
  const id = Number(userId) || state.middleId || 0;
  try {
    state.reviews = await api('/api/users/' + id + '/reviews');
    if (!state.reviewsName) {
      state.reviewsName = id === state.middleId ? (state.middleName || 'الوسيط') : (state.reviewsName || '');
    }
  } catch (error) {
    state.reviews = null;
  }
}

const FAQ = [
  ['إزاي الوساطة بتمشي؟', 'البايع ينزل إعلان، المشتري يفتح أوردر ويستنى موافقة البايع. بعد الموافقة الوسيط يستلم السلك، المشتري يحوّل الفلوس، الوسيط يسلّم السلك للشاري والفلوس للبايع ناقص العمولة.'],
  ['العمولة كام ومين بيدفعها؟', 'العمولة 5% من قيمة الأوردر، بتتخصم من صافي البايع. يعني لو بعت بـ1,000 ج.م، البايع يستلم 950 والوسيط 50.'],
  ['أنا مش مسجل، أقدر أشتري؟', 'تقدر تشوف السوق والإعلانات وتتابع أوردر بكود من غير تسجيل. عشان تفتح أوردر أو تنزل إعلان لازم حساب.'],
  ['إزاي أضمن إن الوسيط مش هياخد الفلوس ويهرب؟', 'الوسيط مسؤول عن الصفقة واسمه ظاهر في كل أوردر، وكل أوردر ليه كود وحالة مسجلة. أي خلاف بيتفتح عليه نزاع والمسؤول لازم يحله.'],
  ['لو حصلت مشكلة في أوردر؟', 'من شاشة الأوردر اضغط "فيه مشكلة". الأوردر بيتوقف فورًا، والمسؤول يراجعه ويقرر: يكمّل أو يرجّع الفلوس.'],
  ['الفلوس بتتدفع إزاي؟', 'الدفع بره التطبيق: المشتري يحوّل على فودافون كاش أو Binance ويبعت إثبات التحويل في شات الأوردر، والمسؤول يأكد إن الفلوس وصلت وبعدها الخطوات بتكمل. التطبيق مش بيحتفظ بفلوس ولا بأرصدة.'],
  ['السلك بيتسلّم إزاي؟', 'السلك بيتسلّم جوه اللعبة عن طريق الوسيط، والطرفين بيتفقوا على مكان التسليم في شات الأوردر.'],
  ['ممكن ألغي أوردر؟', 'قبل ما السلك يتحجز، صاحب الإعلان أو المشتري يقدروا يلغوا. بعد حجز السلك، الوسيط بس اللي يلغي.'],
  ['إزاي أتواصل معاكم؟', 'من "المساعدة والدعم" جوه القائمة، أو من "اقترح" لو عندك فكرة للتطبيق.'],
];

function faqView() {
  return `${header()}
    <h2>الأسئلة الشائعة</h2>
    <p class="muted">أهم اللي بيسأل عنه الناس قبل أول صفقة.</p>
    ${FAQ.map(([q, a], i) => `<section class="info-card">
      <h3 class="info-title">${i + 1}. ${q}</h3>
      <p class="info-note">${a}</p>
    </section>`).join('')}
  `;
}

function statsView() {
  if (state.me?.role !== 'middle') {
    return `${header()}<h2>أرقام السوق</h2><p class="muted">الصفحة دي للمسؤول بس.</p>`;
  }
  const s = state.marketStats;
  if (!s) return `${header()}<p class="muted">جاري التحميل…</p>`;
  return `${header()}
    <h2>أرقام السوق</h2>
    <p class="muted">أرقام حقيقية من الأوردرات اللي خلصت، مش تقديرات.</p>
    <div class="stats">
      <div class="stat"><span class="n">${s.orders}</span><span class="l">أوردر خلص</span></div>
      <div class="stat"><span class="n">${Number(s.silkTraded).toLocaleString('en-US')}</span><span class="l">سلك اتداول</span></div>
      <div class="stat"><span class="n">${Number(s.goldTraded || 0) < 1000 ? `${Number(s.goldTraded || 0).toLocaleString('en-US')}m` : `${(Math.round(Number(s.goldTraded || 0) / 10) / 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}b`}</span><span class="l">جولد اتداول</span></div>
      <div class="stat"><span class="n">${s.liveAds}</span><span class="l">إعلان متاح</span></div>
    </div>
    <section class="info-card">
      <div class="fact-line"><span>تداول بالجنيه</span><b dir="ltr">${moneyIn(s.volumeEGP, 'EGP')}</b></div>
      <div class="fact-line"><span>تداول بالدولار</span><b dir="ltr">${moneyIn(s.volumeUSD, 'USD')}</b></div>
      <div class="fact-line"><span>عمولات الوسيط</span><b dir="ltr">${moneyIn(s.commissionEGP, 'EGP')}</b></div>
      ${Number(s.commissionUSD || 0) > 0 ? `<div class="fact-line"><span>عمولات بالدولار</span><b dir="ltr">${moneyIn(s.commissionUSD, 'USD')}</b></div>` : ''}
      <div class="fact-line"><span>حسابات</span><b>${s.accounts}</b></div>
      <div class="fact-line"><span>سيرفرات عليها إعلانات</span><b>${s.servers}</b></div>
      <div class="fact-line"><span>تقييمات</span><b>${s.ratings}${s.ratingAvg ? ` · ${s.ratingAvg} من 5` : ''}</b></div>
    </section>
  `;
}

function aboutView() {
  return `${header()}
    <h2>عن التطبيق</h2>
    <div class="card static facts-card">
      <div class="fact-line"><span>الاسم</span><b>SRO MARKET</b></div>
      <div class="fact-line"><span>الإصدار</span><b dir="ltr">${APP_VERSION}</b></div>
      <div class="fact-line"><span>التخصص</span><b>وساطة سلك سلك رود</b></div>
      <div class="fact-line"><span>العمولة</span><b>${state.feePct}% من صافي البايع</b></div>
    </div>
    <p class="info-note">SRO MARKET تطبيق وساطة بين لاعبي سيرفرات سلك رود الخاصة: السلك والفلوس عند الوسيط لحد ما الطرفين يخلصوا، وكل حركة مسجلة.</p>
    <div class="rows">
      ${menuRow('faq', 'help', 'الأسئلة الشائعة', 'أهم 10 أسئلة عن الصفقة')}
      ${menuRow('privacy', 'doc', 'سياسة الخصوصية', 'بياناتك ومين بيشوفها')}
      ${menuRow('agreement', 'doc', 'اتفاقية الاستخدام', 'شروط المعاملة')}
      ${menuRow('support', 'help', 'المساعدة والدعم', 'شات مع المسؤول')}
    </div>
  `;
}

function reviewsView() {
  const r = state.reviews;
  if (!r) return `${header()}<p class="muted">جاري التحميل…</p>`;
  return `${header()}
    <h2>تقييمات ${esc(state.reviewsName || 'الحساب')}</h2>
    <p class="muted">${r.count ? `${r.count} تقييم · متوسط ${r.avg} من 5` : ''}</p>
    ${r.count ? '' : `<div class="empty"><p class="empty-title">لسه مفيش تقييمات</p><p class="muted">التقييم بيتفتح بعد أول صفقة بتخلص من غير نزاع. أول صفقة على الحساب ده هتبان هنا.</p></div>`}
    ${(r.reviews || []).map((x) => `<section class="info-card">
      <h3 class="info-title">${'★'.repeat(Math.max(0, Math.min(5, x.stars)))}${'☆'.repeat(5 - Math.max(0, Math.min(5, x.stars)))}</h3>
      ${x.comment ? `<p class="info-note">${esc(x.comment)}</p>` : '<p class="info-note muted">من غير تعليق</p>'}
      <div class="fact-line"><span>${esc(x.rater)}${x.code ? ` · <bdi>${esc(x.code)}</bdi>` : ''}</span><b>${dayOf(x.createdAt)}</b></div>
    </section>`).join('')}
  `;
}

async function loadPublicStats() {
  try { state.pub = await api('/api/public-stats'); } catch (error) { state.pub = null; }
}

// ساعات العمل بتتخزن "13:00-22:00" بتوقيت مصر، وبتتعرض بتوقيت الزائر كمان لو هو في بلد تانية.
function hoursHtml() {
  const raw = String((state.pub || {}).supportHours || '').trim();
  if (!raw) return '';
  const m = raw.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
  const label = state.lang === 'ar' ? 'ساعات العمل' : state.lang === 'tr' ? 'Çalışma saatleri' : 'Working hours';
  if (!m) return `<p class="info-line">${label}: <b>${esc(raw)}</b></p>`;
  const loc = state.lang === 'ar' ? 'ar-EG' : state.lang === 'tr' ? 'tr-TR' : 'en-GB';
  // ساعة الحائط بتاعة القاهرة -> اللحظة الحقيقية -> توقيت الزائر
  const offsetMs = (date, tz) => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(date).reduce((acc, part) => { acc[part.type] = part.value; return acc; }, {});
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) % 24, Number(parts.minute), Number(parts.second)) - date.getTime();
  };
  const instantAt = (h, mi, tz) => {
    const guess = Date.UTC(2027, 0, 1, Number(h), Number(mi));
    return new Date(guess - offsetMs(new Date(guess), tz));
  };
  const fmt = (instant, tz) => {
    try {
      return new Intl.DateTimeFormat(loc, { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: tz }).format(instant);
    } catch (error) { return ''; }
  };
  const startCairo = instantAt(m[1], m[2], 'Africa/Cairo');
  const endCairo = instantAt(m[3], m[4], 'Africa/Cairo');
  const cairo = `${fmt(startCairo, 'Africa/Cairo')} - ${fmt(endCairo, 'Africa/Cairo')}`;
  let deviceTz = 'Africa/Cairo';
  try { deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo'; } catch (error) {}
  const egyptLabel = state.lang === 'ar' ? 'بتوقيت مصر' : state.lang === 'tr' ? 'Mısır saati' : 'Egypt time';
  if (deviceTz === 'Africa/Cairo') return `<p class="info-line">${label}: <b>${cairo}</b> ${egyptLabel}</p>`;
  const local = `${fmt(startCairo, deviceTz)} - ${fmt(endCairo, deviceTz)}`;
  const yourLabel = state.lang === 'ar' ? 'بتوقيتك' : state.lang === 'tr' ? 'sizin saatinizle' : 'your time';
  return `<p class="info-line">${label}: <b>${cairo}</b> ${egyptLabel} · ${local} ${yourLabel}</p>`;
}

// التواصل مع الوسيط: بيظهر بس لما يكون فيه حاجة متظبطة، مفيش لينكات ميتة.
function contactBlock() {
  const pub = state.pub || {};
  const hours = String(pub.supportHours || '').trim();
  const discord = String(pub.supportDiscord || '').trim();
  if (!hours && !discord) return '';
  return `<section class="info-card">
    <h3 class="info-title">كلّم الوسيط قبل ما تبدأ</h3>
    ${hoursHtml()}
    ${discord ? `<p class="info-note">عندك سؤال قبل ما تعمل حساب؟ اسأل على سيرفر الديسكورد الرسمي.</p>
    <div class="actions"><a class="btn primary" href="${esc(discord)}" target="_blank" rel="noopener">افتح ديسكورد Sro Market</a></div>` : ''}
  </section>`;
}

// أرقام حقيقية من الداتابيز، وبتظهر بس اللي مش صفر.
function proofRow() {
  const pub = state.pub || {};
  const done = Number(pub.ordersDone || 0);
  const silk = Number(pub.silkTraded || 0);
  const gold = Number(pub.goldTraded || 0);
  const mins = Number(pub.avgMinutes || 0);
  const cells = [];
  if (done > 0) cells.push(`<div class="hero-stat"><b>${done.toLocaleString('en-US')}</b><span>صفقة تمت</span></div>`);
  if (silk > 0) cells.push(`<div class="hero-stat"><b>${qtyText('silk', silk, false)}</b><span>سلك اتوسّط</span></div>`);
  if (gold > 0) cells.push(`<div class="hero-stat"><b>${qtyText('gold', gold, false)}</b><span>جولد اتوسّط</span></div>`);
  if (mins > 0) cells.push(`<div class="hero-stat"><b>${mins < 60 ? `${mins} د` : `${Math.round(mins / 60)} س`}</b><span>متوسط التسليم</span></div>`);
  if (!cells.length) return '';
  return `<div class="hero-stats proof">${cells.join('')}</div>`;
}

async function loadPaySettings() {
  try { state.paySettings = await api('/api/admin/payments'); } catch (error) { state.paySettings = null; }
}

async function refreshProfile() {
  if (!state.me) return;
  try {
    const me = await api('/api/me');
    if (me && me.user) { state.me = meFrom(me); state.totpDebug = me.totpDebug || null; }
    if (me && me.feePct) state.feePct = me.feePct;
  } catch (error) {}
}

async function loadReferral() {
  try { state.referral = await api('/api/referral'); } catch (error) { state.referral = null; }
}

async function loadPrices() {
  const server = state.priceServer || '';
  try {
    state.prices = await api('/api/prices' + (server ? '?server=' + encodeURIComponent(server) : ''));
  } catch (error) {
    state.prices = null;
  }
}

function recoveryBlock() {
  const rec = state.twofaRec || {};
  if (rec.codes && rec.codes.length) {
    return `<div class="note">
        <p class="info-note">الأكواد دي بتظهر مرة واحدة بس. احفظها في مكان آمن: كل كود يشتغل مرة واحدة لو تطبيق المصادقة ضاع.</p>
        <div class="fact-line" dir="ltr" style="white-space:pre-line;font-family:monospace">${esc(rec.codes.join('\n'))}</div>
        <div class="actions">
          <button class="btn primary" data-twofa-rec-copy="1">انسخ الأكواد</button>
          <button class="btn ghost" data-twofa-rec-close="1">حفظتها</button>
        </div>
      </div>`;
  }
  if (rec.form) {
    return `<div class="field"><label for="twofaRecPass">الباسورد عشان نعمل أكواد جديدة</label>
        <input id="twofaRecPass" type="password" autocomplete="current-password" /></div>
      ${rec.error ? `<p class="error">${esc(rec.error)}</p>` : ''}
      <p class="info-note">الأكواد القديمة هتتلغي كلها.</p>
      <div class="actions"><button class="btn primary" data-twofa-rec-save="1">اعمل الأكواد</button><button class="btn ghost" data-twofa-rec-close="1">إلغاء</button></div>`;
  }
  const left = rec.remaining == null ? null : Number(rec.remaining);
  return `<div class="fact-line"><span>أكواد الاسترجاع</span><b>${left == null ? '—' : (left > 0 ? `${left} متبقي` : 'مفيش')}</b></div>
    <p class="info-note">لو ضاع منك تطبيق المصادقة، كود استرجاع واحد بيدخلك الحساب. كل كود بيشتغل مرة واحدة.</p>
    <div class="actions"><button class="btn ghost" data-twofa-rec-form="1">${left > 0 ? 'اعمل أكواد جديدة' : 'اعمل أكواد استرجاع'}</button></div>`;
}

async function loadRecovery() {
  try {
    const res = await api('/api/2fa/recovery');
    state.twofaRec = { remaining: Number(res.remaining || 0) };
  } catch (error) {
    state.twofaRec = { remaining: null };
  }
}

function pricesView() {
  const p = state.prices;
  const chosen = state.priceServer || '';
  const servers = (state.servers || []).map((s) => (typeof s === 'string' ? s : (s.name || s.server || ''))).filter(Boolean);
  const chipsHtml = [`<button class="chip${chosen === '' ? ' is-active' : ''}" data-price-server="">كل السيرفرات</button>`]
    .concat(servers.map((s) => `<button class="chip${chosen === s ? ' is-active' : ''}" data-price-server="${esc(s)}">${esc(s)}</button>`))
    .join('');
  if (!p) {
    return `${header()}<h2>أسعار السيرفرات</h2><div class="chips">${chipsHtml}</div><p class="muted">جاري التحميل…</p>`;
  }
  const best = p.best || {};
  const bestText = best.egp ? moneyIn(best.egp, 'EGP') : (best.usd ? moneyIn(best.usd, 'USD') : '—');
  const maxAvg = Math.max(1, ...(p.days || []).map((d) => Number(d.avgEgp || 0)));
  const bars = (p.days || []).length
    ? (p.days || []).map((d) => `<div class="fact-line"><span dir="ltr">${esc(String(d.day).slice(5))}</span>
        <b>${d.avgEgp ? moneyIn(d.avgEgp, 'EGP') : d.avgUsd ? moneyIn(d.avgUsd, 'USD') : '—'} <i style="font-style:normal;color:var(--ink-2);font-size:12px">· ${d.deals} صفقة</i></b></div>`).join('')
    : '<p class="info-note">لسه مفيش صفقات مكتملة على السيرفر ده. أول ما صفقة تخلص، سعرها هيظهر هنا.</p>';
  return `${header()}
    <h2>أسعار السيرفرات</h2>
    <p class="muted">أرخص سعر معروض دلوقتي، ومتوسط سعر آخر الصفقات المكتملة. الأسعار لكل ${p.item === 'gold' ? '1b' : '1k'}.</p>
    <div class="chips">${chipsHtml}</div>
    <section class="info-card">
      <h3 class="info-title">أرخص سعر معروض</h3>
      <div class="fact-line"><span>أقل سعر</span><b>${bestText}</b></div>
      <div class="fact-line"><span>عدد الإعلانات المتاحة</span><b>${Number(best.ads || 0)}</b></div>
      <div class="actions"><button class="btn" data-go="offers">شوف الإعلانات</button></div>
    </section>
    <section class="info-card">
      <h3 class="info-title">آخر الصفقات</h3>
      ${bars}
    </section>`;
}

function adminPaymentsView() {
  if (!canDo('settings')) return `${header()}<h2>أرقام استلام الفلوس</h2><p class="muted">الصفحة دي للمسؤول بس.</p>`;
  const p = state.paySettings;
  if (!p) return `${header()}<h2>أرقام استلام الفلوس</h2><p class="muted">جاري التحميل…</p>`;
  return `${header()}
    <h2>أرقام استلام الفلوس</h2>
    <p class="muted">الأرقام دي بتظهر للمشتري في صفحة كل أوردر، وبيختار يبعت على أنهي واحد. أي تغيير هنا بيسري على الأوردرات الجديدة.</p>
    <section class="info-card">
      <div class="field"><label for="payCash">أرقام فودافون كاش (كل رقم في سطر، أو بينهم فاصلة)</label>
        <textarea id="payCash" rows="3" dir="ltr">${esc((p.cash || []).join('\n'))}</textarea></div>
      <div class="field"><label for="payBinance">معرف بينانس</label>
        <input id="payBinance" dir="ltr" value="${esc(p.binance || '')}" /></div>
      <div class="actions"><button class="btn primary" data-pay-save="1">احفظ الأرقام</button></div>
    </section>`;
}

function offlineView() {
  return `<div class="offline">
    <div class="offline-mark" aria-hidden="true">!</div>
    <h2>مفيش اتصال بالسيرفر</h2>
    <p class="muted">${esc(state.offlineReason || 'التطبيق مش قادر يوصل للسيرفر. اتأكد إن النت شغال.')}</p>
    <p class="info-note">لو الصفحة دي بتظهر كل مرة من غير VPN، يبقى مزود الخدمة عندك قافل عنوان السيرفر. جرّب تشغّل VPN وافتح تاني، وإحنا شغالين على عنوان بديل.</p>
    <div class="actions"><button class="btn primary" data-retry-connection="1" ${state.retrying ? 'disabled' : ''}>${state.retrying ? 'بنحاول نوصل…' : 'جرّب تاني'}</button></div>
  </div>`;
}

function render() {
  applyChrome();
  setPageSeo();
  if (state.offline) {
    app.innerHTML = offlineView();
    applyI18nDom(app);
    return;
  }
  if (!state.me && (state.view === 'auth' || GATED_VIEWS.includes(state.view))) {
    app.innerHTML = authView();
    applyI18nDom(app);
    return;
  }
  // حساب داخل بجلسة قديمة وإيميله مش متأكد: مفيش وصول غير شاشة التأكيد.
  if (state.me && state.me.email && state.me.emailVerified === false) {
    state.signupStage = 'verify';
    state.signupEmail = state.me.email;
    app.innerHTML = authView();
    applyI18nDom(app);
    return;
  }
  const views = {
    home: homeView,
    how: howView,
    offers: offersView,
    servers: serversView,
    menu: menuView,
    account: accountView,
    settings: settingsView,
    finishedorders: finishedOrdersView,
    resetpassword: resetPasswordView,
    adminservers: adminServersView,
    adminusers: adminUsersView,
    adminstats: adminStatsView,
    adminreports: adminReportsView,
    admindisputes: adminDisputesView,
    favorites: favoritesView,
    suggest: suggestView,
    adminsuggestions: adminSuggestionsView,
    report: reportView,
    terms: termsView,
    agreement: agreementView,
    support: supportView,
    new: newOfferView,
    offer: offerView,
    orders: ordersView,
    myorders: myOrdersView,
    order: orderView,
    notices: noticesView,
    myads: myAdsView,
    track: trackView,
    privacy: privacyView,
    faq: faqView,
    stats: statsView,
    about: aboutView,
    reviews: reviewsView,
    prices: pricesView,
    adminpayments: adminPaymentsView,
  };
  const body = (views[state.view] || homeView)();
  const withTabs = TAB_VIEWS.includes(state.view);
  app.innerHTML = `${body}${tabbar()}`;
  applyI18nDom(app);
  if (state.view === 'order') {
    const box = document.getElementById('messages');
    if (box) box.scrollTop = box.scrollHeight;
  }
  if (state.view === 'new') {
    attachPhoto();
    attachAmountGuard();
    attachOfferLimit();
    if (!state.payments || !state.payments.length) state.payments = ['vodafone', 'binance'];
  }
  if (state.view === 'account') attachAvatar();
  if (state.view === 'offer') attachQty();
  if (state.view === 'new') attachGoldQty();
}

function attachQty() {
  const box = document.getElementById('orderQty');
  const total = document.getElementById('orderTotal');
  const offer = state.selectedOffer;
  if (!box || !total || !offer) return;
  const item = itemOf(offer.item);
  const available = availableOf(offer);
  const cur = orderCur(offer);
  const unit = unitFor(offer, cur);
  const feePct = Number(state.feePct) || 5;
  const step = qtyStep(item);
  const hint = document.getElementById('orderQtyHint');
  const err = document.getElementById('orderQtyError');
  const check = () => {
    const amount = qtyToAmount(item, box.value, orderUnitOf(item));
    const empty = box.value === '';
    const bad = !empty && (!Number.isFinite(amount) || amount < step || amount % step !== 0 || amount > available);
    const silkBad = !empty && item !== 'gold' && !/^\d+$/.test(String(box.value).trim());
    const ok = !empty && !bad;
    const anyBad = bad || silkBad;
    box.classList.toggle('bad', anyBad);
    if (err) err.hidden = !anyBad;
    state.orderQty = ok && !silkBad ? amount : null;
    if (hint) hint.textContent = ok ? `${qtyText(item, amount)} · ${moneyIn(Math.round((amount / 1000) * unit * 100) / 100, cur)}` : '';
    const value = ok ? Math.round((amount / 1000) * unit * 100) / 100 : 0;
    const fee = Math.round((value * feePct) / 100);
    const net = Math.round((value - fee) * 100) / 100;
    total.innerHTML = `
      <div class="fee-line"><span>سعر الـ${perLabel(item)}</span><b>${moneyIn(unit, cur)}</b></div>
      <div class="fee-line"><span>هتدفع</span><b>${moneyIn(value, cur)}</b></div>
      <div class="fee-line"><span>عمولة الوسيط (${feePct}%)</span><b>${moneyIn(fee, cur)}</b></div>
      <div class="fee-line net"><span>البايع هيستلم</span><b>${moneyIn(net, cur)}</b></div>`;
    return ok;
  };
  box.addEventListener('input', () => { box.value = box.value.replace(/[^0-9.]/g, ''); check(); });
  box.addEventListener('change', check);
  window.__orderQtyOk = check;
  check();
}

function attachAmountGuard() {
  const box = document.getElementById('amount');
  const hint = document.getElementById('amountHint');
  if (!box) return;
  const check = () => {
    const n = Number(box.value);
    const bad = box.value !== '' && (!Number.isFinite(n) || n < 100 || n % 100 !== 0 || !/^\d+$/.test(String(box.value).trim()));
    box.classList.toggle('bad', bad);
    if (hint) hint.hidden = !bad;
    return !bad;
  };
  box.addEventListener('input', () => {
    box.value = box.value.replace(/[^0-9]/g, '');
    check();
  });
  box.addEventListener('blur', check);
  box.dataset.valid = '1';
  window.__amountOk = check;
}

function attachGoldQty() {
  const box = document.getElementById('amountGold');
  if (!box) return;
  const hint = document.getElementById('goldQtyHint');
  const err = document.getElementById('goldQtyError');
  const check = () => {
    const raw = Number(box.value);
    const total = Math.round((Number.isFinite(raw) ? raw : 0) * (state.goldUnit === 'm' ? 1 : 1000));
    const bad = box.value !== '' && (!Number.isFinite(total) || total < 100 || total % 100 !== 0);
    if (hint) hint.textContent = Number.isFinite(total) && total >= 100 ? `هتنزل ${qtyText('gold', total, false)}` : '';
    if (err) err.hidden = !bad;
    box.classList.toggle('bad', bad);
    return !bad;
  };
  box.addEventListener('input', () => { box.value = box.value.replace(/[^0-9.]/g, ''); check(); });
  box.addEventListener('change', check);
  check();
}

function attachOfferLimit() {
  const note = document.getElementById('limitNote');
  const submit = document.getElementById('offerSubmit');
  const serverBox = document.getElementById('server');
  if (!note || !submit || !serverBox) return;
  const edit = state.editing || null;
  const kindOf = () => {
    if (edit) return edit.kind;
    const on = document.querySelector('#kindSeg button.on');
    return on ? on.dataset.kind : 'sell';
  };
  const check = () => {
    const server = String(serverBox.value || '').trim().toLowerCase();
    const kind = kindOf();
    const item = edit ? itemOf(edit.item) : itemOf(state.newItem);
    const clash = (state.offers || []).some((o) => o.ownerId === state.me?.id
      && String(o.server || '').trim().toLowerCase() === server
      && o.kind === kind
      && itemOf(o.item) === item
      && (!edit || o.id !== edit.id));
    note.hidden = !clash;
    submit.disabled = clash;
  };
  serverBox.addEventListener('change', check);
  serverBox.addEventListener('input', check);
  document.querySelectorAll('#kindSeg button').forEach((b) => b.addEventListener('click', () => setTimeout(check, 0)));
  check();
}

function attachAvatar() {
  const input = document.getElementById('avatarInput');
  if (!input) return;
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    state.avatarError = '';
    try {
      const dataUrl = await shrink(file);
      const { user } = await api('/api/profile/photo', { method: 'POST', body: { photo: dataUrl } });
      state.me = { ...state.me, ...user };
      await loadAll().catch(() => {});
    } catch (error) {
      state.avatarError = error.message || 'مش قادر أرفع الصورة.';
    }
    render();
  });
}

function attachPhoto() {
  const input = document.getElementById('photoInput');
  if (!input) return;
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    state.photo = await shrink(file);
    const box = document.getElementById('photoPreview');
    if (box) {
      box.classList.add('has');
      box.innerHTML = `<img src="${state.photo}" alt="معاينة الصورة" />`;
    }
    if (!document.querySelector('[data-remove-photo]')) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn ghost';
      remove.dataset.removePhoto = '1';
      remove.textContent = 'شيل الصورة';
      document.querySelector('.photo-pick')?.appendChild(remove);
    }
  });
}

function shrink(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 900;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.75));
      };
      img.onerror = () => reject(new Error('صورة غير مقروءة'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('مش قادر أقرا الصورة'));
    reader.readAsDataURL(file);
  });
}

const NOTICE_TITLE = {
  order_request: 'طلب أوردر جديد على إعلانك',
  admin_order_request: 'طلب أوردر جديد في السوق',
  middle: 'أوردر مستني وساطتك',
  order_open: 'أوردر جديد اتفتح',
  warn: 'رسالة من المسؤول',
  info: 'تحديث على حسابك',
};

async function loadAlerts() {
  if (!state.me) {
    state.alerts = { pending: 0, orders: [], requests: 0 };
    return;
  }
  try {
    const res = await api('/api/alerts');
    const next = { pending: res.pending || 0, orders: res.orders || [], requests: res.requests || 0, notices: res.notices || 0, lastNotice: res.lastNotice || null, lastNoticeKind: res.lastNoticeKind || null };
    const prev = state.alerts || {};
    if (state.notifOn && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      if (next.notices > (prev.notices || 0) && next.lastNotice) {
        notifyUser(NOTICE_TITLE[next.lastNoticeKind] || 'رسالة من المسؤول', next.lastNotice);
      } else if (next.requests > (prev.requests || 0)) {
        notifyUser('طلب أوردر جديد', 'فيه حد عايز يفتح أوردر على إعلانك. افتح التطبيق تشوف التفاصيل.');
      } else if (next.pending > (prev.pending || 0)) {
        notifyUser('أوردر مستني وساطتك', 'فيه أوردر جديد محتاج تدخل الوسيط.');
      }
    }
    state.alerts = next;
    // حالة التحقق بخطوتين بتيجي مع نفس النداء الدوري، فأي صفحة قديمة بتصحّح نفسها لوحدها.
    if (typeof res.totpOn === 'boolean' && state.me && !!state.me.totpOn !== res.totpOn) {
      state.me = { ...state.me, totpOn: res.totpOn };
      if (state.view === 'settings') render();
    }
  } catch {
    state.alerts = { pending: 0, orders: [], requests: 0 };
  }
}

// ===== إشعارات فورية على المتصفح (Web Push) =====
function pushSupported() {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof PushManager !== 'undefined';
}

function isIos() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
}

function isStandalone() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
}

function pushStateNow() {
  if (!pushSupported()) return isIos() && !isStandalone() ? 'ios-needs-install' : 'unsupported';
  if (isIos() && !isStandalone()) return 'ios-needs-install';
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission === 'granted') return state.pushOn ? 'on' : 'granted';
  return 'ask';
}

async function enablePush() {
  if (!pushSupported()) return false;
  try {
    if (typeof Notification === 'undefined') return false;
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (permission !== 'granted') return false;
    const reg = await navigator.serviceWorker.ready;
    const keyRes = await api('/api/push/key');
    if (!keyRes || !keyRes.publicKey) return false;
    const raw = atob(keyRes.publicKey.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
    }
    await api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
    state.pushOn = true;
    try { localStorage.setItem('sm.push', '1'); } catch (error) {}
    return true;
  } catch (error) {
    return false;
  }
}

/** بيظهر طلب الإذن في اللحظة الصح: بعد ما المستخدم يعمل حاجة، مش أول ما يفتح. */
function pushPromptBlock() {
  if (!state.me) return '';
  const st = pushStateNow();
  if (st === 'on' || st === 'unsupported' || st === 'blocked') return '';
  if (st === 'ios-needs-install') {
    return `<div class="push-card">
      <div class="push-text"><b>شغّل الإشعارات على الآيفون</b>
      <span>من سفاري اضغط «مشاركة» ثم «إضافة إلى الشاشة الرئيسية»، وبعدها افتح التطبيق من الأيقونة وشغّل الإشعارات.</span></div>
    </div>`;
  }
  return `<div class="push-card">
    <div class="push-text"><b>خليك عارف أول ما يحصل حاجة</b>
    <span>شغّل الإشعارات عشان يوصلك على طول: طلب أوردر جديد، أو موافقة أو رفض على طلبك.</span></div>
    <button class="btn small primary" type="button" data-enable-push="1">شغّل الإشعارات</button>
  </div>`;
}

function notifyUser(title, body) {
  try {
    const n = new Notification(title, { body, icon: '/icon-192.png', badge: '/icon-192.png', tag: 'sromarket' });
    n.onclick = () => { window.focus(); n.close(); };
  } catch {}
}

function trackOrderStatuses() {
  if (!state.me || !Array.isArray(state.orders)) return;
  const key = 'sm.status.' + state.me.id;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(key) || '{}'); } catch {}
  const changes = [];
  for (const o of state.orders) {
    const before = saved[o.id];
    if (before && before !== o.status) changes.push({ code: o.code, from: before, to: o.status });
    saved[o.id] = o.status;
  }
  try { localStorage.setItem(key, JSON.stringify(saved)); } catch {}
  if (state.notifOn && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    for (const c of changes.slice(0, 3)) {
      notifyUser(`أوردر ${c.code}`, `الحالة بقت: ${STATUS_LABEL[c.to] || c.to}`);
    }
  }
}

async function enableNotifications() {
  if (typeof Notification === 'undefined') { toast('المتصفح ده مش بيدعم الإشعارات.'); return; }
  try {
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      state.notifOn = true;
      try { localStorage.setItem('sm.notif', '1'); } catch {}
      notifyUser('الإشعارات شغالة', 'هنبلغك هنا لما يحصل جديد على أوردراتك.');
      toast('الإشعارات شغالة.');
    } else {
      state.notifOn = false;
      try { localStorage.setItem('sm.notif', '0'); } catch {}
      toast('المتصفح رفض الإشعارات. تقدر تسمح بيها من إعدادات الموقع.');
    }
  } catch {
    toast('مش قادرين نشغل الإشعارات.');
  }
  render();
}

async function ensureDeviceToken() {
  if (!state.me) return;
  let stored = '';
  try { stored = window.localStorage.getItem('sro_device') || ''; } catch (error) { stored = ''; }
  if (stored) { state.deviceToken = stored; return; }
  try {
    const { token } = await api('/api/app/device', { method: 'POST' });
    if (!token) return;
    state.deviceToken = token;
    try { window.localStorage.setItem('sro_device', token); } catch (error) {}
  } catch (error) {}
}

async function registerDevice() {
  // جوه التطبيق بس: بنسلّم الجهاز توكن طويل عشان فحص الخلفية يشتغل من غير كوكيز.
  // وبعد التسجيل بنعيد تنبيه الفحص كل دقيقة طول ما التطبيق مفتوح، عشان الإشعار يوصل بسرعة
  // بدل ما يستنى دورة الخلفية الطويلة.
  try {
    if (!window.SroNotif || typeof window.SroNotif.register !== 'function') return;
    if (state.deviceRegistered || !state.me) return;
    state.deviceRegistered = true;
    const { token } = await api('/api/app/device', { method: 'POST' });
    if (!token) return;
    state.deviceToken = token;
    window.SroNotif.register(token);
    const kick = () => {
      try {
        if (!document.hidden) window.SroNotif.register(token);
      } catch (error) {}
    };
    if (state.armTimer) clearInterval(state.armTimer);
    state.armTimer = setInterval(kick, 60000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) kick();
    });
  } catch (error) {
    state.deviceRegistered = false;
  }
}

async function loadRelease() {
  try {
    const data = await api('/api/app/version');
    if (data && data.versionName) {
      APP_VERSION = String(data.versionName);
      state.release = data;
    }
  } catch (error) {
  }
}

async function loadAll() {
  await loadRelease();
  await loadPublicStats();
  const [offers, serverList] = await Promise.all([api('/api/offers'), api('/api/servers').catch(() => ({ servers: [] }))]);
  state.offers = offers.offers;
  state.servers = serverList.servers || [];
  if (!state.me) {
    state.orders = [];
    return;
  }
  try {
    const orders = await api('/api/orders');
    state.orders = orders.orders;
  } catch {
    state.orders = [];
  }
  void registerDevice();
}

async function loadRequests() {
  if (!state.me) { state.requests = { incoming: [], outgoing: [] }; return; }
  try {
    const data = await api('/api/requests');
    state.requests = { incoming: data.incoming || [], outgoing: data.outgoing || [] };
  } catch {
    state.requests = { incoming: [], outgoing: [] };
  }
}

async function openFromLink() {
  const params = new URLSearchParams(location.search);
  const adId = Number(params.get('ad') || 0);
  if (!adId) return false;
  try {
    const { offer } = await api('/api/offers/' + adId);
    if (offer) {
      state.selectedOffer = offer;
      pushHistory(state.view);
      state.view = 'offer';
      render();
      try { history.replaceState(null, '', '/'); } catch {}
      return true;
    }
  } catch {
    toast('الإعلان ده مش موجود.');
  }
  return false;
}

async function boot() {
  attachPullToRefresh();
  state.offline = false;
  try {
    const cfg = await api('/api/config');
    state.googleClientId = cfg.googleClientId || null;
    state.emailSignup = !!cfg.emailSignup;
    state.usdEgp = Number(cfg.usdEgp) > 0 ? Number(cfg.usdEgp) : 50;
    state.middleId = cfg.middle ? Number(cfg.middle.id) : null;
    state.middleName = cfg.middle ? cfg.middle.name : null;
    try {
      const ref = new URLSearchParams(location.search).get('ref');
      if (ref) state.refCode = String(ref).slice(0, 30);
    } catch (error) {}
  } catch (error) {
    state.googleClientId = null;
    if (error && error.network) {
      state.offline = true;
      state.offlineReason = error.message;
      render();
      return;
    }
  }
  try {
    const me = await api('/api/me');
    state.me = meFrom(me);
    state.feePct = me.feePct;
    state.notices = me.notices || [];
    try {
      state.notifyPrefs = await api('/api/notify-prefs');
    } catch (error) {
      state.notifyPrefs = null;
    }
    if (me.user?.lang) state.lang = me.user.lang;
    if (me.user?.theme) state.theme = me.user.theme;
    await ensureDeviceToken();
  } catch (error) {
    state.me = null;
    if (error && error.network) {
      state.offline = true;
      state.offlineReason = error.message;
      render();
      return;
    }
  }
  if (!state.me) {
    try {
      const savedSort = localStorage.getItem('sm.sort');
      if (savedSort && ['newest', 'price_asc', 'amount_desc'].includes(savedSort)) state.sort = savedSort;
      const savedLang = localStorage.getItem('sm.lang');
      const savedTheme = localStorage.getItem('sm.theme');
      if (savedLang) state.lang = savedLang;
      // اللغة من اللينك (بيستخدمها جوجل في hreflang) بتغلب المحفوظ.
      const urlLang = new URLSearchParams(location.search).get('lang');
      if (['ar', 'en', 'tr'].includes(urlLang)) state.lang = urlLang;
      // البحث من اللينك: /offers?q=... بيفتح السوق وهو مفلتر.
      const urlQuery = new URLSearchParams(location.search).get('q');
      if (urlQuery) state.query = urlQuery.slice(0, 60);
      if (savedTheme) state.theme = savedTheme;
    } catch {}
  }
  // ?lang في اللينك بيغيّر لغة الحساب نفسه، عشان إشعاراته وإيميلاته تيجي بلغته.
  try {
    const urlLang = new URLSearchParams(location.search).get('lang');
    if (urlLang && ['ar', 'en', 'tr'].includes(urlLang) && state.me && state.me.lang !== urlLang) {
      const res = await api('/api/prefs', { method: 'POST', body: { lang: urlLang } });
      if (res && res.user) state.me = { ...state.me, lang: urlLang };
      state.lang = urlLang;
    }
  } catch (error) {}
  applyChrome();
  await loadAll().catch(() => {});
  await loadRequests();
  await loadAlerts();
  await loadFavorites().catch(() => {});
  try { state.notifOn = localStorage.getItem('sm.notif') === '1'; } catch {}
  try { state.pushOn = localStorage.getItem('sm.push') === '1'; } catch {}
  if (state.notifOn && typeof Notification !== 'undefined' && Notification.permission !== 'granted') state.notifOn = false;
  trackOrderStatuses();
  if (await openFromLink()) return;
  if (!(await applyRouteFromUrl())) render();
  setInterval(async () => {
    if (!state.me) return;
    const before = state.alerts.pending;
    await loadAlerts();
    trackOrderStatuses();
    if (state.alerts.pending !== before && (state.view === 'home' || state.view === 'menu' || state.view === 'myorders')) render();
  }, 30000);
}

// ستاك تنقّل حقيقي: كل صفحة بتتفتح بتتسجل مرة واحدة، والرجوع بيطلع عنصر واحد
// من غير ما يرجّع الصفحة اللي سبتها تاني.
let navBacking = false;

const VIEW_PATHS = {
  home: '/', offers: '/offers', myorders: '/myorders', new: '/new', myads: '/myads', notices: '/notices',
  settings: '/settings', finishedorders: '/finished-orders', resetpassword: '/reset-password', account: '/account', favorites: '/favorites', faq: '/faq', about: '/about',
  privacy: '/privacy', agreement: '/agreement', support: '/support', suggest: '/suggest', track: '/track',
  stats: '/stats', reviews: '/reviews', adminusers: '/admin/users', adminstats: '/admin/stats',
  admindisputes: '/admin/disputes', adminreports: '/admin/reports', adminservers: '/admin/servers',
  adminsuggestions: '/admin/suggestions', prices: '/prices', adminpayments: '/admin/payments',
};

function pathForView(view) {
  if (view === 'offer' && state.selectedOffer) return `/offer/${state.selectedOffer.id}`;
  if (view === 'order' && state.order) return `/order/${state.order.id}`;
  if (view === 'auth') return state.authMode === 'register' ? '/register' : '/login';
  return VIEW_PATHS[view] || '/';
}

/** بيقرا المسار الحالي ويرجّع الصفحة المطلوبة (والـid لو موجود). */
function routeFromLocation() {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/' ) return { view: 'home' };
  if (path === '/login' || path === '/register') return { view: 'auth', mode: path === '/register' ? 'register' : 'login' };
  const offer = path.match(/^\/offer\/(\d+)$/);
  if (offer) return { view: 'offer', id: Number(offer[1]) };
  const order = path.match(/^\/order\/(\d+)$/);
  if (order) return { view: 'order', id: Number(order[1]) };
  const hit = Object.keys(VIEW_PATHS).find((k) => VIEW_PATHS[k] === path);
  return hit ? { view: hit } : { view: 'home' };
}

/** بيفتح الصفحة اللي في المسار (للريفريش وللينكات المباشرة ولزرار الرجوع). */
async function applyRouteFromUrl() {
  const route = routeFromLocation();
  if (route.view === 'auth') {
    state.authMode = route.mode || 'login';
    navBacking = true;
    try { go('auth'); } finally { navBacking = false; }
    return true;
  }
  if (route.view === 'home') return false;
  if (route.view === 'offer' && route.id) {
    const found = (state.offers || []).find((o) => o.id === route.id);
    if (found) {
      state.selectedOffer = found;
      state.orderQty = null;
      state.orderUnit = itemOf(found.item) === 'gold' ? 'b' : 'k';
      navBacking = true;
      try { go('offer'); } finally { navBacking = false; }
      return true;
    }
    return false;
  }
  if (route.view === 'order' && route.id) {
    try {
      const data = await api(`/api/orders/${route.id}`);
      if (data && data.order) {
        state.order = data.order;
        state.messages = [];
        navBacking = true;
        try { go('order'); } finally { navBacking = false; }
        return true;
      }
    } catch (error) {
      return false;
    }
    return false;
  }
  navBacking = true;
  try { go(route.view); } finally { navBacking = false; }
  return true;
}

window.addEventListener('popstate', () => {
  const route = routeFromLocation();
  navBacking = true;
  try {
    if (route.view === 'offer' && route.id) {
      const found = (state.offers || []).find((o) => o.id === route.id);
      if (found) { state.selectedOffer = found; state.orderQty = null; go('offer'); return; }
    }
    if (route.view === 'order' && route.id) {
      api(`/api/orders/${route.id}`).then((data) => {
        if (data && data.order) { state.order = data.order; state.messages = []; go('order'); }
      }).catch(() => {});
      return;
    }
    if (route.view === 'auth') state.authMode = route.mode || 'login';
    go(route.view);
  } finally {
    navBacking = false;
  }
});

function syncUrl(replace) {
  const path = pathForView(state.view);
  try {
    if (replace) history.replaceState({ view: state.view }, '', path);
    else if (location.pathname !== path) history.pushState({ view: state.view }, '', path);
  } catch (error) {
  }
}

function pushHistory(view) {
  if (!view) return;
  const stack = state.history || (state.history = []);
  if (stack[stack.length - 1] !== view) stack.push(view);
  if (stack.length > 30) stack.splice(0, stack.length - 30);
}

function goBack() {
  const stack = state.history || [];
  while (stack.length && stack[stack.length - 1] === state.view) stack.pop();
  const prev = stack.pop();
  if (!prev) {
    if (state.view !== 'home') {
      navBacking = true;
      try { go('home'); } finally { navBacking = false; }
      return true;
    }
    return false;
  }
  navBacking = true;
  try { go(prev); } finally { navBacking = false; }
  return true;
}

function go(view) {
  if (!state.me && GATED_VIEWS.includes(view)) {
    state.view = 'auth';
    state.authMode = 'login';
    state.error = '';
    stopPolling();
    render();
    return;
  }
  if (view !== state.view && !navBacking) pushHistory(state.view);
  state.view = view;
  state.error = '';
  stopPolling();
  if (!navBacking) syncUrl(false);
  if (view === 'orders' || view === 'myorders' || view === 'home' || view === 'offers' || view === 'myads') loadAll().then(render).catch(() => render());
  if (view === 'adminservers') loadAdminServers().then(render).catch(() => render());
  if (view === 'adminusers') loadAdminUsers().then(render).catch(() => render());
  if (view === 'adminstats') loadAdminStats().then(render).catch(() => render());
  if (view === 'adminreports') loadAdminReports().then(render).catch(() => render());
  if (view === 'admindisputes') loadAdminDisputes().then(render).catch(() => render());
  if (view === 'favorites') loadFavorites().then(render).catch(() => render());
  if (view === 'adminsuggestions') loadAdminSuggestions().then(render).catch(() => render());
  if (view === 'stats') {
    if (state.me?.role === 'middle') loadMarketStats().then(render).catch(() => render());
    else { state.marketStats = null; render(); return; }
  }
  if (view === 'reviews') loadReviews(state.reviewsUser || state.middleId || 0).then(render).catch(() => render());
  if (view === 'prices') loadPrices().then(render).catch(() => render());
  if (view === 'adminpayments') loadPaySettings().then(render).catch(() => render());
  if (view === 'account') loadReferral().then(render).catch(() => render());
  if (view === 'settings') refreshProfile().then(() => loadRecovery()).then(render).catch(() => {});
  if (view === 'notices') loadNotices().then(() => { markNoticesRead(); render(); }).catch(() => render());
  if (view === 'order') loadOrderRatings().then(render).catch(() => render());
  if (view === 'support') {
    state.supportUser = null;
    state.supportMessages = [];
    state.supportThread = null;
    loadSupport().then(render).catch(() => render());
  }
  if (view === 'myorders' || view === 'home') loadRequests().then(render).catch(() => render());
  render();
  if (view === 'order') startPolling();
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

function mergeMessages(list) {
  const byId = new Map((state.messages || []).map((m) => [m.id, m]));
  (list || []).forEach((m) => byId.set(m.id, m));
  state.messages = [...byId.values()].sort((x, y) => x.id - y.id);
}

let pollBusy = false;

function startPolling() {
  stopPolling();
  pollTimer = setInterval(async () => {
    if (state.view !== 'order' || !state.order || pollBusy) return;
    pollBusy = true;
    try {
      const since = (state.messages || []).reduce((max, m) => (m.id > max ? m.id : max), 0);
      const [msgs, ord] = await Promise.all([
        api(`/api/orders/${state.order.id}/messages?since=${since}`),
        api(`/api/orders/${state.order.id}`),
      ]);
      let changed = false;
      if (msgs.messages.length) {
        mergeMessages(msgs.messages);
        changed = true;
      }
      if (ord.order.status !== state.order.status) {
        state.order = ord.order;
        changed = true;
      }
      if (changed) render();
    } catch {
      /* quiet */
    } finally {
      pollBusy = false;
    }
  }, 4000);
}

app.addEventListener('submit', async (event) => {
  if (event.target.id !== 'supportForm') return;
  event.preventDefault();
  const input = document.getElementById('supportBody');
  const body = (input?.value || '').trim();
  if (!body) return;
  state.busy = true;
  render();
  try {
    const payload = { body };
    if (state.me?.role === 'middle' && state.supportUser) payload.userId = state.supportUser;
    await api('/api/support', { method: 'POST', body: payload });
    await loadSupport();
  } catch (error) {
    toast(error.message || 'حصل خطأ، جرب تاني.');
  }
  state.busy = false;
  render();
});

app.addEventListener('change', async (event) => {
  if (event.target.id === 'chatPhotoInput') {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      state.chatPhoto = await shrink(file);
      state.chatError = '';
    } catch (error) {
      state.chatError = 'مش قادرين نقرا الصورة، جرب صورة تانية.';
      toast(state.chatError);
    }
    render();
    scrollChatToEnd();
    return;
  }
  if (event.target.id === 'agree') {
    state.agreeTicked = event.target.checked;
    const g = document.getElementById('gbtn');
    if (g) g.classList.toggle('locked', !state.agreeTicked);
  }
});

app.addEventListener('input', (event) => {
  if (event.target.id === 'searchInput') {
    state.query = event.target.value;
    updateList();
  }
});

app.addEventListener('click', async (event) => {
  const target = event.target.closest('button');
  if (!target) return;

  if (target.dataset.enablePush) {
    const ok = await enablePush();
    toast(ok ? 'الإشعارات اتشغلت.' : 'مقدرناش نشغل الإشعارات. اتأكد من إذن الإشعارات في إعدادات المتصفح.');
    render();
    return;
  }
  if (target.dataset.forgotPassword) {
    state.signupStage = 'forgot';
    state.error = '';
    state.forgotSent = false;
    render();
    return;
  }
  if (target.dataset.resendVerifyPublic) {
    const email = state.verifyEmail || '';
    state.busy = true;
    try {
      const out = await api('/api/email/resend-verify-public', { method: 'POST', body: { email } });
      toast(out.alreadyVerified ? 'الإيميل ده متأكد بالفعل، جرب تدخل.' : out.sent ? 'بعتنا اللينك تاني على إيميلك.' : 'الإيميل مابعتش دلوقتي، جرب بعد شوية.');
    } catch (error) {
      toast(error.message || 'مش قادرين نبعت اللينك دلوقتي.');
    } finally {
      state.busy = false;
      render();
    }
    return;
  }
  if (target.dataset.resendVerify) {
    state.busy = true;
    try {
      const out = await api('/api/email/resend-verify', { method: 'POST', body: {} });
      toast(out.sent ? 'بعتنا اللينك تاني على إيميلك.' : 'الإيميل مابعتش دلوقتي، جرب بعد شوية.');
    } catch (error) {
      toast(error.message || 'مش قادرين نبعت اللينك دلوقتي.');
    } finally {
      state.busy = false;
      render();
    }
    return;
  }
  if (target.dataset.clearChatPhoto) {
    state.chatPhoto = null;
    render();
    return;
  }
  if (target.dataset.zoomPhoto) {
    const overlay = document.createElement('div');
    overlay.className = 'photo-zoom';
    overlay.innerHTML = `<img src="${target.dataset.zoomPhoto}" alt="صورة في الشات" />`;
    overlay.addEventListener('click', () => overlay.remove());
    document.body.appendChild(overlay);
    return;
  }
  if (target.dataset.resendCode) {
    state.busy = true; state.error = '';
    render();
    try {
      await api('/api/signup/resend', { method: 'POST', body: { email: state.signupEmail } });
      state.busy = false;
      toast('بعتنا كود جديد.');
      render();
    } catch (error) {
      state.busy = false;
      state.error = error.message;
      render();
    }
    return;
  }
  if (target.dataset.signupEdit) {
    state.signupStage = 'form';
    state.error = '';
    return render();
  }
  if (target.dataset.agree) {
    try {
      const { agreedAt } = await api('/api/agree', { method: 'POST' });
      if (state.me) state.me.agreedAt = agreedAt;
      toast('تم تسجيل موافقتك على الاتفاقية.');
      render();
    } catch (error) { toast(error.message); }
    return;
  }
  if (target.dataset.checkUpdate) {
    if (window.SroUpdate && typeof window.SroUpdate.checkUpdate === 'function') {
      window.SroUpdate.checkUpdate();
    } else {
      toast('انت بتستخدم نسخة الويب، ودي بتتحدّث لوحدها على طول.');
    }
    return;
  }
  if (target.dataset.reviews) {
    state.reviews = null;
    state.reviewsUser = Number(target.dataset.reviews);
    state.reviewsName = target.dataset.reviewsName || '';
    await loadReviews(Number(target.dataset.reviews));
    render();
    return;
  }
  if (target.dataset.openDeleteAccount) { state.deleteAccountOpen = true; render(); return; }
  if (target.dataset.cancelDeleteAccount) { state.deleteAccountOpen = false; render(); return; }
  if (target.dataset.deleteAccount) {
    const confirm = (document.getElementById('delName')?.value || '').trim();
    try {
      const out = await api('/api/account/delete', { method: 'POST', body: { confirm } });
      state.me = null;
      state.deleteAccountOpen = false;
      toast(out.mode === 'anonymized' ? 'حسابك اتقفل وبياناتك اتشالت. شكرًا ليك.' : 'حسابك اتمسح.');
      go('home');
    } catch (error) {
      toast(error.message || 'مش قادرين نحذف الحساب دلوقتي.');
    }
    render();
    return;
  }
  if (target.dataset.trackGo) {
    state.trackCodeValue = document.getElementById('trackCode')?.value || '';
    await trackOrder();
    return;
  }
  if (target.dataset.go) return go(target.dataset.go);
  if (target.dataset.back) {
    if (state.view === 'support' && state.supportUser) {
      state.supportUser = null;
      state.supportMessages = [];
      state.supportThread = null;
      await loadSupport().catch(() => {});
      return render();
    }
    return goBack();
  }
  if (target.dataset.requestAccept || target.dataset.requestReject) {
    const id = target.dataset.requestAccept || target.dataset.requestReject;
    const accept = !!target.dataset.requestAccept;
    target.disabled = true;
    await decideRequest(Number(id), accept);
    return;
  }
  if (target.dataset.orderUnit) {
    const to = target.dataset.orderUnit;
    if (to === state.orderUnit) return;
    const box = document.getElementById('orderQty');
    const n = box ? Number(box.value) : NaN;
    if (box && Number.isFinite(n) && n > 0) {
      if (to === 'm') box.value = String(Math.round(n * 1000));
      else if (to === 'b') box.value = String(Math.round((n / 1000) * 1000) / 1000);
    }
    state.orderUnit = to;
    document.querySelectorAll('#orderUnitSeg button').forEach((b) => b.classList.toggle('on', b.dataset.orderUnit === to));
    if (window.__orderQtyOk) window.__orderQtyOk();
    return;
  }
  if (target.dataset.orderMethod) {
    state.orderMethod = target.dataset.orderMethod;
    return render();
  }
  if (target.dataset.pay) {
    const key = target.dataset.pay;
    const list = state.payments || [];
    state.payments = list.includes(key) ? list.filter((m) => m !== key) : [...list, key];
    const on = state.payments.includes(key);
    target.classList.toggle('on', on);
    target.setAttribute('aria-pressed', on ? 'true' : 'false');
    const tick = target.querySelector('.tick');
    if (tick) tick.textContent = on ? '✓' : '';
    const field = document.getElementById(key === 'vodafone' ? 'vodafoneField' : 'binanceField');
    if (field) field.hidden = !on;
    const priceField = document.getElementById(key === 'vodafone' ? 'priceEgpField' : 'priceUsdField');
    if (priceField) priceField.hidden = !on;
    return;
  }
  if (target.dataset.editOffer) {
    const offer = (state.offers || []).find((o) => o.id === Number(target.dataset.editOffer)) || state.selectedOffer;
    if (!offer) return;
    state.editing = offer;
    state.payments = (offer.payments || []).slice();
    state.vodafone = (offer.payout && offer.payout.vodafone) || '';
    state.binance = (offer.payout && offer.payout.binance) || '';
    state.photo = null;
    state.removePhoto = false;
    state.error = '';
    return go('new');
  }
  if (target.dataset.cancelEdit) {
    const id = state.editing && state.editing.id;
    state.editing = null;
    state.photo = null;
    state.removePhoto = false;
    state.error = '';
    state.selectedOffer = (state.offers || []).find((o) => o.id === id) || state.selectedOffer;
    return go('offer');
  }
  if (target.dataset.supportOpen) {
    state.supportUser = Number(target.dataset.supportOpen);
    state.supportMessages = [];
    await loadSupport().catch(() => {});
    return render();
  }
  if (target.dataset.supportBack) {
    state.supportUser = null;
    state.supportMessages = [];
    await loadSupport().catch(() => {});
    return render();
  }
  if (target.dataset.themeSet) return savePrefs({ theme: target.dataset.themeSet });
  if (target.dataset.langSet) return savePrefs({ lang: target.dataset.langSet });
  if (target.dataset.auth) {
    state.authMode = target.dataset.auth;
    state.error = '';
    return render();
  }
  if (target.dataset.kind) {
    document.querySelectorAll('#kindSeg button').forEach((b) => b.classList.toggle('on', b === target));
    return;
  }
  if (target.dataset.item) {
    state.newItem = itemOf(target.dataset.item);
    state.error = '';
    return render();
  }
  if (target.dataset.goldUnit) {
    const to = target.dataset.goldUnit === 'm' ? 'm' : 'b';
    if (to === state.goldUnit) return;
    const box = document.getElementById('amountGold');
    const n = box ? Number(box.value) : NaN;
    if (box && Number.isFinite(n) && n > 0) box.value = String(to === 'b' ? Math.round((n / 1000) * 1000) / 1000 : Math.round(n * 1000));
    state.goldUnit = to;
    document.querySelectorAll('#goldUnitSeg button').forEach((b) => b.classList.toggle('on', b.dataset.goldUnit === to));
    const hint = document.getElementById('goldQtyHint');
    if (hint && box) {
      const raw = Number(box.value);
      const total = Math.round((Number.isFinite(raw) ? raw : 0) * (to === 'm' ? 1 : 1000));
      hint.textContent = total >= 100 ? `هتنزل ${qtyText('gold', total, false)}` : '';
    }
    return;
  }
  if (target.dataset.removeAvatar) {
    try {
      const { user } = await api('/api/profile/photo', { method: 'POST', body: { photo: '' } });
      state.me = { ...state.me, ...user };
      await loadAll().catch(() => {});
    } catch (error) {
      state.avatarError = error.message || 'مش قادر أشيل الصورة.';
    }
    return render();
  }
  if (target.dataset.removePhoto) {
    state.photo = null;
    if (state.editing) state.removePhoto = true;
    const box = document.getElementById('photoPreview');
    if (box) {
      box.classList.remove('has');
      box.innerHTML = '<span>صورة الإعلان (اختياري)</span>';
    }
    target.remove();
    return;
  }
  if (target.dataset.cur) {
    state.currency = target.dataset.cur;
    document.querySelectorAll('[data-cur]').forEach((b) => b.classList.toggle('on', b.dataset.cur === state.currency));
    updateList();
    return;
  }
  if (target.dataset.sort) {
    state.sort = target.dataset.sort;
    try { localStorage.setItem('sm.sort', state.sort); } catch {}
    document.querySelectorAll('[data-sort]').forEach((b) => b.classList.toggle('on', b.dataset.sort === state.sort));
    updateList();
    return;
  }
  if (target.dataset.filterItem) {
    state.item = target.dataset.filterItem;
    document.querySelectorAll('[data-filter-item]').forEach((b) => b.classList.toggle('on', b === target));
    updateList();
    return;
  }
  if (target.dataset.filterKind) {
    state.kind = target.dataset.filterKind;
    document.querySelectorAll('[data-filter-kind]').forEach((b) => b.classList.toggle('on', b === target));
    updateList();
    return;
  }
  if (target.dataset.filterServer) {
    state.server = state.server === target.dataset.filterServer ? null : target.dataset.filterServer;
    document.querySelectorAll('[data-filter-server]').forEach((b) => b.classList.toggle('on', b.dataset.filterServer === state.server));
    updateList();
    return;
  }
  if (target.dataset.filterServerJump) {
    state.server = target.dataset.filterServerJump;
    state.kind = 'all';
    return go('offers');
  }
  if (target.dataset.noticeOpen) {
    const id = Number(target.dataset.noticeOpen);
    const notice = (state.notices || []).find((x) => x.id === id);
    const wasNew = !!(notice && !notice.readAt);
    if (wasNew) {
      try { await api('/api/notices/read', { method: 'POST', body: { id } }); } catch (error) {}
      state.notices = (state.notices || []).map((x) => (x.id === id ? { ...x, readAt: new Date().toISOString() } : x));
      state.alerts = { ...(state.alerts || {}), notices: Math.max(0, Number(state.alerts?.notices || 0) - 1) };
    }
    const spot = noticeTarget(notice);
    if (!spot) {
      toast('الإشعار ده مفيش وراه صفحة.');
      render();
      return;
    }
    if (spot.type === 'order' || spot.type === 'code') {
      try {
        const data = spot.type === 'order'
          ? await api('/api/orders/' + spot.id)
          : await api('/api/orders/by-code?code=' + encodeURIComponent(spot.code));
        state.order = data.order;
        state.messages = [];
        go('order');
        await refreshMessages();
      } catch (error) {
        toast(error.message || 'مش قادرين نفتح الأوردر ده.');
        render();
      }
      return;
    }
    go('myorders');
    return;
  }
  if (target.dataset.noticeRead) {
    const id = Number(target.dataset.noticeRead);
    try {
      await api('/api/notices/read', { method: 'POST', body: { id } });
      state.notices = (state.notices || []).map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n));
      render();
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (target.dataset.sendSuggest) {
    sendSuggestion();
    return;
  }
  if (target.dataset.closeSuggest) {
    closeSuggestion(Number(target.dataset.closeSuggest), target.dataset.outcome);
    return;
  }
  if (target.dataset.enableNotif) {
    if (nativeNotifOn() !== null) {
      try {
        window.SroNotif.ask();
        if (typeof window.SroNotif.startMonitor === 'function') window.SroNotif.startMonitor();
        toast('اسمح بالإشعارات من الرسالة اللي هتظهر، وبعدها هتشتغل.');
      } catch (error) {
        toast('مش قادرين نفتح إذن الإشعارات.');
      }
      setTimeout(() => render(), 1200);
      return;
    }
    enableNotifications();
    return;
  }
  if (target.dataset.retryConnection) {
    state.retrying = true;
    render();
    try {
      await boot().then(() => verifyToastFromUrl()).catch(() => {});
    } finally {
      state.retrying = false;
      render();
    }
    return;
  }
  if (target.dataset.monitorToggle) {
    if (!window.SroNotif || typeof window.SroNotif.startMonitor !== 'function') {
      toast('ده شغال جوه تطبيق أندرويد بس.');
      return;
    }
    try {
      if (monitorOn()) {
        window.SroNotif.stopMonitor();
        toast('مراقب الخلفية اتقفل.');
      } else {
        window.SroNotif.startMonitor();
        toast('مراقب الخلفية شغال. هتشوف إشعار صغير بإنه شغال.');
      }
    } catch (error) {
      toast('مش قادرين نغيّر حالة المراقب.');
    }
    setTimeout(() => render(), 900);
    return;
  }
  if (target.dataset.batterySettings) {
    try {
      if (window.SroNotif && typeof window.SroNotif.batterySettings === 'function') window.SroNotif.batterySettings();
      else toast('ده شغال جوه تطبيق أندرويد بس.');
    } catch (error) {
      toast('مش قادرين نفتح إعدادات البطارية.');
    }
    return;
  }
  if (target.dataset.notifTest) {
    if (window.SroNotif && typeof window.SroNotif.test === 'function') {
      try {
        window.SroNotif.test();
        toast('بعتنالك إشعار تجريبي دلوقتي.');
      } catch (error) {
        toast('مش قادرين نبعت الإشعار. اتأكد من إذن الإشعارات.');
      }
    } else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      notifyUser('إشعار تجريبي', 'لو شفت الإشعار ده يبقى التنبيهات شغالة.');
      toast('بعتنالك إشعار تجريبي.');
    } else {
      toast('فعّل إذن الإشعارات الأول.');
    }
    return;
  }
  if (target.dataset.notifSettings) {
    try {
      window.SroNotif.openSettings();
    } catch (error) {
      toast('مش قادرين نفتح إعدادات الإشعارات.');
    }
    return;
  }
  if (target.dataset.resendVerifyPublic) {
    state.busy = true;
    state.verifySent = false;
    render();
    try {
      await api('/api/email/resend-verify-public', { method: 'POST', body: { email: state.signupEmail || '' } });
      state.verifySent = true;
    } catch (error) {
      toast(error.message || 'مش قادرين نبعت اللينك دلوقتي.');
    }
    state.busy = false;
    render();
    return;
  }
  if (target.dataset.noticesAll) {
    try {
      const res = await api('/api/notices');
      state.allNotices = res.notices || [];
    } catch (error) {
      toast(error.message || 'مش قادرين نجيب الإشعارات.');
    }
    render();
    return;
  }
  if (target.dataset.finishedMore) {
    state.finishedLimit = (state.finishedLimit || 20) + 20;
    render();
    return;
  }
  if (target.dataset.notifyMaster) {
    const prefs = state.notifyPrefs || { master: true, off: [] };
    const next = !(prefs.master !== false);
    try {
      const res = await api('/api/notify-prefs', { method: 'POST', body: { master: next, off: prefs.off || [] } });
      state.notifyPrefs = { ...prefs, master: res.master, off: res.off || [] };
      if (!res.master) {
        await stopWebPush();
        toast('كل الإشعارات مقفولة، ومفيش حاجة هتتبعتلك.');
      } else {
        toast('الإشعارات رجعت تشتغل.');
        try {
          if (Notification.permission === 'granted') await enableNotifications(true);
        } catch (error) {
        }
      }
    } catch (error) {
      toast(error.message || 'مش قادرين نحفظ الاختيار.');
    }
    render();
    return;
  }
  if (target.dataset.notifyType) {
    const key = target.dataset.notifyType;
    const prefs = state.notifyPrefs || { master: true, off: [] };
    const off = new Set(prefs.off || []);
    if (off.has(key)) off.delete(key);
    else off.add(key);
    try {
      const res = await api('/api/notify-prefs', { method: 'POST', body: { master: prefs.master !== false, off: [...off] } });
      state.notifyPrefs = { ...prefs, master: res.master, off: res.off || [] };
      toast(off.has(key) ? 'النوع ده اتقفل.' : 'النوع ده رجع شغال.');
    } catch (error) {
      toast(error.message || 'مش قادرين نحفظ الاختيار.');
    }
    render();
    return;
  }
  if (target.dataset.toggleEmailAlerts) {
    const next = !(state.me && state.me.emailAlerts);
    try {
      const { user } = await api('/api/prefs', { method: 'POST', body: { emailAlerts: next } });
      state.me = { ...state.me, ...user };
      toast(next ? 'تنبيهات الإيميل شغالة.' : 'تنبيهات الإيميل مقفولة.');
    } catch (error) {
      toast(error.message || 'حصل خطأ، جرب تاني.');
    }
    render();
    return;
  }
  if (target.dataset.favToggle) {
    toggleFavorite(target.dataset.favToggle);
    return;
  }
  if (target.dataset.favRemove) {
    toggleFavorite(target.dataset.favRemove);
    return;
  }
  if (target.dataset.openDispute) {
    state.disputeForm = true;
    state.disputeReason = '';
    state.disputeError = '';
    render();
    return;
  }
  if (target.dataset.cancelDispute) {
    state.disputeForm = false;
    state.disputeError = '';
    render();
    return;
  }
  if (target.dataset.disputeReason) {
    state.disputeReason = target.dataset.disputeReason;
    const box = document.getElementById('disputeDetails');
    state.disputeDetails = box ? box.value : state.disputeDetails;
    render();
    return;
  }
  if (target.dataset.sendDispute) {
    sendDispute();
    return;
  }
  if (target.dataset.resolveDispute) {
    resolveDispute(Number(target.dataset.resolveDispute), target.dataset.action);
    return;
  }
  if (target.dataset.shareReceipt) {
    const url = `${location.origin}/r/${encodeURIComponent(target.dataset.shareReceipt)}`;
    if (navigator.share) navigator.share({ title: 'إيصال أوردر · Sro Market', url }).catch(() => {});
    else navigator.clipboard.writeText(url).then(() => toast('لينك الإيصال اتنسخ.')).catch(() => toast(url));
    return;
  }
  if (target.dataset.rateStar) {
    state.rateStars = Number(target.dataset.rateStar);
    render();
    return;
  }
  if (target.dataset.sendRate) {
    sendRating();
    return;
  }
  if (target.dataset.reportOffer) {
    const offer = state.selectedOffer;
    state.report = { type: 'offer', id: Number(target.dataset.reportOffer), reason: '', note: '', label: offer ? `${kindLabel(offer.kind, offer.item)} · ${offer.server} · ${offer.seller}` : '' };
    state.reportError = '';
    go('report');
    return;
  }
  if (target.dataset.reportReason) {
    state.report = { ...(state.report || {}), reason: target.dataset.reportReason };
    render();
    return;
  }
  if (target.dataset.cancelReport) {
    state.report = null;
    state.reportError = '';
    go('offer');
    return;
  }
  if (target.dataset.sendReport) {
    sendReport();
    return;
  }
  if (target.dataset.closeReport) {
    closeReport(Number(target.dataset.closeReport), target.dataset.outcome);
    return;
  }
  if (target.dataset.openReportOffer) {
    api('/api/offers/' + target.dataset.openReportOffer).then(({ offer }) => {
      if (!offer) return toast('الإعلان ده مش موجود.');
      state.selectedOffer = offer;
      go('offer');
    }).catch(() => toast('مش قادرين نفتح الإعلان دلوقتي.'));
    return;
  }
  if (target.dataset.shareAd) {
    shareLink('ad', target.dataset.shareAd);
    return;
  }
  if (target.dataset.takeOrder) {
    const id = Number(target.dataset.takeOrder);
    try {
      const { order } = await api(`/api/orders/${id}/take`, { method: 'POST' });
      state.order = order;
      await loadAll();
      render();
      toast('الأوردر بقى معاك.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (target.dataset.setPerm) {
    const userId = Number(target.dataset.permUser);
    const perm = String(target.dataset.setPerm);
    if (!userId || !PERM_LABELS[perm]) return;
    state.busy = true;
    try {
      await api('/api/admin/users/role', { method: 'POST', body: { userId, role: 'middle', perm } });
      await loadAdminUsers();
      toast('الصلاحية اتغيرت.');
    } catch (error) {
      toast(error.message || 'مش قادرين نغير الصلاحية.');
    } finally {
      state.busy = false;
      render();
    }
    return;
  }
  if (target.dataset.makeAdmin) {
    const userId = Number(target.dataset.makeAdmin);
    if (!confirm('تخلي الحساب ده مسؤول؟ هيشوف كل الأوردرات ويقدر يتحكم في السيرفرات والحسابات.')) return;
    try {
      await api('/api/admin/users/role', { method: 'POST', body: { userId, role: 'middle' } });
      await loadAdminUsers({ force: true });
      render();
      toast('الحساب بقى مسؤول.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (target.dataset.removeAdmin) {
    const userId = Number(target.dataset.removeAdmin);
    if (!confirm('تشيل صلاحية المسؤول من الحساب ده؟')) return;
    try {
      await api('/api/admin/users/role', { method: 'POST', body: { userId, role: 'user' } });
      await loadAdminUsers({ force: true });
      render();
      toast('صلاحية المسؤول اتشالت.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (target.dataset.deleteUser) {
    state.deleteFor = Number(target.dataset.deleteUser);
    state.warnFor = null;
    state.noteFor = null;
    return render();
  }
  if (target.dataset.cancelDelete) {
    state.deleteFor = null;
    return render();
  }
  if (target.dataset.warnUser) {
    state.warnFor = Number(target.dataset.warnUser);
    state.noteFor = null;
    return render();
  }
  if (target.dataset.cancelWarn) {
    state.warnFor = null;
    return render();
  }
  if (target.dataset.noteUser) {
    state.noteFor = Number(target.dataset.noteUser);
    state.warnFor = null;
    return render();
  }
  if (target.dataset.cancelNote) {
    state.noteFor = null;
    return render();
  }
  if (target.dataset.blockUser) {
    const userId = Number(target.dataset.blockUser);
    const blocked = target.dataset.blocked === '1';
    try {
      await api('/api/admin/users/block-ads', { method: 'POST', body: { userId, blocked: !blocked } });
      await loadAdminUsers({ force: true });
      render();
      toast(blocked ? 'الحساب بقى يقدر ينزّل إعلانات.' : 'الحساب اتمنع من تنزيل إعلانات.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (target.dataset.suspendUser) {
    const userId = Number(target.dataset.suspendUser);
    const wasSuspended = target.dataset.suspended === '1';
    if (!wasSuspended && !confirm('توقف الحساب ده؟ هيخرج من التطبيق ومش هيقدر يدخل تاني لحد ما ترجّعه.')) return;
    try {
      await api('/api/admin/users/suspend', { method: 'POST', body: { userId, suspended: !wasSuspended } });
      await loadAdminUsers({ force: true });
      render();
      toast(wasSuspended ? 'الحساب رجع يشتغل.' : 'الحساب اتوقف.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (target.dataset.clearWarns) {
    const userId = Number(target.dataset.clearWarns);
    try {
      await api('/api/admin/users/clear-warnings', { method: 'POST', body: { userId } });
      await loadAdminUsers({ force: true });
      render();
      toast('التحذيرات اتمسحت.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (target.dataset.renameServer) {
    state.renameServer = target.dataset.renameServer;
    return render();
  }
  if (target.dataset.cancelRename) {
    state.renameServer = null;
    return render();
  }
  if (target.dataset.hideServer) {
    const name = target.dataset.hideServer;
    const wasHidden = target.dataset.hidden === '1';
    try {
      const res = await api('/api/admin/servers/hide', { method: 'POST', body: { name, hidden: !wasHidden } });
      state.adminServers = res.servers || [];
      await loadAll();
      render();
      toast(wasHidden ? 'السيرفر بقى ظاهر.' : 'السيرفر اتحجب.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (target.dataset.removeServer) {
    const name = target.dataset.removeServer;
    if (!confirm(`تمسح سيرفر ${name} من اللستة؟`)) return;
    try {
      const res = await api('/api/admin/servers/remove', { method: 'POST', body: { name } });
      state.adminServers = res.servers || [];
      await loadAll();
      render();
      toast('السيرفر اتمسح من اللستة.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (target.dataset.logout) {
    await api('/api/logout', { method: 'POST' });
    try { window.localStorage.removeItem('sro_device'); } catch (error) {}
    state.deviceToken = '';
    state.me = null;
    state.orders = [];
    state.history = [];
    state.view = 'home';
    await loadAll().catch(() => {});
    return render();
  }
  if (target.dataset.offer) {
    const id = Number(target.dataset.offer);
    const found = state.offers.find((o) => o.id === id);
    if (found) {
      state.selectedOffer = found;
      state.orderQty = null;
      state.orderUnit = itemOf(found.item) === 'gold' ? 'b' : 'k';
      return go('offer');
    }
  }
  if (target.dataset.openOrder) {
    const offerId = Number(target.dataset.openOrder);
    const qtyBox = document.getElementById('orderQty');
    if (qtyBox && window.__orderQtyOk && !window.__orderQtyOk()) {
      toast(itemOf((state.selectedOffer || {}).item) === 'gold' ? 'الكمية لازم تكون مضاعفات 100m ومش أكتر من المتاح.' : 'الكمية لازم تكون مضاعفات 100 سلك ومش أكتر من المتاح.');
      return;
    }
    const amount = qtyBox ? Number(state.orderQty || 0) : undefined;
    if (qtyBox && (!Number.isFinite(amount) || amount <= 0)) {
      toast('اكتب الكمية اللي عايزها.');
      return;
    }
    state.lastOrder = { offerId, amount, method: orderMethod(state.selectedOffer || {}) };
    target.disabled = true;
    try {
      await submitOrder(state.lastOrder);
    } catch (error) {
      if (error.data && error.data.needAgreement) {
        state.needAgreement = true;
        state.error = '';
      } else {
        state.error = error.message;
      }
      render();
    }
    return;
  }
  if (target.dataset.agreeThen === 'order') {
    const offer = state.selectedOffer;
    if (!offer) return render();
    const qtyBox = document.getElementById('orderQty');
    const qtyOk = qtyBox ? !!(window.__orderQtyOk && window.__orderQtyOk()) : true;
    const amount = qtyBox ? Number(state.orderQty || 0) : undefined;
    const last = state.lastOrder && state.lastOrder.offerId === offer.id
      ? state.lastOrder
      : { offerId: offer.id, amount, method: orderMethod(offer) };
    if (!(await acceptAgreement())) return render();
    if (!qtyOk || (qtyBox && !(amount > 0))) {
      toast('تمام، موافق على الاتفاقية. اكتب الكمية اللي عايزها واضغط «اطلب أوردر».');
      return render();
    }
    try {
      await submitOrder(last);
    } catch (error) {
      state.error = error.message;
      render();
    }
    return;
  }
  if (target.dataset.agreeThen === 'request') {
    const id = Number(target.dataset.agreeId);
    if (!(await acceptAgreement())) return render();
    await decideRequest(id, true);
    return;
  }
  if (target.dataset.soon) {
    toast(`${target.dataset.soon} هتتضاف قريب.`);
    return;
  }
  if (target.dataset.pauseOffer) {
    const id = Number(target.dataset.pauseOffer);
    const nextPaused = target.dataset.paused !== '1';
    try {
      await api(`/api/offers/${id}/pause`, { method: 'POST', body: { paused: nextPaused } });
      await loadAll();
      toast(nextPaused ? 'الإعلان اتوقف وخرج من السوق.' : 'الإعلان رجع للسوق.');
    } catch (error) {
      toast(error.message || 'مش قادرين نوقف الإعلان.');
    }
    render();
    return;
  }
  if (target.dataset.deleteOffer) {
    const id = Number(target.dataset.deleteOffer);
    if (!confirm('تمسح الإعلان؟ مش هينفع ترجعه.')) return;
    try {
      await api(`/api/offers/${id}`, { method: 'DELETE' });
      await loadAll();
      state.selectedOffer = null;
      toast('الإعلان اتمسح.');
      go('home');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (target.dataset.order) {
    const id = Number(target.dataset.order);
    try {
      const { order } = await api(`/api/orders/${id}`);
      state.order = order;
      state.messages = [];
      await loadAlerts();
      go('order');
      await refreshMessages();
    } catch (error) {
      state.error = error.message;
      render();
    }
    return;
  }
  if (target.dataset.status) {
    const status = target.dataset.status;
    if (status === 'canceled' && !confirm('متأكد إنك عايز تلغي الأوردر؟')) return;
    try {
      const { order } = await api(`/api/orders/${state.order.id}/status`, { method: 'POST', body: { status } });
      state.order = order;
      await loadAll();
      render();
      toast('الأوردر اتحدّث.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (target.dataset.saveContact) {
    const from = document.getElementById('supHoursFrom')?.value || '';
    const to = document.getElementById('supHoursTo')?.value || '';
    const supportHours = (from && to) ? `${from}-${to}` : '';
    const supportDiscord = document.getElementById('supDiscord')?.value || '';
    try {
      const res = await api('/api/settings', { method: 'POST', body: { feePct: state.feePct, supportHours, supportDiscord } });
      state.pub = Object.assign({}, state.pub || {}, { supportHours: res.supportHours, supportDiscord: res.supportDiscord });
      toast('بيانات التواصل اتحفظت.');
      render();
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (target.dataset.saveRate) {
    const value = Number(document.getElementById('usdEgp')?.value);
    try {
      const res = await api('/api/settings', { method: 'POST', body: { feePct: state.feePct, usdEgp: value } });
      state.usdEgp = res.usdEgp;
      if (state.stats) state.stats.usdEgp = res.usdEgp;
      toast('سعر الدولار اتحفظ.');
      render();
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (target.dataset.saveFee) {
    const value = Number(document.getElementById('fee')?.value);
    try {
      const res = await api('/api/settings', { method: 'POST', body: { feePct: value } });
      state.feePct = res.feePct;
      toast('العمولة اتحدثت.');
      render();
    } catch (error) {
      toast(error.message);
    }
  }
});

app.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  state.error = '';

  if (form.dataset.deleteForm) {
    const userId = Number(form.dataset.deleteForm);
    const confirm = (form.querySelector('input[name="confirm"]')?.value || '').trim();
    if (!confirm) return;
    try {
      const res = await api('/api/admin/users/delete', { method: 'POST', body: { userId, confirm } });
      state.deleteFor = null;
      await loadAdminUsers({ force: true });
      render();
      toast(res.mode === 'anonymized' ? 'الحساب اتمسح، وسجل أوردراته القديمة فضل محفوظ.' : 'الحساب اتمسح.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }

  if (form.dataset.warnForm) {
    const userId = Number(form.dataset.warnForm);
    const body = (form.querySelector('textarea[name="body"]')?.value || '').trim();
    if (!body) return;
    try {
      await api('/api/admin/users/warn', { method: 'POST', body: { userId, body } });
      state.warnFor = null;
      await loadAdminUsers({ force: true });
      render();
      toast('التحذير اتبعت للحساب.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }

  if (form.dataset.noteForm) {
    const userId = Number(form.dataset.noteForm);
    const note = (form.querySelector('input[name="note"]')?.value || '').trim();
    try {
      await api('/api/admin/users/note', { method: 'POST', body: { userId, note } });
      state.noteFor = null;
      await loadAdminUsers({ force: true });
      render();
      toast('الملاحظة اتحفظت.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }

  if (form.id === 'addServerForm') {
    const name = (form.querySelector('input[name="name"]')?.value || '').trim();
    if (!name) return;
    try {
      const res = await api('/api/admin/servers', { method: 'POST', body: { name } });
      state.adminServers = res.servers || [];
      state.renameServer = null;
      await loadAll();
      render();
      toast('السيرفر اتضاف.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }

  if (form.dataset.renameServerForm) {
    const from = form.dataset.renameServerForm;
    const to = (form.querySelector('input[name="name"]')?.value || '').trim();
    if (!to) return;
    try {
      const res = await api('/api/admin/servers/rename', { method: 'POST', body: { from, to } });
      state.adminServers = res.servers || [];
      state.renameServer = null;
      await loadAll();
      render();
      toast('اسم السيرفر اتغير.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }

  if (form.id === 'codeForm') {
    const code = form.code.value.trim();
    state.busy = true; state.error = '';
    render();
    try {
      await api('/api/signup/verify', { method: 'POST', body: { email: state.signupEmail, code } });
      const me = await api('/api/me');
      state.me = meFrom(me);
      state.feePct = me.feePct;
      if (me.user?.lang) state.lang = me.user.lang;
      if (me.user?.theme) state.theme = me.user.theme;
      state.busy = false; state.signupStage = 'form';
      applyChrome();
      await loadAll().catch(() => {});
      await loadAlerts().catch(() => {});
      state.history = [];
      state.view = 'home';
      render();
      toast('تم تفعيل حسابك.');
    } catch (error) {
      state.busy = false;
      state.error = error.message;
      render();
    }
    return;
  }

  if (form.id === 'forgotForm') {
    const email = (form.querySelector('#femail')?.value || '').trim();
    state.busy = true;
    state.error = '';
    render();
    try {
      await api('/api/password/forgot', { method: 'POST', body: { email } });
      state.forgotSent = true;
      state.signupEmail = email;
    } catch (error) {
      state.error = error.message || 'مش قادرين نبعت اللينك دلوقتي.';
    }
    state.busy = false;
    render();
    return;
  }
  if (form.id === 'resetForm') {
    const token = form.dataset.token || '';
    const np = (form.querySelector('#np')?.value || '');
    const np2 = (form.querySelector('#np2')?.value || '');
    if (np !== np2) {
      state.error = 'الباسوردين مش زي بعض.';
      render();
      return;
    }
    state.busy = true;
    state.error = '';
    render();
    try {
      const resetRes = await api('/api/password/reset', { method: 'POST', body: { token, password: np } });
      state.busy = false;
      state.authMode = 'login';
      state.signupStage = 'form';
      state.error = '';
      toast(resetRes && resetRes.twofaCleared
        ? 'الباسورد اتغير، والتحقق بخطوتين اتقفل عشان تقدر تدخل. سجل دخول وشغّله تاني من الإعدادات.'
        : 'الباسورد اتغير. سجل دخول بالباسورد الجديد.');
      state.view = 'auth';
      render();
    } catch (error) {
      state.busy = false;
      state.error = error.message || 'مش قادرين نحفظ الباسورد.';
      render();
    }
    return;
  }
  if (form.id === 'addEmailForm') {
    const email = (form.querySelector('#addEmail')?.value || '').trim();
    state.busy = true;
    render();
    try {
      const res = await api('/api/account/email', { method: 'POST', body: { email } });
      state.me = { ...state.me, email: res.email, emailVerified: false, emailSoft: true };
      state.emailAdded = true;
      toast(res.sent ? 'بعتنا لينك التأكيد على إيميلك.' : 'الإيميل اتحفظ، بس الرسالة مابعتتش دلوقتي.');
    } catch (error) {
      toast(error.message || 'مش قادرين نحفظ الإيميل.');
    }
    state.busy = false;
    render();
    return;
  }
  if (form.id === 'twofaForm') {
    const code = form.code.value.replace(/[^\d]/g, '');
    try {
      const res = await api('/api/login/2fa', { method: 'POST', body: { challenge: state.login2fa.challenge, code } });
      state.login2fa = null;
      const me = await api('/api/me');
      state.me = meFrom(me);
      state.feePct = me.feePct;
      if (me.user?.lang) state.lang = me.user.lang;
      if (me.user?.theme) state.theme = me.user.theme;
      applyChrome();
      await ensureDeviceToken();
      await loadAll();
      await loadAlerts();
      state.view = 'home';
      render();
    } catch (error) {
      state.login2fa = { ...(state.login2fa || {}), error: error.message || 'الكود غلط.' };
      render();
    }
    return;
  }
  if (form.id === 'authForm') {
    const name = form.name.value.trim();
    const password = form.password.value;
    const phone = form.phone ? form.phone.value.trim() : '';
    const email = form.email ? form.email.value.trim() : '';
    const agree = form.agree ? form.agree.checked : false;
    state.agreeTicked = agree;
    if (state.authMode === 'register' && !agree) {
      state.error = 'لازم توافق على اتفاقية الاستخدام عشان تعمل حساب.';
      return render();
    }
    state.busy = true;
    render();
    try {
      if (state.authMode === 'register' && state.emailSignup) {
        const started = await api('/api/signup/start', { method: 'POST', body: { email, name, password, agree, ref: state.refCode || undefined } });
        // التسجيل مبيعملش جلسة: بنعرض شاشة التأكيد وبس.
        state.me = null;
        state.busy = false;
        state.error = '';
        state.signupEmail = started?.email || email;
        state.signupStage = 'verify';
        state.view = 'auth';
        render();
        if (started && started.sent === false) {
          toast('الحساب اتعمل، بس الإيميل مابعتش دلوقتي. اضغط «ابعت اللينك تاني».');
        }
        return;
      }
      const path = state.authMode === 'login' ? '/api/login' : '/api/register';
      const body = state.authMode === 'login' ? { name, password } : { phone, name, password, agree, ref: state.refCode || undefined };
      const loginRes = await api(path, { method: 'POST', body });
      if (loginRes && loginRes.need2fa) {
        state.busy = false;
        state.login2fa = { challenge: loginRes.challenge, error: '' };
        render();
        return;
      }
      const user = loginRes.user;
      const me = await api('/api/me');
      state.me = meFrom(me);
      state.feePct = me.feePct;
      if (me.user?.lang) state.lang = me.user.lang;
      if (me.user?.theme) state.theme = me.user.theme;
      applyChrome();
      await ensureDeviceToken();
      await loadAll();
      await loadAlerts();
      state.busy = false;
      state.history = [];
      state.view = 'home';
      render();
    } catch (error) {
      state.busy = false;
      state.error = error.message;
      const data = error.data || {};
      if (data.needsVerify) {
        state.verifyEmail = data.email || email || '';
        state.authMode = 'login';
      }
      render();
    }
    return;
  }

  if (form.id === 'passwordForm') {
    const current = form.current.value;
    const next = form.next.value;
    const confirmValue = form.confirm.value;
    state.passwordError = '';
    if (next !== confirmValue) {
      state.passwordError = 'تأكيد الباسورد مش مطابق.';
      render();
      return;
    }
    state.busy = true;
    render();
    try {
      const out = await api('/api/password', { method: 'POST', body: { current, next } });
      state.busy = false;
      state.passwordError = '';
      state.passwordPending = out && out.pending ? (out.email || '') : '';
      toast(out && out.pending
        ? 'بعتنا لينك تأكيد على إيميلك. الباسورد هيتغير بعد ما تدوس عليه.'
        : 'الباسورد اتغير.');
      render();
    } catch (error) {
      state.busy = false;
      state.passwordError = error.message;
      render();
    }
    return;
  }

  if (form.id === 'offerForm') {
    const edit = state.editing || null;
    const kind = edit ? edit.kind : (document.querySelector('#kindSeg button.on')?.dataset.kind || 'sell');
    const item = edit ? itemOf(edit.item) : itemOf(state.newItem);
    let amountValue;
    if (item === 'gold') {
      const rawBox = document.getElementById('amountGold');
      const raw = Number(rawBox ? rawBox.value : 0);
      amountValue = Math.round(raw * (state.goldUnit === 'm' ? 1 : 1000));
      if (!Number.isFinite(amountValue) || amountValue < 100 || amountValue % 100 !== 0) {
        const err = document.getElementById('goldQtyError');
        if (err) err.hidden = false;
        return toast('كمية الجولد لازم تكون مضاعفات 100m: 100m، 200m … 1b، 1.1b...');
      }
    } else {
      amountValue = Math.round(Number(form.amount.value));
      if (!Number.isFinite(amountValue) || amountValue < 100 || amountValue % 100 !== 0 || !/^\d+$/.test(String(form.amount.value).trim())) {
        if (window.__amountOk) window.__amountOk();
        return toast('الكمية لازم تكون مضاعفات 100 سلك (100، 200، 500…).');
      }
    }
    const pays = state.payments || [];
    const vf = normalizePhone(document.getElementById('vodafone')?.value || '');
    const bn = (document.getElementById('binance')?.value || '').trim();
    state.vodafone = vf;
    state.binance = bn;
    if (pays.includes('vodafone') && !vf) return toast('اكتب رقم فودافون كاش اللي هيستلم عليه.');
    if (pays.includes('vodafone') && !isEgMobile(vf)) return toast('رقم فودافون كاش لازم يكون 11 رقم ويبدأ بـ01 (مثال: 01012345678).');
    if (pays.includes('binance') && !bn) return toast('اكتب معرف بينانس اللي هيستلم عليه.');
    const contactVal = form.contact.value.trim();
    if (contactLooksNumeric(contactVal) && !isEgMobile(normalizePhone(contactVal))) {
      return toast('رقم التواصل ناقص: لازم 11 رقم يبدأ بـ01، أو اكتب يوزر ديسكورد.');
    }
    const priceEgp = Number(document.getElementById('price')?.value || 0);
    const priceUsd = Number(document.getElementById('priceUsd')?.value || 0);
    if (pays.includes('vodafone') && (!Number.isFinite(priceEgp) || priceEgp <= 0)) return toast(`اكتب سعر الـ${perLabel(item)} بالجنيه.`);
    if (pays.includes('binance') && (!Number.isFinite(priceUsd) || priceUsd <= 0)) return toast(`اكتب سعر الـ${perLabel(item)} بالدولار.`);
    const payload = {
      kind,
      item,
      server: form.server.value.trim(),
      amount: amountValue,
      unitPrice: pays.includes('vodafone') ? priceEgp : 0,
      unitPriceUsd: pays.includes('binance') ? priceUsd : 0,
      contact: contactLooksNumeric(form.contact.value) ? normalizePhone(form.contact.value) : form.contact.value.trim(),
      note: form.note.value.trim(),
      photo: state.photo,
      payments: pays,
      vodafone: pays.includes('vodafone') ? vf : '',
      binance: pays.includes('binance') ? bn : '',
    };
    if (edit) {
      payload.kind = edit.kind;
      payload.removePhoto = !!state.removePhoto;
    }
    state.busy = true;
    try {
      const saved = edit
        ? await api(`/api/offers/${edit.id}`, { method: 'PUT', body: payload })
        : await api('/api/offers', { method: 'POST', body: payload });
      await loadAll();
      state.busy = false;
      state.photo = null;
      state.removePhoto = false;
      state.payments = ['vodafone', 'binance'];
      state.vodafone = '';
      state.binance = '';
      if (edit) {
        state.editing = null;
        state.selectedOffer = (saved && saved.offer) || (state.offers || []).find((o) => o.id === edit.id) || null;
        pushHistory(state.view);
        state.view = 'offer';
        render();
        toast('الإعلان اتعدل.');
        return;
      }
      pushHistory(state.view);
      state.view = 'offers';
      render();
      toast('الإعلان اتنشر.');
    } catch (error) {
      state.busy = false;
      state.error = error.message;
      render();
    }
    return;
  }

  if (form.id === 'chatForm') {
    if (state.sendingChat) return;
    const input = document.getElementById('chatInput');
    const body = input.value.trim();
    const photo = state.chatPhoto || null;
    if (!body && !photo) return;
    state.sendingChat = true;
    input.value = '';
    state.chatPhoto = null;
    try {
      const { message } = await api(`/api/orders/${state.order.id}/messages`, { method: 'POST', body: { body, photo } });
      mergeMessages([message]);
      render();
      scrollChatToEnd();
    } catch (error) {
      input.value = body;
      if (photo) state.chatPhoto = photo;
      toast(error.message);
    } finally {
      state.sendingChat = false;
    }
  }
});

const VIEW_LOADERS = {
  notices: () => loadNotices(),
  myads: () => loadAll(),
  myorders: () => Promise.all([loadAll(), loadRequests()]),
  orders: () => loadAll(),
  favorites: () => loadFavorites(),
  stats: () => loadMarketStats(),
  adminstats: () => loadAdminStats(),
  adminusers: () => loadAdminUsers({ force: true }),
  adminreports: () => loadAdminReports(),
  admindisputes: () => loadAdminDisputes(),
  adminservers: () => loadAdminServers({ force: true }),
  adminsuggestions: () => loadAdminSuggestions(),
  support: () => loadSupport(),
  reviews: () => loadReviews(state.reviewsUser || state.middleId || 0),
  prices: () => loadPrices(),
  adminpayments: () => loadPaySettings(),
};

async function refreshView() {
  if (state.refreshing) return;
  state.refreshing = true;
  try {
    if (state.me) await loadAlerts().catch(() => {});
    await loadAll().catch(() => {});
    if (state.me) await loadRequests().catch(() => {});
    if (state.view === 'offer' && state.selectedOffer) {
      const fresh = await api('/api/offers/' + state.selectedOffer.id).catch(() => null);
      if (fresh && fresh.offer) state.selectedOffer = fresh.offer;
    }
    if (state.view === 'order' && state.order) {
      const fresh = await api('/api/orders/' + state.order.id).catch(() => null);
      if (fresh && fresh.order) state.order = fresh.order;
    }
    const loader = VIEW_LOADERS[state.view];
    if (loader) await Promise.resolve(loader()).catch(() => {});
    render();
    toast('اتحدّث.');
  } finally {
    state.refreshing = false;
  }
}

function attachPullToRefresh() {
  const ind = document.getElementById('pullIndicator');
  if (!ind || ind.dataset.ready === '1') return;
  ind.dataset.ready = '1';
  let startY = 0;
  let pulling = false;
  let dist = 0;
  const atTop = () => (window.scrollY || document.documentElement.scrollTop || 0) <= 0;
  const typing = (target) => {
    const tag = (target && target.tagName) || '';
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return true;
    return !!(target && target.isContentEditable);
  };
  const reset = () => {
    dist = 0;
    ind.classList.remove('on');
    ind.style.transform = '';
  };
  window.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 1) { pulling = false; return; }
    if (!atTop() || state.busy || state.refreshing || typing(event.target)) { pulling = false; return; }
    startY = event.touches[0].clientY;
    dist = 0;
    pulling = true;
  }, { passive: true });
  window.addEventListener('touchmove', (event) => {
    if (!pulling) return;
    if (!atTop()) { pulling = false; reset(); return; }
    const dy = event.touches[0].clientY - startY;
    if (dy <= 0) { reset(); return; }
    dist = Math.min(96, dy * 0.45);
    ind.classList.add('on');
    ind.style.transform = `translateX(-50%) translateY(${dist}px) rotate(${dist * 3.2}deg)`;
  }, { passive: true });
  window.addEventListener('touchend', () => {
    if (!pulling) return;
    pulling = false;
    const go = dist >= 46;
    reset();
    if (go) void refreshView();
  });
  window.addEventListener('touchcancel', () => { pulling = false; reset(); });
}

// زرار الرجوع في أندرويد: بيمشي جوه التطبيق الأول، ولو احنا في الرئيسية بيرجع false
// عشان التطبيق يسأل «هل تريد الخروج من التطبيق؟».
window.__sroBack = function () {
  try {
    if (state.report) { state.report = null; go('offer'); return true; }
    if (state.editing) { state.editing = null; go('myads'); return true; }
    if ((state.view || 'home') === 'home') return false;
    return goBack();
  } catch (error) {
    return false;
  }
};

async function refreshMessages() {
  if (!state.order) return;
  const { messages } = await api(`/api/orders/${state.order.id}/messages?since=0`);
  mergeMessages(messages);
  render();
}

boot();


// ===== أحداث الدفع والتحويل والدعوة والتحقق بخطوتين =====
async function copyToClipboard(text) {
  const value = String(text || '');
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    toast('اتنسخ.');
  } catch (error) {
    toast(value);
  }
}

async function sendTransferForm() {
  const order = state.order;
  if (!order) return;
  const amountEl = document.getElementById('trAmount');
  const refEl = document.getElementById('trRef');
  const destEl = document.getElementById('trDest');
  const noteEl = document.getElementById('trNote');
  const amount = amountEl ? Number(String(amountEl.value).replace(/[^\d.]/g, '')) : 0;
  const reference = refEl ? refEl.value.trim() : '';
  if (!amount || amount <= 0) { state.transferError = 'اكتب المبلغ اللي حوّلته.'; render(); return; }
  if (reference.length < 3) { state.transferError = 'اكتب رقم العملية أو آخر 4 أرقام.'; render(); return; }
  state.transferSending = true;
  state.transferError = '';
  try {
    const res = await api(`/api/orders/${order.id}/transfer`, {
      method: 'POST',
      body: { amount, reference, dest: destEl ? destEl.value : '', note: noteEl ? noteEl.value : '' },
    });
    state.order = { ...order, transfer: res.transfer };
    state.transferForm = false;
    state.transferSending = false;
    toast('التحويل اتسجل، مستني تأكيد الوسيط.');
    render();
  } catch (error) {
    state.transferSending = false;
    state.transferError = error.message || 'التحويل مسجلش، جرب تاني.';
    render();
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.me) refreshProfile().then(render).catch(() => {});
});

document.addEventListener('click', async (event) => {
  const el = event.target.closest('[data-copy-text],[data-open-transfer],[data-cancel-transfer],[data-send-transfer],[data-confirm-transfer],[data-reject-transfer],[data-twofa-start],[data-twofa-cancel],[data-twofa-enable],[data-twofa-off-form],[data-twofa-disable],[data-pay-save],[data-ref-copy],[data-price-server],[data-cancel-2fa],[data-make-middle],[data-twofa-rec-form],[data-twofa-rec-save],[data-twofa-rec-copy],[data-twofa-rec-close]');
  if (!el) return;
  event.preventDefault();
  const d = el.dataset;
  if (d.copyText) { await copyToClipboard(d.copyText); return; }
  if (d.openTransfer) { state.transferForm = true; state.transferError = ''; render(); return; }
  if (d.cancelTransfer) { state.transferForm = false; state.transferError = ''; render(); return; }
  if (d.sendTransfer) { await sendTransferForm(); return; }
  if (d.confirmTransfer || d.rejectTransfer) {
    const id = Number(d.confirmTransfer || d.rejectTransfer);
    const decision = d.confirmTransfer ? 'confirmed' : 'rejected';
    try {
      await api(`/api/orders/${state.order.id}/transfer/${id}`, { method: 'POST', body: { decision } });
      const fresh = await api('/api/orders/' + state.order.id);
      state.order = fresh.order;
      toast(decision === 'confirmed' ? 'الفلوس اتأكدت.' : 'التحويل اترفض، والمشتري هيتنبّه.');
      render();
    } catch (error) {
      toast(error.message || 'مش قادرين نسجل القرار.');
    }
    return;
  }
  if (d.twofaRecForm) { state.twofaRec = { ...(state.twofaRec || {}), form: true, error: '' }; render(); return; }
  if (d.twofaRecClose) { state.twofaRec = { remaining: (state.twofaRec && state.twofaRec.remaining) || 0 }; loadRecovery().then(render).catch(() => {}); return; }
  if (d.twofaRecCopy) {
    await copyToClipboard((state.twofaRec && state.twofaRec.codes ? state.twofaRec.codes.join('\n') : ''));
    return;
  }
  if (d.twofaRecSave) {
    const passEl = document.getElementById('twofaRecPass');
    try {
      const res = await api('/api/2fa/recovery', { method: 'POST', body: { password: passEl ? passEl.value : '' } });
      state.twofaRec = { codes: res.codes || [], remaining: res.remaining || 0 };
      toast('الأكواد اتولدت. احفظها دلوقتي — مش هتظهر تاني.');
      render();
    } catch (error) {
      state.twofaRec = { ...(state.twofaRec || {}), form: true, error: error.message || 'مش قادرين نعمل الأكواد.' };
      render();
    }
    return;
  }
  if (d.makeMiddle) {
    try {
      await api('/api/admin/users/role', { method: 'POST', body: { userId: Number(d.makeMiddle), role: 'middle', perm: 'middle' } });
      toast('الحساب بقى وسيط، ويقدر يكمل الأوردرات.');
      await loadAdminUsers({ force: true });
      render();
    } catch (error) {
      toast(error.message || 'مش قادرين نغير الصلاحية.');
    }
    return;
  }
  if (d.cancel2fa) { state.login2fa = null; render(); return; }
  if (d.twofaStart) {
    try {
      const res = await api('/api/2fa/setup', { method: 'POST' });
      state.twofa = { secret: res.secret, uri: res.uri };
      render();
    } catch (error) { toast(error.message || 'مش قادرين نبدأ الإعداد.'); }
    return;
  }
  if (d.twofaCancel) { state.twofa = null; render(); return; }
  if (d.twofaEnable) {
    const codeEl = document.getElementById('twofaCodeSet');
    const code = codeEl ? codeEl.value : '';
    try {
      await api('/api/2fa/enable', { method: 'POST', body: { code } });
      state.twofa = null;
      if (state.me) state.me.totpOn = true;
      toast('التحقق بخطوتين اتفعّل.');
      render();
    } catch (error) {
      state.twofa = { ...(state.twofa || {}), error: error.message || 'الكود غلط.' };
      render();
    }
    return;
  }
  if (d.twofaOffForm) { state.twofa = { offForm: true }; render(); return; }
  if (d.twofaDisable) {
    const passEl = document.getElementById('twofaPass');
    try {
      await api('/api/2fa/disable', { method: 'POST', body: { password: passEl ? passEl.value : '' } });
      state.twofa = null;
      if (state.me) state.me.totpOn = false;
      toast('التحقق بخطوتين اتقفل.');
      render();
    } catch (error) {
      state.twofa = { offForm: true, error: error.message || 'مش قادرين نقفله.' };
      render();
    }
    return;
  }
  if (d.paySave) {
    const cashEl = document.getElementById('payCash');
    const binanceEl = document.getElementById('payBinance');
    try {
      state.paySettings = await api('/api/admin/payments', {
        method: 'POST',
        body: { cash: cashEl ? cashEl.value : '', binance: binanceEl ? binanceEl.value : '' },
      });
      toast('الأرقام اتحفظت، وهتظهر في الأوردرات الجديدة.');
      render();
    } catch (error) {
      toast(error.message || 'مش قادرين نحفظ الأرقام.');
    }
    return;
  }
  if (d.refCopy) {
    await copyToClipboard(state.referral && state.referral.link);
    return;
  }
  if (d.priceServer !== undefined && el.hasAttribute('data-price-server')) {
    state.priceServer = d.priceServer || '';
    state.prices = null;
    render();
    await loadPrices();
    render();
  }
});
