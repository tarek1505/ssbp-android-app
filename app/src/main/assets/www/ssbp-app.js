(function () {
  'use strict';

  const ROOT = document.getElementById('ssbp-app-root');
  const STORE_KEY = 'ssbp_android_session_v3';
  const CACHE_KEY = 'ssbp_android_cache_v5';
  const THEME_KEY = 'ssbp_theme_v3';
  const ALERT_PREFS_KEY = 'ssbp_alert_prefs_v5';
  const APP_SETTINGS_KEY = 'ssbp_app_settings_v6';

  const savedAppSettings = readJson(APP_SETTINGS_KEY, {
    ordersPerPage: 15,
    defaultShipDhaka: 70,
    defaultShipOutside: 120,
    rotateHeroWidget: true,
    showCardNotes: false,
    rotateCardNotes: false,
    compactCards: false,
    detailCardOrder: ['products', 'courier', 'fraud', 'customer'],
  });
  if (typeof savedAppSettings.showCardNotes === 'undefined') savedAppSettings.showCardNotes = false;
  if (typeof savedAppSettings.compactCards === 'undefined') savedAppSettings.compactCards = false;
  if (!Array.isArray(savedAppSettings.detailCardOrder) || savedAppSettings.detailCardOrder.length !== 4) {
    savedAppSettings.detailCardOrder = ['products', 'courier', 'fraud', 'customer'];
  }

  // Ensure subtle top loading bar exists outside ROOT so it never flickers
  let TOP_LOADER = document.getElementById('ssbp-top-loader');
  if (!TOP_LOADER) {
    TOP_LOADER = document.createElement('div');
    TOP_LOADER.id = 'ssbp-top-loader';
    TOP_LOADER.className = 'top-loader';
    document.body.appendChild(TOP_LOADER);
  }

  function setBusy(on) {
    if (TOP_LOADER) TOP_LOADER.classList.toggle('active', !!on);
  }

  function readJson(k, fb) {
    try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; }
    catch (_) { return fb; }
  }

  const state = {
    session: readJson(STORE_KEY, null),
    cache: readJson(CACHE_KEY, { orders: {}, profit: {}, products: [], lowStock: null, blocked: [], categories: [] }),
    theme: localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light',
    // Default: ONLY New Order (processing, real customer) ON; others OFF!
    alertPrefs: readJson(ALERT_PREFS_KEY, { newOrder: true, courier: false, incomplete: false, lowStock: false }),
    notifications: readJson('ssbp_notif_log_v4', []),
    unreadNotifs: 0,
    notifTab: 'all',
    liveMonitorOn: (window.SSBPNative && window.SSBPNative.getLiveMonitor) ? !!window.SSBPNative.getLiveMonitor() : true,
    orderSoundMode: 'chime_2',
    orderSoundTitle: '',
    courierSoundMode: 'chime_3',
    courierSoundTitle: '',
    boot: null,
    licenseLocked: false,
    licenseMsg: '',
    nav: 'home',            // home | products | profit | tools | notifs
    statusFilter: 'all',
    page: 1,
    perPage: Number(savedAppSettings.ordersPerPage || 15),
    appSettings: savedAppSettings,
    heroWidgetPhase: 0,     // 0 = Today's Visitors, 1 = Today's Incomplete
    noteRotatePhase: 0,     // 0 = Customer Note, 1 = Admin Note
    aiStep: 1,              // 1 = Paste Message, 2 = WP Admin Copy Form
    aiBannerMsg: '',
    aiBannerDone: false,
    aiCanRetry: false,
    aiHasUnmatched: false,
    aiEditedFields: {},
    formFraudMenuOpen: false,
    zoomImg: null,
    quickViewOrder: null,
    searchOpen: false,
    searchQuery: '',
    bulkMode: false,
    selectedIds: [],
    detailOrder: null,
    detailFraudOpen: false,
    detailTimelineOpen: false,
    profitRange: 'today',
    productSearch: '',
    productPage: 1,
    productTotal: 0,
    productTotalPages: 1,
    productSub: 'list',     // list | upload | edit
    editProductData: null,
    uploadType: 'simple',   // simple | variable
    uploadImgBase64: '',
    uploadGallery: [],
    uploadVariations: [{ name: '', price: '', stock: '' }],
    fraudResult: null,
    toolSub: 'grid',        // grid | license | ai | plugins | low_stock | blocked | fraud | app_settings
    toolData: {},
    aiAnswer: '',
    aiChat: [],
    statusCounts: {},
    ordersLoadingTab: false,
    lastOid: Number(localStorage.getItem('ssbp_last_oid_v5') || 0),
    lastIncId: Number(localStorage.getItem('ssbp_last_inc_v3') || 0),
    seenCourierKeys: readJson('ssbp_seen_ck_v3', []),
    modal: null,            // null | new_order | edit_order | detail_menu | status_picker | courier_picker | track_eye | bulk_status
    targetOrderId: null,
    trackEyeData: null,
    newOrderMode: 'ai',
    formDraft: null,
    ajaxProducts: [],
    ajaxProdQuery: '',
    formFraudRes: null,
    // SS AI Chat Cross-Sell & Live Inbox (100% independent from SSBP WP plugin)
    chatKey: '',
    chatSiteUrl: '',
    chatMeta: readJson('ssac_chat_meta_v1', null),
    chatStats: { total_chats: 0, total_orders: 0, needs_human: 0, unread: 0 },
    chatSessions: [],
    chatFilter: 'all',          // all | human | ordered
    chatSearch: '',
    chatLoading: false,
    chatShowConnectForm: false,
    chatConnectErr: '',
    chatConnecting: false,
    chatActiveSession: null,    // session object when inside a conversation
    chatMessages: [],
    chatLastMsgId: 0,
    chatSeenIds: {},
    chatSending: false,
    // v8.6: Per-session instant cache, image preview queue & multi-select bulk delete
    chatMsgCache: readJson('ssac_msg_cache_v1', {}),
    chatSelectedIds: {},
    chatPendingImgBase64: '',
    chatPendingImgMime: '',
    chatPendingImgName: '',
    chatPendingImgUrl: '',
    chatPendingImgPreview: '',
    // v8.4: Zero-flicker diffing, loud unique message/live-support alarm & dedicated chat settings
    chatShowSettings: false,
    chatSessionsSig: '',
    chatKnownUnreadMap: {},     // sessionId -> last known unread_admin
    chatKnownHelpMap: {},       // sessionId -> last known needs_human
    chatBaselineReady: false,   // prevents firing alarm storm on very first connect
    chatSoundMode: 'chat_loud',
    chatSoundTitle: '',
    chatPrefs: readJson('ssac_alert_prefs_v1', {
      newMsgAlert: true,
      liveHelpAlarm: true,
      urgentRepeat: true,
      soundInActiveChat: true,
    }),
  };

  let pollTimer = null;
  let searchDebounce = null;
  let chatPollTimer = null;
  let chatSearchDebounce = null;

  // SecureStorage helpers (Android KeyStore AES-256-GCM via SSBPNative + safe fallback)
  function ssacReadSecure(k) {
    try {
      if (window.SSBPNative && window.SSBPNative.getSecureKey) {
        const v = String(window.SSBPNative.getSecureKey(k) || '');
        if (v) return v;
      }
    } catch (_) {}
    try { return localStorage.getItem('ssac_sec_' + k) || ''; } catch (_) { return ''; }
  }
  function ssacWriteSecure(k, v) {
    try {
      if (window.SSBPNative && window.SSBPNative.saveSecureKey) {
        window.SSBPNative.saveSecureKey(k, String(v || ''));
      }
    } catch (_) {}
    try {
      if (v) localStorage.setItem('ssac_sec_' + k, String(v));
      else localStorage.removeItem('ssac_sec_' + k);
    } catch (_) {}
  }
  function ssacDeleteSecure(k) {
    try {
      if (window.SSBPNative && window.SSBPNative.deleteSecureKey) {
        window.SSBPNative.deleteSecureKey(k);
      }
    } catch (_) {}
    try { localStorage.removeItem('ssac_sec_' + k); } catch (_) {}
  }

  state.chatKey = ssacReadSecure('ssac_app_key');
  state.chatSiteUrl = ssacReadSecure('ssac_site_url');

  // Native CORS-proof HTTP Bridge callback registry
  const nativeHttpPending = {};
  let nativeHttpSeq = 1;
  window.__ssbpNativeHttpDone = function (reqId, jsonStr) {
    const entry = nativeHttpPending[reqId];
    if (!entry) return;
    delete nativeHttpPending[reqId];
    try { entry.resolve(JSON.parse(jsonStr)); }
    catch (_) { entry.resolve({ ok: false, status: 0, body: '', error: 'অবৈধ সার্ভার উত্তর' }); }
  };

  // Load sound config from Native
  try {
    if (window.SSBPNative && window.SSBPNative.getSoundInfo) {
      const si = JSON.parse(window.SSBPNative.getSoundInfo());
      state.orderSoundMode = si.orderMode || 'chime_2';
      state.orderSoundTitle = si.orderTitle || '';
      state.courierSoundMode = si.courierMode || 'chime_3';
      state.courierSoundTitle = si.courierTitle || '';
      state.chatSoundMode = si.chatMode || 'chat_loud';
      state.chatSoundTitle = si.chatTitle || '';
    }
  } catch (_) {}

  // Auto-scroll focused input above keyboard
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) {
      setTimeout(() => { try { t.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {} }, 260);
    }
  });

  function heroTimeClass() {
    const h = new Date().getHours();
    if (h >= 5 && h < 12) return 'hero-morning';
    if (h >= 12 && h < 17) return 'hero-noon';
    if (h >= 17 && h < 20) return 'hero-evening';
    return 'hero-night';
  }

  // Smooth 10-second in-place rotation (zero screen shake) for Hero Widget & Dual Card Notes
  setInterval(() => {
    if (document.hidden || state.nav !== 'home' || state.detailOrder || state.modal) return;
    if (state.appSettings.rotateHeroWidget) {
      state.heroWidgetPhase = state.heroWidgetPhase === 0 ? 1 : 0;
      const hw = document.getElementById('hw-flip-pill');
      if (hw) {
        const d = state.cache.orders[ordersKey()] || { today_stats: {} };
        const st = d.today_stats || {};
        hw.innerHTML = state.heroWidgetPhase === 0
          ? `<div class="hw-lbl">👁️ আজকের ভিজিটর</div><div class="hw-val">${st.today_visitors || 0} জন</div>`
          : `<div class="hw-lbl">⏳ আজকের অসম্পূর্ণ</div><div class="hw-val">${st.incomplete || 0} টি</div>`;
      }
    }
    if (state.appSettings.rotateCardNotes) {
      state.noteRotatePhase = state.noteRotatePhase === 0 ? 1 : 0;
      document.querySelectorAll('.oc-note-rot').forEach(el => {
        const cn = el.dataset.cnote || '';
        const an = el.dataset.anote || '';
        if (cn && an) {
          el.textContent = state.noteRotatePhase === 0 ? `💬 কাস্টমার নোট: ${cn}` : `📝 অ্যাডমিন নোট: ${an}`;
        }
      });
    }
  }, 10000);

  // Smooth 3.5-second in-place product image auto-swap for multi-product order cards (zero shake)
  setInterval(() => {
    if (document.hidden || state.nav !== 'home' || state.detailOrder || state.modal) return;
    document.querySelectorAll('.oc-swap-img').forEach(img => {
      try {
        const list = JSON.parse(img.dataset.imgs || '[]');
        if (list.length < 2) return;
        const idx = (Number(img.dataset.imgIdx || 0) + 1) % list.length;
        img.dataset.imgIdx = String(idx);
        img.style.opacity = '0.35';
        setTimeout(() => { img.src = list[idx]; img.style.opacity = '1'; }, 140);
      } catch (_) {}
    });
  }, 3500);

  function buildWaTemplates(o) {
    const shop = (state.boot && state.boot.shop_name) || 'Shop Somoy';
    const site = (state.boot && state.boot.site_url) || 'https://shopsomoy.com';
    const cname = o.customer_name || 'স্যার/ম্যাম';
    const firstProd = (o.items && o.items[0]) ? o.items[0].name : 'পণ্য';
    const tot = fmtTk(o.total || 0);
    // Customer-safe PUBLIC tracking link ONLY (never admin-only /user/consignment/ link!)
    const pubTrackUrl = (o.courier && o.courier.public_tracking_url) ? o.courier.public_tracking_url : '';
    const cid = (o.courier && (o.courier.consignment_id || o.courier.tracking_code)) || '';

    const rawInc = (state.boot && state.boot.inc_wa_template)
      ? state.boot.inc_wa_template
      : `আসসালামু আলাইকুম {customer_name},\nআপনি আমাদের ওয়েবসাইট ({site_url}) থেকে অর্ডার #{order_number} ({product_name}, মোট {order_total}) শুরু করেছিলেন কিন্তু সম্পন্ন করেননি।\n\nকোনো সমস্যায় পড়েছেন কি? চাইলে এখানেই মেসেজ করে অর্ডারটি কনফার্ম করতে পারেন — আমরা সাহায্য করতে প্রস্তুত আছি।`;
    let incMsg = rawInc
      .replace(/\{customer_name\}/g, cname)
      .replace(/\{site_url\}/g, site)
      .replace(/\{order_total\}/g, tot)
      .replace(/\{order_number\}/g, String(o.id))
      .replace(/\{product_name\}/g, firstProd)
      .replace(/\{store_name\}/g, shop);
    if (!incMsg.includes(String(o.id))) {
      incMsg = `অর্ডার #${o.id}\n` + incMsg;
    }

    return [
      { key: 'incomplete', title: '⏳ অসম্পূর্ণ অর্ডার রিমাইন্ডার', text: incMsg },
      { key: 'confirm', title: '✅ নতুন অর্ডার কনফার্মেশন', text: `আসসালামু আলাইকুম ${cname},\n${shop}-এ আপনার অর্ডার #${o.id} (${firstProd} — মোট ${tot}) সফলভাবে রিসিভ হয়েছে।\n📍 ঠিকানা: ${o.address || '—'}\n\nঅর্ডারটি কনফার্ম করতে অনুগ্রহ করে "Yes" রিপ্লাই দিন। ধন্যবাদ!` },
      { key: 'courier_no_ans', title: '📞 Courier ফোনে পায়নি', text: `আসসালামু আলাইকুম ${cname},\nআপনার অর্ডার #${o.id} (${firstProd}) ডেলিভারি দিতে আমাদের ডেলিভারি ম্যান আপনাকে ফোন করেছিলেন, কিন্তু যোগাযোগ করা যায়নি।\n\nঅনুগ্রহ করে ফোনটি খোলা রাখুন, অথবা এখানে আপনার সুবিধাজনক সময় জানান।` },
      { key: 'delay', title: '🚚 Delivery দেরি হচ্ছে', text: `প্রিয় ${cname},\nআপনার অর্ডার #${o.id}-এর ডেলিভারিতে কিছুটা দেরি হচ্ছে, এজন্য আমরা আন্তরিকভাবে দুঃখিত।\n\nপণ্যটি খুব শীঘ্রই আপনার কাছে পৌঁছে যাবে। সাথে থাকার জন্য ধন্যবাদ!` },
      { key: 'dispatched', title: '📦 পার্সেল ডিসপ্যাচ', text: `আসসালামু আলাইকুম ${cname},\nআপনার অর্ডার #${o.id} (${firstProd}) কুরিয়ারে${o.courier && o.courier.provider ? ` (${String(o.courier.provider).toUpperCase()})` : ''} পাঠানো হয়েছে।${cid ? `\n📦 পার্সেল আইডি: ${cid}` : ''}\n\nডেলিভারি ম্যান পৌঁছানোর আগে আপনাকে কল করবেন — অনুগ্রহ করে ফোনটি খোলা রাখুন।\nধন্যবাদ — ${shop}\n🌐 ${site}` },
      { key: 'exchange', title: '🔄 Exchange অনুরোধ', text: `প্রিয় ${cname},\nআপনার অর্ডার #${o.id}-এর পণ্য পরিবর্তনের (Exchange) অনুরোধটি আমরা পেয়েছি।\n\nআমাদের টিম শীঘ্রই আপনার সাথে যোগাযোগ করে পরবর্তী ধাপ জানিয়ে দেবে।` },
      { key: 'thanks', title: '🙏 Delivery-র পর ধন্যবাদ', text: `আসসালামু আলাইকুম ${cname},\nআপনার অর্ডার #${o.id} সফলভাবে ডেলিভারি হয়েছে। ${shop} থেকে কেনাকাটা করার জন্য আন্তরিক ধন্যবাদ!\n\nপণ্য নিয়ে কোনো প্রশ্ন বা সহায়তা লাগলে এখানেই মেসেজ করবেন।\n🌐 ${site}` },
      { key: 'review', title: '⭐ Review চাওয়া (চ্যাটেই রিপ্লাই)', text: `আসসালামু আলাইকুম ${cname},\nআপনার অর্ডার #${o.id} (${firstProd}) কেমন লেগেছে?\n\nএই মেসেজের রিপ্লাইতেই আমাদের একটু জানিয়ে দিন — আপনার একটি ছোট মতামত আমাদের সেবা আরও ভালো করতে সাহায্য করবে।\n\nআরও নতুন পণ্য দেখতে ভিজিট করুন: ${site}` },
    ];
  }

  function swHtml(id, checked, extraAttr = '') {
    return `<label class="ss-switch"><input type="checkbox" ${id ? `id="${id}"` : ''} ${checked ? 'checked' : ''} ${extraAttr}><span class="ss-slider"></span></label>`;
  }

  window.onNativeResume = function () {
    if (!state.session || state.licenseLocked) return;
    runPollOnce();
    if (state.nav === 'home' && !state.detailOrder && !state.modal) refreshOrdersBackground(true);
    if (state.chatKey) {
      ssacSyncPushConfig();
      if (state.nav === 'chat' && state.chatActiveSession) ssacPollMessages(true);
      else ssacLoadSessions(true);
    }
  };

  window.onNativeFcmToken = function (tk) {
    if (tk && state.chatKey) ssacSyncPushConfig(tk);
  };

  window.onNativeChatPush = function (sid) {
    if (!state.chatKey || state.licenseLocked) return;
    if (state.nav === 'chat' && state.chatActiveSession && (!sid || Number(state.chatActiveSession.id) === Number(sid))) {
      ssacPollMessages(true);
    } else {
      ssacLoadSessions(true);
    }
  };

  function applyTheme(key) {
    state.theme = key === 'dark' ? 'dark' : 'light';
    document.body.setAttribute('data-theme', state.theme);
    localStorage.setItem(THEME_KEY, state.theme);
    if (window.SSBPNative && window.SSBPNative.setStatusBarColor) {
      window.SSBPNative.setStatusBarColor(state.theme === 'dark' ? '#020617' : '#06143d');
    }
  }
  applyTheme(state.theme);

  function saveCache() { try { localStorage.setItem(CACHE_KEY, JSON.stringify(state.cache)); } catch (_) {} }
  function saveSession(sess) {
    state.session = sess;
    if (sess) localStorage.setItem(STORE_KEY, JSON.stringify(sess));
    else {
      localStorage.removeItem(STORE_KEY); localStorage.removeItem(CACHE_KEY);
      if (window.SSBPNative && window.SSBPNative.clearAuthForAlerts) window.SSBPNative.clearAuthForAlerts();
    }
  }
  function normalizeSiteUrl(u) {
    let url = String(u || '').trim().replace(/\/+$/, '');
    if (!url) return '';
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    return url;
  }
  function getDeviceName() {
    return (window.SSBPNative && window.SSBPNative.getDeviceName) ? (window.SSBPNative.getDeviceName() || 'Android') : 'Android App';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtTk(n) {
    const num = Math.round(Number(n) || 0);
    return (num < 0 ? '−' : '') + '৳' + Math.abs(num).toLocaleString('en-US');
  }

  let toastTimer = null;
  function toast(msg) {
    let el = document.querySelector('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg; el.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.style.display = 'none'; }, 2400);
  }

  function pushLocalNotif(title, body, triggerSound = true, category = 'order', orderId = 0) {
    state.notifications.unshift({ title, body, category, orderId, time: new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' }) });
    if (state.notifications.length > 50) state.notifications.pop();
    try { localStorage.setItem('ssbp_notif_log_v4', JSON.stringify(state.notifications)); } catch (_) {}
    state.unreadNotifs++;
    if (triggerSound) {
      const evType = category === 'courier' ? 'courier' : 'order';
      if (window.SSBPNative && window.SSBPNative.triggerOrderNotificationFor) {
        window.SSBPNative.triggerOrderNotificationFor(title, body, evType);
      } else if (window.SSBPNative && window.SSBPNative.triggerOrderNotification) {
        window.SSBPNative.triggerOrderNotification(title, body);
      } else {
        toast(`${title} — ${body}`);
      }
    }
  }

  async function api(path, opts = {}) {
    if (!state.session || !state.session.siteUrl || !state.session.token) throw new Error('লগইন করা নেই');
    if (!opts.silent) setBusy(true);
    try {
      const res = await fetch(state.session.siteUrl + '/wp-json/ssbp-app/v1' + path, {
        method: opts.method || 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-SSBP-Token': state.session.token,
          'Authorization': 'Bearer ' + state.session.token,
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 403 && data.code === 'license_expired') {
        state.licenseLocked = true; state.licenseMsg = data.message || 'SS Business Pro লাইসেন্স অ্যাক্টিভ নয়।';
        renderLicenseLock(); throw new Error(state.licenseMsg);
      }
      if (res.status === 401) {
        saveSession(null); state.boot = null;
        renderLogin('সেশনের মেয়াদ শেষ। আবার লগইন করুন।');
        throw new Error(data.message || 'সেশন মেয়াদ শেষ');
      }
      if (!res.ok) throw new Error(data.message || 'সার্ভার ত্রুটি হয়েছে');
      return data;
    } finally {
      if (!opts.silent) setBusy(false);
    }
  }

  // ==================== NATIVE CALLBACKS ====================

  window.onNativeBack = function () {
    if (state.modal) { state.modal = null; render(); return true; }
    if (state.detailOrder) { state.detailOrder = null; render(); if (state.nav === 'home') refreshOrdersBackground(); return true; }
    if (state.nav === 'chat' && state.chatShowSettings) { state.chatShowSettings = false; render(); return true; }
    if (state.nav === 'chat' && state.chatActiveSession) { ssacCloseThread(); return true; }
    if (state.nav === 'products' && state.productSub !== 'list') { state.productSub = 'list'; render(); return true; }
    if (state.nav === 'tools' && state.toolSub !== 'grid') { state.toolSub = 'grid'; render(); return true; }
    if (state.nav !== 'home' && state.session) { state.nav = 'home'; render(); refreshOrdersBackground(); return true; }
    return false;
  };

  window.onNativeOpenTab = function (tab) {
    if (!state.session || state.licenseLocked) return;
    if (tab === 'chat') {
      state.nav = 'chat';
      state.detailOrder = null;
      state.chatShowSettings = false;
      state.chatActiveSession = null;
      render();
      if (state.chatKey) ssacLoadSessions(true);
    }
  };

  window.onNativeQrCancelled = function () { toast('QR স্ক্যান বাতিল হয়েছে'); };

  window.onNativeQrScanned = async function (rawText) {
    try {
      const trimmed = String(rawText || '').trim();
      // 1-Click SS AI Chat QR Code auto-detect (works from Chat tab OR anywhere!)
      if (trimmed.startsWith('ssac_')) {
        state.nav = 'chat';
        toast('SS AI Chat কানেক্ট হচ্ছে...');
        await ssacConnect(trimmed, '');
        return;
      }
      const parsed = JSON.parse(trimmed);
      if (parsed && (parsed.type === 'ssac_connect' || (typeof parsed.key === 'string' && parsed.key.startsWith('ssac_')))) {
        state.nav = 'chat';
        toast('SS AI Chat কানেক্ট হচ্ছে...');
        await ssacConnect(parsed.key, parsed.site || '');
        return;
      }
      const siteUrl = normalizeSiteUrl(parsed.u || '');
      const code = String(parsed.p || '').trim();
      if (!siteUrl || !code) throw new Error('সঠিক SS Business Pro বা SS AI Chat QR কোড নয়।');
      toast('কানেক্ট হচ্ছে...');
      const res = await fetch(siteUrl + '/wp-json/ssbp-app/v1/auth/pair', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, device: getDeviceName() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) throw new Error(data.message || 'কানেক্ট ব্যর্থ হয়েছে।');
      saveSession({ siteUrl: data.site_url || siteUrl, token: data.token, shopName: data.shop_name || 'SS Business Pro' });
      toast('সফলভাবে কানেক্ট হয়েছে ✓');
      await bootApp();
    } catch (e) { toast(e.message || 'অবৈধ QR কোড'); }
  };

  window.onNativeSoundPicked = function (mode, title, evType) {
    if (evType === 'courier') { state.courierSoundMode = mode; state.courierSoundTitle = title; }
    else if (evType === 'chat') { state.chatSoundMode = mode; state.chatSoundTitle = title; }
    else { state.orderSoundMode = mode; state.orderSoundTitle = title; }
    toast(`কাস্টম সাউন্ড সেট হয়েছে: ${title} ✓`);
    if (state.nav === 'notifs' || (state.nav === 'chat' && state.chatShowSettings)) render();
  };

  function syncNativeAlertPrefs() {
    if (window.SSBPNative && window.SSBPNative.saveAlertPrefs) {
      window.SSBPNative.saveAlertPrefs(!!state.alertPrefs.newOrder, !!state.alertPrefs.incomplete, !!state.alertPrefs.courier);
    }
  }

  async function runPollOnce() {
    if (!state.session || state.licenseLocked || document.hidden) return;
    try {
      // Sync with native last_order_id first so background-alerted orders aren't duplicated
      if (window.SSBPNative && window.SSBPNative.getLastOrderId) {
        const nid = Number(window.SSBPNative.getLastOrderId() || 0);
        if (nid > state.lastOid) {
          state.lastOid = nid;
          localStorage.setItem('ssbp_last_oid_v5', String(nid));
        }
      }

      const res = await api('/alerts/poll', { silent: true });
      let changed = false;

      const rec = Array.isArray(res.recent_orders) && res.recent_orders.length > 0
        ? res.recent_orders
        : (res.latest_order && res.latest_order.id ? [res.latest_order] : []);

      if (rec.length > 0) {
        const newestId = Number(rec[0].id || 0);
        if (state.lastOid === 0 && newestId > 0) {
          state.lastOid = newestId;
          localStorage.setItem('ssbp_last_oid_v5', String(newestId));
        } else if (state.alertPrefs.newOrder && state.lastOid > 0) {
          for (let i = rec.length - 1; i >= 0; i--) {
            const it = rec[i];
            const oid = Number(it.id || 0);
            if (oid > state.lastOid) {
              pushLocalNotif(`🎉 নতুন অর্ডার #${oid}`, `${it.customer || 'কাস্টমার'} — ${fmtTk(it.total || 0)}`, true, 'order', oid);
              changed = true;
            }
          }
          if (newestId > state.lastOid) {
            state.lastOid = newestId;
            localStorage.setItem('ssbp_last_oid_v5', String(newestId));
          }
        }
        if (window.SSBPNative && window.SSBPNative.syncLastOrderId && state.lastOid > 0) {
          window.SSBPNative.syncLastOrderId(state.lastOid);
        }
      }

      if (state.alertPrefs.incomplete && res.latest_incomplete && res.latest_incomplete.id) {
        const iid = Number(res.latest_incomplete.id);
        if (state.lastIncId > 0 && iid > state.lastIncId) {
          pushLocalNotif(`💬 অসম্পূর্ণ অর্ডার #${iid}`, `${res.latest_incomplete.customer} (${res.latest_incomplete.phone})`, true, 'order', iid);
          changed = true;
        }
        state.lastIncId = iid;
        localStorage.setItem('ssbp_last_inc_v3', String(iid));
      }

      if (state.alertPrefs.courier && Array.isArray(res.courier_events)) {
        for (const ev of res.courier_events) {
          if (ev.key && !state.seenCourierKeys.includes(ev.key)) {
            if (state.seenCourierKeys.length > 0) {
              pushLocalNotif(`🚚 কুরিয়ার আপডেট #${ev.id}`, `${ev.customer} — ${ev.status}`, true, 'courier', Number(ev.id || 0));
              changed = true;
            }
            state.seenCourierKeys.push(ev.key);
          }
        }
        state.seenCourierKeys = state.seenCourierKeys.slice(-40);
        localStorage.setItem('ssbp_seen_ck_v3', JSON.stringify(state.seenCourierKeys));
      }

      if (changed) refreshOrdersBackground(true);
    } catch (_) {}
  }

  function startSmartPolling() {
    clearInterval(pollTimer);
    if (!state.session) return;
    syncNativeAlertPrefs();
    runPollOnce();
    pollTimer = setInterval(runPollOnce, 12000);
  }

  // ==================== LOGIN & LICENSE ====================

  function renderLicenseLock() {
    clearInterval(pollTimer);
    const renewUrl = 'https://ss.shopsomoy.com/ss-business-pro/';
    ROOT.innerHTML = `<div class="login-wrap"><div class="login-card" style="text-align:center;padding:28px 20px;">
      <img src="logo.png" alt="SS" class="login-logo-img" style="margin:0 auto 12px;display:block;">
      <h2 style="margin:0 0 8px;color:#ef4444;font-size:20px;">⚠️ লাইসেন্স সক্রিয় নয়</h2>
      <p style="font-size:14px;color:var(--muted);margin:0 0 18px;">${esc(state.licenseMsg)}</p>
      <button class="btn-primary-full" id="btn-renew-lock" style="margin-bottom:10px;background:linear-gradient(135deg,#10b981,#059669);">🔄 লাইসেন্স রিনিউ করুন →</button>
      <button class="btn-send-sm" id="btn-recheck-lic" style="width:100%;height:42px;margin-bottom:8px;">↻ পুনরায় চেক করুন</button>
      <button class="btn-send-sm soft" id="btn-lic-logout" style="width:100%;height:40px;">অন্য দোকান কানেক্ট করুন</button>
    </div></div>`;
    document.getElementById('btn-renew-lock').onclick = () => {
      if (window.SSBPNative && window.SSBPNative.openExternal) window.SSBPNative.openExternal(renewUrl);
      else window.open(renewUrl, '_blank');
    };
    document.getElementById('btn-recheck-lic').onclick = () => { state.licenseLocked = false; bootApp(); };
    document.getElementById('btn-lic-logout').onclick = () => { state.licenseLocked = false; saveSession(null); renderLogin(); };
  }

  function renderLogin(errorMsg = '') {
    clearInterval(pollTimer);
    ROOT.innerHTML = `<div class="login-wrap">
      <div class="login-brand"><img src="logo.png" alt="SS" class="login-logo-img"><div class="login-title">SS Business Pro</div><div class="login-sub">আপনার WooCommerce দোকান কানেক্ট করুন</div></div>
      <div class="login-card">
        ${errorMsg ? `<div style="background:#fee2e2;color:#b91c1c;padding:10px 12px;border-radius:12px;font-size:13px;margin-bottom:14px;">${esc(errorMsg)}</div>` : ''}
        <button class="qr-cta-btn" id="btn-scan-qr">📷 QR কোড স্ক্যান করুন</button>
        <p style="text-align:center;font-size:12px;color:var(--muted);margin:8px 0 0;">WP Admin → <strong>SS Business Pro → 📱 মোবাইল অ্যাপ</strong> পেজের QR স্ক্যান করুন</p>
        <div class="divider-row">অথবা ম্যানুয়াল লগইন</div>
        <div class="field"><label>ওয়েবসাইট URL</label><input class="input" id="login-url" type="url" placeholder="shopsomoy.com"></div>
        <div class="field"><label>WordPress ইউজারনেম</label><input class="input" id="login-user" type="text" placeholder="admin বা স্টাফ ইউজারনেম"></div>
        <div class="field"><label>পাসওয়ার্ড</label><input class="input" id="login-pass" type="password" placeholder="••••••••"></div>
        <button class="btn-primary-full" id="btn-manual-login">লগইন করুন</button>
      </div></div>`;
    document.getElementById('btn-scan-qr').onclick = () => {
      if (window.SSBPNative && window.SSBPNative.scanQr) window.SSBPNative.scanQr();
      else toast('QR স্ক্যানার Android APK-তে কাজ করে।');
    };
    document.getElementById('btn-manual-login').onclick = async () => {
      const btn = document.getElementById('btn-manual-login');
      const siteUrl = normalizeSiteUrl(document.getElementById('login-url').value);
      const username = document.getElementById('login-user').value.trim();
      const password = document.getElementById('login-pass').value;
      if (!siteUrl || !username || !password) return toast('সব তথ্য পূরণ করুন');
      btn.disabled = true; btn.textContent = 'লগইন হচ্ছে...';
      try {
        const res = await fetch(siteUrl + '/wp-json/ssbp-app/v1/auth/login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password, device: getDeviceName() }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.token) throw new Error(data.message || 'লগইন ব্যর্থ');
        saveSession({ siteUrl: data.site_url || siteUrl, token: data.token, shopName: data.shop_name || 'SS Business Pro' });
        toast('লগইন সফল ✓'); await bootApp();
      } catch (e) { toast(e.message); btn.disabled = false; btn.textContent = 'লগইন করুন'; }
    };
  }

  // ==================== CACHE & LOADERS ====================

  function ordersKey() { return `${state.statusFilter}|${state.page}|${state.searchQuery}`; }

  async function bootApp() {
    if (!state.session || !state.session.token) { renderLogin(); return; }
    try {
      state.boot = await api('/bootstrap');
      if (state.boot && state.boot.status_counts) state.statusCounts = state.boot.status_counts;
      const bootLatest = Number(state.boot.latest_order_id || 0);
      if (bootLatest > state.lastOid) {
        state.lastOid = bootLatest;
        localStorage.setItem('ssbp_last_oid_v5', String(bootLatest));
      }
      if (window.SSBPNative && window.SSBPNative.saveAuthForAlerts) {
        window.SSBPNative.saveAuthForAlerts(state.session.siteUrl, state.session.token, state.lastOid);
      }
      if (state.boot && state.boot.push_topic && window.SSBPNative && window.SSBPNative.savePushTopic) {
        window.SSBPNative.savePushTopic(state.boot.push_topic);
      }
      render();
      refreshOrdersBackground(false);
      startSmartPolling();
      startChatPolling();
      if (state.chatKey) {
        ssacSyncPushConfig();
        setTimeout(() => { ssacLoadSessions(true); }, 900);
      }
      // Anti-Piracy Direct Server Verification: confirms the connected domain holds a genuine SSBP license
      try {
        const storeHost = new URL(state.session.siteUrl).hostname;
        fetch('https://ss.shopsomoy.com/wp-json/ssbp/v1/app-verify-domain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ domain: storeHost }),
        }).then(r => r.ok ? r.json() : null).then(vr => {
          if (vr && vr.valid === false) {
            renderLicenseLocked('এই ডোমেইনে বৈধ SS Business Pro লাইসেন্স অ্যাক্টিভ নেই। বৈধ লাইসেন্স ছাড়া মোবাইল অ্যাপ ব্যবহার করা যাবে না।');
          }
        }).catch(() => {});
      } catch (_) {}
      setTimeout(() => {
        refreshProductsBackground(true);
        api('/categories', { silent: true }).then(r => { state.cache.categories = r.categories || []; saveCache(); }).catch(() => {});
        if (state.boot.user.can_profit) refreshProfitBackground(true);
      }, 500);
    } catch (e) {
      if (!state.licenseLocked && state.session) {
        ROOT.innerHTML = `<div class="empty-state"><p>${esc(e.message)}</p><button class="btn-send-sm" id="btn-retry">আবার চেষ্টা করুন</button> <button class="btn-send-sm soft" id="btn-reset-sess">অন্য দোকান</button></div>`;
        const r = document.getElementById('btn-retry'); if (r) r.onclick = () => bootApp();
        const x = document.getElementById('btn-reset-sess'); if (x) x.onclick = () => { saveSession(null); renderLogin(); };
      }
    }
  }

  async function refreshOrdersBackground(silent = true) {
    const key = ordersKey();
    const qs = `?status=${encodeURIComponent(state.statusFilter)}&page=${state.page}&per_page=${state.perPage}${state.searchQuery ? '&search=' + encodeURIComponent(state.searchQuery) : ''}`;
    try {
      const data = await api('/orders' + qs, { silent });
      const wasLoading = state.ordersLoadingTab;
      state.ordersLoadingTab = false;
      if (data.status_counts) state.statusCounts = data.status_counts;
      const prev = JSON.stringify(state.cache.orders[key] || null);
      state.cache.orders[key] = data;
      saveCache();
      if ((wasLoading || prev !== JSON.stringify(data)) && !state.detailOrder && !state.modal && state.nav === 'home') {
        const listSlot = document.getElementById('orders-list-slot');
        const heroSlot = document.getElementById('hero-summary-slot');
        if (!wasLoading && listSlot && heroSlot) {
          heroSlot.innerHTML = renderHeroSummaryInner(data.today_stats || {});
          listSlot.innerHTML = renderOrdersListInner(data);
          bindOrderCardEvents();
        } else {
          render();
        }
      }
    } catch (_) { state.ordersLoadingTab = false; }
  }

  async function refreshProfitBackground(silent = false) {
    try {
      const data = await api(`/profit?range=${encodeURIComponent(state.profitRange)}`, { silent });
      state.cache.profit[state.profitRange] = data; saveCache();
      if (state.nav === 'profit' && !state.detailOrder && !state.modal) render();
    } catch (_) {}
  }

  async function refreshProductsBackground(silent = false) {
    try {
      const qs = `?page=${state.productPage}&per_page=15${state.productSearch ? '&search=' + encodeURIComponent(state.productSearch) : ''}`;
      const res = await api('/products' + qs, { silent });
      state.cache.products = res.products || [];
      state.productTotal = Number(res.total || state.cache.products.length);
      state.productTotalPages = Math.max(1, Number(res.total_pages || 1));
      saveCache();
      if (state.nav === 'products' && state.productSub === 'list') render();
    } catch (_) {}
  }

  async function openOrderDetail(id) {
    try {
      state.detailOrder = await api(`/orders/${id}`);
      state.detailFraudOpen = false;
      state.detailTimelineOpen = false;
      render();
      window.scrollTo(0, 0);
    } catch (e) { toast(e.message); }
  }

  // ==================== RENDERERS ====================

  function renderDonut(st) {
    const p = st.pending_send || 0, c = st.in_courier || 0, d = st.delivered || 0;
    const tot = Math.max(1, p + c + d), circ = 2 * Math.PI * 35;
    const lP = (p / tot) * circ, lC = (c / tot) * circ, lD = (d / tot) * circ;
    return `<div class="donut-wrap"><svg viewBox="0 0 90 90">
      <circle cx="45" cy="45" r="35" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="9"/>
      ${p > 0 ? `<circle cx="45" cy="45" r="35" fill="none" stroke="#fb923c" stroke-width="9" stroke-dasharray="${lP} ${circ}" stroke-dashoffset="0"/>` : ''}
      ${c > 0 ? `<circle cx="45" cy="45" r="35" fill="none" stroke="#a78bfa" stroke-width="9" stroke-dasharray="${lC} ${circ}" stroke-dashoffset="${-lP}"/>` : ''}
      ${d > 0 ? `<circle cx="45" cy="45" r="35" fill="none" stroke="#34d399" stroke-width="9" stroke-dasharray="${lD} ${circ}" stroke-dashoffset="${-(lP + lC)}"/>` : ''}
    </svg><div class="donut-center"><div class="donut-num">${st.total_parcels || 0}</div><div class="donut-lbl">পার্সেল</div></div></div>`;
  }

  function renderHeroSummaryInner(st) {
    return `${renderDonut(st)}
      <div class="summary-stats">
        <div class="summary-title">আজকের অর্ডার</div>
        <div class="summary-amount">${fmtTk(st.total_amount || 0)}</div>
        <div class="summary-dots">
          <div class="dot-row"><span class="dot dot-orange"></span>${st.pending_send || 0} টা পাঠাতে বাকি</div>
          <div class="dot-row"><span class="dot dot-purple"></span>${st.in_courier || 0} টা কুরিয়ারে</div>
          <div class="dot-row"><span class="dot dot-green"></span>${st.delivered || 0} টা ডেলিভারি</div>
        </div>
      </div>`;
  }

  function renderOrderCard(o) {
    const canEdit = state.boot.user.can_edit;
    const isSel = state.selectedIds.includes(o.id);
    const isTrash = (o.status === 'trash' || state.statusFilter === 'trash');
    const isInc = !!(o.is_incomplete || o.status === 'incomplete' || (state.boot && state.boot.incomplete_slug && o.status === state.boot.incomplete_slug));
    const isCanc = (o.status === 'cancelled' || o.status === 'failed');
    const firstItem = (o.items && o.items[0]) ? o.items[0] : null;
    const extraCount = (o.items && o.items.length > 1) ? (o.items.length - 1) : 0;
    const sc = o.status_color || { bg: '#e2e8f0', fg: '#1e293b', border: '#cbd5e1' };

    const knownTints = ['cancelled', 'failed', 'trash', 'completed', 'processing', 'on-hold'];
    const tintCls = isInc ? 'oc-tint-incomplete' : (knownTints.includes(o.status) ? `oc-tint-${o.status}` : '');
    const borderCol = isSel ? '' : (!tintCls && (sc.border || sc.bg) ? `border-color:${esc(sc.border || sc.bg)};` : '');

    let courierBox = '';
    let statusNotice = '';
    if (isTrash && canEdit) {
      courierBox = `<button class="ctrl-courier-btn green" data-restore-order="${o.id}">♻️ রিস্টোর করুন</button>`;
    } else if (isInc) {
      statusNotice = `<div class="oc-notice-inline oc-notice-warn"><span>⏳ অসম্পূর্ণ অর্ডার — কুরিয়ারে পাঠাতে আগে কনভার্ট করুন</span>${canEdit ? `<button class="btn-send-sm green" style="padding:3px 9px;font-size:11px;" data-convert="${o.id}">✓ অর্ডার করুন</button>` : ''}</div>`;
    } else if (isCanc) {
      statusNotice = `<div class="oc-notice-inline oc-notice-danger"><span>🚫 বাতিল অর্ডার — কুরিয়ারে পাঠানো যাবে না</span></div>`;
    } else if (o.has_courier && o.courier) {
      const cid = o.courier.consignment_id || o.courier.tracking_code || 'ট্র্যাক';
      courierBox = `<button class="ctrl-track-box" data-open-track="${esc(o.courier.tracking_url || '')}">📦 ${esc(cid)} ↗</button>
        <button class="icon-mini-btn ${o.packed ? 'packed' : ''}" title="${o.packed ? 'প্যাকিং সম্পন্ন ✓' : 'বড় করে দেখুন ও প্যাকিং মার্ক'}" data-eye-track="${o.id}" data-eye-cid="${esc(cid)}" data-eye-prov="${esc(o.courier.provider || '')}" data-eye-url="${esc(o.courier.tracking_url || '')}" data-eye-packed="${o.packed ? '1' : '0'}" data-eye-pnote="${esc(o.packing_note || '')}">👁️</button>`;
    } else if (canEdit && o.status !== 'completed') {
      courierBox = `<button class="ctrl-courier-btn" data-open-courier-pick="${o.id}">🚚 কুরিয়ার ▾</button>`;
    }

    let noteHtml = '';
    if (state.appSettings && state.appSettings.showCardNotes) {
      if (o.customer_note && o.note) {
        const showAdmin = state.appSettings.rotateCardNotes && state.noteRotatePhase === 1;
        noteHtml = `<div class="oc-cust-note oc-note-rot" data-cnote="${esc(o.customer_note)}" data-anote="${esc(o.note)}">${showAdmin ? `📝 অ্যাডমিন নোট: ${esc(o.note)}` : `💬 কাস্টমার নোট: ${esc(o.customer_note)}`}</div>`;
      } else if (o.customer_note) {
        noteHtml = `<div class="oc-cust-note">💬 কাস্টমার নোট: ${esc(o.customer_note)}</div>`;
      } else if (o.note) {
        noteHtml = `<div class="oc-cust-note" style="border-left-color:#3b82f6;">📝 অ্যাডমিন নোট: ${esc(o.note)}</div>`;
      }
    }

    const imgList = (o.items || []).map(it => it.image).filter(Boolean);
    const firstImg = imgList[0] || '';
    const compactCls = (state.appSettings && state.appSettings.compactCards) ? 'compact' : '';

    return `
      <div class="order-card ${tintCls} ${compactCls}" data-open-order="${o.id}" style="${isSel ? 'border:2px solid var(--accent);background:rgba(37,99,235,0.08);' : borderCol}">
        <div class="oc-v7-row">
          ${state.bulkMode ? `<input type="checkbox" data-bulk-chk="${o.id}" ${isSel ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent);flex-shrink:0;">` : ''}
          <div class="oc-thumb-box">
            ${firstImg
              ? `<img src="${esc(firstImg)}" class="${imgList.length > 1 ? 'oc-swap-img' : ''}" data-imgs="${esc(JSON.stringify(imgList))}" data-img-idx="0" alt="">`
              : `<span style="font-size:22px;">📦</span>`}
            ${extraCount > 0 ? `<span class="oc-thumb-plus">+${extraCount}</span>` : ''}
          </div>
          <div class="oc-v7-info">
            <div class="oc-v7-head">
              <div class="oc-v7-name-wrap">
                <span class="oc-name" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(o.customer_name)}</span>
                <button type="button" class="oc-qv-eye" data-quick-view="${o.id}" title="কুইক প্রিভিউ">👁️</button>
              </div>
              <div class="oc-price">${fmtTk(o.total)}</div>
            </div>
            <div class="oc-v7-sub">
              <span class="oc-id-badge">#${o.id}</span>
              <span class="oc-time-pill">🕒 ${esc(o.time_ago)}</span>
              ${o.repeat_count > 0 ? `<span class="oc-repeat-badge">🔁 রিপিট (${o.repeat_count})</span>` : ''}
            </div>
          </div>
        </div>

        ${noteHtml}
        ${statusNotice}

        <div class="oc-controls-v5">
          <button class="ctrl-status-btn" style="background:${esc(sc.bg)};color:${esc(sc.fg)};border-color:transparent;" ${canEdit && !isTrash ? `data-pick-status="${o.id}"` : ''}>
            <span>${esc(o.status_label)}</span><span>${canEdit && !isTrash ? '▾' : ''}</span>
          </button>
          ${courierBox}
          <span class="oc-pixel-badge" data-card-px="${o.id}" style="${o.pixel_sent ? '' : 'display:none;'}" title="Meta/TikTok Pixel পাঠানো হয়েছে">📣✓</span>
        </div>
      </div>`;
  }

  function renderOrdersListInner(d) {
    const orders = d.orders || [];
    const cur = d.page || 1, tot = d.total_pages || 1;
    let pager = '';
    if (tot > 1) {
      const pages = [];
      for (let i = Math.max(1, cur - 2); i <= Math.min(tot, cur + 2); i++) pages.push(i);
      pager = `<div class="pager-bar">
        <button class="pager-btn" data-page="${cur - 1}" ${cur <= 1 ? 'disabled' : ''}>«</button>
        ${pages.map(p => `<button class="pager-btn ${p === cur ? 'active' : ''}" data-page="${p}">${p}</button>`).join('')}
        <button class="pager-btn" data-page="${cur + 1}" ${cur >= tot ? 'disabled' : ''}>»</button>
      </div>`;
    }
    return (orders.length > 0 ? orders.map(renderOrderCard).join('') : `<div class="empty-state">এই ফিল্টারে কোনো অর্ডার নেই।</div>`) + pager;
  }

  function renderHomeView() {
    const b = state.boot;
    const d = state.cache.orders[ordersKey()] || { today_stats: {}, orders: [], page: 1, total_pages: 1, total: 0 };
    const st = d.today_stats || {};
    const todayProfit = state.cache.profit && state.cache.profit.today ? state.cache.profit.today.final_profit : null;

    return `
      <div class="hero-header ${heroTimeClass()}" style="padding-bottom:20px;">
        <div class="hero-top">
          <div><div class="hero-greeting">${esc(b.greeting)}</div><div class="hero-shop">${esc(b.shop_name)}</div></div>
          <div class="hero-actions">
            <button class="icon-circle-btn" id="btn-toggle-search" title="খুঁজুন">🔍</button>
            <button class="icon-circle-btn" id="btn-toggle-theme" title="থিম">${state.theme === 'dark' ? '☀️' : '🌙'}</button>
            <button class="icon-circle-btn" id="btn-open-notifs" title="নোটিফিকেশন">
              🔔${state.unreadNotifs > 0 ? `<span class="notif-badge">${state.unreadNotifs > 9 ? '9+' : state.unreadNotifs}</span>` : ''}
            </button>
          </div>
        </div>
        ${state.searchOpen ? `<div class="header-search-wrap"><input class="header-search-input" id="input-order-search" type="search" placeholder="নাম, ফোন বা অর্ডার # লিখলেই খুঁজবে..." value="${esc(state.searchQuery)}" autocomplete="off"></div>` : ''}
        <div class="hero-summary" id="hero-summary-slot">${renderHeroSummaryInner(st)}</div>
        <div class="hero-widgets">
          ${b.user.can_profit ? `<button class="hw-pill" id="hw-profit"><div class="hw-lbl">💰 আজকের লাভ</div><div class="hw-val">${todayProfit !== null ? fmtTk(todayProfit) : 'দেখুন →'}</div></button>` : `<button class="hw-pill" id="hw-products"><div class="hw-lbl">📦 পণ্য</div><div class="hw-val">সব পণ্য</div></button>`}
          <button class="hw-pill" id="hw-flip-pill">
            ${state.heroWidgetPhase === 0
              ? `<div class="hw-lbl">👁️ আজকের ভিজিটর</div><div class="hw-val">${st.today_visitors || 0} জন</div>`
              : `<div class="hw-lbl">⏳ আজকের অসম্পূর্ণ</div><div class="hw-val">${st.incomplete || 0} টি</div>`}
          </button>
          <button class="hw-pill" id="hw-fraud"><div class="hw-lbl">🛡️ ফ্রড চেক</div><div class="hw-val">Steadfast</div></button>
        </div>
      </div>

      <!-- Floating Sticky Meta + Ordered Status Filter Bar (Freezes Together at Top on Scroll) -->
      <div class="sticky-status-wrap">
        <div class="sticky-meta-row">
          <span style="font-size:12px;font-weight:700;color:var(--muted);">মোট অর্ডার (${d.total || (d.orders ? d.orders.length : 0)}) · পেজ ${d.page || 1}/${d.total_pages || 1}</span>
          <div style="display:flex;gap:6px;align-items:center;">
            ${b.user.can_edit && state.statusFilter === 'trash' && (d.orders || []).length > 0 ? `<button class="btn-send-sm soft" id="btn-trash-select-all" style="padding:4px 10px;font-size:11.5px;">☑️ সব সিলেক্ট</button>` : ''}
            ${b.user.can_edit ? `<button class="btn-send-sm ${state.bulkMode ? '' : 'soft'}" id="btn-toggle-bulk" style="padding:4px 10px;font-size:11.5px;">${state.bulkMode ? '✓ বাল্ক বন্ধ' : '☑️ বাল্ক সিলেক্ট'}</button>` : ''}
          </div>
        </div>
        <div class="status-chip-bar" style="padding-bottom:0;">
          <button class="st-chip ${state.statusFilter === 'all' ? 'active' : ''}" data-stfilter="all">সব${state.statusCounts.all !== undefined ? ` (${state.statusCounts.all})` : ''}</button>
          ${(b.statuses || []).map(s => {
            const act = state.statusFilter === s.slug;
            const cnt = state.statusCounts && state.statusCounts[s.slug] !== undefined ? ` (${state.statusCounts[s.slug]})` : '';
            const sty = act ? `background:${esc(s.bg || '#1d4ed8')};color:${esc(s.fg || '#fff')};border-color:${esc(s.fg || '#1d4ed8')};box-shadow:0 2px 8px rgba(0,0,0,0.16);` : `background:${esc(s.bg || '#fff')};color:${esc(s.fg || '#1e293b')};opacity:0.88;border-color:transparent;`;
            return `<button class="st-chip" style="${sty}" data-stfilter="${esc(s.slug)}">${esc(s.label)}${cnt}</button>`;
          }).join('')}
          <button class="st-chip" style="${state.statusFilter === 'trash' ? 'background:#dc2626;color:#fff;border-color:#dc2626;' : 'background:#fee2e2;color:#b91c1c;border-color:transparent;'}" data-stfilter="trash">🗑️ ট্র্যাশ${state.statusCounts.trash !== undefined ? ` (${state.statusCounts.trash})` : ''}</button>
        </div>
      </div>

      <div class="page-body" id="orders-list-slot" style="padding-top:6px;">${state.ordersLoadingTab ? '<div class="tab-loading-shimmer"><span class="ai-spin"></span>তাজা অর্ডার লোড হচ্ছে...</div>' : renderOrdersListInner(d)}</div>

      ${state.bulkMode && state.selectedIds.length > 0 ? `
        <div class="bulk-bar">
          <strong style="font-size:12.5px;">${state.selectedIds.length}টি সিলেক্ট</strong>
          <div style="display:flex;gap:5px;">
            ${state.statusFilter === 'trash'
              ? `<button class="bulk-act-btn green" id="btn-bulk-restore">♻️ রিস্টোর</button>`
              : `<button class="bulk-act-btn" id="btn-bulk-status">স্ট্যাটাস</button>
                 <button class="bulk-act-btn green" id="btn-bulk-print">🖨️ স্লিপ</button>
                 <button class="bulk-act-btn red" id="btn-bulk-trash">🗑️ ট্র্যাশ</button>`}
          </div>
        </div>` : (b.user.can_edit ? `<button class="fab-btn" id="btn-new-order">＋ নতুন অর্ডার</button>` : '')}`;
  }

  function renderOrderDetailView() {
    const o = state.detailOrder, canEdit = state.boot.user.can_edit, f = o.fraud || {};
    const sfRate = f.steadfast_rate !== null && f.steadfast_rate !== undefined ? f.steadfast_rate : f.success_rate;
    const ringColor = f.risk === 'danger' ? '#ef4444' : (f.risk === 'warn' ? '#f59e0b' : '#10b981');
    const circ = 2 * Math.PI * 23, dash = sfRate !== null && sfRate !== undefined ? (sfRate / 100) * circ : 0;
    const waSentCount = o.wa_sent ? Object.keys(o.wa_sent).length : 0;
    const isInc = !!(o.is_incomplete || o.status === 'incomplete' || (state.boot && state.boot.incomplete_slug && o.status === state.boot.incomplete_slug));
    const isIncOrCanc = (isInc || o.status === 'cancelled' || o.status === 'failed');

    return `<div class="detail-view-anim">
      <div class="detail-header">
        <div class="detail-topbar">
          <div class="detail-title-wrap"><button class="icon-circle-btn" id="btn-back-orders">‹</button><div class="detail-id">অর্ডার #${o.id}</div></div>
          <button class="status-chip" ${canEdit ? `data-pick-status="${o.id}"` : ''}>${esc(o.status_label)} ${canEdit ? '▾' : ''}</button>
        </div>
        <div class="detail-customer-row">
          <div class="detail-avatar">${esc(o.initial)}</div>
          <div style="flex:1;min-width:0;">
            <div class="detail-cname">${esc(o.customer_name)}</div>
            <div class="detail-cphone">${esc(o.phone || 'ফোন নেই')} · <span style="background:rgba(255,255,255,0.2);padding:1px 7px;border-radius:6px;font-size:11px;">🌐 ${esc(o.origin || 'Website')}</span></div>
          </div>
        </div>
        <div class="detail-sub-row">
          <span>${o.created_date_label ? `📅 ${esc(o.created_date_label)}` : ''}</span>
          ${canEdit ? `<button type="button" class="detail-pack-pill ${o.packed ? 'packed' : ''}" id="btn-detail-quick-pack">${o.packed ? '📦 Packed ✓' : '⬜ Pack'}</button>` : ''}
        </div>
        <div id="detail-hero-note-slot">${o.note ? `<div class="hero-admin-note">📝 অ্যাডমিন নোট: ${esc(o.note)}</div>` : ''}</div>
      </div>

      <div class="quick-3-grid">
        <a class="quick-action-card" href="tel:${esc(o.phone)}"><span class="qa-ico qa-call">📞</span>কল</a>
        <button class="quick-action-card" id="btn-open-wa-tpl" style="position:relative;">
          <span class="qa-ico qa-wa">💬</span>WhatsApp${waSentCount > 0 ? `<span style="position:absolute;top:6px;right:8px;background:#10b981;color:#fff;font-size:10px;font-weight:800;padding:1px 5px;border-radius:999px;">✓${waSentCount}</span>` : ''}
        </button>
        <button class="quick-action-card" ${canEdit ? `data-send-pixel="${o.id}" data-px-sent="${o.pixel_sent ? '1' : '0'}"` : ''}><span class="qa-ico qa-addr">📣</span>${o.pixel_sent ? 'Pixel ✓' : 'Pixel পাঠান'}</button>
      </div>

      ${(() => {
        const cards = {
          products: `<div class="card">
            <div class="card-title"><span>📦 পণ্যসমূহ</span><div style="display:flex;gap:6px;">
              <button class="btn-send-sm soft" id="btn-print-inv">🖨️ ইনভয়েস</button>
              <button class="btn-send-sm soft" id="btn-print-slip">🏷️ স্লিপ</button>
            </div></div>
            ${(o.items || []).map(it => `
              <div class="line-row" style="gap:10px;">
                ${it.image ? `<img src="${esc(it.image)}" data-zoom-img="${esc(it.full_image || it.image)}" data-zoom-name="${esc(it.name)}" data-zoom-pid="${it.product_id || 0}" style="width:56px;height:56px;border-radius:10px;object-fit:cover;flex-shrink:0;cursor:zoom-in;border:1px solid var(--border);">` : `<div style="width:56px;height:56px;border-radius:10px;background:var(--card-soft);display:flex;align-items:center;justify-content:center;">📦</div>`}
                <div style="flex:1;min-width:0;">
                  <div style="font-weight:600;font-size:13.5px;">${esc(it.name)}</div>
                  <div style="font-size:12px;color:var(--muted);">${it.variation ? `[${esc(it.variation)}] · ` : ''}×${it.qty} (${fmtTk(it.unit_price)})</div>
                </div>
                <div style="font-weight:700;">${fmtTk(it.total)}</div>
              </div>`).join('')}
            <div style="margin-top:6px;padding-top:10px;border-top:1.5px dashed var(--border);font-size:12.5px;">
              ${o.subtotal ? `<div class="line-row" style="padding:2px 0;border:none;"><span style="color:var(--muted);">পণ্যের মূল্য</span><span>${fmtTk(o.subtotal)}</span></div>` : ''}
              <div class="line-row" style="padding:2px 0;border:none;"><span style="color:var(--muted);">ডেলিভারি চার্জ</span><span>${fmtTk(o.shipping_total || 0)}</span></div>
              ${Number(o.discount_total || 0) > 0 ? `<div class="line-row" style="padding:2px 0;border:none;color:#10b981;"><span>ছাড় (Discount)</span><span>−${fmtTk(o.discount_total)}</span></div>` : ''}
              <div class="line-row" style="padding:6px 0 0;border:none;"><div><strong style="font-size:14px;">সর্বমোট</strong><div style="font-size:11px;color:var(--muted);">💳 ${esc(o.payment_method || 'ক্যাশ অন ডেলিভারি')}</div></div><strong style="font-size:19px;color:var(--accent);">${fmtTk(o.total)}</strong></div>
            </div>
          </div>`,

          courier: (o.has_courier && o.courier) ? `<div class="card">
            <div class="card-title"><span>🚚 কুরিয়ার (${esc((o.courier.provider || '').toUpperCase())})</span>${canEdit ? `<button class="btn-send-sm soft" id="btn-refresh-courier">↻ রিফ্রেশ</button>` : ''}</div>
            <div style="display:flex;gap:8px;align-items:stretch;margin-bottom:4px;">
              <div class="big-track-card" data-open-track="${esc(o.courier.tracking_url || '')}" style="cursor:pointer;flex:1;margin:0;">
                <div><div style="font-size:11px;color:var(--muted);">ট্র্যাকিং নম্বর (ট্যাপ করে ট্র্যাক করুন)</div><div class="big-track-num">${esc(o.courier.consignment_id || o.courier.tracking_code)}</div></div>
                <span style="font-size:20px;font-weight:700;color:#059669;">↗</span>
              </div>
              <button class="icon-mini-btn ${o.packed ? 'packed' : ''}" style="width:52px;height:auto;font-size:18px;border-radius:12px;" title="বড় করে দেখুন ও প্যাকিং মার্ক" data-eye-track="${o.id}" data-eye-cid="${esc(o.courier.consignment_id || o.courier.tracking_code || '')}" data-eye-prov="${esc(o.courier.provider || '')}" data-eye-url="${esc(o.courier.tracking_url || '')}" data-eye-packed="${o.packed ? '1' : '0'}" data-eye-pnote="${esc(o.packing_note || '')}">👁️</button>
            </div>
            ${o.packed ? `<div style="font-size:12px;color:#059669;font-weight:700;margin:4px 0;">✅ প্যাকিং সম্পন্ন${o.packing_note ? ` · নোট: ${esc(o.packing_note)}` : ''}</div>` : ''}
            ${o.courier.timeline ? `
              <button class="dd-toggle" id="btn-toggle-tl"><span>📍 কুরিয়ার স্ট্যাটাস (${esc(o.courier.timeline.status_label)})</span><span>${state.detailTimelineOpen ? '▲' : '▼'}</span></button>
              ${state.detailTimelineOpen ? `<div class="timeline" style="margin-top:10px;">${o.courier.timeline.steps.map((lbl, idx) => {
                let cls = '', ico = idx + 1;
                if (o.courier.timeline.is_problem && idx === o.courier.timeline.current_step) { cls = 'problem'; ico = '✕'; }
                else if (idx < o.courier.timeline.current_step) { cls = 'done'; ico = '✓'; }
                else if (idx === o.courier.timeline.current_step) { cls = 'active'; ico = '🚚'; }
                return `<div class="tl-step ${cls}"><div class="tl-dot">${ico}</div><div class="tl-text">${esc(lbl)}</div></div>`;
              }).join('')}${o.courier.timeline.is_problem ? `<div class="tl-step problem"><div class="tl-dot">!</div><div class="tl-text">${esc(o.courier.timeline.problem_label)}</div></div>` : ''}</div>` : ''}` : ''}
          </div>` : (isIncOrCanc ? `<div class="card"><div class="oc-notice-inline ${isInc ? 'oc-notice-warn' : 'oc-notice-danger'}"><span>${isInc ? '⏳ অসম্পূর্ণ অর্ডার — কুরিয়ারে পাঠাতে আগে আসল অর্ডারে রূপান্তর করুন।' : '🚫 বাতিল অর্ডার — কুরিয়ারে পাঠানো যাবে না।'}</span></div></div>` : ''),

          fraud: (() => {
            const bdRate = f.total_parcels > 0 ? (f.bdcourier_rate ?? f.success_rate) : null;
            const riskCls = f.blocked || f.risk === 'danger' ? 'danger' : (f.risk === 'warn' ? 'warn' : (sfRate !== null && sfRate !== undefined ? 'safe' : 'new'));
            const riskTxt = f.blocked ? '🚫 ব্লকড' : (f.risk === 'danger' ? '🚫 ঝুঁকিপূর্ণ' : (f.risk === 'warn' ? '⚠️ সতর্কতা' : (sfRate !== null && sfRate !== undefined ? '✅ নিরাপদ' : '🆕 নতুন')));
            const sfCol = sfRate === null || sfRate === undefined ? 'var(--muted)' : (sfRate >= 80 ? '#10b981' : (sfRate >= 60 ? '#f59e0b' : '#ef4444'));
            const bdCol = bdRate === null || bdRate === undefined ? 'var(--muted)' : (bdRate >= 80 ? '#10b981' : (bdRate >= 60 ? '#f59e0b' : '#ef4444'));
            return `<div class="card">
              <div class="card-title" style="margin-bottom:8px;">
                <span>🛡️ কুরিয়ার ও ফ্রড চেক</span>
                <span class="fraud-risk-pill ${riskCls}">${riskTxt}</span>
              </div>
              <div class="fraud-phone-row">
                <span class="fraud-phone-pill">📱 ${esc(o.phone || 'ফোন নেই')}</span>
                <div style="display:flex;gap:5px;">
                  <button class="btn-send-sm soft" id="btn-check-fraud" data-phone="${esc(o.phone)}" style="font-size:11px;padding:4px 8px;">↻ Steadfast</button>
                  <button class="btn-send-sm soft" id="btn-check-bdcourier" data-phone="${esc(o.phone)}" style="font-size:11px;padding:4px 8px;">↻ BD Courier</button>
                </div>
              </div>
              <div class="fraud-pro-grid">
                <div class="fraud-pro-tile">
                  <div class="fpt-lbl">Steadfast স্কোর</div>
                  <div class="fpt-val" style="color:${sfCol};">${sfRate !== null && sfRate !== undefined ? sfRate + '%' : '—'}</div>
                  <div class="fpt-sub">${sfRate !== null && sfRate !== undefined ? esc(f.steadfast_range || 'চেক সম্পন্ন') : 'ট্যাপ করে চেক করুন'}</div>
                </div>
                <div class="fraud-pro-tile">
                  <div class="fpt-lbl">BD Courier স্কোর</div>
                  <div class="fpt-val" style="color:${bdCol};">${bdRate !== null && bdRate !== undefined ? bdRate + '%' : '—'}</div>
                  <div class="fpt-sub">${f.total_parcels > 0 ? `ডেলিভারি ${f.delivered}/${f.total_parcels}` : 'ট্যাপ করে চেক করুন'}</div>
                </div>
              </div>
              <button class="dd-toggle" id="btn-toggle-fraud-dd"><span>📊 সম্পূর্ণ ব্রেকডাউন ও পূর্বের অর্ডার (${(o.related_orders || []).length})</span><span>${state.detailFraudOpen ? '▲' : '▼'}</span></button>
              ${state.detailFraudOpen ? `
                <div style="margin-top:10px;font-size:12.5px;">
                  ${(f.couriers || []).map(cr => {
                    const pct = Math.max(0, Math.min(100, Number(cr.ratio) || 0));
                    const bc = pct >= 80 ? '#10b981' : (pct >= 60 ? '#f59e0b' : '#ef4444');
                    return `<div class="fraud-bar-row">
                      <div class="fraud-bar-top"><span>📦 ${esc(cr.name)}</span><strong>${pct}% (${cr.total > 0 ? `${cr.delivered}/${cr.total}` : (cr.range || '—')})</strong></div>
                      <div class="fraud-bar-track"><div class="fraud-bar-fill" style="width:${pct}%;background:${bc};"></div></div>
                    </div>`;
                  }).join('')}
                  ${(o.related_orders || []).length > 0 ? `<div style="margin-top:8px;font-weight:700;color:var(--muted);">আপনার দোকানে আগের অর্ডার (ট্যাপ করে দেখুন):</div>${o.related_orders.map(r => `<div class="line-row rel-order-row" data-open-rel-order="${r.id}"><span><strong>#${r.id}</strong> · ${esc(r.date)}</span><strong>${fmtTk(r.total)} (${esc(r.status_label)}) ›</strong></div>`).join('')}` : '<div style="color:var(--muted);padding-top:6px;">আপনার দোকানে আগের কোনো অর্ডার নেই।</div>'}
                </div>` : ''}
            </div>`;
          })(),

          customer: `<div class="card">
            <div class="card-title"><span>👤 কাস্টমার তথ্য ও নোট</span><button class="btn-send-sm soft" id="btn-copy-addr">📋 অর্ডার কপি</button></div>
            <div style="font-size:13.5px;margin-bottom:4px;"><strong>নাম:</strong> ${esc(o.customer_name)} ${o.repeat_count > 0 ? `<span class="oc-repeat-badge">🔁 রিপিট (${o.repeat_count})</span>` : ''}</div>
            <div style="font-size:13.5px;margin-bottom:4px;"><strong>ফোন:</strong> ${esc(o.phone || 'ফোন নেই')}</div>
            <div style="font-size:13.5px;margin-bottom:8px;"><strong>ঠিকানা:</strong> ${esc(o.address || 'ঠিকানা নেই')}</div>
            ${o.customer_note ? `<div class="oc-cust-note" style="margin-bottom:8px;">💬 কাস্টমার নোট: ${esc(o.customer_note)}</div>` : ''}
            ${canEdit ? `<div style="display:flex;gap:8px;"><input class="input" id="detail-inline-note" value="${esc(o.note || '')}" placeholder="অ্যাডমিন নোট লিখুন..."><button class="btn-send-sm" id="btn-save-inline-note">সেভ</button></div>` : ''}
          </div>`,
        };
        const orderArr = (state.appSettings && Array.isArray(state.appSettings.detailCardOrder)) ? state.appSettings.detailCardOrder : ['products', 'courier', 'fraud', 'customer'];
        return orderArr.map(k => cards[k] || '').join('');
      })()}

      ${canEdit ? `
        <div class="sticky-cta-bar">
          <button class="btn-more" id="btn-detail-menu">•••</button>
          ${isInc
            ? `<button class="btn-primary-full" id="btn-detail-convert">আসল অর্ডারে রূপান্তর — ${fmtTk(o.total)}</button>`
            : (!o.has_courier && !isIncOrCanc ? `<button class="btn-primary-full" data-open-courier-pick="${o.id}">🚚 কুরিয়ারে পাঠান — ${fmtTk(o.total)}</button>` : `<button class="btn-primary-full" id="btn-open-edit">✏️ অর্ডার এডিট করুন</button>`)}
        </div>` : ''}
    </div>`;
  }

  function renderProductsTab() {
    const u = state.boot.user;
    if (state.productSub === 'edit' && state.editProductData) {
      const ep = state.editProductData;
      const cats = state.cache.categories || [];
      return `<div class="detail-view-anim">
        <div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;">
          <div class="detail-title-wrap"><button class="icon-circle-btn" id="btn-prod-back">‹</button><div class="detail-id">পণ্য এডিট #${ep.id}</div></div>
          ${ep.permalink ? `<button class="status-chip" data-open-track="${esc(ep.permalink)}">👁️ প্রিভিউ ↗</button>` : ''}
        </div></div>
        <div class="page-body">
          <div class="card" style="margin:0;">
            <div class="field"><label>প্রধান ছবি</label>
              <label class="img-upload-box">${ep.image_base64 || ep.image ? `<img src="${ep.image_base64 || esc(ep.image)}" class="img-upload-preview"><br>` : `<div style="font-size:26px;">📸</div>`}<div style="font-size:12.5px;font-weight:600;color:var(--accent);">প্রধান ছবি বদলান</div><input type="file" id="ed-prod-img" accept="image/*" style="display:none;"></label>
            </div>
            <div class="field"><label>গ্যালারি ছবি (${(ep.gallery || []).length + (ep.gallery_base64 || []).length}টি)</label>
              <label class="btn-send-sm soft" style="display:inline-block;cursor:pointer;">🖼️ গ্যালারি ছবি যোগ করুন<input type="file" id="ed-gal-img" accept="image/*" multiple style="display:none;"></label>
              <div class="gal-thumbs">
                ${(ep.gallery || []).map((g, i) => `<div class="gal-thumb-wrap"><img src="${esc(g.url)}" class="gal-thumb"><button type="button" class="gal-del-btn" data-del-ed-old-gal="${i}">✕</button></div>`).join('')}
                ${(ep.gallery_base64 || []).map((g, i) => `<div class="gal-thumb-wrap"><img src="${g}" class="gal-thumb"><button type="button" class="gal-del-btn" data-del-ed-new-gal="${i}">✕</button></div>`).join('')}
              </div>
            </div>
            <div class="field"><label>পণ্যের নাম *</label><input class="input" id="ed-name" value="${esc(ep.name || '')}"></div>
            <div class="grid-2"><div class="field"><label>SKU কোড</label><input class="input" id="ed-sku" value="${esc(ep.sku || '')}" placeholder="SKU-001"></div><div class="field"><label>ওজন (kg)</label><input class="input" id="ed-weight" value="${esc(ep.weight || '')}" placeholder="0.5"></div></div>
            ${ep.type !== 'variable' ? `
              <div class="grid-2"><div class="field"><label>রেগুলার দাম (৳)</label><input class="input" type="number" id="ed-reg" value="${esc(ep.regular_price || '')}"></div><div class="field"><label>সেল দাম (৳)</label><input class="input" type="number" id="ed-sale" value="${esc(ep.sale_price || '')}"></div></div>
            ` : ''}
            <div class="grid-2"><div class="field"><label>কেনা দাম (৳)</label><input class="input" type="number" id="ed-cost" value="${esc(ep.cost_price || '')}"></div><div class="field"><label>স্টক স্ট্যাটাস</label><select class="select" id="ed-stock-st"><option value="instock" ${ep.stock_status === 'instock' ? 'selected' : ''}>স্টকে আছে (In Stock)</option><option value="outofstock" ${ep.stock_status === 'outofstock' ? 'selected' : ''}>স্টক শেষ (Out of Stock)</option><option value="onbackorder" ${ep.stock_status === 'onbackorder' ? 'selected' : ''}>ব্যাকঅর্ডার</option></select></div></div>
            <div class="line-row" style="margin-bottom:8px;"><span>স্টক সংখ্যা ম্যানেজ করুন</span>${swHtml('ed-manage-stock', !!ep.manage_stock)}</div>
            <div class="field"><label>স্টক সংখ্যা (খালি রাখলে আনলিমিটেড)</label><input class="input" type="number" id="ed-stock" value="${ep.stock_quantity !== null && ep.stock_quantity !== undefined ? ep.stock_quantity : ''}" placeholder="Unlimited"></div>
            ${ep.type === 'variable' && Array.isArray(ep.variations) && ep.variations.length > 0 ? `
              <div class="field"><label>🎨 ভ্যারিয়েন্ট এডিট (${ep.variations.length}টি)</label>
                ${ep.variations.map((v, i) => `
                  <div style="background:var(--card-soft);padding:10px;border-radius:10px;margin-bottom:8px;">
                    <div style="font-weight:700;font-size:12.5px;margin-bottom:6px;">${esc(v.label)}</div>
                    <div style="display:grid;grid-template-columns:1fr 1fr 0.8fr;gap:6px;">
                      <input class="input" type="number" data-ev-reg="${i}" placeholder="রেগুলার" value="${esc(v.regular_price || '')}">
                      <input class="input" type="number" data-ev-sale="${i}" placeholder="সেল দাম" value="${esc(v.sale_price || '')}">
                      <input class="input" type="number" data-ev-stk="${i}" placeholder="স্টক" value="${v.stock_quantity !== null && v.stock_quantity !== undefined ? v.stock_quantity : ''}">
                    </div>
                  </div>`).join('')}
              </div>` : ''}
            <div class="grid-2">
              <div class="field"><label>ক্যাটাগরি</label><select class="select" id="ed-cat"><option value="">নির্বাচন করুন</option>${cats.map(c => `<option value="${c.id}" ${Number(ep.category_id) === Number(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
              <div class="field"><label>স্ট্যাটাস</label><select class="select" id="ed-status"><option value="publish" ${ep.status === 'publish' ? 'selected' : ''}>পাবলিশ</option><option value="draft" ${ep.status !== 'publish' ? 'selected' : ''}>ড্রাফট</option></select></div>
            </div>
            <div class="field"><label>সংক্ষিপ্ত বিবরণ (Short Description)</label><textarea class="textarea" id="ed-short" rows="2">${esc(ep.short_description || '')}</textarea></div>
            <div class="field"><label>মূল বিবরণ (Main Description)</label><textarea class="textarea" id="ed-desc" rows="4">${esc(ep.description || '')}</textarea></div>
            <button class="btn-primary-full" id="btn-save-edit-product">পরিবর্তন সেভ করুন ✓</button>
          </div>
        </div></div>`;
    }

    if (state.productSub === 'upload') {
      const cats = state.cache.categories || [];
      return `<div class="detail-view-anim">
        <div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" id="btn-prod-back">‹</button><div class="detail-id">নতুন পণ্য আপলোড</div></div></div></div>
        <div class="page-body">
          <div class="card" style="margin:0;">
            <div style="display:flex;gap:6px;margin-bottom:12px;">
              <button class="filter-tab ${state.uploadType === 'simple' ? 'active' : ''}" data-utype="simple" style="border:1px solid var(--border);">📦 সিম্পল পণ্য</button>
              <button class="filter-tab ${state.uploadType === 'variable' ? 'active' : ''}" data-utype="variable" style="border:1px solid var(--border);">🎨 ভ্যারিয়েবল পণ্য</button>
            </div>
            <div class="field"><label>প্রধান ছবি</label>
              <label class="img-upload-box">${state.uploadImgBase64 ? `<img src="${state.uploadImgBase64}" class="img-upload-preview"><br>` : `<div style="font-size:26px;">📸</div>`}<div style="font-size:12.5px;font-weight:600;color:var(--accent);">প্রধান ছবি বাছাই করুন</div><input type="file" id="up-prod-img" accept="image/*" style="display:none;"></label>
            </div>
            <div class="field"><label>গ্যালারি ছবি (একাধিক বাছাই করতে পারবেন)</label>
              <label class="btn-send-sm soft" style="display:inline-block;cursor:pointer;">🖼️ গ্যালারি ছবি যোগ করুন<input type="file" id="up-gal-img" accept="image/*" multiple style="display:none;"></label>
              ${state.uploadGallery.length > 0 ? `<div class="gal-thumbs">${state.uploadGallery.map((g, i) => `<div class="gal-thumb-wrap"><img src="${g}" class="gal-thumb"><button type="button" class="gal-del-btn" data-del-gal="${i}">✕</button></div>`).join('')}</div>` : ''}
            </div>
            <div class="field"><label>পণ্যের নাম *</label><input class="input" id="up-name" placeholder="যেমন: পোর্টেবল হিটিং ফ্যান"></div>

            ${state.uploadType === 'simple' ? `
              <div class="grid-2"><div class="field"><label>রেগুলার দাম (৳) *</label><input class="input" type="number" id="up-reg"></div><div class="field"><label>সেল দাম (৳)</label><input class="input" type="number" id="up-sale"></div></div>
              <div class="grid-2"><div class="field"><label>কেনা দাম (৳)</label><input class="input" type="number" id="up-cost"></div><div class="field"><label>স্টক</label><input class="input" type="number" id="up-stock"></div></div>
            ` : `
              <div class="field"><label>অ্যাট্রিবিউট নাম (যেমন: Color বা Size)</label><input class="input" id="up-attr-name" value="Color"></div>
              <div class="field"><label>ভ্যারিয়েন্ট লিস্ট</label>
                ${state.uploadVariations.map((v, i) => `
                  <div style="display:grid;grid-template-columns:1.3fr 1fr 0.8fr;gap:6px;margin-bottom:6px;">
                    <input class="input" data-vname="${i}" placeholder="যেমন: Pink" value="${esc(v.name)}">
                    <input class="input" type="number" data-vprice="${i}" placeholder="দাম" value="${esc(v.price)}">
                    <input class="input" type="number" data-vstock="${i}" placeholder="স্টক" value="${esc(v.stock)}">
                  </div>`).join('')}
                <button class="btn-send-sm soft" id="btn-add-var-row">＋ আরও ভ্যারিয়েন্ট</button>
              </div>
            `}

            <div class="grid-2"><div class="field"><label>ক্যাটাগরি</label><select class="select" id="up-cat"><option value="">নির্বাচন করুন</option>${cats.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div><div class="field"><label>স্ট্যাটাস</label><select class="select" id="up-status"><option value="publish">পাবলিশ</option><option value="draft">ড্রাফট</option></select></div></div>
            <div class="field"><label>সংক্ষিপ্ত বিবরণ (Short Description)</label><textarea class="textarea" id="up-short" rows="2"></textarea></div>
            <div class="field"><label>মূল বিবরণ (Main Description)</label><textarea class="textarea" id="up-desc" rows="4" placeholder="পণ্যের বিস্তারিত বিবরণ..."></textarea></div>
            <button class="btn-primary-full" id="btn-create-product">পণ্য পাবলিশ করুন ✓</button>
          </div>
        </div></div>`;
    }

    const list = state.cache.products || [];
    const tp = Math.max(1, state.productTotalPages || 1), cp = Math.min(tp, state.productPage || 1);
    let prodPager = '';
    if (tp > 1) {
      const btns = [];
      btns.push(`<button class="pg-btn" data-ppage="${Math.max(1, cp - 1)}" ${cp <= 1 ? 'disabled' : ''}>‹</button>`);
      const s = Math.max(1, cp - 2), e = Math.min(tp, cp + 2);
      for (let i = s; i <= e; i++) btns.push(`<button class="pg-btn ${i === cp ? 'active' : ''}" data-ppage="${i}">${i}</button>`);
      btns.push(`<button class="pg-btn" data-ppage="${Math.min(tp, cp + 1)}" ${cp >= tp ? 'disabled' : ''}>›</button>`);
      prodPager = `<div class="pager-bar">${btns.join('')}</div>`;
    }
    return `
      <div class="hero-header ${heroTimeClass()}" style="padding-bottom:16px;">
        <div class="hero-top" style="margin-bottom:10px;">
          <div><div class="hero-greeting">${esc(state.boot.shop_name)}</div><div class="hero-shop">সব পণ্য (${state.productTotal || list.length}) · পেজ ${cp}/${tp}</div></div>
          ${u.can_edit ? `<button class="btn-send-sm green" id="btn-open-prod-upload">＋ নতুন পণ্য</button>` : ''}
        </div>
        <div class="header-search-wrap" style="margin-bottom:0;"><input class="header-search-input" id="input-prod-search" placeholder="পণ্যের নাম খুঁজুন..." value="${esc(state.productSearch)}"><button class="icon-circle-btn" id="btn-prod-search">🔍</button></div>
      </div>
      <div class="page-body">
        ${list.length === 0 ? '<div class="empty-state">কোনো পণ্য পাওয়া যায়নি।</div>' : list.map(pr => `
          <div class="order-card" style="cursor:default;">
            <div style="display:flex;gap:10px;align-items:center;margin-bottom:8px;">
              ${pr.image ? `<img src="${esc(pr.image)}" style="width:52px;height:52px;border-radius:10px;object-fit:cover;flex-shrink:0;">` : `<div style="width:52px;height:52px;border-radius:10px;background:var(--card-soft);display:flex;align-items:center;justify-content:center;">📦</div>`}
              <div style="flex:1;min-width:0;">
                <div style="font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(pr.name)}</div>
                <div style="font-size:11.5px;color:var(--muted);">${pr.type === 'variable' ? `ভ্যারিয়েবল (${(pr.variations || []).length})` : 'সিম্পল'}${pr.sku ? ` · ${esc(pr.sku)}` : ''} · <span style="color:${pr.status === 'publish' ? '#10b981' : '#f59e0b'};font-weight:700;">${pr.status === 'publish' ? 'চালু' : 'বন্ধ'}</span></div>
              </div>
              ${u.can_edit ? `<button class="btn-send-sm soft" data-prod-edit="${pr.id}">✏️ এডিট</button>` : ''}
            </div>
            <div class="grid-2" style="margin-bottom:8px;"><div><label style="font-size:11px;color:var(--muted);">দাম (৳)</label><input class="input" type="number" id="pr-price-${pr.id}" value="${esc(pr.regular_price || pr.price)}"></div><div><label style="font-size:11px;color:var(--muted);">স্টক</label><input class="input" type="number" id="pr-stock-${pr.id}" value="${pr.stock_quantity !== null ? pr.stock_quantity : ''}" placeholder="Unlimited"></div></div>
            ${u.can_edit ? `<div style="display:flex;gap:8px;justify-content:flex-end;"><button class="btn-send-sm soft" data-prod-toggle="${pr.id}" data-status="${pr.status === 'publish' ? 'draft' : 'publish'}">${pr.status === 'publish' ? 'বন্ধ করুন' : 'চালু করুন'}</button><button class="btn-send-sm" data-prod-save="${pr.id}">কুইক সেভ</button></div>` : ''}
          </div>`).join('')}
        ${prodPager}
      </div>`;
  }

  function renderProfitView() {
    const p = state.cache.profit[state.profitRange];
    const totalCost = p ? Math.max(1, (Number(p.product_cost) || 0) + (Number(p.delivery_cost) || 0) + (Number(p.cod_fee) || 0) + (Number(p.packaging) || 0) + (Number(p.ad_cost) || 0)) : 1;
    const margin = (p && p.collected > 0) ? Math.round((p.final_profit / p.collected) * 100) : 0;
    const costRows = p ? [
      { lbl: '📦 পণ্যের কেনা দাম', val: Number(p.product_cost) || 0, col: '#3b82f6' },
      { lbl: '🚚 কুরিয়ার ও রিটার্ন', val: Number(p.delivery_cost) || 0, col: '#f59e0b' },
      { lbl: '💳 COD চার্জ', val: Number(p.cod_fee) || 0, col: '#8b5cf6' },
      { lbl: '🎁 প্যাকেজিং ও অন্যান্য', val: Number(p.packaging) || 0, col: '#06b6d4' },
      { lbl: '📣 অ্যাড খরচ', val: Number(p.ad_cost) || 0, col: '#ef4444' },
    ] : [];

    return `
      <div class="hero-header ${heroTimeClass()}" style="padding-bottom:24px;"><div class="hero-top" style="margin-bottom:6px;"><div><div class="hero-greeting">${esc(state.boot.shop_name)}</div><div class="hero-shop">📊 আসল হিসাব ও লাভ</div></div><button class="icon-circle-btn" id="btn-refresh-profit">↻</button></div></div>
      <div class="filter-bar">
        <button class="filter-tab ${state.profitRange === 'today' ? 'active' : ''}" data-prange="today">আজ</button>
        <button class="filter-tab ${state.profitRange === '7d' ? 'active' : ''}" data-prange="7d">৭ দিন</button>
        <button class="filter-tab ${state.profitRange === '30d' ? 'active' : ''}" data-prange="30d">৩০ দিন</button>
        <button class="filter-tab ${state.profitRange === 'month' ? 'active' : ''}" data-prange="month">এই মাস</button>
      </div>
      <div class="page-body">
        ${!p ? '<div class="empty-state">হিসাব লোড হচ্ছে...</div>' : `
          <div class="profit-hero-card ${p.final_profit < 0 ? 'loss' : ''}">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <div style="font-size:12.5px;opacity:0.9;font-weight:600;">💰 নেট পাকা লাভ</div>
              <span style="background:rgba(255,255,255,0.22);padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;">মার্জিন ${margin}%</span>
            </div>
            <div style="font-size:32px;font-weight:800;letter-spacing:-0.5px;margin:6px 0 10px;">${fmtTk(p.final_profit)}</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;border-top:1px solid rgba(255,255,255,0.22);padding-top:10px;font-size:12px;">
              <div><div style="opacity:0.8;">মোট আদায় / বিক্রি</div><strong style="font-size:15px;">${fmtTk(p.collected)}</strong></div>
              <div><div style="opacity:0.8;">পথে থাকা (আন্দাজ)</div><strong style="font-size:15px;">${fmtTk(p.open_expected)}</strong></div>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:12px;">
            <div class="kpi-box" style="text-align:center;padding:12px 8px;"><div class="kpi-lbl">মোট অর্ডার</div><div class="kpi-val" style="font-size:20px;">${p.orders}</div></div>
            <div class="kpi-box" style="text-align:center;padding:12px 8px;"><div class="kpi-lbl">ডেলিভারি</div><div class="kpi-val" style="font-size:20px;color:#10b981;">${p.delivered}</div></div>
            <div class="kpi-box" style="text-align:center;padding:12px 8px;"><div class="kpi-lbl">রিটার্ন</div><div class="kpi-val" style="font-size:20px;color:#ef4444;">${p.returned}</div></div>
          </div>

          <div class="card" style="margin:0 0 12px;">
            <div class="card-title"><span>খরচের বিস্তারিত ব্রেকডাউন</span><strong style="color:#ef4444;">${fmtTk(-totalCost)}</strong></div>
            ${costRows.map(c => {
              const pct = Math.min(100, Math.round((c.val / totalCost) * 100));
              return `<div class="cost-bar-wrap">
                <div class="cost-bar-top"><span>${c.lbl}</span><strong>${fmtTk(-c.val)} (${pct}%)</strong></div>
                <div class="cost-bar-track"><div class="cost-bar-fill" style="width:${pct}%;background:${c.col};"></div></div>
              </div>`;
            }).join('')}
          </div>

          <div class="card" style="margin:0;"><div class="card-title">📣 আজকের অ্যাড খরচ আপডেট</div><div style="display:flex;gap:8px;"><input class="input" type="number" id="input-ad-spend" value="${p.today_ad || ''}" placeholder="যেমন: 1500"><button class="btn-send-sm" id="btn-save-ad" style="padding:0 16px;">সেভ ✓</button></div></div>`}
      </div>`;
  }

  function renderToolsView() {
    const u = state.boot.user;
    const td = state.toolData || {};

    if (state.toolSub === 'license') {
      const l = td.license || {};
      const renewUrl = l.renew_url || 'https://ss.shopsomoy.com/ss-business-pro/';
      return `<div class="detail-view-anim"><div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">🔑 SSBP লাইসেন্স</div></div></div></div>
        <div class="page-body">
          <div class="card" style="margin:0 0 12px;">
            <div class="card-title"><span>বর্তমান লাইসেন্স তথ্য</span><button class="btn-send-sm soft" id="btn-lic-recheck-tool">↻ রি-চেক</button></div>
            <div class="line-row"><span>স্ট্যাটাস</span><strong style="color:${l.active ? '#10b981' : '#ef4444'};">${esc(l.status || 'লোড হচ্ছে...')}</strong></div>
            <div class="line-row"><span>লাইসেন্স কী</span><strong>${esc(l.key_masked || '—')}</strong></div>
            <div class="line-row"><span>প্ল্যান</span><strong>${esc(l.plan || '—')}</strong></div>
            <div class="line-row"><span>মেয়াদ শেষ</span><strong>${esc(l.expiry || '—')}</strong></div>
            <div class="line-row"><span>বাকি দিন</span><strong>${l.days_left ?? '—'} দিন</strong></div>
            <div class="line-row"><span>প্লাগইন ভার্সন</span><strong>v${esc(l.version || '—')}</strong></div>
            <button class="btn-primary-full" id="btn-lic-renew" data-renew-url="${esc(renewUrl)}" style="margin-top:12px;background:#059669;">🔄 লাইসেন্স রিনিউ / আপগ্রেড করুন →</button>
          </div>
          <div class="card" style="margin:0;">
            <div class="card-title">লাইসেন্স কী পরিবর্তন বা ডিঅ্যাক্টিভ</div>
            <div class="field"><label>নতুন লাইসেন্স কী</label><input class="input" id="lic-new-key" placeholder="SSBP-XXXX-XXXX-XXXX"></div>
            <div class="grid-2">
              <button class="btn-primary-full" id="btn-lic-activate" style="height:42px;">অ্যাক্টিভ / পরিবর্তন</button>
              <button class="btn-send-sm" id="btn-lic-deactivate" style="background:#dc2626;height:42px;">ডিঅ্যাক্টিভ করুন</button>
            </div>
          </div>
        </div></div>`;
    }

    if (state.toolSub === 'meta') {
      const m = td.meta || {};
      return `<div class="detail-view-anim"><div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">📣 Meta / TikTok Pixel</div></div></div></div>
        <div class="page-body"><div class="card" style="margin:0;">
          <div class="field"><label>Facebook Pixel ID</label><input class="input" id="m-fb-id" value="${esc(m.fb_pixel_id || '')}"></div>
          <div class="field"><label>Facebook CAPI Token (${m.fb_capi_set ? 'সেট করা আছে ✓' : 'সেট নেই'})</label><input class="input" id="m-fb-tok" placeholder="নতুন টোকেন বসাতে চাইলে লিখুন"></div>
          <div class="field"><label>TikTok Pixel ID</label><input class="input" id="m-tt-id" value="${esc(m.tiktok_pixel_id || '')}"></div>
          <div class="line-row"><span>অর্ডার সাথে সাথে Purchase পাঠাবে</span>${swHtml('m-imm', !!m.immediate_purchase)}</div>
          <button class="btn-primary-full" id="btn-save-meta" style="margin-top:12px;">সেভ করুন ✓</button>
        </div></div></div>`;
    }

    if (state.toolSub === 'ai') {
      const a = td.ai || {};
      const provNames = { gemini: 'Google Gemini', openai: 'ChatGPT (OpenAI)', anthropic: 'Claude (Anthropic)', none: 'বন্ধ' };
      const provLabel = provNames[a.provider] || 'AI';
      const quickPrompts = [
        'এই সপ্তাহে লাভ কম কেন?',
        'রিটার্ন কমাতে আমার কী কী করা উচিত?',
        'কোন প্রোডাক্টে অ্যাড বাজেট বাড়াব?',
        'আগামী ৭ দিনের জন্য একটা অ্যাড টেস্ট প্ল্যান দাও',
        'ঈদ/উৎসবের জন্য কী অফার দেওয়া যায়?',
        'আজকের ব্যবসার সারাংশ দাও',
      ];
      const fmtAi = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
      return `<div class="ai-chat-screen">
        <div class="detail-header ai-chat-header"><div class="detail-topbar" style="margin-bottom:0;">
          <div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button>
            <div><div class="detail-id">🤖 দোকানকে প্রশ্ন করুন</div><div style="font-size:11px;opacity:0.86;">${a.enabled ? `✅ ${esc(provLabel)}${a.model ? ` · ${esc(a.model)}` : ''}` : '⚠️ AI API সেট করা নেই'}</div></div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            ${state.aiChat.length > 0 ? `<button class="status-chip" id="btn-ai-clear" style="font-size:11px !important;padding:5px 9px !important;">নতুন</button>` : ''}
            <button class="icon-circle-btn" data-tsub="app_settings" title="AI API সেটিংস">⚙️</button>
          </div>
        </div></div>
        <div class="ai-chat-log" id="ai-chat-log">
          ${a.enabled === false ? `
            <div class="ai-bubble bot">⚠️ <strong>AI Advisor এখনো চালু করা হয়নি।</strong>\nঅ্যাপ সেটিংসে গিয়ে Google Gemini, ChatGPT বা Claude-এর API Key বসিয়ে চালু করুন।\n\n<button class="btn-send-sm" data-tsub="app_settings" style="margin-top:8px;">⚙️ AI API সেট করুন →</button></div>
          ` : (state.aiChat.length === 0 ? `
            <div class="ai-bubble bot">👋 আসসালামু আলাইকুম! আমি আপনার দোকানের <strong>SS Business Pro AI Advisor</strong>।\nআপনার দোকানের সর্বশেষ অর্ডার, লাভ, রিটার্ন ও স্টকের আসল সংখ্যা দেখে আমি উত্তর দিই — নিচের যেকোনো প্রশ্ন ট্যাপ করুন বা নিজে লিখুন।</div>
          ` : state.aiChat.map(m => `<div class="ai-bubble ${m.role === 'user' ? 'user' : 'bot'}">${fmtAi(m.text)}</div>`).join(''))}
        </div>
        <div class="ai-quick-chips">
          ${quickPrompts.map(qp => `<button class="ai-qchip" data-ai-qchip="${esc(qp)}">✨ ${esc(qp)}</button>`).join('')}
        </div>
        <div class="ai-chat-bar">
          <textarea class="textarea" id="ai-ask-q" rows="2" placeholder="যেমন: গত সপ্তাহের তুলনায় এই সপ্তাহে কী বদলেছে?" style="flex:1;min-height:58px;max-height:110px;margin:0;padding:9px 11px;"></textarea>
          <button class="btn-send-sm" id="btn-ai-ask" style="height:50px;padding:0 16px;border-radius:12px;">জিজ্ঞেস ➤</button>
        </div>
      </div>`;
    }

    if (state.toolSub === 'fraud_cfg') {
      const fc = td.fraudCfg || {};
      return `<div class="detail-view-anim"><div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">🛡️ ফ্রড প্রটেকশন সেটিংস</div></div></div></div>
        <div class="page-body"><div class="card" style="margin:0;">
          <div class="line-row"><span>১১-ডিজিট ফোন নম্বর যাচাই</span>${swHtml('fc-11', !!fc.phone_11_digit)}</div>
          <div class="line-row"><span>ডুপ্লিকেট অর্ডার আটকান</span>${swHtml('fc-dup', !!fc.dup_restrict)}</div>
          <div class="field" style="margin-top:10px;"><label>ডুপ্লিকেট সময়সীমা (ঘণ্টা)</label><input class="input" type="number" id="fc-hrs" value="${fc.dup_hours || 24}"></div>
          <button class="btn-primary-full" id="btn-save-fc" style="margin-top:8px;">সেভ করুন ✓</button>
        </div></div></div>`;
    }

    if (state.toolSub === 'plugins') {
      const list = td.plugins || [];
      return `<div class="detail-view-anim"><div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">🔌 ওয়ার্ডপ্রেস প্লাগইন (${list.length})</div></div></div></div>
        <div class="page-body">
          ${list.length === 0 ? '<div class="empty-state">লোড হচ্ছে...</div>' : list.map(pl => `
            <div class="order-card" style="cursor:default;display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <div style="flex:1;min-width:0;"><div style="font-weight:700;font-size:13.5px;">${esc(pl.name)}</div><div style="font-size:11.5px;color:var(--muted);">v${esc(pl.version)} · ${pl.active ? '✅ চালু' : '⭕ বন্ধ'}</div></div>
              ${pl.protected ? `<span class="pill-tag pill-info">সুরক্ষিত</span>` : swHtml('', !!pl.active, `data-toggle-pl="${esc(pl.file)}"`)}
            </div>`).join('')}
        </div></div>`;
    }

    if (state.toolSub === 'low_stock') {
      const ls = state.cache.lowStock || { low_stock: [], out_of_stock: [] };
      const renderLsRow = (p, isOut) => `
        <div class="order-card" data-open-lowstock-edit="${p.id}" style="margin-bottom:8px;padding:10px 12px;border-left-color:${isOut ? '#ef4444' : '#f59e0b'};display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <div style="flex:1;min-width:0;">
            <div style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(p.name)}</div>
            <div style="font-size:12px;color:var(--muted);margin-top:2px;">দাম: ${fmtTk(p.price || 0)} · ট্যাপ করে এডিট করুন →</div>
          </div>
          <span style="background:${isOut ? '#fee2e2' : '#fef3c7'};color:${isOut ? '#b91c1c' : '#b45309'};padding:4px 10px;border-radius:999px;font-size:12px;font-weight:800;flex-shrink:0;">${isOut ? 'স্টক ০' : `বাকি ${p.stock}টি`}</span>
        </div>`;
      return `<div class="detail-view-anim"><div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">⚠️ লো স্টক অ্যালার্ট</div></div></div></div>
        <div class="page-body">
          <div style="font-size:12.5px;font-weight:700;color:#ef4444;margin:0 0 8px 2px;">🔴 স্টক শেষ (${ls.out_of_stock.length})</div>
          ${ls.out_of_stock.length === 0 ? '<div class="card" style="margin:0 0 12px;font-size:13px;color:var(--muted);">সব পণ্যে স্টক আছে ✓</div>' : ls.out_of_stock.map(p => renderLsRow(p, true)).join('')}
          <div style="font-size:12.5px;font-weight:700;color:#d97706;margin:12px 0 8px 2px;">🟡 স্টক কম (${ls.low_stock.length})</div>
          ${ls.low_stock.length === 0 ? '<div class="card" style="margin:0;font-size:13px;color:var(--muted);">কোনো লো-স্টক নেই ✓</div>' : ls.low_stock.map(p => renderLsRow(p, false)).join('')}
        </div></div>`;
    }

    if (state.toolSub === 'app_settings') {
      const as = state.appSettings;
      const a = td.ai || {};
      const ks = a.keys_set || {};
      let diag = {};
      try { if (window.SSBPNative && window.SSBPNative.getNotifDiagnostics) diag = JSON.parse(window.SSBPNative.getNotifDiagnostics()); } catch (_) {}
      const siteDownOn = (window.SSBPNative && window.SSBPNative.getSiteDownAlert) ? !!window.SSBPNative.getSiteDownAlert() : true;
      return `<div class="detail-view-anim"><div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">⚙️ অ্যাপ সেটিংস</div></div></div></div>
        <div class="page-body">
          <div class="card" style="margin:0 0 12px;">
            <div class="card-title">🎨 ডিসপ্লে ও অর্ডার কার্ড</div>
            <div class="line-row"><span>🌙 ডার্ক থিম</span>${swHtml('set-dark-theme', state.theme === 'dark')}</div>
            <div class="line-row"><span>📝 কার্ডে কাস্টমার ও অ্যাডমিন নোট দেখান</span>${swHtml('set-show-notes', !!as.showCardNotes)}</div>
            <div class="line-row"><span>🔄 কার্ডে নোট অটো বদল (১০ সে.)</span>${swHtml('set-rot-note', !!as.rotateCardNotes)}</div>
            <div class="line-row"><span>🔄 হিরো উইজেট অটো বদল (ভিজিটর ↔ অসম্পূর্ণ)</span>${swHtml('set-rot-hw', !!as.rotateHeroWidget)}</div>
            <div class="line-row"><span>📐 কমপ্যাক্ট অর্ডার কার্ড মোড</span>${swHtml('set-compact', !!as.compactCards)}</div>
            <div class="field" style="margin-top:10px;"><label>প্রতি পেজে অর্ডার সংখ্যা</label>
              <select class="select" id="set-per-page">
                ${[10, 15, 20, 25].map(n => `<option value="${n}" ${Number(as.ordersPerPage || 15) === n ? 'selected' : ''}>${n} টি অর্ডার / পেজ</option>`).join('')}
              </select>
            </div>
            <div class="grid-2">
              <div class="field"><label>ডিফল্ট ঢাকা ডেলিভারি (৳)</label><input class="input" type="number" id="set-ship-dhk" value="${Number(as.defaultShipDhaka || 70)}"></div>
              <div class="field"><label>ডিফল্ট বাইরে ডেলিভারি (৳)</label><input class="input" type="number" id="set-ship-out" value="${Number(as.defaultShipOutside || 120)}"></div>
            </div>
            <button class="btn-primary-full" id="btn-save-app-settings">সেটিংস সেভ করুন ✓</button>
          </div>

          <div class="card" style="margin:0 0 12px;">
            <div class="card-title">🔔 নোটিফিকেশন ও সাইট অ্যালার্ট</div>
            <div class="line-row"><span>🚨 সাইট ডাউন / সার্ভার এরর অ্যালার্ট</span>${swHtml('sw-site-down', siteDownOn)}</div>
            <button class="btn-send-sm soft" id="btn-open-notifs-3" style="width:100%;height:40px;margin-top:8px;">🔊 সাউন্ড ও নোটিফিকেশন সেটিংস →</button>
          </div>

          <div class="card" style="margin:0 0 12px;">
            <div class="card-title">📋 অর্ডার ডিটেইলস কার্ডের ক্রম সাজান</div>
            ${(() => {
              const names = { products: '📦 পণ্যসমূহ কার্ড', courier: '🚚 কুরিয়ার কার্ড', fraud: '🛡️ ফ্রড ও কুরিয়ার চেক', customer: '👤 কাস্টমার তথ্য ও নোট' };
              const ord = Array.isArray(as.detailCardOrder) ? as.detailCardOrder : ['products', 'courier', 'fraud', 'customer'];
              return ord.map((k, idx) => `<div class="line-row" style="padding:7px 0;">
                <span style="font-weight:600;font-size:13px;">${idx + 1}. ${names[k] || k}</span>
                <div style="display:flex;gap:5px;">
                  <button class="btn-send-sm soft" data-move-dcard="${idx}:-1" ${idx === 0 ? 'disabled' : ''} style="padding:4px 9px;">↑</button>
                  <button class="btn-send-sm soft" data-move-dcard="${idx}:1" ${idx === ord.length - 1 ? 'disabled' : ''} style="padding:4px 9px;">↓</button>
                </div>
              </div>`).join('');
            })()}
          </div>

          <div class="card" style="margin:0 0 12px;">
            <div class="card-title">🧹 ডেটা ও ক্যাশ</div>
            <button class="btn-send-sm soft" id="btn-clear-app-cache" style="width:100%;height:40px;">🧹 লোকাল ক্যাশ ক্লিয়ার ও রিফ্রেশ করুন</button>
          </div>

          ${u.can_profit ? `<div class="card" style="margin:0;">
            <div class="card-title"><span>🤖 AI API কন্ট্রোল (Gemini / ChatGPT / Claude)</span><span style="font-size:11.5px;font-weight:700;color:${a.enabled ? '#10b981' : '#f59e0b'};">${a.enabled ? '✅ চালু' : '⭕ বন্ধ'}</span></div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;font-size:11.5px;">
              <span class="pill-tag ${ks.gemini ? 'pill-ok' : 'pill-info'}">Gemini ${ks.gemini ? '✓' : '—'}</span>
              <span class="pill-tag ${ks.openai ? 'pill-ok' : 'pill-info'}">ChatGPT ${ks.openai ? '✓' : '—'}</span>
              <span class="pill-tag ${ks.anthropic ? 'pill-ok' : 'pill-info'}">Claude ${ks.anthropic ? '✓' : '—'}</span>
              ${a.enabled ? `<span class="pill-tag pill-info">আজ: ${a.used_today || 0}/${a.daily_limit || 60}</span>` : ''}
            </div>
            <div class="field"><label>AI প্রোভাইডার</label><select class="select" id="ai-prov">
              <option value="none" ${(a.provider || 'none') === 'none' ? 'selected' : ''}>বন্ধ (None)</option>
              <option value="gemini" ${a.provider === 'gemini' ? 'selected' : ''}>Google Gemini</option>
              <option value="openai" ${a.provider === 'openai' ? 'selected' : ''}>OpenAI (ChatGPT)</option>
              <option value="anthropic" ${a.provider === 'anthropic' ? 'selected' : ''}>Anthropic (Claude)</option>
            </select></div>
            <div class="field"><label>API Key ${a.key_hint ? `(${esc(a.key_hint)})` : (a.has_key ? '(সেট করা আছে ✓)' : '(সেট নেই)')}</label><input class="input" id="ai-key" placeholder="নতুন API Key বসাতে চাইলে পেস্ট করুন"></div>
            <div class="field"><label>দৈনিক লিমিট</label><input class="input" type="number" id="ai-lim" value="${a.daily_limit || 60}"></div>
            <div class="grid-2">
              <button class="btn-primary-full" id="btn-save-ai" style="height:40px;">AI সেভ করুন ✓</button>
              <button class="btn-send-sm soft" id="btn-test-ai" style="height:40px;">⚡ API টেস্ট</button>
            </div>
          </div>` : ''}
        </div></div>`;
    }

    if (state.toolSub === 'blocked') {
      const bl = state.cache.blocked || [];
      return `<div class="detail-view-anim"><div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">🚫 ব্লকড কাস্টমার</div></div></div></div>
        <div class="page-body">${u.can_edit ? `<div class="card" style="margin:0 0 11px;"><div class="card-title">নম্বর ব্লক করুন</div><div style="display:flex;gap:8px;"><input class="input" id="input-block-phone" placeholder="01XXXXXXXXX"><button class="btn-send-sm" style="background:#dc2626;" id="btn-add-block">ব্লক</button></div></div>` : ''}${bl.length === 0 ? '<div class="empty-state">কোনো ব্লকড কাস্টমার নেই।</div>' : bl.map(b => `<div class="order-card" style="cursor:default;display:flex;justify-content:space-between;align-items:center;"><div><strong>${esc(b.data_value)}</strong><div style="font-size:12px;color:var(--muted);">${esc(b.data_type)}</div></div>${u.can_edit ? `<button class="btn-send-sm soft" data-unblock="${esc(b.data_value)}" data-btype="${esc(b.data_type)}">আনব্লক</button>` : ''}</div>`).join('')}</div></div>`;
    }

    if (state.toolSub === 'fraud') {
      const f = state.fraudResult;
      return `<div class="detail-view-anim"><div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">🛡️ ফ্রড চেকার (Steadfast)</div></div></div></div>
        <div class="page-body"><div class="card" style="margin:0 0 11px;"><div class="card-title">ফোন নম্বর দিন</div><div style="display:flex;gap:8px;"><input class="input" id="input-fraud-phone" placeholder="01XXXXXXXXX"><button class="btn-send-sm" id="btn-run-fraud">চেক</button></div></div>${f ? `<div class="card" style="margin:0;">
          <div class="card-title">${esc(f.phone)} ${f.blocked ? '· 🚫 ব্লকড' : ''}</div>
          <div class="line-row"><span>Steadfast Score</span><strong>${f.steadfast_rate !== null && f.steadfast_rate !== undefined ? `${f.steadfast_rate}% (${esc(f.steadfast_range || '—')})` : 'তথ্য নেই'}</strong></div>
          ${f.total_parcels > 0 ? `<div class="line-row"><span>BD Courier (WP ক্যাশ)</span><strong>${f.bdcourier_rate ?? f.success_rate}% (${f.delivered}/${f.total_parcels})</strong></div>` : ''}
          <div class="line-row"><span>আপনার দোকানে অর্ডার</span><strong>${f.store_orders || 0}</strong></div>
        </div>` : ''}</div></div>`;
    }

    if (state.toolSub === 'courier_cfg') {
      const cc = td.courierCfg || {};
      return `<div class="detail-view-anim"><div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">🚚 কুরিয়ার ও স্লিপ সেটিংস</div></div></div></div>
        <div class="page-body"><div class="card" style="margin:0;">
          <div class="line-row"><span>Steadfast চালু (${cc.steadfast_key_set ? 'Key সেট ✓' : 'Key নেই'})</span>${swHtml('cc-sf', !!cc.steadfast_enabled)}</div>
          <div class="line-row"><span>Pathao চালু (${cc.pathao_key_set ? 'Key সেট ✓' : 'Key নেই'})</span>${swHtml('cc-pt', !!cc.pathao_enabled)}</div>
          <div class="line-row"><span>RedX চালু (${cc.redx_key_set ? 'Key সেট ✓' : 'Key নেই'})</span>${swHtml('cc-rx', !!cc.redx_enabled)}</div>
          <div class="line-row"><span>কুরিয়ার অটো স্ট্যাটাস সিঙ্ক</span>${swHtml('cc-auto', !!cc.auto_status)}</div>
          <div class="field" style="margin-top:10px;"><label>প্রতি A4 পেজে প্যাকিং স্লিপ সংখ্যা</label>
            <select class="select" id="cc-spp">
              ${['4', '6', '8', '10', '12'].map(n => `<option value="${n}" ${String(cc.slips_per_page || '6') === n ? 'selected' : ''}>${n} টি স্লিপ / A4 পেজ</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>নতুন Steadfast API Key (বদলাতে চাইলে)</label><input class="input" id="cc-sf-key" placeholder="খালি রাখলে আগেরটিই থাকবে"></div>
          <div class="field"><label>নতুন Steadfast Secret Key</label><input class="input" id="cc-sf-sec" placeholder="খালি রাখলে আগেরটিই থাকবে"></div>
          <button class="btn-primary-full" id="btn-save-cc">সেভ করুন ✓</button>
        </div></div></div>`;
    }

    if (state.toolSub === 'order_tools') {
      const ot = td.orderTools || {};
      return `<div class="detail-view-anim"><div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">📋 অর্ডার টুলস ও ইনভয়েস</div></div></div></div>
        <div class="page-body">
          <div class="card" style="margin:0 0 12px;">
            <div class="line-row"><span>ইনভয়েস ও স্লিপ ফিচার চালু</span>${swHtml('ot-inv', !!ot.invoice_enabled)}</div>
            <div class="line-row"><span>অর্ডার নোট কলাম চালু</span>${swHtml('ot-note', !!ot.note_column)}</div>
            <div class="field" style="margin-top:10px;"><label>প্যাকিং স্লিপ লেআউট</label>
              <select class="select" id="ot-layout">
                <option value="split" ${ot.packing_slip_layout === 'split' ? 'selected' : ''}>Split (লেবেল + প্যাকলিস্ট)</option>
                <option value="standard" ${ot.packing_slip_layout === 'standard' ? 'selected' : ''}>Standard (সাধারণ স্লিপ)</option>
              </select>
            </div>
            <div class="field"><label>দোকানের নাম (ইনভয়েসে)</label><input class="input" id="ot-bname" value="${esc(ot.business_name || '')}"></div>
            <div class="grid-2">
              <div class="field"><label>দোকানের ফোন</label><input class="input" id="ot-bphone" value="${esc(ot.business_phone || '')}"></div>
              <div class="field"><label>ব্র্যান্ড কালার</label><input class="input" type="color" id="ot-color" value="${esc(ot.brand_color || '#0b2a78')}" style="height:40px;padding:4px;"></div>
            </div>
            <button class="btn-primary-full" id="btn-save-ot">সেভ করুন ✓</button>
          </div>
          ${(ot.custom_statuses || []).length > 0 ? `<div class="card" style="margin:0;"><div class="card-title">কাস্টম অর্ডার স্ট্যাটাস (${ot.custom_statuses.length})</div><div style="display:flex;flex-wrap:wrap;gap:6px;">${ot.custom_statuses.map(s => `<span style="background:${esc(s.color)};color:#fff;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;">${esc(s.label)}</span>`).join('')}</div></div>` : ''}
        </div></div>`;
    }

    if (state.toolSub === 'site_health') {
      const sh = td.siteHealth || {};
      const errs = sh.recent_errors || [];
      return `<div class="detail-view-anim"><div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">🩺 সাইট হেলথ, এরর ও প্রিভিউ</div></div></div></div>
        <div class="page-body">
          <div class="card" style="margin:0 0 12px;">
            <div class="card-title">👁️ লাইভ প্রিভিউ ও কুইক ফিক্স</div>
            <div class="grid-2" style="margin-bottom:8px;">
              <button class="btn-primary-full" data-open-track="${esc(sh.site_url || state.boot.site_url)}" style="height:40px;font-size:13px;">👁️ লাইভ সাইট প্রিভিউ</button>
              <button class="btn-send-sm soft" data-open-track="${esc(sh.admin_url || (state.boot.site_url + '/wp-admin/'))}" style="height:40px;font-size:13px;">⚙️ WP ড্যাশবোর্ড</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">
              <button class="btn-send-sm soft" data-site-fix="clear_cache">🧹 ক্যাশ ক্লিয়ার</button>
              <button class="btn-send-sm soft" data-site-fix="flush_permalinks">🔗 পার্মালিংক</button>
              <button class="btn-send-sm soft" data-site-fix="clear_debug_log">🗑️ লগ ক্লিয়ার</button>
            </div>
          </div>
          <div class="card" style="margin:0 0 12px;">
            <div class="card-title">সার্ভার ও সিস্টেম স্ট্যাটাস</div>
            <div class="line-row"><span>WordPress / WooCommerce</span><strong>WP ${esc(sh.wp_version || '—')} · WC ${esc(sh.wc_version || '—')}</strong></div>
            <div class="line-row"><span>SS Business Pro / PHP</span><strong>v${esc(sh.ssbp_version || '—')} · PHP ${esc(sh.php_version || '—')}</strong></div>
            <div class="line-row"><span>Memory Limit / SSL</span><strong>${esc(sh.memory_limit || '—')} · ${sh.ssl ? '🔒 HTTPS ✓' : '⚠️ HTTP'}</strong></div>
            ${sh.ai_health ? `<div class="line-row"><span>AI হেলথ স্কোর</span><strong style="color:${sh.ai_health.score >= 80 ? '#10b981' : '#f59e0b'};">${sh.ai_health.score}/100 (${esc(sh.ai_health.label)})</strong></div>` : ''}
          </div>
          <div class="card" style="margin:0;">
            <div class="card-title">⚠️ সাম্প্রতিক এরর লগ (${errs.length})</div>
            ${errs.length === 0 ? '<div style="font-size:13px;color:#10b981;font-weight:600;">✅ কোনো সাম্প্রতিক এরর পাওয়া যায়নি!</div>' : `<div style="max-height:240px;overflow-y:auto;font-family:monospace;font-size:11px;background:var(--card-soft);padding:8px;border-radius:8px;">${errs.map(e => `<div style="padding:4px 0;border-bottom:1px solid var(--border);word-break:break-word;">${esc(typeof e === 'string' ? e : (e.msg || JSON.stringify(e)))}</div>`).join('')}</div>`}
          </div>
        </div></div>`;
    }

    // Main Organized Control Center Grid (Clean & Prioritized + Real Site Logo)
    const siteLogo = (state.boot && state.boot.site_logo) ? state.boot.site_logo : 'logo.png';
    return `
      <div class="hero-header tools-hero-pro">
        <div class="tools-profile-row">
          <div class="tools-avatar"><img src="${esc(siteLogo)}" alt="Logo" onerror="this.src='logo.png'"></div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:11.5px;opacity:0.86;font-weight:600;">${esc(u.role_label)}</div>
            <div style="font-size:20px;font-weight:800;letter-spacing:-0.3px;">${esc(state.boot.shop_name)}</div>
            <div style="font-size:11.5px;opacity:0.84;margin-top:2px;">👤 ${esc(u.name)} · SSBP v${esc(state.boot.ssbp_version)}</div>
          </div>
          <button class="icon-circle-btn" data-tsub="app_settings" title="সেটিংস">⚙️</button>
        </div>
      </div>
      <div class="page-body">
        <div style="font-size:12px;font-weight:700;color:var(--muted);margin:0 0 8px 2px;">গুরুত্বপূর্ণ টুলস ও কন্ট্রোল</div>
        <div class="tools-grid">
          ${u.can_profit ? `<div class="tool-tile" data-tsub="ai"><div class="tool-ico" style="background:rgba(168,85,247,0.16);">🤖</div><div class="tool-name">AI Advisor</div><div class="tool-desc">দোকানের স্মার্ট AI চ্যাট</div></div>` : ''}
          <div class="tool-tile" data-tsub="fraud"><div class="tool-ico" style="background:rgba(99,102,241,0.16);">🔎</div><div class="tool-name">ফ্রড চেকার</div><div class="tool-desc">Steadfast লাইভ স্কোর</div></div>
          <div class="tool-tile" data-tsub="low_stock"><div class="tool-ico" style="background:rgba(234,88,12,0.16);">⚠️</div><div class="tool-name">লো স্টক অ্যালার্ট</div><div class="tool-desc">ট্যাপ করেই স্টক এডিট</div></div>
          <div class="tool-tile" data-tsub="blocked"><div class="tool-ico" style="background:rgba(239,68,68,0.16);">🚫</div><div class="tool-name">ব্লকড কাস্টমার</div><div class="tool-desc">নম্বর ব্লক ও আনব্লক</div></div>
          <div class="tool-tile" id="btn-open-notifs-2"><div class="tool-ico" style="background:rgba(236,72,153,0.16);">🔔</div><div class="tool-name">সাউন্ড ও অ্যালার্ট</div><div class="tool-desc">রিয়েল-টাইম সাউন্ড ও টেস্ট</div></div>
          <div class="tool-tile" data-tsub="app_settings"><div class="tool-ico" style="background:rgba(14,165,233,0.16);">⚙️</div><div class="tool-name">অ্যাপ সেটিংস</div><div class="tool-desc">কার্ড ক্রম, থিম ও ডেলিভারি</div></div>
          ${u.can_profit ? `<div class="tool-tile" data-tsub="license"><div class="tool-ico" style="background:rgba(16,185,129,0.16);">🔑</div><div class="tool-name">লাইসেন্স পেজ</div><div class="tool-desc">রিনিউ, পরিবর্তন ও মেয়াদ</div></div>` : ''}
          ${u.can_profit ? `<div class="tool-tile" data-tsub="plugins"><div class="tool-ico" style="background:rgba(37,99,235,0.16);">🔌</div><div class="tool-name">প্লাগইন ম্যানেজার</div><div class="tool-desc">Active / Deactive করুন</div></div>` : ''}
          ${u.can_edit ? `<div class="tool-tile" id="btn-open-wp-admin-sso"><div class="tool-ico" style="background:rgba(59,130,246,0.16);">🖥️</div><div class="tool-name">WP ড্যাশবোর্ড</div><div class="tool-desc">১-ট্যাপে অটো-লগইন অ্যাডমিন</div></div>` : ''}
          <div class="tool-tile" data-open-track="${esc(state.boot.site_url)}"><div class="tool-ico" style="background:rgba(16,185,129,0.16);">👁️</div><div class="tool-name">লাইভ স্টোর</div><div class="tool-desc">ওয়েবসাইট প্রিভিউ দেখুন</div></div>
        </div>
        <div class="card" style="margin:0;padding:6px 14px;">
          <div class="line-row" style="cursor:pointer;color:#ef4444;" id="btn-logout-app"><span>🚪 ডিসকানেক্ট / লগআউট</span><span>›</span></div>
        </div>
      </div>`;
  }

  function renderNotifsPage() {
    const ap = state.alertPrefs, nt = state.notifTab || 'all';
    const om = state.orderSoundMode || 'chime_2', cm = state.courierSoundMode || 'chime_3';
    const filtered = state.notifications.filter(n => nt === 'all' ? true : (nt === 'order' ? (n.category === 'order' || !n.category) : n.category === 'courier'));

    return `<div class="detail-view-anim">
      <div class="detail-header" style="padding-bottom:24px;"><div class="detail-topbar" style="margin-bottom:4px;">
        <div class="detail-title-wrap"><button class="icon-circle-btn" id="btn-notifs-back">‹</button><div class="detail-id">🔔 নোটিফিকেশন সেন্টার</div></div>
        ${state.notifications.length > 0 && nt !== 'settings' ? `<button class="status-chip" id="btn-clear-notifs">সব মুছুন</button>` : ''}
      </div></div>
      <div class="filter-bar">
        <button class="filter-tab ${nt === 'all' ? 'active' : ''}" data-ntab="all">সব <span class="filter-badge">${state.notifications.length}</span></button>
        <button class="filter-tab ${nt === 'order' ? 'active' : ''}" data-ntab="order">🛒 অর্ডার</button>
        <button class="filter-tab ${nt === 'courier' ? 'active' : ''}" data-ntab="courier">🚚 কুরিয়ার</button>
        <button class="filter-tab ${nt === 'settings' ? 'active' : ''}" data-ntab="settings">⚙️ সাউন্ড</button>
      </div>
      <div class="page-body">
        ${nt === 'settings' ? `
          <div class="card" style="margin:0 0 12px;">
            <div class="card-title">🛒 নতুন অর্ডারের সাউন্ড (শুধু কাস্টমার Processing অর্ডার)</div>
            <div class="sound-grid">
              <button class="sound-btn ${om === 'chime_2' ? 'active' : ''}" data-ev-sound="order:chime_2">💰 ক্যাশ ২ (ডিফল্ট)</button>
              <button class="sound-btn ${om === 'chime_1' ? 'active' : ''}" data-ev-sound="order:chime_1">💰 ক্যাশ ১</button>
              <button class="sound-btn ${om === 'chime_3' ? 'active' : ''}" data-ev-sound="order:chime_3">💰 ক্যাশ ৩</button>
              <button class="sound-btn ${om === 'custom' ? 'active' : ''}" data-pick-ev-sound="order">📱 ${om === 'custom' && state.orderSoundTitle ? esc(state.orderSoundTitle) : 'ফোন থেকে'}</button>
            </div>
            <button class="btn-send-sm" id="btn-test-order-chime" style="width:100%;">🔊 নতুন অর্ডার সাউন্ড টেস্ট</button>
          </div>

          <div class="card" style="margin:0 0 12px;">
            <div class="card-title">🚚 কুরিয়ার ডেলিভারি / রিটার্ন সাউন্ড (আলাদা সাউন্ড)</div>
            <div class="sound-grid">
              <button class="sound-btn ${cm === 'chime_3' ? 'active' : ''}" data-ev-sound="courier:chime_3">💰 ক্যাশ ৩</button>
              <button class="sound-btn ${cm === 'chime_1' ? 'active' : ''}" data-ev-sound="courier:chime_1">💰 ক্যাশ ১</button>
              <button class="sound-btn ${cm === 'chime_2' ? 'active' : ''}" data-ev-sound="courier:chime_2">💰 ক্যাশ ২</button>
              <button class="sound-btn ${cm === 'custom' ? 'active' : ''}" data-pick-ev-sound="courier">📱 ${cm === 'custom' && state.courierSoundTitle ? esc(state.courierSoundTitle) : 'ফোন থেকে'}</button>
            </div>
          </div>

          <div class="card" style="margin:0 0 12px;">
            <div class="card-title">কোন ঘটনায় নোটিফিকেশন পাবেন</div>
            <div class="line-row"><span>🛒 নতুন অর্ডার (Processing)</span>${swHtml('', !!ap.newOrder, 'data-apref="newOrder"')}</div>
            <div class="line-row"><span>🚚 কুরিয়ার ডেলিভারি / রিটার্ন</span>${swHtml('', !!ap.courier, 'data-apref="courier"')}</div>
            <div class="line-row"><span>💬 অসম্পূর্ণ অর্ডার</span>${swHtml('', !!ap.incomplete, 'data-apref="incomplete"')}</div>
            <div class="line-row"><span>🚨 সাইট ডাউন / সার্ভার এরর</span>${swHtml('sw-site-down', (window.SSBPNative && window.SSBPNative.getSiteDownAlert) ? !!window.SSBPNative.getSiteDownAlert() : true)}</div>
          </div>
          ${(() => {
            let diag = null;
            try { if (window.SSBPNative && window.SSBPNative.getNotifDiagnostics) diag = JSON.parse(window.SSBPNative.getNotifDiagnostics()); } catch (_) {}
            if (!diag) return '';
            return `<div class="card" style="margin:0;">
              <div class="card-title">🩺 নোটিফিকেশন স্ট্যাটাস</div>
              <div class="line-row"><span>নোটিফিকেশন অনুমতি</span><strong style="color:${diag.notifGranted ? '#10b981' : '#ef4444'};">${diag.notifGranted ? '✅ চালু' : '❌ বন্ধ'}</strong></div>
              <div class="line-row"><span>সর্বশেষ চেক করা অর্ডার</span><strong>#${diag.lastOrderId || state.lastOid || '—'}</strong></div>
              ${!diag.notifGranted ? `<button class="btn-send-sm" id="btn-req-notif-perm" style="width:100%;margin-top:8px;">🔔 নোটিফিকেশন অনুমতি চালু করুন</button>` : ''}
            </div>`;
          })()}
        ` : (filtered.length === 0 ? `<div class="empty-state">কোনো নোটিফিকেশন নেই।<br><br><button class="btn-send-sm" data-ntab="settings">⚙️ সাউন্ড সেটিংস</button></div>` : filtered.map(n => `<div class="order-card" ${n.orderId ? `data-open-order="${n.orderId}"` : 'style="cursor:default;"'}><div class="oc-top" style="margin-bottom:4px;"><div style="font-weight:700;font-size:14px;">${esc(n.title)}</div><span style="font-size:11px;color:var(--muted);">${esc(n.time)}</span></div><div style="font-size:13px;color:var(--muted);">${esc(n.body)}</div></div>`).join(''))}
      </div></div>`;
  }

  function renderModal() {
    if (state.zoomImg && state.zoomImg.url) {
      return `<div class="img-lightbox" id="img-lb-bg">
        <div style="width:100%;max-width:420px;display:flex;justify-content:space-between;align-items:center;color:#fff;margin-bottom:8px;">
          <strong style="font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-right:10px;">${esc(state.zoomImg.name || 'পণ্যের ছবি')}</strong>
          <button class="icon-circle-btn" id="btn-lb-close">✕</button>
        </div>
        <img src="${esc(state.zoomImg.url)}" id="img-lb-pic" alt="Product">
        <div style="color:rgba(255,255,255,0.72);font-size:11.5px;margin-top:8px;">💡 ছবিতে চেপে ধরে রাখলে সরাসরি ক্লিপবোর্ডে কপি হবে</div>
        <div class="img-lb-actions">
          ${state.zoomImg.pid > 0 ? `<button class="btn-send-sm soft" id="btn-lb-edit-prod" style="flex:1;height:44px;background:rgba(255,255,255,0.16);color:#fff;border-color:rgba(255,255,255,0.28);">✏️ পণ্য এডিট করুন</button>` : ''}
          <button class="btn-primary-full" id="btn-lb-save" style="flex:1;height:44px;">⬇️ ছবি সেভ করুন</button>
        </div>
      </div>`;
    }
    if (!state.modal) return '';

    if (state.modal === 'track_eye' && state.trackEyeData) {
      const td = state.trackEyeData;
      return `<div class="sheet-backdrop"><div class="sheet-box" style="text-align:center;">
        <div class="sheet-head"><div class="sheet-title">📦 কুরিয়ার ট্র্যাকিং ও প্যাকিং</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        <div style="font-size:13px;color:var(--muted);margin-bottom:6px;">অর্ডার #${td.id} · ${esc((td.prov || '').toUpperCase())}</div>
        <div style="font-size:34px;font-weight:900;letter-spacing:1.2px;color:#059669;background:rgba(16,185,129,0.12);padding:18px 12px;border-radius:16px;margin-bottom:14px;word-break:break-all;">${esc(td.cid)}</div>
        <div style="text-align:left;background:var(--card-soft);border-radius:12px;padding:12px;margin-bottom:12px;">
          <div class="line-row" style="padding:2px 0 8px;"><span><strong>✅ প্যাকিং সম্পন্ন (Packed)</strong><div style="font-size:11px;color:var(--muted);font-weight:400;">টগল করলেই সাথে সাথে সেভ হবে</div></span>${swHtml('eye-packed-sw', !!td.packed)}</div>
          <input class="input" id="eye-packing-note" value="${esc(td.pnote || '')}" placeholder="প্যাকিং নোট (লিখলেই অটো সেভ হবে)...">
        </div>
        <div class="grid-2">
          <button class="btn-send-sm soft" id="btn-eye-copy" style="height:42px;">📋 কপি করুন</button>
          <button class="btn-primary-full" data-open-track="${esc(td.url || '')}" style="height:42px;">ট্র্যাকিং পেজ ↗</button>
        </div>
      </div></div>`;
    }

    if (state.modal === 'quick_view' && state.quickViewOrder) {
      const q = state.quickViewOrder;
      const canEdit = state.boot && state.boot.user && state.boot.user.can_edit;
      const qf = q.fraud || {};
      const qSf = qf.steadfast_rate !== null && qf.steadfast_rate !== undefined ? qf.steadfast_rate : (qf.success_rate ?? null);
      const qBd = qf.total_parcels > 0 ? (qf.bdcourier_rate ?? qf.success_rate) : null;
      const qSc = q.status_color || { bg: '#2563eb', fg: '#fff' };
      const qSfCol = qSf === null ? 'var(--muted)' : (qSf >= 80 ? '#10b981' : (qSf >= 60 ? '#f59e0b' : '#ef4444'));
      const qBdCol = qBd === null ? 'var(--muted)' : (qBd >= 80 ? '#10b981' : (qBd >= 60 ? '#f59e0b' : '#ef4444'));
      let waNum = String(q.phone || '').replace(/\D+/g, '');
      if (waNum.startsWith('01') && waNum.length === 11) waNum = '88' + waNum;
      return `<div class="sheet-backdrop"><div class="sheet-box" style="max-height:92vh;">
        <div class="qv-hero-strip">
          <div class="qv-hero-top">
            <div style="display:flex;align-items:center;gap:8px;">
              <strong style="font-size:17px;">#${q.id}</strong>
              <span class="qv-status-pill" style="background:${esc(qSc.bg)};color:${esc(qSc.fg)};">${esc(q.status_label)}</span>
            </div>
            <button class="sheet-close" id="btn-close-modal" style="background:rgba(255,255,255,0.2);color:#fff;">✕</button>
          </div>
          <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:8px;">
            <div>
              <div style="font-size:15px;font-weight:800;">${esc(q.customer_name)}</div>
              <div style="font-size:11.5px;opacity:0.86;margin-top:2px;">🕒 ${esc(q.time_ago)} · 🌐 ${esc(q.origin || 'Website')}</div>
            </div>
            <div style="font-size:20px;font-weight:900;">${fmtTk(q.total)}</div>
          </div>
        </div>

        <div class="qv-sec">
          <div style="font-size:13px;font-weight:700;margin-bottom:4px;">📱 ${esc(q.phone || 'ফোন নেই')} ${q.repeat_count > 0 ? `<span class="oc-repeat-badge">🔁 রিপিট (${q.repeat_count})</span>` : ''}</div>
          <div style="font-size:12.5px;color:var(--muted);line-height:1.45;">📍 ${esc(q.address || 'ঠিকানা নেই')}</div>
          ${q.customer_note ? `<div class="oc-cust-note" style="margin-top:7px;">💬 ${esc(q.customer_note)}</div>` : ''}
          ${q.note ? `<div class="oc-cust-note" style="margin-top:5px;border-left-color:#3b82f6;">📝 ${esc(q.note)}</div>` : ''}
          <div class="qv-act-grid">
            <a class="qv-act-btn" href="tel:${esc(q.phone || '')}"><span style="font-size:16px;">📞</span>কল</a>
            ${waNum ? `<button type="button" class="qv-act-btn green" data-open-track="https://wa.me/${esc(waNum)}"><span style="font-size:16px;">💬</span>WA</button>` : `<span class="qv-act-btn" style="opacity:0.4;">💬 WA</span>`}
            <button type="button" class="qv-act-btn" id="btn-qv-copy"><span style="font-size:16px;">📋</span>কপি</button>
            ${canEdit ? `<button type="button" class="qv-act-btn ${q.pixel_sent ? 'green' : 'blue'}" id="btn-qv-pixel"><span style="font-size:16px;">📣</span>${q.pixel_sent ? 'Pixel ✓' : 'Pixel'}</button>` : `<span class="qv-act-btn">${q.pixel_sent ? '📣 ✓' : '📣'}</span>`}
          </div>
        </div>

        <div class="qv-sec">
          <div style="font-size:12px;font-weight:800;color:var(--muted);margin-bottom:4px;">📦 পণ্যসমূহ (${(q.items || []).length}টি)</div>
          ${(q.items || []).map(it => `
            <div class="qv-prod-row">
              ${it.image ? `<img src="${esc(it.image)}" style="width:48px;height:48px;border-radius:10px;object-fit:cover;flex-shrink:0;border:1px solid var(--border);">` : `<div style="width:48px;height:48px;border-radius:10px;background:var(--card);display:flex;align-items:center;justify-content:center;flex-shrink:0;">📦</div>`}
              <div style="flex:1;min-width:0;">
                <div style="font-size:13px;font-weight:700;line-height:1.3;">${esc(it.name)}</div>
                <div style="font-size:11.5px;color:var(--muted);margin-top:2px;">${it.variation ? `[${esc(it.variation)}] · ` : ''}×${it.qty}${it.unit_price ? ` (${fmtTk(it.unit_price)})` : ''}</div>
              </div>
              ${it.total ? `<strong style="font-size:13.5px;color:var(--accent);">${fmtTk(it.total)}</strong>` : ''}
            </div>`).join('')}
        </div>

        <div class="qv-sec">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;">
            <span style="font-size:12px;font-weight:800;">🛡️ কুইক কুরিয়ার চেক</span>
            <div style="display:flex;gap:5px;">
              <button class="btn-send-sm soft" data-qv-fraud="steadfast" style="font-size:11px;padding:4px 8px;">↻ Steadfast</button>
              <button class="btn-send-sm soft" data-qv-fraud="bdcourier" style="font-size:11px;padding:4px 8px;">↻ BD Courier</button>
            </div>
          </div>
          <div class="fraud-pro-grid" style="margin-bottom:0;">
            <div style="background:var(--card);border:1px solid var(--border);border-radius:10px;padding:8px 10px;">
              <div class="fpt-lbl">Steadfast</div>
              <div style="font-size:17px;font-weight:800;color:${qSfCol};">${qSf !== null ? qSf + '%' : '—'}</div>
              <div class="fpt-sub">${qSf !== null ? esc(qf.steadfast_range || 'চেক সম্পন্ন') : 'ট্যাপ করুন'}</div>
            </div>
            <div style="background:var(--card);border:1px solid var(--border);border-radius:10px;padding:8px 10px;">
              <div class="fpt-lbl">BD Courier</div>
              <div style="font-size:17px;font-weight:800;color:${qBdCol};">${qBd !== null ? qBd + '%' : '—'}</div>
              <div class="fpt-sub">${qBd !== null ? `${qf.delivered}/${qf.total_parcels} ডেলিভারি` : 'ট্যাপ করুন'}</div>
            </div>
          </div>
        </div>

        <button class="btn-primary-full" id="btn-qv-open-detail">সম্পূর্ণ অর্ডার ডিটেইলস ও কন্ট্রোল →</button>
      </div></div>`;
    }

    if (state.modal === 'status_picker' || state.modal === 'bulk_status') {
      const isBulk = state.modal === 'bulk_status';
      return `<div class="sheet-backdrop"><div class="sheet-box">
        <div class="sheet-head"><div class="sheet-title">${isBulk ? `${state.selectedIds.length}টি অর্ডারের স্ট্যাটাস পরিবর্তন` : `অর্ডার #${state.targetOrderId} — স্ট্যাটাস`}</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        ${(state.boot.statuses || []).map(st => `<div class="line-row" style="cursor:pointer;padding:11px 4px;" data-set-status="${esc(st.slug)}"><span style="font-weight:600;">${esc(st.label)}</span><span>›</span></div>`).join('')}
      </div></div>`;
    }

    if (state.modal === 'courier_picker' && state.targetOrderId) {
      const list = (state.boot.couriers && state.boot.couriers.length) ? state.boot.couriers : [{ key: 'steadfast', label: 'Steadfast' }, { key: 'pathao', label: 'Pathao' }, { key: 'redx', label: 'RedX' }];
      return `<div class="sheet-backdrop"><div class="sheet-box">
        <div class="sheet-head"><div class="sheet-title">🚚 কুরিয়ার সিলেক্ট (#${state.targetOrderId})</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        ${list.map(c => `<button class="btn-primary-full" style="margin-bottom:10px;width:100%;" data-send-via="${esc(c.key)}">${esc(c.label)}-এ পাঠান →</button>`).join('')}
      </div></div>`;
    }

    if (state.modal === 'detail_menu' && state.detailOrder) {
      const o = state.detailOrder, isB = o.fraud && o.fraud.blocked;
      return `<div class="sheet-backdrop"><div class="sheet-box"><div class="sheet-head"><div class="sheet-title">অর্ডার #${o.id}</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        <div class="line-row" style="cursor:pointer;" id="act-edit-order"><span>✏️ অর্ডার এডিট করুন</span><span>›</span></div>
        <div class="line-row" style="cursor:pointer;" id="act-toggle-block"><span>${isB ? '✅ আনব্লক করুন' : '🚫 কাস্টমার ব্লক করুন'}</span><span>›</span></div>
        ${o.has_courier ? `<div class="line-row" style="cursor:pointer;color:#ef4444;" id="act-reset-courier"><span>↺ কুরিয়ার তথ্য রিসেট</span><span>›</span></div>` : ''}
        <div class="line-row" style="cursor:pointer;color:#ef4444;" id="act-trash-order"><span>🗑️ ট্র্যাশে পাঠান</span><span>›</span></div>
      </div></div>`;
    }

    if (state.modal === 'wa_templates' && state.detailOrder) {
      const o = state.detailOrder;
      const sentMap = o.wa_sent || {};
      const tpls = buildWaTemplates(o);
      return `<div class="sheet-backdrop"><div class="sheet-box" style="max-height:92vh;">
        <div class="sheet-head"><div class="sheet-title">💬 WhatsApp কুইক মেসেজ (#${o.id})</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        <div style="font-size:12px;color:var(--muted);margin-bottom:10px;">যেকোনো টেমপ্লেটে ট্যাপ করলে মেসেজসহ সরাসরি WhatsApp ওপেন হবে। পাঠানো মেসেজে <strong>✓</strong> চিহ্ন থাকবে।</div>
        ${tpls.map(t => {
          const isSent = !!sentMap[t.key];
          return `<div class="wa-tpl-card ${isSent ? 'sent' : ''}" data-send-wa-tpl="${esc(t.key)}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
              <strong style="font-size:13.5px;">${esc(t.title)}</strong>
              ${isSent ? `<span class="wa-sent-pill">✓ পাঠানো হয়েছে</span>` : `<span style="font-size:11.5px;color:var(--accent);font-weight:700;">পাঠান ↗</span>`}
            </div>
            <div style="font-size:12px;color:var(--muted);white-space:pre-line;line-height:1.4;">${esc(t.text)}</div>
          </div>`;
        }).join('')}
        <button class="btn-send-sm soft" data-send-wa-tpl="blank" style="width:100%;height:42px;margin-top:4px;">💬 খালি চ্যাট ওপেন করুন ↗</button>
      </div></div>`;
    }

    if (state.modal === 'new_order' || state.modal === 'edit_order') {
      const isEdit = state.modal === 'edit_order';
      const f = state.formDraft || { customer_name: '', phone: '', address: '', shipping: Number(state.appSettings.defaultShipDhaka || 70), discount: 0, note: '', status: 'pending', items: [] };
      const sub = (f.items || []).reduce((s, it) => s + (Number(it.unit_price) || 0) * (Number(it.qty) || 1), 0);
      const grand = Math.max(0, sub + (Number(f.shipping) || 0) - (Number(f.discount) || 0));
      const fr = state.formFraudRes;
      const showAiPasteOnly = !isEdit && state.newOrderMode === 'ai' && state.aiStep === 1;

      return `<div class="sheet-backdrop"><div class="sheet-box" style="max-height:95vh;">
        <div class="sheet-head"><div class="sheet-title">${isEdit ? '✏️ অর্ডার এডিট #' + f.id : '✨ AI Assist — মেসেজ থেকে অর্ডার'}</div><button class="sheet-close" id="btn-close-modal">✕</button></div>

        ${!isEdit ? `<div style="display:flex;gap:6px;margin-bottom:12px;">
          <button class="filter-tab ${state.newOrderMode === 'ai' ? 'active' : ''}" data-nmode="ai" style="border:1px solid var(--border);flex:1;">✨ AI মেসেজ</button>
          <button class="filter-tab ${state.newOrderMode === 'manual' ? 'active' : ''}" data-nmode="manual" style="border:1px solid var(--border);flex:1;">✍️ ম্যানুয়াল</button>
        </div>` : ''}

        ${showAiPasteOnly ? `
          <div class="field">
            <label>কাস্টমারের মেসেজ পেস্ট করুন (Facebook / WhatsApp / Messenger)</label>
            <textarea class="textarea" id="ai-msg-input" rows="6" placeholder="যেমন:\nরুমানা আক্তার\n01712345678\nবাসা মিরপুর ১০, রোড ৫, ঢাকা\nপণ্য ২ পিস...">${esc(f.raw_message || '')}</textarea>
          </div>
          <button class="btn-primary-full" id="btn-ai-parse" style="margin-bottom:8px;">✨ মেসেজ থেকে অর্ডার বের করুন →</button>
          <div style="font-size:11.5px;color:var(--muted);text-align:center;">১ম ধাপে সাথে সাথে ফর্ম ভরবে, ২য় ধাপে Real AI (Gemini/GPT/Claude) পণ্য ও দাম মিলিয়ে দেবে।</div>
        ` : `
          ${state.aiBannerMsg ? `<div class="ai-status-banner ${state.aiBannerDone ? 'done' : ''}" style="flex-direction:column;align-items:flex-start;gap:6px;"><div style="display:flex;align-items:center;gap:6px;">${!state.aiBannerDone && !state.aiCanRetry ? '<span class="ai-spin"></span>' : ''}<span>${esc(state.aiBannerMsg)}</span></div>${state.aiCanRetry ? `<button type="button" class="btn-send-sm" id="btn-ai-retry" style="padding:5px 12px;font-size:12px;">↻ আবার AI দিয়ে চেষ্টা করুন (Retry)</button>` : ''}</div>` : ''}
          ${state.aiHasUnmatched ? `<div class="ai-warn-banner">• কিছু পণ্য নিশ্চিতভাবে মেলানো যায়নি — লাল চিহ্নিত লাইনে পণ্যটা বেছে নিন।</div>` : ''}

          <div style="font-size:12.5px;font-weight:700;color:var(--text);border-bottom:1px solid var(--border);padding-bottom:4px;margin-bottom:8px;">কাস্টমার</div>
          <div class="field"><label>নাম</label><input class="input" id="f-name" placeholder="কাস্টমারের নাম" value="${esc(f.customer_name)}"></div>
          <div class="field">
            <label>ফোন নম্বর *</label>
            <div style="display:flex;gap:6px;">
              <input class="input" id="f-phone" placeholder="017XXXXXXXX" value="${esc(f.phone)}" style="flex:1;">
              <button type="button" class="btn-send-sm soft" id="btn-form-fraud" style="padding:0 12px;white-space:nowrap;">🛡️ চেক ▾</button>
            </div>
            ${state.formFraudMenuOpen ? `<div style="display:flex;gap:6px;margin-top:6px;">
              <button type="button" class="btn-send-sm" data-form-fraud-src="steadfast" style="flex:1;height:36px;">↻ Steadfast চেক</button>
              <button type="button" class="btn-send-sm green" data-form-fraud-src="bdcourier" style="flex:1;height:36px;">↻ BD Courier চেক</button>
            </div>` : ''}
          </div>
          ${fr ? `<div style="margin:-4px 0 8px;padding:8px 10px;border-radius:10px;font-size:12px;background:${fr.risk === 'danger' ? '#fee2e2' : 'var(--card-soft)'};color:${fr.risk === 'danger' ? '#b91c1c' : 'var(--text)'};">
            ${fr.blocked ? '🚫 <strong>ব্লকড!</strong> · ' : ''}
            <strong>Steadfast:</strong> ${fr.steadfast_rate !== null && fr.steadfast_rate !== undefined ? `${fr.steadfast_rate}% (${esc(fr.steadfast_range || '—')})` : '—'}
            ${fr.total_parcels > 0 ? ` · <strong>BD Courier:</strong> ${fr.bdcourier_rate ?? fr.success_rate}% (${fr.delivered}/${fr.total_parcels})` : ''}
          </div>` : ''}
          <div class="field"><label>ঠিকানা *</label><textarea class="textarea" id="f-address" rows="2" placeholder="বাসা, রোড, এলাকা, থানা, জেলা">${esc(f.address)}</textarea></div>
          <div class="field"><label>নোট</label><textarea class="textarea" id="f-note" rows="2" placeholder="থানা/জেলা বা অ্যাডমিন নোট...">${esc(f.note || '')}</textarea></div>

          <div style="font-size:12.5px;font-weight:700;color:var(--text);border-bottom:1px solid var(--border);padding-bottom:4px;margin:10px 0 8px;">পণ্য</div>
          <div class="field">
            <input class="input" id="f-prod-ajax" placeholder="নাম বা SKU লিখে খুঁজুন..." value="${esc(state.ajaxProdQuery)}" autocomplete="off">
            <div id="ajax-suggest-box">${renderAjaxSuggestHtml()}</div>
          </div>
          ${(f.items || []).map((it, idx) => `
            <div class="ai-item-card ${!it.product_id ? 'unmatched' : ''}">
              ${it.raw_text ? `<div style="font-size:11px;color:var(--muted);margin-bottom:4px;">মেসেজে লেখা: “${esc(it.raw_text)}”</div>` : ''}
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
                ${it.image ? `<img src="${esc(it.image)}" style="width:36px;height:36px;border-radius:8px;object-fit:cover;flex-shrink:0;">` : ''}
                <strong style="font-size:13px;flex:1;">${esc(it.name || '— পণ্য বেছে নিন —')}</strong>
                <button class="btn-send-sm soft" style="color:#dc2626;padding:3px 8px;font-size:11.5px;" data-item-del="${idx}">বাদ দিন</button>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1.2fr;gap:8px;">
                <div><label style="font-size:10.5px;color:var(--muted);">পরিমাণ</label><div style="display:flex;gap:4px;align-items:center;"><button class="btn-send-sm soft" data-item-dec="${idx}">−</button><input class="input" type="number" data-item-qty="${idx}" value="${it.qty}" style="text-align:center;padding:6px;"><button class="btn-send-sm soft" data-item-inc="${idx}">＋</button></div></div>
                <div><label style="font-size:10.5px;color:var(--muted);">একক দাম (৳)</label><input class="input" type="number" data-item-price="${idx}" value="${it.unit_price || 0}" style="padding:6px 8px;"></div>
              </div>
            </div>`).join('')}
          <button type="button" id="btn-add-blank-item" style="background:none;border:none;color:var(--accent);font-weight:700;font-size:13px;padding:4px 0 10px;cursor:pointer;">+ পণ্য যোগ করুন</button>

          <div class="line-row" style="font-size:13.5px;"><span>পণ্যের দাম</span><strong id="f-sub-val">${fmtTk(sub)}</strong></div>
          <div class="grid-2" style="margin-top:6px;">
            <div class="field"><label>ডেলিভারি চার্জ (৳)</label><input class="input" type="number" id="f-shipping" value="${f.shipping || 0}"></div>
            <div class="field"><label>ছাড় (৳)</label><input class="input" type="number" id="f-discount" value="${f.discount || 0}"></div>
          </div>
          <div class="preset-row">
            <button class="preset-btn" data-ship-preset="${Number(state.appSettings.defaultShipDhaka || 70)}">ঢাকা ৳${Number(state.appSettings.defaultShipDhaka || 70)}</button>
            <button class="preset-btn" data-ship-preset="${Number(state.appSettings.defaultShipOutside || 120)}">বাইরে ৳${Number(state.appSettings.defaultShipOutside || 120)}</button>
            <button class="preset-btn" data-ship-preset="0">ফ্রি ৳0</button>
          </div>
          <div class="line-row" style="font-size:16px;font-weight:800;margin-bottom:10px;"><span>মোট (COD)</span><strong id="f-grand-val" style="color:var(--accent);">${fmtTk(grand)}</strong></div>

          ${!isEdit ? `
            <div style="border:1px solid var(--border);border-radius:12px;padding:10px 12px;margin-bottom:12px;">
              <div style="font-size:12.5px;font-weight:700;margin-bottom:8px;">তৈরি হওয়ার পর স্ট্যাটাস</div>
              <label style="display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:13px;cursor:pointer;"><input type="radio" name="f-ost" value="pending" ${(f.status || 'pending') === 'pending' ? 'checked' : ''}> Pending payment</label>
              <label style="display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:13px;cursor:pointer;"><input type="radio" name="f-ost" value="on-hold" ${f.status === 'on-hold' ? 'checked' : ''}> On hold (দেখে কনফার্ম করব)</label>
              <label style="display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:13px;cursor:pointer;"><input type="radio" name="f-ost" value="processing" ${f.status === 'processing' ? 'checked' : ''}> Processing (কনফার্ম অর্ডার)</label>
              <div style="font-size:11px;color:var(--muted);line-height:1.4;margin-top:4px;">কুরিয়ারে পাঠানো বা কনফার্ম — সব আপনি নিজে করবেন। On hold-এ স্টক কমে, Pending payment-এ কমে না (WooCommerce-এর নিয়ম)।</div>
            </div>` : ''}

          <div style="display:flex;gap:8px;">
            ${!isEdit && state.newOrderMode === 'ai' ? `<button class="btn-send-sm soft" id="btn-back-ai-msg" style="height:46px;padding:0 12px;">← মেসেজে ফিরে যান</button>` : ''}
            <button class="btn-primary-full" id="btn-submit-order" style="flex:1;">${isEdit ? 'সেভ করুন ✓' : `অর্ডার তৈরি করুন`}</button>
          </div>
        `}
      </div></div>`;
    }
    return '';
  }

  function renderAjaxSuggestHtml() {
    if (!state.ajaxProducts || state.ajaxProducts.length === 0) return '';
    const rows = [];
    for (const pr of state.ajaxProducts) {
      if (pr.type === 'variable' && Array.isArray(pr.variations) && pr.variations.length > 0) {
        for (const v of pr.variations) {
          rows.push(`<div class="suggest-item" data-pick-prod="${v.id}" data-pick-name="${esc(v.full_name)}" data-pick-price="${v.price}" data-pick-img="${esc(v.image || pr.image || '')}">
            ${(v.image || pr.image) ? `<img src="${esc(v.image || pr.image)}" style="width:44px;height:44px;border-radius:9px;object-fit:cover;">` : `<span>📦</span>`}
            <div style="flex:1;min-width:0;"><div style="font-size:13px;font-weight:600;">${esc(pr.name)} <span class="oc-var-pill">[${esc(v.label)}]</span></div><div style="font-size:11px;color:var(--muted);">স্টক: ${v.stock_quantity !== null ? v.stock_quantity : '∞'}</div></div>
            <strong style="color:var(--accent);">${fmtTk(v.price)} ＋</strong>
          </div>`);
        }
      } else {
        rows.push(`<div class="suggest-item" data-pick-prod="${pr.id}" data-pick-name="${esc(pr.name)}" data-pick-price="${pr.price}" data-pick-img="${esc(pr.image || '')}">
          ${pr.image ? `<img src="${esc(pr.image)}" style="width:44px;height:44px;border-radius:9px;object-fit:cover;">` : `<span>📦</span>`}
          <div style="flex:1;min-width:0;"><div style="font-size:13px;font-weight:600;">${esc(pr.name)}</div><div style="font-size:11px;color:var(--muted);">স্টক: ${pr.stock_quantity !== null ? pr.stock_quantity : '∞'}</div></div>
          <strong style="color:var(--accent);">${fmtTk(pr.price)} ＋</strong>
        </div>`);
      }
    }
    return `<div class="suggest-list">${rows.join('')}</div>`;
  }

  // ==================== SS AI CHAT CROSS-SELL & LIVE INBOX MODULE ====================

  function ssacBaseUrl(overrideUrl) {
    const raw = overrideUrl || state.chatSiteUrl || (state.boot && state.boot.site_url) || (state.session && state.session.siteUrl) || '';
    return normalizeSiteUrl(raw);
  }

  function ssacAdminName() {
    const u = (state.boot && state.boot.user) || {};
    return String(u.name || u.display_name || u.login || u.username || 'সাপোর্ট অ্যাডমিন').trim() || 'সাপোর্ট অ্যাডমিন';
  }

  async function ssacRequest(method, path, body = null, opts = {}) {
    const key = opts.key || state.chatKey;
    const base = ssacBaseUrl(opts.siteUrl);
    if (!base) throw new Error('স্টোর URL পাওয়া যায়নি।');
    if (!key) throw new Error('SS AI Chat Secret Code পাওয়া যায়নি।');

    const sep = path.includes('?') ? '&' : '?';
    const url = `${base}/wp-json/ssac/v1/app${path}${sep}_t=${Date.now()}`;
    const headers = {
      'X-SSAC-App-Key': key,
      'Authorization': 'Bearer ' + key,
      'Cache-Control': 'no-cache',
    };
    const bodyStr = body ? JSON.stringify(body) : '';
    if (!opts.silent) setBusy(true);

    try {
      let status = 0, ok = false, rawText = '', netErr = '';
      if (window.SSBPNative && window.SSBPNative.nativeHttp) {
        const reqId = 'ssac_' + (nativeHttpSeq++) + '_' + Date.now();
        const res = await new Promise((resolve) => {
          nativeHttpPending[reqId] = { resolve };
          setTimeout(() => {
            if (nativeHttpPending[reqId]) {
              delete nativeHttpPending[reqId];
              resolve({ ok: false, status: 0, body: '', error: 'সার্ভার থেকে উত্তর আসতে দেরি হচ্ছে।' });
            }
          }, 22000);
          window.SSBPNative.nativeHttp(reqId, method, url, JSON.stringify(headers), bodyStr);
        });
        status = Number(res.status || 0);
        ok = !!res.ok;
        rawText = String(res.body || '');
        netErr = String(res.error || '');
      } else {
        const fetchOpts = {
          method,
          cache: 'no-store',
          headers: body ? Object.assign({ 'Content-Type': 'application/json' }, headers) : headers,
          body: body ? bodyStr : undefined,
        };
        const r = await fetch(url, fetchOpts);
        status = r.status;
        ok = r.ok;
        rawText = await r.text();
      }

      let data = {};
      try { data = rawText ? JSON.parse(rawText) : {}; } catch (_) {}

      if (!ok) {
        if (status === 404) throw new Error('এই সাইটে SS AI Chat প্লাগইন ইনস্টল বা চালু নেই।');
        if (status === 401 || status === 403) throw new Error('Secret Code সঠিক নয় অথবা SS AI Chat-এ Mobile API চালু নেই।');
        if (status === 0) throw new Error(netErr || 'ইন্টারনেট বা সার্ভার সংযোগ ব্যর্থ হয়েছে।');
        throw new Error(data.message || `সার্ভার ত্রুটি (HTTP ${status})`);
      }
      return data;
    } finally {
      if (!opts.silent) setBusy(false);
    }
  }

  function ssacUpdateNavBadge() {
    const unread = Number((state.chatStats && state.chatStats.unread) || 0);
    const badge = document.getElementById('ssac-nav-badge');
    if (badge) {
      if (state.chatKey && unread > 0) {
        badge.textContent = unread > 99 ? '99+' : String(unread);
        badge.style.display = 'inline-flex';
      } else {
        badge.style.display = 'none';
      }
    }
  }

  async function ssacConnect(rawKey, rawSiteUrl) {
    const key = String(rawKey || '').trim();
    const siteOverride = rawSiteUrl ? normalizeSiteUrl(rawSiteUrl) : '';
    if (!key || !key.startsWith('ssac_')) {
      state.chatConnectErr = 'সঠিক Secret Code দিন (ssac_ দিয়ে শুরু হবে)।';
      render();
      return;
    }
    state.chatConnectErr = '';
    state.chatConnecting = true;
    render();
    try {
      const ping = await ssacRequest('GET', '/ping', null, { key, siteUrl: siteOverride });
      if (!ping || !ping.ok) throw new Error('ভেরিফিকেশন ব্যর্থ হয়েছে।');
      state.chatKey = key;
      state.chatSiteUrl = siteOverride || ssacBaseUrl('');
      state.chatMeta = {
        store: ping.store || (state.boot && state.boot.shop_name) || 'SS AI Chat',
        assistant_name: ping.assistant_name || 'AI Assistant',
        version: ping.version || '2.1.0',
        license_active: !!ping.license_active,
        license_status: ping.license_status || '',
        admin_timeout_minutes: Number(ping.admin_timeout_minutes || 2),
      };
      state.chatStats = ping.stats || state.chatStats;
      ssacWriteSecure('ssac_app_key', state.chatKey);
      ssacWriteSecure('ssac_site_url', state.chatSiteUrl);
      try { localStorage.setItem('ssac_chat_meta_v1', JSON.stringify(state.chatMeta)); } catch (_) {}
      state.chatShowConnectForm = false;
      state.chatConnecting = false;
      ssacSyncPushConfig();
      toast('SS AI Chat সফলভাবে কানেক্ট হয়েছে ✓');
      render();
      await ssacLoadSessions(false);
    } catch (e) {
      state.chatConnecting = false;
      state.chatConnectErr = e.message || 'কানেক্ট করা যায়নি।';
      render();
    }
  }

  function ssacSyncPushConfig(overrideToken) {
    if (!state.chatKey) return;
    const base = ssacBaseUrl('');
    const cp = state.chatPrefs || {};
    if (window.SSBPNative && window.SSBPNative.saveChatPushConfig && base) {
      window.SSBPNative.saveChatPushConfig(
        base,
        state.chatKey,
        cp.newMsgAlert !== false,
        cp.liveHelpAlarm !== false,
        cp.urgentRepeat !== false
      );
    }
    const tk = String(overrideToken || ((window.SSBPNative && window.SSBPNative.getFcmToken) ? window.SSBPNative.getFcmToken() : '') || '').trim();
    if (tk.length > 20 && base) {
      ssacRequest('POST', '/register-push', { fcm_token: tk, device: getDeviceName() }, { silent: true }).catch(() => {});
    }
  }

  function ssacDisconnect() {
    if (!confirm('SS AI Chat ডিসকানেক্ট করবেন? আপনার SS Business Pro অর্ডার ও অন্য সব ফিচার আগের মতোই চালু থাকবে।')) return;
    ssacDeleteSecure('ssac_app_key');
    ssacDeleteSecure('ssac_site_url');
    if (window.SSBPNative && window.SSBPNative.clearChatPushConfig) window.SSBPNative.clearChatPushConfig();
    try { localStorage.removeItem('ssac_chat_meta_v1'); } catch (_) {}
    state.chatKey = '';
    state.chatSiteUrl = '';
    state.chatMeta = null;
    state.chatSessions = [];
    state.chatSessionsSig = '';
    state.chatKnownUnreadMap = {};
    state.chatKnownHelpMap = {};
    state.chatBaselineReady = false;
    state.chatShowSettings = false;
    state.chatStats = { total_chats: 0, total_orders: 0, needs_human: 0, unread: 0 };
    state.chatActiveSession = null;
    state.chatMessages = [];
    state.chatLastMsgId = 0;
    state.chatSeenIds = {};
    state.chatShowConnectForm = false;
    state.chatConnectErr = '';
    ssacUpdateNavBadge();
    toast('SS AI Chat ডিসকানেক্ট হয়েছে');
    render();
  }

  function ssacFireAlert(title, body, urgent = false) {
    if (state.chatSoundMode === 'silent') return;
    if (window.SSBPNative && window.SSBPNative.triggerChatAlert) {
      window.SSBPNative.triggerChatAlert(title, body, !!urgent);
    } else {
      toast(`${title} — ${body}`);
    }
  }

  function ssacSafeParseResponse(data) {
    // Forward-compatible guard: never crashes even if future SS AI Chat plugin updates rename/add fields
    if (!data || typeof data !== 'object') return { ok: false, sessions: [], messages: [], stats: {} };
    const st = data.stats && typeof data.stats === 'object' ? data.stats : {};
    return {
      ok: !!data.ok,
      stats: {
        total_chats: Number(st.total_chats ?? st.total ?? 0),
        total_orders: Number(st.total_orders ?? st.orders ?? 0),
        needs_human: Number(st.needs_human ?? st.human ?? 0),
        unread: Number(st.unread ?? 0),
      },
      sessions: Array.isArray(data.sessions) ? data.sessions.map(s => ({
        id: Number(s && s.id || 0),
        visitor_name: String((s && (s.visitor_name || s.name)) || `ভিজিটর #${(s && s.id) || ''}`),
        visitor_phone: String((s && (s.visitor_phone || s.phone)) || ''),
        visitor_device: String((s && s.visitor_device) || ''),
        visitor_note: String((s && s.visitor_note) || ''),
        visitor_ip: String((s && s.visitor_ip) || ''),
        visit_count: Number((s && s.visit_count) || 1),
        last_product_id: Number((s && s.last_product_id) || 0),
        last_product_title: String((s && s.last_product_title) || ''),
        last_product_image: String((s && s.last_product_image) || ''),
        last_product_url: String((s && s.last_product_url) || ''),
        last_page_url: String((s && s.last_page_url) || ''),
        mode: (s && s.mode === 'human') ? 'human' : 'ai',
        needs_human: !!(s && s.needs_human),
        unread_admin: Number((s && (s.unread_admin ?? s.unread)) || 0),
        order_id: Number((s && s.order_id) || 0),
        assigned_admin_name: String((s && s.assigned_admin_name) || ''),
        preview: String((s && (s.preview || s.last_message_preview)) || ''),
        online: !!(s && s.online),
        time_ago: String((s && s.time_ago) || ''),
      })).filter(s => s.id > 0) : [],
      messages: Array.isArray(data.messages) ? data.messages : [],
      session: data.session && typeof data.session === 'object' ? data.session : null,
      raw: data,
    };
  }

  function ssacCheckIncomingAlerts(sessions) {
    const newUnreadMap = {};
    const newHelpMap = {};
    const list = Array.isArray(sessions) ? sessions : [];

    for (const s of list) {
      const sid = String(s.id || '');
      if (!sid) continue;
      const unread = Number(s.unread_admin || 0);
      const help = !!s.needs_human;
      newUnreadMap[sid] = unread;
      newHelpMap[sid] = help;

      if (state.chatBaselineReady) {
        const prevUnread = Number(state.chatKnownUnreadMap[sid] || 0);
        const prevHelp = !!state.chatKnownHelpMap[sid];
        const cname = s.visitor_name || `ভিজিটর #${sid}`;
        const prevTxt = s.preview || 'নতুন মেসেজ পাঠিয়েছেন';
        const isViewingSame = state.nav === 'chat' && state.chatActiveSession && String(state.chatActiveSession.id) === sid;

        // 1. Live support / needs_human alarm (loud repeat!)
        if (help && !prevHelp && state.chatPrefs.liveHelpAlarm) {
          ssacFireAlert(`🆘 লাইভ সাপোর্ট চান — ${cname}`, prevTxt, !!state.chatPrefs.urgentRepeat);
        }
        // 2. New customer message alert (unique loud chime!)
        else if (unread > prevUnread && state.chatPrefs.newMsgAlert) {
          if (!isViewingSame || state.chatPrefs.soundInActiveChat) {
            ssacFireAlert(`💬 নতুন চ্যাট মেসেজ — ${cname}`, prevTxt, false);
          }
        }
      }
    }

    state.chatKnownUnreadMap = newUnreadMap;
    state.chatKnownHelpMap = newHelpMap;
    state.chatBaselineReady = true;
  }

  function ssacSaveMsgCache(sid, msgs) {
    if (!sid || !Array.isArray(msgs)) return;
    try {
      const cache = state.chatMsgCache || {};
      cache[String(sid)] = msgs.slice(-60);
      const keys = Object.keys(cache);
      if (keys.length > 25) {
        keys.slice(0, keys.length - 25).forEach(k => delete cache[k]);
      }
      state.chatMsgCache = cache;
      localStorage.setItem('ssac_msg_cache_v1', JSON.stringify(cache));
    } catch (_) {}
  }

  function ssacOpenImageLightbox(url) {
    if (!url) return;
    const old = document.getElementById('ssac-chat-lb');
    if (old) old.remove();
    const ov = document.createElement('div');
    ov.id = 'ssac-chat-lb';
    ov.className = 'img-lightbox';
    ov.innerHTML = `<img src="${esc(url)}" alt="Photo">
      <div class="img-lb-actions">
        <button type="button" class="btn-primary-full" id="ssac-lb-copy" style="height:40px;font-size:12.5px;">📋 কপি</button>
        <button type="button" class="btn-send-sm" id="ssac-lb-save" style="height:40px;flex:1;background:#059669;font-size:12.5px;">⬇️ সেভ</button>
        <button type="button" class="btn-send-sm soft" id="ssac-lb-close" style="height:40px;padding:0 14px;font-size:14px;">✕</button>
      </div>`;
    ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
    document.body.appendChild(ov);
    const cp = document.getElementById('ssac-lb-copy');
    const sv = document.getElementById('ssac-lb-save');
    const cl = document.getElementById('ssac-lb-close');
    if (cl) cl.onclick = () => ov.remove();
    if (cp) cp.onclick = () => {
      if (window.SSBPNative && window.SSBPNative.copyImageToClipboard) window.SSBPNative.copyImageToClipboard(url);
      else if (window.SSBPNative && window.SSBPNative.copyText) { window.SSBPNative.copyText(url); toast('লিংক কপি হয়েছে ✓'); }
    };
    if (sv) sv.onclick = () => {
      if (window.SSBPNative && window.SSBPNative.downloadImage) window.SSBPNative.downloadImage(url, 'SSAC-Photo.jpg');
      else window.open(url, '_blank');
    };
  }

  function ssacClearPendingImage() {
    state.chatPendingImgBase64 = '';
    state.chatPendingImgMime = '';
    state.chatPendingImgName = '';
    state.chatPendingImgUrl = '';
    state.chatPendingImgPreview = '';
    const bar = document.getElementById('ssac-img-prev-bar');
    if (bar) bar.style.display = 'none';
  }

  function ssacShowPendingImage(previewSrc, label) {
    const bar = document.getElementById('ssac-img-prev-bar');
    const th = document.getElementById('ssac-img-prev-thumb');
    const lb = document.getElementById('ssac-img-prev-lbl');
    if (th) th.src = previewSrc || '';
    if (lb) lb.textContent = label || '🖼️ ছবি পাঠানোর জন্য প্রস্তুত';
    if (bar) bar.style.display = 'flex';
  }

  function ssacCompressFileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = (ev) => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const maxSide = 1080;
          let w = img.width, h = img.height;
          if (w > maxSide || h > maxSide) {
            if (w > h) { h = Math.round(h * (maxSide / w)); w = maxSide; }
            else { w = Math.round(w * (maxSide / h)); h = maxSide; }
          }
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          const dataUrl = c.toDataURL('image/jpeg', 0.82);
          const b64 = dataUrl.split(',')[1] || '';
          resolve({ base64: b64, dataUrl, mime: 'image/jpeg', name: (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg' });
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function ssacUploadImageBase64(sid, base64Data, fileName, mimeType, caption, adminName) {
    const key = state.chatKey;
    const base = ssacBaseUrl('');
    if (!base || !key) throw new Error('কানেকশন পাওয়া যায়নি।');
    const url = `${base}/wp-json/ssac/v1/app/sessions/${Number(sid)}/image?_t=${Date.now()}`;
    const headers = { 'X-SSAC-App-Key': key, 'Authorization': 'Bearer ' + key };

    if (window.SSBPNative && window.SSBPNative.nativeHttpUploadBase64) {
      const reqId = 'ssac_up_' + (nativeHttpSeq++) + '_' + Date.now();
      const extra = JSON.stringify({ caption: caption || '', admin_name: adminName || '' });
      const res = await new Promise((resolve) => {
        nativeHttpPending[reqId] = { resolve };
        setTimeout(() => {
          if (nativeHttpPending[reqId]) {
            delete nativeHttpPending[reqId];
            resolve({ ok: false, status: 0, body: '', error: 'ছবি আপলোডে সময় বেশি লাগছে।' });
          }
        }, 28000);
        window.SSBPNative.nativeHttpUploadBase64(reqId, url, JSON.stringify(headers), 'image', fileName || 'photo.jpg', mimeType || 'image/jpeg', base64Data, extra);
      });
      let data = {};
      try { data = res.body ? JSON.parse(res.body) : {}; } catch (_) {}
      if (!res.ok) throw new Error(data.message || res.error || `ছবি আপলোড ব্যর্থ (HTTP ${res.status || 0})`);
      return data;
    }

    // Browser preview fallback
    const bin = atob(base64Data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const fd = new FormData();
    fd.append('image', new Blob([bytes], { type: mimeType || 'image/jpeg' }), fileName || 'photo.jpg');
    fd.append('caption', caption || '');
    fd.append('admin_name', adminName || '');
    const r = await fetch(url, { method: 'POST', headers, body: fd });
    const d = await r.json();
    if (!r.ok || !d.ok) throw new Error(d.message || 'ছবি আপলোড ব্যর্থ');
    return d;
  }

  function ssacUpdateBulkBarDom() {
    const ids = Object.keys(state.chatSelectedIds || {}).filter(k => state.chatSelectedIds[k]);
    const delBtn = document.getElementById('btn-ssac-bulk-del');
    const allChk = document.getElementById('ssac-select-all');
    if (delBtn) {
      if (ids.length > 0) {
        delBtn.style.display = 'inline-flex';
        delBtn.textContent = `🗑️ মুছুন (${ids.length})`;
      } else {
        delBtn.style.display = 'none';
      }
    }
    if (allChk) {
      allChk.checked = (state.chatSessions || []).length > 0 && ids.length === state.chatSessions.length;
    }
  }

  async function ssacBulkDeleteSelected() {
    const ids = Object.keys(state.chatSelectedIds || {}).filter(k => state.chatSelectedIds[k]).map(Number).filter(n => n > 0);
    if (!ids.length) return;
    if (!confirm(`সিলেক্ট করা ${ids.length}টি চ্যাট স্থায়ীভাবে মুছে ফেলবেন?`)) return;
    try {
      const res = await ssacRequest('POST', '/sessions/bulk-delete', { ids }, { silent: true });
      if (res && res.ok) {
        ids.forEach(id => {
          delete state.chatSelectedIds[id];
          if (state.chatMsgCache) delete state.chatMsgCache[String(id)];
        });
        state.chatSessions = (state.chatSessions || []).filter(s => !ids.includes(Number(s.id)));
        state.chatSessionsSig = '';
        ssacUpdateInboxDomInPlace();
        ssacUpdateBulkBarDom();
        toast(`${ids.length}টি চ্যাট মুছে ফেলা হয়েছে ✓`);
        ssacLoadSessions(true);
      } else {
        toast((res && res.message) || 'বাল্ক ডিলিট ব্যর্থ হয়েছে');
      }
    } catch (e) {
      toast(e.message || 'বাল্ক ডিলিটের জন্য SS AI Chat v3.1+ প্রয়োজন');
    }
  }

  async function ssacEditActiveVisitor() {
    if (!state.chatActiveSession) return;
    const s = state.chatActiveSession;
    const nextName = prompt('কাস্টমারের নাম লিখুন:', s.visitor_name || '');
    if (nextName === null) return;
    const nextNote = prompt('কাস্টমার সম্পর্কে ছোট নোট (যেমন: লাল ব্যাগ চায় / VIP):', s.visitor_note || '');
    if (nextNote === null) return;
    const cleanName = nextName.trim();
    const cleanNote = nextNote.trim();
    try {
      const res = await ssacRequest('POST', `/sessions/${Number(s.id)}/visitor`, {
        visitor_name: cleanName,
        visitor_note: cleanNote,
      }, { silent: true });
      if (res && res.ok) {
        s.visitor_name = cleanName || `ভিজিটর #${s.id}`;
        s.visitor_note = cleanNote;
        const nameEl = document.getElementById('ssac-hdr-name');
        const noteEl = document.getElementById('ssac-hdr-note');
        if (nameEl) nameEl.textContent = s.visitor_name;
        if (noteEl) {
          if (cleanNote) { noteEl.textContent = `📝 ${cleanNote}`; noteEl.style.display = 'inline-block'; }
          else { noteEl.style.display = 'none'; }
        }
        state.chatSessionsSig = '';
        toast('কাস্টমারের তথ্য সেভ হয়েছে ✓');
      }
    } catch (e) {
      toast(e.message || 'সেভ করা যায়নি');
    }
  }

  function ssacUpdateInboxDomInPlace() {
    const st = state.chatStats || {};
    const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = String(val); };
    setTxt('ssac-stat-total', st.total_chats || 0);
    setTxt('ssac-stat-unread', st.unread || 0);
    setTxt('ssac-stat-help', st.needs_human || 0);
    setTxt('ssac-stat-orders', st.total_orders || 0);
    setTxt('ssac-fbtn-all', `সব (${st.total_chats || 0})`);
    setTxt('ssac-fbtn-human', `🆘 সাহায্য (${st.needs_human || 0})`);
    setTxt('ssac-fbtn-ordered', `🛒 অর্ডার (${st.total_orders || 0})`);
    const listWrap = document.getElementById('ssac-session-list-wrap');
    if (listWrap) {
      listWrap.innerHTML = renderChatSessionItemsHtml();
      bindChatSessionItemEvents();
      ssacUpdateBulkBarDom();
    }
  }

  async function ssacLoadSessions(silent = true) {
    if (!state.chatKey || state.licenseLocked) return;
    if (!silent) {
      state.chatLoading = true;
      if (state.nav === 'chat' && !state.chatActiveSession && !state.chatShowSettings) render();
    }
    try {
      const q = `?filter=${encodeURIComponent(state.chatFilter)}&s=${encodeURIComponent(state.chatSearch || '')}`;
      const rawRes = await ssacRequest('GET', `/sessions${q}`, null, { silent });
      const res = ssacSafeParseResponse(rawRes);
      if (res.ok) {
        const nextStats = res.stats;
        const nextSessions = res.sessions;

        // Trigger loud unique alarm ONLY when new customer message / live-help request arrives!
        ssacCheckIncomingAlerts(nextSessions);

        // Build compact signature so UI updates ONLY when something actually changed (ZERO flicker/refresh!)
        const sig = JSON.stringify({
          f: state.chatFilter,
          q: state.chatSearch,
          st: nextStats,
          rows: nextSessions.map(s => [
            s.id, s.visitor_name, s.visitor_phone, s.visitor_device, s.visitor_note,
            s.last_product_title, s.mode, s.needs_human ? 1 : 0,
            s.unread_admin, s.order_id, s.preview, s.online ? 1 : 0, s.time_ago
          ]),
        });
        const changed = (sig !== state.chatSessionsSig);
        state.chatStats = nextStats;
        state.chatSessions = nextSessions;
        state.chatSessionsSig = sig;
        state.chatLoading = false;
        ssacUpdateNavBadge();

        // Update DOM silently in-place ONLY when new activity actually occurred!
        if (state.nav === 'chat' && !state.chatActiveSession && !state.chatShowSettings) {
          if (!silent || changed) {
            if (document.getElementById('ssac-session-list-wrap')) ssacUpdateInboxDomInPlace();
            else render();
          }
        }
      }
    } catch (e) {
      state.chatLoading = false;
      if (!silent) { toast(e.message); if (state.nav === 'chat') render(); }
    }
  }

  function ssacFormatMessageHtml(m) {
    if (m.type === 'divider') {
      return `<div class="ssac-divider-pill">${esc(m.content || 'কাস্টমার নতুন চ্যাট শুরু করেছেন')}</div>`;
    }
    const sender = m.sender === 'admin' ? 'admin' : (m.sender === 'ai' ? 'ai' : 'customer');
    const who = sender === 'admin'
      ? `👤 ${esc(m.sender_name || 'অ্যাডমিন')}`
      : (sender === 'ai'
        ? `🤖 ${esc(m.sender_name || (state.chatMeta && state.chatMeta.assistant_name) || 'AI')}`
        : `👤 ${esc(m.sender_name || (state.chatActiveSession && state.chatActiveSession.visitor_name) || 'কাস্টমার')}`);
    const tLabel = m.time_label ? ` · ${esc(m.time_label)}` : '';
    const tickHtml = sender === 'admin'
      ? `<span class="ssac-mtick ${m._pending ? 'pending' : 'sent'}">${m._pending ? '⏳' : '✓✓'}</span>`
      : '';
    const prods = Array.isArray(m.products) ? m.products : [];
    const prodHtml = prods.length > 0 ? `<div class="ssac-prod-list">${prods.map(p => {
      const pUrl = p.url || '';
      const pImg = p.image || p.thumb || '';
      const pPrice = p.price_label || (p.price ? fmtTk(p.price) : '');
      return `<div class="ssac-prod-card" data-ssac-open-url="${esc(pUrl)}">
        ${pImg ? `<img class="ssac-prod-img" src="${esc(pImg)}" alt="">` : `<div class="ssac-prod-img">🛍️</div>`}
        <div class="ssac-prod-info">
          <div class="ssac-prod-name">${esc(p.name || 'পণ্য')}</div>
          ${pPrice ? `<div class="ssac-prod-price">${esc(pPrice)}</div>` : ''}
        </div>
        ${pUrl ? `<span style="font-size:13px;color:var(--muted);">↗</span>` : ''}
      </div>`;
    }).join('')}</div>` : '';

    const imgUrl = m.image_url || m._local_img || '';
    const rawTxt = String(m.content || '').trim();
    const isDefaultImgCap = !rawTxt || rawTxt === '🖼️ ছবি পাঠানো হয়েছে' || rawTxt === '📸 একটি ছবি পাঠিয়েছেন' || rawTxt === '📸 একটি পণ্যের ছবি পাঠিয়েছেন';
    const prefix = m.type === 'voice' ? '🎙️ ' : '';
    const bubBody = imgUrl
      ? `<img class="ssac-msg-img" src="${esc(imgUrl)}" data-ssac-zoom="${esc(imgUrl)}" alt="Photo">${!isDefaultImgCap ? `<div class="ssac-msg-cap">${esc(rawTxt)}</div>` : ''}`
      : `${prefix}${esc(rawTxt)}`;

    const midAttr = m._tmpId ? `data-ssac-tmp="${esc(m._tmpId)}"` : `data-ssac-mid="${m.id}"`;
    const canDel = !m._pending && (sender === 'admin' || sender === 'ai') && Number(m.id || 0) > 0;
    return `<div class="ssac-mrow ${sender}" ${midAttr}>
      <div class="ssac-mwho">${who}${tLabel}${tickHtml}${canDel ? `<button type="button" class="ssac-mdel-btn" data-ssac-del-msg="${m.id}" title="মেসেজ মুছুন">🗑️</button>` : ''}</div>
      <div class="ssac-mbub">${bubBody}</div>
      ${prodHtml}
    </div>`;
  }

  async function ssacOpenSession(sid) {
    const numSid = Number(sid);
    const found = (state.chatSessions || []).find(s => Number(s.id) === numSid);
    state.chatActiveSession = found ? Object.assign({}, found) : { id: numSid, visitor_name: `ভিজিটর #${numSid}`, mode: 'ai' };
    ssacClearPendingImage();

    // Instant 0ms render from local per-session cache (ZERO blank screen / loading flash!)
    const cached = (state.chatMsgCache && Array.isArray(state.chatMsgCache[String(numSid)])) ? state.chatMsgCache[String(numSid)] : [];
    state.chatMessages = cached.slice();
    state.chatSeenIds = {};
    state.chatLastMsgId = 0;
    for (const m of state.chatMessages) {
      const mid = Number(m.id || 0);
      if (mid > 0) {
        state.chatSeenIds[mid] = true;
        if (mid > state.chatLastMsgId) state.chatLastMsgId = mid;
      }
    }

    render();
    const th = document.getElementById('ssac-thread');
    if (th) th.scrollTop = th.scrollHeight;

    // Silently pull ONLY new messages (incremental when cached, else full once) with ZERO screen rebuild!
    await ssacPollMessages(cached.length > 0);
    // Clear unread locally on the inbox list without flicker
    if (found && found.unread_admin > 0) {
      found.unread_admin = 0;
      if (state.chatStats && state.chatStats.unread > 0) {
        state.chatStats.unread = Math.max(0, state.chatStats.unread - 1);
        ssacUpdateNavBadge();
      }
    }
  }

  function ssacCloseThread() {
    ssacClearPendingImage();
    state.chatActiveSession = null;
    state.chatMessages = [];
    state.chatLastMsgId = 0;
    state.chatSeenIds = {};
    render();
    ssacLoadSessions(true);
  }

  async function ssacPollMessages(incremental = true) {
    if (!state.chatKey || !state.chatActiveSession || state.nav !== 'chat') return;
    const sid = Number(state.chatActiveSession.id);
    const sinceId = incremental ? state.chatLastMsgId : 0;
    try {
      const res = await ssacRequest('GET', `/sessions/${sid}/messages?since_id=${sinceId}`, null, { silent: true });
      if (!res || !res.ok || !state.chatActiveSession || Number(state.chatActiveSession.id) !== sid) return;

      if (res.session) {
        const prevMode = state.chatActiveSession.mode;
        state.chatActiveSession = Object.assign({}, state.chatActiveSession, res.session);
        // Sync mode switch & header metadata silently in-place without rebuilding composer!
        if (prevMode !== state.chatActiveSession.mode) {
          ssacSyncModeToggleDom(state.chatActiveSession.mode);
        }
        const nameEl = document.getElementById('ssac-hdr-name');
        if (nameEl && res.session.visitor_name) nameEl.textContent = res.session.visitor_name;
      }

      if (Array.isArray(res.deleted_ids) && res.deleted_ids.length > 0) {
        const thDel = document.getElementById('ssac-thread');
        let removedAny = false;
        res.deleted_ids.forEach(did => {
          const prevLen = state.chatMessages.length;
          state.chatMessages = (state.chatMessages || []).filter(m => Number(m.id) !== Number(did));
          if (state.chatMessages.length !== prevLen) removedAny = true;
          if (thDel) {
            const node = thDel.querySelector(`[data-ssac-mid="${Number(did)}"]`);
            if (node) node.remove();
          }
        });
        if (removedAny) ssacSaveMsgCache(sid, state.chatMessages);
      }

      const incoming = Array.isArray(res.messages) ? res.messages : [];
      const added = [];
      for (const m of incoming) {
        const mid = Number(m.id || 0);
        if (mid > 0 && state.chatSeenIds[mid]) continue;
        if (mid > 0) {
          state.chatSeenIds[mid] = true;
          if (mid > state.chatLastMsgId) state.chatLastMsgId = mid;
        }
        state.chatMessages.push(m);
        added.push(m);
      }

      if (added.length > 0) {
        ssacSaveMsgCache(sid, state.chatMessages);
        // Play loud unique alert when customer sends a live message while this chat is open
        if (incremental) {
          const newCustMsgs = added.filter(m => m.sender === 'customer');
          if (newCustMsgs.length > 0 && state.chatPrefs.newMsgAlert && state.chatPrefs.soundInActiveChat) {
            const last = newCustMsgs[newCustMsgs.length - 1];
            const cname = (state.chatActiveSession && state.chatActiveSession.visitor_name) || 'কাস্টমার';
            const isUrgent = !!(state.chatActiveSession && state.chatActiveSession.needs_human && state.chatPrefs.liveHelpAlarm && state.chatPrefs.urgentRepeat);
            ssacFireAlert(`💬 ${cname}`, last.content || 'নতুন মেসেজ', isUrgent);
          }
        }
        const th = document.getElementById('ssac-thread');
        if (th) {
          const empty = th.querySelector('.ssac-empty-thread');
          if (empty) empty.remove();
          const nearBottom = !incremental || (th.scrollHeight - th.scrollTop - th.clientHeight) < 150;
          th.insertAdjacentHTML('beforeend', added.map(ssacFormatMessageHtml).join(''));
          bindChatProductCardEvents();
          if (nearBottom) th.scrollTop = th.scrollHeight;
        }
      } else if (!incremental && state.chatMessages.length === 0) {
        const th = document.getElementById('ssac-thread');
        if (th) {
          const empty = th.querySelector('.ssac-empty-thread');
          if (empty) empty.textContent = 'এখনো কোনো মেসেজ নেই।';
        }
      }
    } catch (e) {
      if (!incremental) toast(e.message);
    }
  }

  function ssacSyncModeToggleDom(mode) {
    const isAi = mode === 'ai';
    const wrap = document.getElementById('ssac-ai-sw-wrap');
    const chk = document.getElementById('ssac-ai-toggle');
    const txt = document.getElementById('ssac-ai-sw-txt');
    if (wrap) wrap.classList.toggle('off', !isAi);
    if (chk) chk.checked = isAi;
    if (txt) txt.textContent = isAi ? '🤖 AI চালু' : '👤 লাইভ';
  }

  async function ssacToggleMode(targetMode) {
    if (!state.chatActiveSession) return;
    const sid = Number(state.chatActiveSession.id);
    const mode = targetMode === 'human' ? 'human' : 'ai';
    state.chatActiveSession.mode = mode;
    ssacSyncModeToggleDom(mode);
    try {
      const res = await ssacRequest('POST', `/sessions/${sid}/mode`, { mode }, { silent: true });
      if (res && res.ok) {
        state.chatActiveSession.mode = res.mode || mode;
        ssacSyncModeToggleDom(state.chatActiveSession.mode);
        toast(state.chatActiveSession.mode === 'ai' ? '🤖 AI অটো-রিপ্লাই চালু হয়েছে' : '👤 লাইভ অ্যাডমিন মোড চালু (AI পজ)');
      }
    } catch (e) {
      toast(e.message);
      ssacPollMessages(false);
    }
  }

  async function ssacSendReply(rawText) {
    if (!state.chatActiveSession || state.chatSending) return;
    const text = String(rawText || '').trim();
    const hasImg = !!(state.chatPendingImgBase64 || state.chatPendingImgUrl);
    if (!text && !hasImg) return;

    const sid = Number(state.chatActiveSession.id);
    const inp = document.getElementById('ssac-reply-input');
    const btn = document.getElementById('ssac-reply-send');
    const th = document.getElementById('ssac-thread');
    const adminName = ssacAdminName();
    const tmpId = 'tmp_' + Date.now() + '_' + Math.floor(Math.random() * 999);

    // Snapshot pending image & clear composer IMMEDIATELY (0ms Optimistic UI!)
    const imgB64 = state.chatPendingImgBase64;
    const imgMime = state.chatPendingImgMime;
    const imgName = state.chatPendingImgName;
    const imgUrl = state.chatPendingImgUrl;
    const imgPrev = state.chatPendingImgPreview || imgUrl;

    if (inp) inp.value = '';
    ssacClearPendingImage();
    state.chatActiveSession.mode = 'human';
    ssacSyncModeToggleDom('human');

    const optimisticObj = {
      id: 0,
      _tmpId: tmpId,
      _pending: true,
      _local_img: hasImg ? imgPrev : '',
      sender: 'admin',
      sender_name: adminName,
      type: hasImg ? 'image' : 'text',
      content: text || (hasImg ? '🖼️ ছবি পাঠানো হয়েছে' : ''),
      image_url: hasImg ? imgPrev : '',
      products: [],
      time_label: 'এখনই',
    };

    if (th) {
      const empty = th.querySelector('.ssac-empty-thread');
      if (empty) empty.remove();
      th.insertAdjacentHTML('beforeend', ssacFormatMessageHtml(optimisticObj));
      bindChatProductCardEvents();
      th.scrollTop = th.scrollHeight;
    }

    state.chatSending = true;
    if (btn) btn.disabled = true;
    try {
      let res;
      if (imgB64) {
        res = await ssacUploadImageBase64(sid, imgB64, imgName, imgMime, text, adminName);
      } else if (imgUrl) {
        res = await ssacRequest('POST', `/sessions/${sid}/image`, { image_url: imgUrl, caption: text, admin_name: adminName }, { silent: true });
      } else {
        res = await ssacRequest('POST', `/sessions/${sid}/reply`, { message: text, admin_name: adminName }, { silent: true });
      }

      if (res && res.ok) {
        state.chatActiveSession.mode = res.mode || 'human';
        ssacSyncModeToggleDom(state.chatActiveSession.mode);
        const mid = Number(res.message_id || 0);
        const finalObj = {
          id: mid || Date.now(),
          sender: 'admin',
          sender_name: res.sender_name || adminName,
          sender_avatar: res.sender_avatar || '',
          type: hasImg ? 'image' : 'text',
          content: res.content || text || '',
          image_url: res.image_url || (hasImg ? imgPrev : ''),
          products: [],
          time_label: res.time_label || '',
        };
        if (mid > 0) {
          state.chatSeenIds[mid] = true;
          if (mid > state.chatLastMsgId) state.chatLastMsgId = mid;
        }
        state.chatMessages.push(finalObj);
        ssacSaveMsgCache(sid, state.chatMessages);

        // Seamlessly swap optimistic bubble in-place (⏳ -> ✓✓) with ZERO jump!
        const tmpNode = th ? th.querySelector(`[data-ssac-tmp="${tmpId}"]`) : null;
        if (tmpNode) {
          tmpNode.outerHTML = ssacFormatMessageHtml(finalObj);
          bindChatProductCardEvents();
        }
      } else {
        throw new Error((res && res.message) || 'মেসেজ পাঠানো যায়নি');
      }
    } catch (e) {
      const tmpNode = th ? th.querySelector(`[data-ssac-tmp="${tmpId}"]`) : null;
      if (tmpNode) tmpNode.remove();
      if (inp && text) inp.value = text;
      toast(e.message || 'রিপ্লাই পাঠানো যায়নি');
    } finally {
      state.chatSending = false;
      if (btn) btn.disabled = false;
    }
  }

  async function ssacDeleteMessage(mid) {
    if (!state.chatActiveSession || !mid) return;
    if (!confirm('এই মেসেজটি মুছে ফেলবেন? কাস্টমারের চ্যাট থেকেও এটি চলে যাবে।')) return;
    const sid = Number(state.chatActiveSession.id);
    try {
      const res = await ssacRequest('POST', `/sessions/${sid}/messages/${Number(mid)}/delete`, {}, { silent: true });
      if (res && res.ok) {
        state.chatMessages = (state.chatMessages || []).filter(m => Number(m.id) !== Number(mid));
        const node = document.querySelector(`[data-ssac-mid="${Number(mid)}"]`);
        if (node) node.remove();
        toast('মেসেজ মুছে ফেলা হয়েছে ✓');
      } else {
        toast('মেসেজ মুছা যায়নি');
      }
    } catch (e) {
      toast(e.message || 'এই ফিচারটির জন্য SS AI Chat v3.0+ প্রয়োজন');
    }
  }

  async function ssacLoadSuggestions() {
    if (!state.chatActiveSession) return;
    const sid = Number(state.chatActiveSession.id);
    const btn = document.getElementById('btn-ssac-whisper');
    const bar = document.getElementById('ssac-whisper-bar');
    if (!btn || !bar) return;
    btn.disabled = true;
    btn.textContent = '⏳';
    try {
      const res = await ssacRequest('POST', `/sessions/${sid}/suggest`, {}, { silent: true });
      if (res && res.ok && Array.isArray(res.suggestions) && res.suggestions.length > 0) {
        bar.innerHTML = res.suggestions.map((txt, idx) => `<button type="button" class="ssac-wchip" data-ssac-widx="${idx}">${esc(txt)}</button>`).join('');
        bar.style.display = 'flex';
        bar.querySelectorAll('[data-ssac-widx]').forEach(ch => {
          ch.onclick = () => {
            const inp = document.getElementById('ssac-reply-input');
            if (inp) { inp.value = res.suggestions[Number(ch.dataset.ssacWidx)] || ''; inp.focus(); }
            bar.style.display = 'none';
          };
        });
      } else {
        toast((res && res.error) || 'সাজেশন তৈরি করা যায়নি');
      }
    } catch (e) {
      toast(e.message || 'সাজেশন আনা যায়নি');
    } finally {
      btn.disabled = false;
      btn.textContent = '✨';
    }
  }

  async function ssacDeleteSession(sid) {
    if (!confirm('এই চ্যাট সেশনটি স্থায়ীভাবে ডিলিট করবেন?')) return;
    try {
      await ssacRequest('DELETE', `/sessions/${Number(sid)}`);
      toast('চ্যাট ডিলিট হয়েছে ✓');
      ssacCloseThread();
    } catch (e) {
      toast(e.message);
    }
  }

  function startChatPolling() {
    clearInterval(chatPollTimer);
    let tick = 0;
    chatPollTimer = setInterval(() => {
      if (document.hidden || !state.session || state.licenseLocked || !state.chatKey) return;
      tick += 1;
      if (state.nav === 'chat') {
        if (state.chatActiveSession) {
          // Ultra-responsive 1.8s incremental sync while chatting live (ZERO screen refresh!)
          ssacPollMessages(true);
        } else if (!state.chatShowSettings && tick % 2 === 0) {
          ssacLoadSessions(true);
        }
      } else if (tick % 3 === 0) {
        // Gentle silent background check on other tabs (~5.4s)
        ssacLoadSessions(true);
      }
    }, 1800);
  }

  function renderChatSessionItemsHtml() {
    if (state.chatLoading && state.chatSessions.length === 0) {
      return `<div class="tab-loading-shimmer">চ্যাট লোড হচ্ছে...</div>`;
    }
    if (!state.chatSessions || state.chatSessions.length === 0) {
      return `<div class="empty-state" style="padding:36px 18px;">
        <div style="font-size:34px;margin-bottom:8px;">💬</div>
        <div style="font-weight:700;margin-bottom:4px;">কোনো চ্যাট পাওয়া যায়নি</div>
        <div style="font-size:12px;color:var(--muted);">নতুন কাস্টমার মেসেজ করলে এখানে সাথে সাথে দেখা যাবে।</div>
      </div>`;
    }
    return state.chatSessions.map(s => {
      const name = s.visitor_name || `ভিজিটর #${s.id}`;
      const initial = name.trim().charAt(0).toUpperCase() || 'C';
      const unread = Number(s.unread_admin || 0);
      const isHuman = s.mode === 'human';
      const isChk = !!(state.chatSelectedIds && state.chatSelectedIds[s.id]);
      return `<div class="ssac-session-card ${unread > 0 ? 'has-unread' : ''} ${isChk ? 'is-checked' : ''}" data-ssac-open="${s.id}">
        <input type="checkbox" class="ssac-s-chk" data-ssac-chk="${s.id}" ${isChk ? 'checked' : ''}>
        <div class="ssac-av">${esc(initial)}${s.online ? '<span class="ssac-online-dot"></span>' : ''}</div>
        <div class="ssac-sbody">
          <div class="ssac-srow1">
            <span class="ssac-sname">${esc(name)}</span>
            <span class="ssac-stime">${esc(s.time_ago || '')}</span>
          </div>
          ${s.last_product_title ? `<div class="ssac-sprod">${s.last_product_image ? `<img src="${esc(s.last_product_image)}" alt="">` : '🛍️'}<span>${esc(s.last_product_title)}</span></div>` : ''}
          <div class="ssac-sprev">${s.visitor_phone ? `📞 ${esc(s.visitor_phone)} · ` : ''}${esc(s.preview || 'কোনো মেসেজ নেই')}</div>
          <div class="ssac-stags">
            <span class="ssac-tag ${isHuman ? 'human' : 'ai'}">${isHuman ? '👤 লাইভ' : '🤖 AI'}</span>
            ${s.visitor_device ? `<span class="ssac-tag dev">${esc(s.visitor_device)}</span>` : ''}
            ${s.needs_human ? `<span class="ssac-tag help">🆘 সাহায্য</span>` : ''}
            ${s.order_id ? `<span class="ssac-tag order" data-ssac-order="${s.order_id}">🛒 #${s.order_id}</span>` : ''}
            ${s.visitor_note ? `<span class="ssac-tag note">📝 ${esc(s.visitor_note)}</span>` : ''}
            ${unread > 0 ? `<span class="ssac-tag unread">${unread}</span>` : ''}
          </div>
        </div>
      </div>`;
    }).join('');
  }

  function renderChatView() {
    // 1. LOCKED CROSS-SELL PROMO SCREEN (Default when SS AI Chat not connected)
    if (!state.chatKey) {
      const defaultSite = ssacBaseUrl('');
      return `<div class="detail-view-anim">
        <div class="ssac-promo-hero">
          <div class="ssac-promo-orb">🤖</div>
          <div class="ssac-promo-badge">✨ অ্যাড-অন প্লাগইন · আলাদা লাইসেন্স</div>
          <h2 class="ssac-promo-title">SS AI Chat — ২৪/৭ AI সেলস অ্যাসিস্ট্যান্ট</h2>
          <p class="ssac-promo-sub">আপনার WooCommerce সাইটে বাংলা টেক্সট ও ভয়েস চ্যাট, অটো অর্ডার ও লাইভ সাপোর্ট — সরাসরি এই অ্যাপ থেকেই!</p>
        </div>
        <div class="page-body" style="padding-bottom:96px;">
          <div class="ssac-benefit-grid">
            <div class="ssac-benefit-item">
              <span class="ssac-benefit-ico">🎙️</span>
              <div class="ssac-benefit-ttl">বাংলা টেক্সট ও ভয়েস AI</div>
              <div class="ssac-benefit-desc">কাস্টমারের ভয়েস ও মেসেজ বুঝে ২৪/৭ সাথে সাথে উত্তর দেয়।</div>
            </div>
            <div class="ssac-benefit-item">
              <span class="ssac-benefit-ico">🛒</span>
              <div class="ssac-benefit-ttl">ইন-চ্যাট অটো অর্ডার</div>
              <div class="ssac-benefit-desc">চ্যাটের ভেতরেই প্রোডাক্ট কার্ড দেখিয়ে অর্ডার কনফার্ম করে।</div>
            </div>
            <div class="ssac-benefit-item">
              <span class="ssac-benefit-ico">👤</span>
              <div class="ssac-benefit-ttl">১-ট্যাপ AI / লাইভ সুইচ</div>
              <div class="ssac-benefit-desc">যেকোনো সময় AI পজ করে নিজেই লাইভ রিপ্লাই দিন।</div>
            </div>
            <div class="ssac-benefit-item">
              <span class="ssac-benefit-ico">📲</span>
              <div class="ssac-benefit-ttl">একই অ্যাপে সব কন্ট্রোল</div>
              <div class="ssac-benefit-desc">অর্ডার, কুরিয়ার ও লাইভ চ্যাট — সবকিছু এক জায়গায়।</div>
            </div>
          </div>

          <button class="ssac-btn-connect" id="btn-ssac-scan-qr">📷 QR কোড স্ক্যান করে ১-ক্লিকে কানেক্ট করুন</button>
          <button class="ssac-btn-buy" id="btn-ssac-toggle-connect" style="margin-bottom:8px;">🔑 Secret Code হাতে বসিয়ে কানেক্ট করুন</button>
          <button class="ssac-btn-buy" id="btn-ssac-buy">🌐 বিস্তারিত জানুন / কিনুন →</button>

          ${state.chatShowConnectForm ? `<div class="ssac-connect-box">
            <div style="font-size:14px;font-weight:800;margin-bottom:8px;">🔗 SS AI Chat কানেক্ট করুন</div>
            <div class="ssac-hint-box">WP Admin → <strong>SS AI Chat → Settings → মোবাইল ও সুরক্ষা → App API</strong> থেকে আপনার <code>ssac_...</code> Secret Code কপি করে বসান।</div>
            ${state.chatConnectErr ? `<div class="ssac-err-box">⚠️ ${esc(state.chatConnectErr)}</div>` : ''}
            <div class="field">
              <label>SS AI Chat Secret Code *</label>
              <input class="input" id="ssac-key-input" type="password" placeholder="ssac_xxxxxxxxxxxxxxxx..." autocomplete="off">
            </div>
            <div class="field">
              <label>স্টোর URL (অটো-ফিলড — চাইলে বদলাতে পারেন)</label>
              <input class="input" id="ssac-site-input" type="url" value="${esc(defaultSite)}" placeholder="https://yourstore.com">
            </div>
            <button class="ssac-btn-connect" id="btn-ssac-verify" ${state.chatConnecting ? 'disabled' : ''}>
              ${state.chatConnecting ? '⏳ ভেরিফাই হচ্ছে...' : '✓ ভেরিফাই ও আনলক করুন'}
            </button>
          </div>` : ''}

          <p style="text-align:center;font-size:11.5px;color:var(--muted);margin:14px 4px 0;line-height:1.5;">
            SS AI Chat সম্পূর্ণ আলাদা ও ঐচ্ছিক প্লাগইন — এটি ছাড়াও SS Business Pro-এর সব ফিচার স্বাভাবিকভাবে চলবে।
          </p>
        </div>
      </div>`;
    }

    // 2. DEDICATED SS AI CHAT ALERT & SOUND SETTINGS SCREEN
    if (state.chatShowSettings) {
      const cp = state.chatPrefs || {};
      const cm = state.chatSoundMode || 'chat_loud';
      const meta = state.chatMeta || {};
      return `<div class="detail-view-anim">
        <div class="ssac-inbox-header" style="padding-bottom:16px;">
          <div class="ssac-inbox-top">
            <div class="ssac-inbox-brand">
              <button class="icon-circle-btn" id="btn-ssac-set-back">‹</button>
              <div>
                <div style="font-size:15.5px;font-weight:800;">🔔 চ্যাট অ্যালার্ট ও সাউন্ড সেটিংস</div>
                <div style="font-size:11px;opacity:0.88;">SS AI Chat · প্লাগইন-ইন্ডিপেনডেন্ট কন্ট্রোল</div>
              </div>
            </div>
          </div>
        </div>
        <div class="page-body" style="padding-bottom:96px;">
          <div class="card" style="margin:0 0 12px;">
            <div class="card-title"><span>🚨 অ্যালার্ম ও নোটিফিকেশন কন্ট্রোল</span></div>
            <div class="line-row">
              <div><div style="font-weight:700;">নতুন কাস্টমার মেসেজ অ্যালার্ট</div><div style="font-size:11.5px;color:var(--muted);">মেসেজ এলে সাউন্ড ও নোটিফিকেশন বাজবে</div></div>
              ${swHtml('cp-newmsg', cp.newMsgAlert !== false)}
            </div>
            <div class="line-row">
              <div><div style="font-weight:700;">🆘 লাইভ সাপোর্ট রিকোয়েস্ট অ্যালার্ম</div><div style="font-size:11.5px;color:var(--muted);">কাস্টমার সরাসরি কথা বলতে চাইলে জরুরি অ্যালার্ম</div></div>
              ${swHtml('cp-help', cp.liveHelpAlarm !== false)}
            </div>
            <div class="line-row">
              <div><div style="font-weight:700;">ডবল রিপিট লাউড অ্যালার্ম</div><div style="font-size:11.5px;color:var(--muted);">লাইভ সাপোর্ট চাইলে সাউন্ড ২ বার বাজবে</div></div>
              ${swHtml('cp-repeat', cp.urgentRepeat !== false)}
            </div>
            <div class="line-row">
              <div><div style="font-weight:700;">চ্যাট খোলা থাকা অবস্থাতেও সাউন্ড</div><div style="font-size:11.5px;color:var(--muted);">একই চ্যাটে থাকাকালে নতুন মেসেজের শব্দ</div></div>
              ${swHtml('cp-active', cp.soundInActiveChat !== false)}
            </div>
          </div>

          <div class="card" style="margin:0 0 12px;">
            <div class="card-title"><span>🔊 চ্যাট অ্যালার্ট সাউন্ড (ইউনিক লাউড)</span></div>
            <div class="ssac-sound-grid">
              <button class="ssac-sound-pill ${cm === 'chat_loud' ? 'active' : ''}" data-chat-sound="chat_loud">🔔 লাউড চ্যাট বেল (ডিফল্ট)</button>
              <button class="ssac-sound-pill ${cm === 'chime_2' ? 'active' : ''}" data-chat-sound="chime_2">💵 ক্যাশ সাউন্ড ২</button>
              <button class="ssac-sound-pill ${cm === 'chime_3' ? 'active' : ''}" data-chat-sound="chime_3">🎵 সফট টোন ৩</button>
              <button class="ssac-sound-pill ${cm === 'silent' ? 'active' : ''}" data-chat-sound="silent">🔕 সাইলেন্ট</button>
            </div>
            <button class="btn-send-sm soft" id="btn-ssac-pick-sound" style="width:100%;height:38px;margin-bottom:8px;">
              🎵 ফোন থেকে কাস্টম সাউন্ড${cm === 'custom' && state.chatSoundTitle ? ` (${esc(state.chatSoundTitle)})` : ''}
            </button>
            <div class="grid-2">
              <button class="btn-primary-full" id="btn-ssac-test-msg" style="height:40px;font-size:12.5px;">🔔 মেসেজ টেস্ট</button>
              <button class="btn-send-sm" id="btn-ssac-test-alarm" style="height:40px;background:#dc2626;font-size:12.5px;">🆘 লাইভ অ্যালার্ম টেস্ট</button>
            </div>
          </div>

          <div class="card" style="margin:0;">
            <div class="card-title"><span>🔗 কানেকশন তথ্য</span></div>
            <div class="line-row"><span>স্টোর</span><strong>${esc(meta.store || '—')}</strong></div>
            <div class="line-row"><span>AI অ্যাসিস্ট্যান্ট</span><strong>${esc(meta.assistant_name || '—')}</strong></div>
            <div class="line-row"><span>স্টোর URL</span><strong style="font-size:11.5px;word-break:break-all;">${esc(ssacBaseUrl(''))}</strong></div>
            <div class="line-row"><span>আপডেট মোড</span><strong style="color:#059669;">ডাইনামিক (নো-রিফ্রেশ)</strong></div>
            <button class="btn-send-sm" id="btn-ssac-disconnect-2" style="width:100%;height:40px;background:#dc2626;margin-top:10px;">🔌 SS AI Chat ডিসকানেক্ট করুন</button>
          </div>
        </div>
      </div>`;
    }

    // 3. UNLOCKED FULL-SCREEN CONVERSATION THREAD (WP Admin Inbox v3.1 Parity + 0-Refresh Dynamic)
    if (state.chatActiveSession) {
      const s = state.chatActiveSession;
      const isAi = s.mode !== 'human';
      const cleanPhone = String(s.visitor_phone || '').replace(/[^0-9+]/g, '');
      const waPhone = cleanPhone.startsWith('0') ? ('88' + cleanPhone) : cleanPhone.replace(/^\+/, '');
      const devLine = [s.visitor_device || '', (s.visit_count > 1 ? `${s.visit_count} বার ভিজিট` : ''), (s.visitor_ip ? `IP: ${s.visitor_ip}` : '')].filter(Boolean).join(' · ');
      return `<div class="ssac-chat-screen">
        <div class="ssac-chat-top">
          <div class="ssac-chat-top-l">
            <button class="ssac-back-btn" id="btn-ssac-back">←</button>
            <div style="min-width:0;flex:1;">
              <div style="display:flex;align-items:center;gap:6px;">
                <div class="ssac-chat-user" id="ssac-hdr-name">${esc(s.visitor_name || `ভিজিটর #${s.id}`)}</div>
                <button type="button" class="ssac-mini-edit" id="btn-ssac-edit-vis" title="নাম ও নোট এডিট">✏️</button>
              </div>
              <div class="ssac-chat-meta">
                ${cleanPhone ? `<a href="tel:${esc(cleanPhone)}">📞 ${esc(cleanPhone)}</a>` : `<span>সেশন #${s.id}</span>`}
                ${waPhone ? `<a href="https://wa.me/${esc(waPhone)}">💬 WA</a>` : ''}
                ${devLine ? `<span style="font-size:10.5px;">${esc(devLine)}</span>` : ''}
              </div>
            </div>
          </div>
          <label class="ssac-ai-sw ${isAi ? '' : 'off'}" id="ssac-ai-sw-wrap">
            <span class="ssac-ai-sw-txt" id="ssac-ai-sw-txt">${isAi ? '🤖 AI চালু' : '👤 লাইভ'}</span>
            <input type="checkbox" id="ssac-ai-toggle" ${isAi ? 'checked' : ''}>
            <span class="ssac-ai-sw-tr"></span>
          </label>
        </div>

        <div class="ssac-chat-subbar">
          <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0;flex:1;">
            ${s.order_id ? `<span class="ssac-tag order" data-ssac-order="${s.order_id}">🛒 অর্ডার #${s.order_id}</span>` : ''}
            ${s.last_product_title ? `<span class="ssac-tag prod" data-ssac-open-url="${esc(s.last_product_url || s.last_page_url || '')}">🛍️ ${esc(s.last_product_title)}</span>` : ''}
            <span class="ssac-tag note" id="ssac-hdr-note" style="display:${s.visitor_note ? 'inline-block' : 'none'};">📝 ${esc(s.visitor_note || '')}</span>
            ${(!s.order_id && !s.last_product_title && !s.visitor_note) ? `<span style="color:var(--muted);">👤 ${esc(ssacAdminName())}</span>` : ''}
          </div>
          <button class="btn-send-sm soft" id="btn-ssac-del-sess" style="color:#dc2626;padding:4px 9px;font-size:11px;flex-shrink:0;">🗑️ ডিলিট</button>
        </div>

        <div class="ssac-thread" id="ssac-thread">
          ${state.chatMessages.length === 0
            ? `<div class="empty-state ssac-empty-thread" style="padding:36px 14px;">মেসেজ লোড হচ্ছে...</div>`
            : state.chatMessages.map(ssacFormatMessageHtml).join('')}
        </div>

        <div class="ssac-whisper-bar" id="ssac-whisper-bar" style="display:none;"></div>

        <div class="ssac-img-prev-bar" id="ssac-img-prev-bar" style="display:none;">
          <img id="ssac-img-prev-thumb" src="" alt="">
          <div style="flex:1;min-width:0;">
            <div id="ssac-img-prev-lbl" style="font-size:12px;font-weight:700;color:var(--text);">🖼️ ছবি প্রস্তুত</div>
            <div style="font-size:10.5px;color:var(--muted);">ক্যাপশন লিখে পাঠান চাপুন</div>
          </div>
          <button type="button" class="btn-send-sm soft" id="btn-ssac-img-clear" style="padding:4px 9px;font-size:11px;">✕</button>
        </div>

        <form class="ssac-composer" id="ssac-reply-form">
          <input type="file" id="ssac-img-file" accept="image/*" style="display:none;">
          <button type="button" class="ssac-whisper-btn" id="btn-ssac-attach" title="গ্যালারি থেকে ছবি বাছুন">📎</button>
          <button type="button" class="ssac-whisper-btn" id="btn-ssac-whisper" title="AI দিয়ে রেডি রিপ্লাই সাজেশন নিন">✨</button>
          <input type="text" id="ssac-reply-input" placeholder="রিপ্লাই লিখুন বা ছবির লিংক পেস্ট করুন..." autocomplete="off">
          <button type="submit" class="ssac-send-btn" id="ssac-reply-send" ${state.chatSending ? 'disabled' : ''}>পাঠান</button>
        </form>
      </div>`;
    }

    // 4. UNLOCKED LIVE CHAT INBOX
    const st = state.chatStats || {};
    const meta = state.chatMeta || {};
    const selCount = Object.keys(state.chatSelectedIds || {}).filter(k => state.chatSelectedIds[k]).length;
    return `<div class="detail-view-anim">
      <div class="ssac-inbox-header">
        <div class="ssac-inbox-top">
          <div class="ssac-inbox-brand">
            <div class="ssac-inbox-orb">💬</div>
            <div style="min-width:0;">
              <div style="font-size:15.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(meta.store || (state.boot && state.boot.shop_name) || 'SS AI Chat')}</div>
              <div style="font-size:11px;opacity:0.9;"><span class="ssac-live-dot"></span>${esc(meta.assistant_name || 'AI Live Inbox')} · লাইভ</div>
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button class="icon-circle-btn" id="btn-ssac-settings" title="চ্যাট সাউন্ড ও অ্যালার্ট সেটিংস">⚙️</button>
            <button class="icon-circle-btn" id="btn-ssac-refresh" title="রিফ্রেশ">↻</button>
          </div>
        </div>

        <div class="ssac-stats-grid">
          <div class="ssac-stat-pill"><div class="ssac-stat-num" id="ssac-stat-total">${st.total_chats || 0}</div><div class="ssac-stat-lbl">মোট চ্যাট</div></div>
          <div class="ssac-stat-pill"><div class="ssac-stat-num" id="ssac-stat-unread" style="color:#fef08a;">${st.unread || 0}</div><div class="ssac-stat-lbl">আনরিড</div></div>
          <div class="ssac-stat-pill"><div class="ssac-stat-num" id="ssac-stat-help" style="color:#fca5a5;">${st.needs_human || 0}</div><div class="ssac-stat-lbl">সাহায্য</div></div>
          <div class="ssac-stat-pill"><div class="ssac-stat-num" id="ssac-stat-orders" style="color:#6ee7b7;">${st.total_orders || 0}</div><div class="ssac-stat-lbl">অর্ডার</div></div>
        </div>
      </div>

      <div class="ssac-inbox-controls">
        <input type="search" class="ssac-search-inp" id="ssac-search-input" value="${esc(state.chatSearch)}" placeholder="🔍 নাম, ফোন বা মেসেজ খুঁজুন...">
        <div class="ssac-filter-row">
          <button class="ssac-fbtn ${state.chatFilter === 'all' ? 'active' : ''}" id="ssac-fbtn-all" data-ssac-filter="all">সব (${st.total_chats || 0})</button>
          <button class="ssac-fbtn ${state.chatFilter === 'human' ? 'active' : ''}" id="ssac-fbtn-human" data-ssac-filter="human">🆘 সাহায্য (${st.needs_human || 0})</button>
          <button class="ssac-fbtn ${state.chatFilter === 'ordered' ? 'active' : ''}" id="ssac-fbtn-ordered" data-ssac-filter="ordered">🛒 অর্ডার (${st.total_orders || 0})</button>
        </div>
        <div class="ssac-bulk-row">
          <label class="ssac-bulk-all"><input type="checkbox" id="ssac-select-all" ${(state.chatSessions || []).length > 0 && selCount === state.chatSessions.length ? 'checked' : ''}><span>সব সিলেক্ট</span></label>
          <button type="button" class="ssac-bulk-del-btn" id="btn-ssac-bulk-del" style="display:${selCount > 0 ? 'inline-flex' : 'none'};">🗑️ মুছুন (${selCount})</button>
        </div>
      </div>

      <div class="ssac-session-list" id="ssac-session-list-wrap">
        ${renderChatSessionItemsHtml()}
      </div>
    </div>`;
  }

  function bindChatProductCardEvents() {
    ROOT.querySelectorAll('[data-ssac-open-url]').forEach(el => {
      el.onclick = () => {
        const u = el.dataset.ssacOpenUrl;
        if (!u) return;
        if (window.SSBPNative && window.SSBPNative.openExternal) window.SSBPNative.openExternal(u);
        else window.open(u, '_blank');
      };
    });
    ROOT.querySelectorAll('[data-ssac-zoom]').forEach(img => {
      img.onclick = (e) => {
        e.stopPropagation();
        ssacOpenImageLightbox(img.dataset.ssacZoom || img.src);
      };
    });
    ROOT.querySelectorAll('[data-ssac-del-msg]').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        ssacDeleteMessage(Number(btn.dataset.ssacDelMsg || 0));
      };
    });
  }

  function bindChatSessionItemEvents() {
    ROOT.querySelectorAll('[data-ssac-chk]').forEach(cb => {
      cb.onclick = (e) => e.stopPropagation();
      cb.onchange = (e) => {
        e.stopPropagation();
        const sid = Number(cb.dataset.ssacChk || 0);
        if (cb.checked) state.chatSelectedIds[sid] = true;
        else delete state.chatSelectedIds[sid];
        const card = cb.closest('.ssac-session-card');
        if (card) card.classList.toggle('is-checked', !!cb.checked);
        ssacUpdateBulkBarDom();
      };
    });
    ROOT.querySelectorAll('[data-ssac-order]').forEach(b => {
      b.onclick = (e) => {
        e.stopPropagation();
        const oid = Number(b.dataset.ssacOrder || 0);
        if (oid > 0) openOrderDetail(oid);
      };
    });
    ROOT.querySelectorAll('[data-ssac-open]').forEach(c => {
      c.onclick = (e) => {
        if (e.target && e.target.closest('input[type="checkbox"]')) return;
        ssacOpenSession(Number(c.dataset.ssacOpen));
      };
    });
  }

  function bindChatEvents() {
    const g = id => document.getElementById(id);
    if (g('btn-ssac-scan-qr')) g('btn-ssac-scan-qr').onclick = () => {
      if (window.SSBPNative && window.SSBPNative.scanQr) {
        window.SSBPNative.scanQr();
      } else {
        toast('QR স্ক্যানার Android APK-তে কাজ করে — নিচে Secret Code বসান।');
        state.chatShowConnectForm = true;
        render();
      }
    };
    if (g('btn-ssac-toggle-connect')) g('btn-ssac-toggle-connect').onclick = () => {
      state.chatShowConnectForm = !state.chatShowConnectForm;
      state.chatConnectErr = '';
      render();
      if (state.chatShowConnectForm) {
        setTimeout(() => { const inp = g('ssac-key-input'); if (inp) inp.focus(); }, 120);
      }
    };
    if (g('btn-ssac-buy')) g('btn-ssac-buy').onclick = () => {
      const url = 'https://ss.shopsomoy.com/ss-ai-chat/';
      if (window.SSBPNative && window.SSBPNative.openExternal) window.SSBPNative.openExternal(url);
      else window.open(url, '_blank');
    };
    if (g('btn-ssac-verify')) g('btn-ssac-verify').onclick = () => {
      ssacConnect(g('ssac-key-input')?.value || '', g('ssac-site-input')?.value || '');
    };
    if (g('btn-ssac-refresh')) g('btn-ssac-refresh').onclick = () => { state.chatSessionsSig = ''; ssacLoadSessions(false); };
    if (g('btn-ssac-settings')) g('btn-ssac-settings').onclick = () => { state.chatShowSettings = true; render(); };
    if (g('btn-ssac-set-back')) g('btn-ssac-set-back').onclick = () => { state.chatShowSettings = false; render(); ssacLoadSessions(true); };
    if (g('btn-ssac-disconnect')) g('btn-ssac-disconnect').onclick = () => ssacDisconnect();
    if (g('btn-ssac-disconnect-2')) g('btn-ssac-disconnect-2').onclick = () => ssacDisconnect();

    // Dedicated Chat Alert & Sound Settings Bindings
    const saveChatPrefs = () => { try { localStorage.setItem('ssac_alert_prefs_v1', JSON.stringify(state.chatPrefs)); } catch (_) {} ssacSyncPushConfig(); };
    if (g('cp-newmsg')) g('cp-newmsg').onchange = (e) => { state.chatPrefs.newMsgAlert = !!e.target.checked; saveChatPrefs(); toast(state.chatPrefs.newMsgAlert ? 'নতুন মেসেজ অ্যালার্ট চালু ✓' : 'মেসেজ অ্যালার্ট বন্ধ'); };
    if (g('cp-help')) g('cp-help').onchange = (e) => { state.chatPrefs.liveHelpAlarm = !!e.target.checked; saveChatPrefs(); toast(state.chatPrefs.liveHelpAlarm ? 'লাইভ সাপোর্ট অ্যালার্ম চালু ✓' : 'লাইভ সাপোর্ট অ্যালার্ম বন্ধ'); };
    if (g('cp-repeat')) g('cp-repeat').onchange = (e) => { state.chatPrefs.urgentRepeat = !!e.target.checked; saveChatPrefs(); };
    if (g('cp-active')) g('cp-active').onchange = (e) => { state.chatPrefs.soundInActiveChat = !!e.target.checked; saveChatPrefs(); };
    ROOT.querySelectorAll('[data-chat-sound]').forEach(b => b.onclick = () => {
      const m = b.dataset.chatSound;
      state.chatSoundMode = m;
      if (window.SSBPNative && window.SSBPNative.setEventSound) window.SSBPNative.setEventSound('chat', m);
      render();
    });
    if (g('btn-ssac-pick-sound')) g('btn-ssac-pick-sound').onclick = () => {
      if (window.SSBPNative && window.SSBPNative.pickCustomSoundFor) window.SSBPNative.pickCustomSoundFor('chat');
      else toast('কাস্টম সাউন্ড পিকার Android APK-তে কাজ করে।');
    };
    if (g('btn-ssac-test-msg')) g('btn-ssac-test-msg').onclick = () => {
      ssacFireAlert('💬 নতুন চ্যাট মেসেজ — টেস্ট', 'হ্যালো ভাই, এই প্রোডাক্টটির দাম কত?', false);
    };
    if (g('btn-ssac-test-alarm')) g('btn-ssac-test-alarm').onclick = () => {
      ssacFireAlert('🆘 লাইভ সাপোর্ট চান — টেস্ট', 'আমি একজন অ্যাডমিনের সাথে সরাসরি কথা বলতে চাই।', !!state.chatPrefs.urgentRepeat);
    };

    if (g('ssac-search-input')) g('ssac-search-input').oninput = (e) => {
      state.chatSearch = e.target.value;
      clearTimeout(chatSearchDebounce);
      chatSearchDebounce = setTimeout(() => ssacLoadSessions(true), 320);
    };
    ROOT.querySelectorAll('[data-ssac-filter]').forEach(b => {
      b.onclick = () => {
        state.chatFilter = b.dataset.ssacFilter;
        ROOT.querySelectorAll('[data-ssac-filter]').forEach(x => x.classList.toggle('active', x === b));
        state.chatSessionsSig = '';
        ssacLoadSessions(true);
      };
    });

    if (g('ssac-select-all')) g('ssac-select-all').onchange = (e) => {
      if (e.target.checked) {
        (state.chatSessions || []).forEach(s => { state.chatSelectedIds[s.id] = true; });
      } else {
        state.chatSelectedIds = {};
      }
      ssacUpdateInboxDomInPlace();
    };
    if (g('btn-ssac-bulk-del')) g('btn-ssac-bulk-del').onclick = () => ssacBulkDeleteSelected();

    bindChatSessionItemEvents();
    bindChatProductCardEvents();

    if (g('btn-ssac-back')) g('btn-ssac-back').onclick = () => ssacCloseThread();
    if (g('btn-ssac-edit-vis')) g('btn-ssac-edit-vis').onclick = () => ssacEditActiveVisitor();
    if (g('ssac-ai-toggle')) g('ssac-ai-toggle').onchange = (e) => ssacToggleMode(e.target.checked ? 'ai' : 'human');
    if (g('btn-ssac-del-sess')) g('btn-ssac-del-sess').onclick = () => {
      if (state.chatActiveSession) ssacDeleteSession(state.chatActiveSession.id);
    };
    if (g('btn-ssac-whisper')) g('btn-ssac-whisper').onclick = () => ssacLoadSuggestions();
    if (g('btn-ssac-attach') && g('ssac-img-file')) {
      g('btn-ssac-attach').onclick = () => { g('ssac-img-file').value = ''; g('ssac-img-file').click(); };
      g('ssac-img-file').onchange = async () => {
        const f = g('ssac-img-file').files && g('ssac-img-file').files[0];
        if (!f) return;
        try {
          const out = await ssacCompressFileToBase64(f);
          state.chatPendingImgBase64 = out.base64;
          state.chatPendingImgMime = out.mime;
          state.chatPendingImgName = out.name;
          state.chatPendingImgUrl = '';
          state.chatPendingImgPreview = out.dataUrl;
          ssacShowPendingImage(out.dataUrl, '🖼️ গ্যালারি থেকে ছবি');
        } catch (_) {
          toast('ছবিটি পড়া যায়নি');
        }
      };
    }
    if (g('btn-ssac-img-clear')) g('btn-ssac-img-clear').onclick = () => ssacClearPendingImage();
    if (g('ssac-reply-input')) {
      g('ssac-reply-input').addEventListener('paste', (ev) => {
        if (!ev.clipboardData) return;
        const txt = (ev.clipboardData.getData('text/plain') || '').trim();
        if (/^https?:\/\/\S+\.(?:jpg|jpeg|png|webp|gif)(?:\?\S*)?$/i.test(txt)) {
          ev.preventDefault();
          state.chatPendingImgBase64 = '';
          state.chatPendingImgUrl = txt;
          state.chatPendingImgPreview = txt;
          ssacShowPendingImage(txt, '🌐 অনলাইন ছবির লিংক');
        }
      });
    }
    if (g('ssac-reply-form')) g('ssac-reply-form').onsubmit = (e) => {
      e.preventDefault();
      ssacSendReply(g('ssac-reply-input')?.value || '');
    };
  }

  function renderBottomNav() {
    if (state.detailOrder || state.nav === 'notifs' || (state.nav === 'tools' && state.toolSub === 'ai') || (state.nav === 'chat' && state.chatActiveSession)) return '';
    const canProfit = state.boot && state.boot.user && state.boot.user.can_profit;
    const chatUnread = state.chatKey ? Number((state.chatStats && state.chatStats.unread) || 0) : 0;
    return `<nav class="bottom-nav">
      <button class="nav-item ${state.nav === 'home' ? 'active' : ''}" data-nav="home"><span class="nav-ico">🏠</span><span>হোম</span></button>
      <button class="nav-item ${state.nav === 'chat' ? 'active' : ''}" data-nav="chat"><span class="nav-ico">💬</span><span>চ্যাট</span><span class="nav-badge" id="ssac-nav-badge" style="display:${chatUnread > 0 ? 'inline-flex' : 'none'};">${chatUnread > 99 ? '99+' : chatUnread}</span></button>
      <button class="nav-item ${state.nav === 'products' ? 'active' : ''}" data-nav="products"><span class="nav-ico">📦</span><span>পণ্য</span></button>
      ${canProfit ? `<button class="nav-item ${state.nav === 'profit' ? 'active' : ''}" data-nav="profit"><span class="nav-ico">📊</span><span>হিসাব</span></button>` : ''}
      <button class="nav-item ${state.nav === 'tools' ? 'active' : ''}" data-nav="tools"><span class="nav-ico">⚡</span><span>টুলস</span></button>
    </nav>`;
  }

  function render() {
    if (!state.boot || state.licenseLocked) return;
    let html = state.detailOrder ? renderOrderDetailView()
      : (state.nav === 'notifs' ? renderNotifsPage()
      : (state.nav === 'home' ? renderHomeView()
      : (state.nav === 'chat' ? renderChatView()
      : (state.nav === 'products' ? renderProductsTab()
      : (state.nav === 'profit' ? renderProfitView() : renderToolsView())))));
    ROOT.innerHTML = html + renderBottomNav() + renderModal();
    bindEvents();
  }

  function syncDraftFromDom() {
    if (!state.formDraft) return;
    const g = id => document.getElementById(id);
    if (g('f-name')) state.formDraft.customer_name = g('f-name').value;
    if (g('f-phone')) state.formDraft.phone = g('f-phone').value;
    if (g('f-address')) state.formDraft.address = g('f-address').value;
    if (g('f-shipping')) state.formDraft.shipping = Number(g('f-shipping').value) || 0;
    if (g('f-discount')) state.formDraft.discount = Number(g('f-discount').value) || 0;
    if (g('f-note')) state.formDraft.note = g('f-note').value;
  }

  function bindAjaxPickHandlers() {
    ROOT.querySelectorAll('[data-pick-prod]').forEach(r => r.onclick = () => {
      syncDraftFromDom();
      state.formDraft.items.push({ product_id: Number(r.dataset.pickProd), name: r.dataset.pickName, qty: 1, unit_price: Number(r.dataset.pickPrice) || 0, image: r.dataset.pickImg || '' });
      state.ajaxProducts = []; state.ajaxProdQuery = '';
      render();
    });
  }

  async function doPrint(ids, type) {
    try {
      const reqType = (type === 'slip' && ids.length > 1) ? 'bulk_slip' : type;
      const res = await api(`/orders/print?ids=${encodeURIComponent(ids.join(','))}&type=${encodeURIComponent(reqType)}`);
      if (res.print_url) {
        if (window.SSBPNative && window.SSBPNative.printUrl) {
          window.SSBPNative.printUrl(res.print_url, `SSBP-${reqType}-${ids[0]}`);
        } else if (window.SSBPNative && window.SSBPNative.openExternal) {
          window.SSBPNative.openExternal(res.print_url);
        } else {
          window.open(res.print_url, '_blank');
        }
      } else if (res.html) {
        if (window.SSBPNative && window.SSBPNative.printHtml) {
          window.SSBPNative.printHtml(res.html, `SSBP-${reqType}-${ids[0]}`);
        } else {
          const w = window.open('', '_blank');
          if (w) { w.document.write(res.html); w.document.close(); }
        }
      }
    } catch (e) { toast(e.message); }
  }

  function bindOrderCardEvents() {
    ROOT.querySelectorAll('[data-open-order]').forEach(c => {
      const oid = Number(c.dataset.openOrder);
      let lpTimer = null, lpTriggered = false;
      c.addEventListener('touchstart', e => {
        if (e.target.closest('button') || e.target.closest('input')) return;
        lpTriggered = false;
        lpTimer = setTimeout(() => {
          lpTriggered = true;
          if (!state.bulkMode) state.bulkMode = true;
          if (!state.selectedIds.includes(oid)) state.selectedIds.push(oid);
          if (navigator.vibrate) try { navigator.vibrate(25); } catch (_) {}
          render();
        }, 450);
      }, { passive: true });
      c.addEventListener('touchmove', () => { clearTimeout(lpTimer); }, { passive: true });
      c.addEventListener('touchend', () => { clearTimeout(lpTimer); }, { passive: true });
      c.onclick = e => {
        if (lpTriggered) { lpTriggered = false; return; }
        if (e.target.closest('button') || e.target.closest('input')) return;
        if (state.bulkMode) {
          if (state.selectedIds.includes(oid)) {
            state.selectedIds = state.selectedIds.filter(x => x !== oid);
            if (state.selectedIds.length === 0) state.bulkMode = false;
          } else {
            state.selectedIds.push(oid);
          }
          render();
          return;
        }
        openOrderDetail(oid);
      };
    });
    ROOT.querySelectorAll('[data-bulk-chk]').forEach(cb => cb.onchange = e => {
      e.stopPropagation();
      const id = Number(cb.dataset.bulkChk);
      if (cb.checked) { if (!state.selectedIds.includes(id)) state.selectedIds.push(id); }
      else {
        state.selectedIds = state.selectedIds.filter(x => x !== id);
        if (state.selectedIds.length === 0) state.bulkMode = false;
      }
      render();
    });
    ROOT.querySelectorAll('[data-restore-order]').forEach(b => b.onclick = async e => {
      e.stopPropagation();
      try {
        await api(`/orders/${b.dataset.restoreOrder}/restore`, { method: 'POST' });
        toast('অর্ডার রিস্টোর হয়েছে ✓');
        refreshOrdersBackground(false);
      } catch (err) { toast(err.message); }
    });
    ROOT.querySelectorAll('[data-pick-status]').forEach(b => b.onclick = e => { e.stopPropagation(); state.targetOrderId = b.dataset.pickStatus; state.modal = 'status_picker'; render(); });
    ROOT.querySelectorAll('[data-open-courier-pick]').forEach(b => b.onclick = e => { e.stopPropagation(); state.targetOrderId = b.dataset.openCourierPick; state.modal = 'courier_picker'; render(); });
    ROOT.querySelectorAll('[data-open-track]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      const url = b.dataset.openTrack;
      if (!url) return toast('ট্র্যাকিং লিংক পাওয়া যায়নি');
      if (window.SSBPNative && window.SSBPNative.openExternal) window.SSBPNative.openExternal(url);
      else window.open(url, '_blank');
    });
    ROOT.querySelectorAll('[data-inapp-url]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      const url = b.dataset.inappUrl;
      const title = b.dataset.inappTitle || 'WP ড্যাশবোর্ড';
      if (!url) return;
      if (window.SSBPNative && window.SSBPNative.openInAppBrowser) window.SSBPNative.openInAppBrowser(url, title);
      else if (window.SSBPNative && window.SSBPNative.openExternal) window.SSBPNative.openExternal(url);
      else window.open(url, '_blank');
    });
    ROOT.querySelectorAll('[data-quick-view]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      const id = String(b.dataset.quickView);
      const list = (state.cache.orders[ordersKey()] && state.cache.orders[ordersKey()].orders) || [];
      const ord = list.find(x => String(x.id) === id);
      if (ord) {
        state.quickViewOrder = Object.assign({}, ord);
        state.modal = 'quick_view';
        render();
      } else {
        openOrderDetail(id);
      }
    });
    ROOT.querySelectorAll('[data-eye-track]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      state.trackEyeData = {
        id: b.dataset.eyeTrack,
        cid: b.dataset.eyeCid,
        prov: b.dataset.eyeProv,
        url: b.dataset.eyeUrl,
        packed: b.dataset.eyePacked === '1',
        pnote: b.dataset.eyePnote || '',
      };
      state.modal = 'track_eye'; render();
    });
    ROOT.querySelectorAll('[data-send-pixel]').forEach(b => b.onclick = async e => {
      e.stopPropagation();
      const already = b.dataset.pxSent === '1';
      const msg = already
        ? `অর্ডার #${b.dataset.sendPixel}-এর Purchase Pixel আগেই পাঠানো হয়েছে! আবার পাঠাতে চান?`
        : `অর্ডার #${b.dataset.sendPixel}-এর Purchase ইভেন্ট Meta/TikTok Pixel-এ পাঠাতে চান?`;
      if (!confirm(msg)) return;
      try {
        const res = await api(`/orders/${b.dataset.sendPixel}/pixel`, { method: 'POST' });
        toast(res.message || 'Meta Pixel পাঠানো হয়েছে ✓');
        if (state.detailOrder && String(state.detailOrder.id) === String(b.dataset.sendPixel)) {
          state.detailOrder.pixel_sent = true; render();
        }
        refreshOrdersBackground(true);
      } catch (err) { toast(err.message); }
    });
    ROOT.querySelectorAll('[data-convert]').forEach(b => b.onclick = async e => {
      e.stopPropagation();
      try {
        const ord = await api(`/orders/${b.dataset.convert}`);
        openConvertOrderForm(ord);
      } catch (err) { toast(err.message); }
    });
    ROOT.querySelectorAll('[data-page]').forEach(b => b.onclick = () => {
      const p = Number(b.dataset.page);
      if (p < 1) return;
      state.page = p; render(); window.scrollTo(0, 0); refreshOrdersBackground(false);
    });
  }

  function bindEvents() {
    const g = id => document.getElementById(id);
    bindOrderCardEvents();

    // Bottom Nav
    ROOT.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => {
      state.nav = b.dataset.nav; state.detailOrder = null; state.toolSub = 'grid'; state.productSub = 'list';
      if (state.nav !== 'chat') { state.chatActiveSession = null; state.chatShowSettings = false; }
      render();
      if (state.nav === 'home') refreshOrdersBackground(true);
      else if (state.nav === 'chat' && state.chatKey) ssacLoadSessions(state.chatSessions.length > 0);
      else if (state.nav === 'products') refreshProductsBackground(true);
      else if (state.nav === 'profit') refreshProfitBackground(true);
    });
    if (state.nav === 'chat') bindChatEvents();

    // Status Filter Bar (Instant Fresh Load — no stale flash!)
    ROOT.querySelectorAll('[data-stfilter]').forEach(b => b.onclick = () => {
      state.statusFilter = b.dataset.stfilter;
      state.page = 1;
      state.ordersLoadingTab = true;
      render();
      refreshOrdersBackground(false);
    });

    // Bulk Mode & Actions
    if (g('btn-toggle-bulk')) g('btn-toggle-bulk').onclick = () => { state.bulkMode = !state.bulkMode; state.selectedIds = []; render(); };
    if (g('btn-trash-select-all')) g('btn-trash-select-all').onclick = () => {
      const d = state.cache.orders[ordersKey()] || { orders: [] };
      const allIds = (d.orders || []).map(o => Number(o.id)).filter(Boolean);
      if (allIds.length === 0) return;
      state.bulkMode = true;
      state.selectedIds = allIds;
      render();
    };
    if (g('btn-bulk-status')) g('btn-bulk-status').onclick = () => { state.modal = 'bulk_status'; render(); };
    if (g('btn-bulk-print')) g('btn-bulk-print').onclick = () => doPrint(state.selectedIds, 'bulk_slip');
    if (g('btn-bulk-restore')) g('btn-bulk-restore').onclick = async () => {
      try { await api('/orders/bulk', { method: 'POST', body: { ids: state.selectedIds, action: 'restore' } }); state.selectedIds = []; state.bulkMode = false; toast('অর্ডার রিস্টোর হয়েছে ✓'); render(); refreshOrdersBackground(false); }
      catch (e) { toast(e.message); }
    };
    if (g('btn-bulk-trash')) g('btn-bulk-trash').onclick = async () => {
      if (!confirm(`${state.selectedIds.length}টি অর্ডার ট্র্যাশে পাঠাবেন?`)) return;
      try { await api('/orders/bulk', { method: 'POST', body: { ids: state.selectedIds, action: 'trash' } }); state.selectedIds = []; state.bulkMode = false; toast('ট্র্যাশে পাঠানো হয়েছে ✓'); render(); refreshOrdersBackground(false); }
      catch (e) { toast(e.message); }
    };

    // Hero Quick Widgets
    if (g('hw-profit')) g('hw-profit').onclick = () => { state.nav = 'profit'; render(); refreshProfitBackground(false); };
    if (g('hw-products')) g('hw-products').onclick = () => { state.nav = 'products'; render(); refreshProductsBackground(false); };
    if (g('hw-flip-pill')) g('hw-flip-pill').onclick = () => {
      if (state.heroWidgetPhase === 1) {
        state.statusFilter = 'incomplete'; state.page = 1; render(); refreshOrdersBackground(false);
      } else {
        const d = state.cache.orders[ordersKey()] || { today_stats: {} };
        toast(`আজকের ইউনিক ভিজিটর: ${(d.today_stats && d.today_stats.today_visitors) || 0} জন · অসম্পূর্ণ: ${(d.today_stats && d.today_stats.incomplete) || 0} টি`);
      }
    };
    if (g('hw-fraud')) g('hw-fraud').onclick = () => { state.nav = 'tools'; state.toolSub = 'fraud'; render(); };

    // Theme & Notifications
    const toggleTheme = () => { const n = state.theme === 'dark' ? 'light' : 'dark'; applyTheme(n); render(); toast(n === 'dark' ? 'ডার্ক থিম 🌙' : 'লাইট থিম ☀️'); };
    if (g('btn-toggle-theme')) g('btn-toggle-theme').onclick = toggleTheme;
    if (g('btn-toggle-theme-2')) g('btn-toggle-theme-2').onclick = toggleTheme;

    if (g('btn-open-notifs')) g('btn-open-notifs').onclick = () => { state.unreadNotifs = 0; state.nav = 'notifs'; state.notifTab = 'all'; render(); };
    if (g('btn-open-notifs-2')) g('btn-open-notifs-2').onclick = () => { state.unreadNotifs = 0; state.nav = 'notifs'; state.notifTab = 'settings'; render(); };
    if (g('btn-notifs-back')) g('btn-notifs-back').onclick = () => { state.nav = 'home'; render(); refreshOrdersBackground(true); };
    if (g('btn-clear-notifs')) g('btn-clear-notifs').onclick = () => { state.notifications = []; localStorage.removeItem('ssbp_notif_log_v4'); render(); };
    ROOT.querySelectorAll('[data-ntab]').forEach(b => b.onclick = () => { state.notifTab = b.dataset.ntab; render(); });
    ROOT.querySelectorAll('[data-ev-sound]').forEach(b => b.onclick = () => {
      const [ev, mode] = b.dataset.evSound.split(':');
      if (ev === 'courier') state.courierSoundMode = mode; else state.orderSoundMode = mode;
      if (window.SSBPNative && window.SSBPNative.setEventSound) window.SSBPNative.setEventSound(ev, mode);
      render();
    });
    ROOT.querySelectorAll('[data-pick-ev-sound]').forEach(b => b.onclick = () => {
      if (window.SSBPNative && window.SSBPNative.pickCustomSoundFor) window.SSBPNative.pickCustomSoundFor(b.dataset.pickEvSound);
      else toast('কাস্টম সাউন্ড পিকার Android APK-তে কাজ করে।');
    });
    if (g('btn-test-order-chime')) g('btn-test-order-chime').onclick = () => {
      pushLocalNotif('🎉 টেস্ট অর্ডার #99999', 'Shop Somoy — ৳1,890 (ক্যাশ সাউন্ড টেস্ট)', true, 'order', 0);
      render();
    };
    if (g('sw-live-mon')) g('sw-live-mon').onchange = e => {
      state.liveMonitorOn = !!e.target.checked;
      if (window.SSBPNative && window.SSBPNative.setLiveMonitor) window.SSBPNative.setLiveMonitor(state.liveMonitorOn);
      toast(state.liveMonitorOn ? 'ইনস্ট্যান্ট পুশ মনিটর চালু (১–২ সে.) ✓' : 'ব্যাকগ্রাউন্ড মনিটর বন্ধ');
    };
    if (g('btn-fix-battery')) g('btn-fix-battery').onclick = () => {
      if (window.SSBPNative && window.SSBPNative.requestBatteryIgnore) window.SSBPNative.requestBatteryIgnore();
    };
    ROOT.querySelectorAll('[data-apref]').forEach(inp => inp.onchange = () => {
      const k = inp.dataset.apref; state.alertPrefs[k] = !!inp.checked;
      localStorage.setItem(ALERT_PREFS_KEY, JSON.stringify(state.alertPrefs));
      syncNativeAlertPrefs();
    });

    // Live AJAX Hero Search
    if (g('btn-toggle-search')) g('btn-toggle-search').onclick = () => {
      state.searchOpen = !state.searchOpen;
      if (!state.searchOpen && state.searchQuery) { state.searchQuery = ''; state.page = 1; refreshOrdersBackground(true); }
      render();
      if (state.searchOpen) setTimeout(() => { const inp = g('input-order-search'); if (inp) inp.focus(); }, 40);
    };
    if (g('input-order-search')) {
      g('input-order-search').oninput = e => {
        state.searchQuery = e.target.value.trim();
        state.page = 1;
        clearTimeout(searchDebounce);
        searchDebounce = setTimeout(() => { refreshOrdersBackground(true); }, 250);
      };
    }

    // Modals: Status, Bulk Status, Courier, Track Eye
    if (g('btn-close-modal')) g('btn-close-modal').onclick = () => { state.modal = null; render(); };
    if (g('btn-eye-copy') && state.trackEyeData) g('btn-eye-copy').onclick = () => {
      if (window.SSBPNative && window.SSBPNative.copyText) window.SSBPNative.copyText(state.trackEyeData.cid);
      toast('ট্র্যাকিং নম্বর কপি হয়েছে ✓');
    };
    const savePackingLive = async (silentToast) => {
      if (!state.trackEyeData) return;
      const td = state.trackEyeData;
      const packed = !!g('eye-packed-sw')?.checked;
      const pnote = (g('eye-packing-note')?.value || '').trim();
      td.packed = packed;
      td.pnote = pnote;
      if (state.detailOrder && String(state.detailOrder.id) === String(td.id)) {
        state.detailOrder.packed = packed;
        state.detailOrder.packing_note = pnote;
      }
      const curList = (state.cache.orders[ordersKey()] && state.cache.orders[ordersKey()].orders) || [];
      const cachedOrd = curList.find(x => String(x.id) === String(td.id));
      if (cachedOrd) { cachedOrd.packed = packed; cachedOrd.packing_note = pnote; }
      ROOT.querySelectorAll(`[data-eye-track="${td.id}"]`).forEach(el => {
        el.dataset.eyePacked = packed ? '1' : '0';
        el.dataset.eyePnote = pnote;
        el.classList.toggle('packed', packed);
      });
      try {
        await api(`/orders/${td.id}/packing`, { method: 'POST', body: { packed, packing_note: pnote }, silent: true });
        if (!silentToast) toast(packed ? 'প্যাকিং সম্পন্ন ✓' : 'প্যাকিং আনমার্ক ✓');
      } catch (e) { toast(e.message); }
    };
    if (g('eye-packed-sw') && state.trackEyeData) g('eye-packed-sw').onchange = () => savePackingLive(false);
    if (g('eye-packing-note') && state.trackEyeData) g('eye-packing-note').onchange = () => savePackingLive(true);

    // Quick View Modal Controls
    if (g('btn-qv-copy') && state.quickViewOrder) g('btn-qv-copy').onclick = () => {
      const q = state.quickViewOrder;
      const txt = q.copy_text || `${q.customer_name}\n${q.phone}\n${q.address}`;
      if (window.SSBPNative && window.SSBPNative.copyText) window.SSBPNative.copyText(txt);
      else if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(() => {});
      toast('সম্পূর্ণ অর্ডার ডিটেইলস কপি হয়েছে ✓');
    };
    if (g('btn-qv-pixel') && state.quickViewOrder) g('btn-qv-pixel').onclick = async () => {
      const q = state.quickViewOrder;
      const msg = q.pixel_sent
        ? `অর্ডার #${q.id}-এর Purchase Pixel আগেই পাঠানো হয়েছে! আবার পাঠাতে চান?`
        : `অর্ডার #${q.id}-এর Purchase ইভেন্ট Meta/TikTok Pixel-এ পাঠাতে চান?`;
      if (!confirm(msg)) return;
      const btn = g('btn-qv-pixel');
      if (btn) btn.style.opacity = '0.5';
      try {
        const res = await api(`/orders/${q.id}/pixel`, { method: 'POST', silent: true });
        q.pixel_sent = true;
        const curList = (state.cache.orders[ordersKey()] && state.cache.orders[ordersKey()].orders) || [];
        const cachedOrd = curList.find(x => String(x.id) === String(q.id));
        if (cachedOrd) cachedOrd.pixel_sent = true;
        if (btn) {
          btn.classList.remove('blue'); btn.classList.add('green');
          btn.innerHTML = '<span style="font-size:16px;">📣</span>Pixel ✓';
          btn.style.opacity = '1';
        }
        ROOT.querySelectorAll(`[data-card-px="${q.id}"]`).forEach(el => { el.style.display = ''; });
        toast(res.message || 'Meta/TikTok Pixel পাঠানো হয়েছে ✓');
      } catch (e) {
        if (btn) btn.style.opacity = '1';
        toast(e.message);
      }
    };
    if (g('btn-qv-open-detail') && state.quickViewOrder) g('btn-qv-open-detail').onclick = () => {
      const id = state.quickViewOrder.id;
      state.modal = null; state.quickViewOrder = null;
      openOrderDetail(id);
    };
    ROOT.querySelectorAll('[data-qv-fraud]').forEach(b => b.onclick = async () => {
      if (!state.quickViewOrder || !state.quickViewOrder.phone) return toast('ফোন নম্বর নেই');
      const src = b.dataset.qvFraud;
      b.textContent = '...';
      try {
        const res = await api(`/fraud-check?phone=${encodeURIComponent(state.quickViewOrder.phone)}&refresh=1&source=${encodeURIComponent(src)}`);
        state.quickViewOrder.fraud = res;
        render();
        toast((res.api_notes && res.api_notes[src]) ? res.api_notes[src] : `${src === 'bdcourier' ? 'BD Courier' : 'Steadfast'} আপডেট ✓`);
      } catch (e) { toast(e.message); render(); }
    });
    ROOT.querySelectorAll('[data-set-status]').forEach(r => r.onclick = async () => {
      const st = r.dataset.setStatus;
      const isBulk = state.modal === 'bulk_status';
      state.modal = null; render();
      try {
        if (isBulk) {
          await api('/orders/bulk', { method: 'POST', body: { ids: state.selectedIds, action: 'status', status: st } });
          state.selectedIds = []; state.bulkMode = false; toast('বাল্ক স্ট্যাটাস আপডেট হয়েছে ✓');
        } else {
          const res = await api(`/orders/${state.targetOrderId}/status`, { method: 'POST', body: { status: st } });
          if (state.detailOrder && String(state.detailOrder.id) === String(state.targetOrderId)) state.detailOrder = res.order;
          toast('স্ট্যাটাস পরিবর্তন হয়েছে ✓');
        }
        render(); refreshOrdersBackground(true);
      } catch (e) { toast(e.message); }
    });
    ROOT.querySelectorAll('[data-send-via]').forEach(b => b.onclick = async () => {
      const id = state.targetOrderId, courier = b.dataset.sendVia;
      b.disabled = true; b.textContent = 'পাঠানো হচ্ছে...';
      try {
        const res = await api(`/orders/${id}/courier`, { method: 'POST', body: { courier } });
        state.modal = null;
        if (state.detailOrder && String(state.detailOrder.id) === String(id)) state.detailOrder = res.order;
        toast('কুরিয়ারে পাঠানো হয়েছে ✓'); render(); refreshOrdersBackground(true);
      } catch (e) { toast(e.message); b.disabled = false; b.textContent = 'আবার চেষ্টা করুন'; }
    });

    // Order Detail controls
    if (g('btn-back-orders')) g('btn-back-orders').onclick = () => { state.detailOrder = null; render(); refreshOrdersBackground(true); };
    if (g('btn-toggle-tl')) g('btn-toggle-tl').onclick = () => { state.detailTimelineOpen = !state.detailTimelineOpen; render(); };
    if (g('btn-toggle-fraud-dd')) g('btn-toggle-fraud-dd').onclick = () => { state.detailFraudOpen = !state.detailFraudOpen; render(); };
    if (g('btn-print-inv') && state.detailOrder) g('btn-print-inv').onclick = () => doPrint([state.detailOrder.id], 'invoice');
    if (g('btn-print-slip') && state.detailOrder) g('btn-print-slip').onclick = () => doPrint([state.detailOrder.id], 'slip');
    if (g('btn-open-wa-tpl') && state.detailOrder) g('btn-open-wa-tpl').onclick = () => { state.modal = 'wa_templates'; render(); };
    ROOT.querySelectorAll('[data-send-wa-tpl]').forEach(el => el.onclick = async () => {
      const o = state.detailOrder; if (!o) return;
      const key = el.dataset.sendWaTpl;
      let digits = String(o.phone || '').replace(/\D+/g, '');
      if (digits.startsWith('01') && digits.length === 11) digits = '88' + digits;
      if (!digits) return toast('সঠিক ফোন নম্বর নেই');
      const tpl = buildWaTemplates(o).find(t => t.key === key);
      const url = tpl ? `https://wa.me/${digits}?text=${encodeURIComponent(tpl.text)}` : `https://wa.me/${digits}`;
      state.modal = null;
      if (!o.wa_sent || typeof o.wa_sent !== 'object') o.wa_sent = {};
      o.wa_sent[key] = new Date().toISOString();
      render();
      api(`/orders/${o.id}/wa-log`, { method: 'POST', body: { template: key }, silent: true }).catch(() => {});
      if (window.SSBPNative && window.SSBPNative.openExternal) window.SSBPNative.openExternal(url);
      else window.open(url, '_blank');
    });
    if (g('btn-copy-addr') && state.detailOrder) g('btn-copy-addr').onclick = () => {
      const txt = state.detailOrder.copy_text || `${state.detailOrder.customer_name}\n${state.detailOrder.phone}\n${state.detailOrder.address}`;
      if (window.SSBPNative && window.SSBPNative.copyText) window.SSBPNative.copyText(txt);
      else if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(() => {});
      toast('সম্পূর্ণ অর্ডার ডিটেইলস কপি হয়েছে ✓');
    };
    if (g('btn-save-inline-note') && state.detailOrder) g('btn-save-inline-note').onclick = async () => {
      const note = g('detail-inline-note')?.value || '';
      const btn = g('btn-save-inline-note');
      if (btn) btn.textContent = '...';
      try {
        await api(`/orders/${state.detailOrder.id}/note`, { method: 'POST', body: { note }, silent: true });
        state.detailOrder.note = note;
        const slot = g('detail-hero-note-slot');
        if (slot) slot.innerHTML = note ? `<div class="hero-admin-note">📝 অ্যাডমিন নোট: ${esc(note)}</div>` : '';
        toast('অ্যাডমিন নোট সেভ ✓');
      } catch (e) { toast(e.message); }
      if (btn) btn.textContent = 'সেভ';
    };
    if (g('btn-detail-quick-pack') && state.detailOrder) g('btn-detail-quick-pack').onclick = async () => {
      const o = state.detailOrder;
      const next = !o.packed;
      const btn = g('btn-detail-quick-pack');
      if (btn) btn.style.opacity = '0.5';
      try {
        await api(`/orders/${o.id}/packing`, { method: 'POST', body: { packed: next, packing_note: o.packing_note || '' }, silent: true });
        o.packed = next;
        if (btn) {
          btn.classList.toggle('packed', next);
          btn.textContent = next ? '📦 Packed ✓' : '⬜ Pack';
          btn.style.opacity = '1';
        }
        ROOT.querySelectorAll(`[data-eye-track="${o.id}"]`).forEach(el => {
          el.dataset.eyePacked = next ? '1' : '0';
          el.classList.toggle('packed', next);
        });
        toast(next ? 'প্যাকিং সম্পন্ন ✓' : 'প্যাকিং আনমার্ক ✓');
      } catch (e) {
        if (btn) btn.style.opacity = '1';
        toast(e.message);
      }
    };
    ROOT.querySelectorAll('[data-open-rel-order]').forEach(r => r.onclick = () => {
      openOrderDetail(r.dataset.openRelOrder);
    });
    if (g('act-trash-order') && state.detailOrder) g('act-trash-order').onclick = async () => {
      if (!confirm(`অর্ডার #${state.detailOrder.id} ট্র্যাশে পাঠাবেন?`)) return;
      try {
        await api('/orders/bulk', { method: 'POST', body: { ids: [state.detailOrder.id], action: 'trash' } });
        state.modal = null; state.detailOrder = null;
        toast('অর্ডার ট্র্যাশে পাঠানো হয়েছে ✓');
        render(); refreshOrdersBackground(false);
      } catch (e) { toast(e.message); }
    };
    if (g('btn-check-fraud')) g('btn-check-fraud').onclick = async () => {
      try { state.detailOrder.fraud = await api(`/fraud-check?phone=${encodeURIComponent(g('btn-check-fraud').dataset.phone)}&refresh=1&source=steadfast`); state.detailFraudOpen = true; render(); toast('Steadfast স্কোর আপডেট ✓'); }
      catch (e) { toast(e.message); }
    };
    if (g('btn-check-bdcourier')) g('btn-check-bdcourier').onclick = async () => {
      try {
        const res = await api(`/fraud-check?phone=${encodeURIComponent(g('btn-check-bdcourier').dataset.phone)}&refresh=1&source=bdcourier`);
        state.detailOrder.fraud = res; state.detailFraudOpen = true; render();
        toast((res.api_notes && res.api_notes.bdcourier) ? res.api_notes.bdcourier : 'BD Courier স্কোর আপডেট ✓');
      } catch (e) { toast(e.message); }
    };
    if (g('btn-detail-convert') && state.detailOrder) g('btn-detail-convert').onclick = () => { openConvertOrderForm(state.detailOrder); };
    if (g('btn-refresh-courier')) g('btn-refresh-courier').onclick = async () => { try { const r = await api(`/orders/${state.detailOrder.id}/courier-refresh`, { method: 'POST' }); state.detailOrder = r.order; toast('আপডেট হয়েছে ✓'); render(); } catch (e) { toast(e.message); } };
    if (g('btn-detail-menu')) g('btn-detail-menu').onclick = () => { state.modal = 'detail_menu'; render(); };
    if (g('btn-open-edit')) g('btn-open-edit').onclick = () => openEditModal();
    if (g('act-edit-order')) g('act-edit-order').onclick = () => openEditModal();
    if (g('act-toggle-block')) g('act-toggle-block').onclick = async () => { const isB = state.detailOrder.fraud && state.detailOrder.fraud.blocked; try { await api('/blocked', { method: 'POST', body: { type: 'phone', value: state.detailOrder.phone, action: isB ? 'unblock' : 'block' } }); state.modal = null; toast(isB ? 'আনব্লক ✓' : 'ব্লক ✓'); openOrderDetail(state.detailOrder.id); } catch (e) { toast(e.message); } };
    if (g('act-reset-courier')) g('act-reset-courier').onclick = async () => { if (!confirm('কুরিয়ার তথ্য রিসেট করবেন?')) return; try { const r = await api(`/orders/${state.detailOrder.id}/courier-reset`, { method: 'POST' }); state.detailOrder = r.order; state.modal = null; toast('রিসেট ✓'); render(); } catch (e) { toast(e.message); } };

    // Product Image Lightbox (Zoom / Touch-Hold Image Copy / Redirect to Product Edit / Save)
    ROOT.querySelectorAll('[data-zoom-img]').forEach(im => im.onclick = e => {
      e.stopPropagation();
      state.zoomImg = { url: im.dataset.zoomImg, name: im.dataset.zoomName || 'পণ্যের ছবি', pid: Number(im.dataset.zoomPid || 0) };
      render();
    });
    if (g('btn-lb-close')) g('btn-lb-close').onclick = () => { state.zoomImg = null; render(); };
    if (g('img-lb-bg')) g('img-lb-bg').onclick = e => { if (e.target.id === 'img-lb-bg') { state.zoomImg = null; render(); } };
    if (g('img-lb-pic') && state.zoomImg) {
      let imgLp = null;
      const pic = g('img-lb-pic');
      pic.addEventListener('touchstart', () => {
        imgLp = setTimeout(() => {
          if (navigator.vibrate) try { navigator.vibrate(25); } catch (_) {}
          if (window.SSBPNative && window.SSBPNative.copyImageToClipboard) window.SSBPNative.copyImageToClipboard(state.zoomImg.url);
          else toast('ছবি কপি হয়েছে ✓');
        }, 450);
      }, { passive: true });
      pic.addEventListener('touchend', () => clearTimeout(imgLp), { passive: true });
      pic.addEventListener('touchmove', () => clearTimeout(imgLp), { passive: true });
      pic.oncontextmenu = e => {
        e.preventDefault();
        if (window.SSBPNative && window.SSBPNative.copyImageToClipboard) window.SSBPNative.copyImageToClipboard(state.zoomImg.url);
      };
    }
    if (g('btn-lb-edit-prod') && state.zoomImg && state.zoomImg.pid > 0) g('btn-lb-edit-prod').onclick = async () => {
      const pid = state.zoomImg.pid;
      state.zoomImg = null;
      try {
        const res = await api(`/products/${pid}`);
        state.editProductData = Object.assign({ image_base64: '', gallery_base64: [] }, res.product || {});
        state.detailOrder = null; state.nav = 'products'; state.productSub = 'edit';
        render(); window.scrollTo(0, 0);
      } catch (e) { toast(e.message); render(); }
    };
    if (g('btn-lb-save') && state.zoomImg) g('btn-lb-save').onclick = () => {
      if (window.SSBPNative && window.SSBPNative.downloadImage) window.SSBPNative.downloadImage(state.zoomImg.url, state.zoomImg.name);
      else window.open(state.zoomImg.url, '_blank');
    };

    // New / Edit Order (Exact WP Admin AI Assist + Manual Copy)
    if (g('btn-new-order')) g('btn-new-order').onclick = () => {
      state.modal = 'new_order'; state.newOrderMode = state.boot.has_ai ? 'ai' : 'manual';
      state.aiStep = state.newOrderMode === 'ai' ? 1 : 2;
      state.aiBannerMsg = ''; state.aiBannerDone = false; state.aiCanRetry = false; state.aiHasUnmatched = false; state.aiEditedFields = {};
      state.formFraudMenuOpen = false;
      state.ajaxProducts = []; state.ajaxProdQuery = ''; state.formFraudRes = null;
      state.formDraft = { customer_name: '', phone: '', address: '', shipping: Number(state.appSettings.defaultShipDhaka || 70), discount: 0, note: '', status: 'pending', raw_message: '', items: [] };
      render();
    };
    ROOT.querySelectorAll('[data-nmode]').forEach(b => b.onclick = () => {
      syncDraftFromDom();
      state.newOrderMode = b.dataset.nmode;
      state.aiStep = state.newOrderMode === 'ai' ? 1 : 2;
      state.aiBannerMsg = '';
      render();
    });
    if (g('btn-back-ai-msg')) g('btn-back-ai-msg').onclick = () => { syncDraftFromDom(); state.aiStep = 1; render(); };
    if (g('btn-add-blank-item')) g('btn-add-blank-item').onclick = () => {
      syncDraftFromDom();
      state.formDraft.items.push({ product_id: 0, name: 'কাস্টম পণ্য', qty: 1, unit_price: 0, image: '' });
      render();
    };
    ['f-name', 'f-phone', 'f-address', 'f-note'].forEach(fid => {
      if (g(fid)) g(fid).addEventListener('input', () => { state.aiEditedFields[fid] = true; });
    });
    const recalcOrderFormTotals = () => {
      if (!state.formDraft) return;
      state.formDraft.shipping = Number(g('f-shipping')?.value || 0);
      state.formDraft.discount = Number(g('f-discount')?.value || 0);
      const sub = (state.formDraft.items || []).reduce((s, it) => s + (Number(it.unit_price) || 0) * (Number(it.qty) || 1), 0);
      const grand = Math.max(0, sub + (Number(state.formDraft.shipping) || 0) - (Number(state.formDraft.discount) || 0));
      if (g('f-sub-val')) g('f-sub-val').textContent = fmtTk(sub);
      if (g('f-grand-val')) g('f-grand-val').textContent = fmtTk(grand);
    };
    if (g('f-shipping')) g('f-shipping').oninput = recalcOrderFormTotals;
    if (g('f-discount')) g('f-discount').oninput = recalcOrderFormTotals;
    ROOT.querySelectorAll('input[name="f-ost"]').forEach(r => r.onchange = () => { if (state.formDraft) state.formDraft.status = r.value; });
    ROOT.querySelectorAll('[data-item-qty]').forEach(i => i.oninput = () => { state.formDraft.items[i.dataset.itemQty].qty = Math.max(1, Number(i.value) || 1); recalcOrderFormTotals(); });
    ROOT.querySelectorAll('[data-item-price]').forEach(i => i.oninput = () => { state.formDraft.items[i.dataset.itemPrice].unit_price = Math.max(0, Number(i.value) || 0); recalcOrderFormTotals(); });
    ROOT.querySelectorAll('[data-ship-preset]').forEach(b => b.onclick = () => {
      if (g('f-shipping')) g('f-shipping').value = Number(b.dataset.shipPreset);
      recalcOrderFormTotals();
    });
    if (g('btn-form-fraud')) g('btn-form-fraud').onclick = () => {
      syncDraftFromDom();
      state.formFraudMenuOpen = !state.formFraudMenuOpen;
      render();
    };
    ROOT.querySelectorAll('[data-form-fraud-src]').forEach(b => b.onclick = async () => {
      syncDraftFromDom();
      const ph = (state.formDraft.phone || '').trim();
      const src = b.dataset.formFraudSrc;
      if (ph.length < 10) return toast('সঠিক ফোন নম্বর দিন');
      b.textContent = 'চেক হচ্ছে...';
      try {
        const res = await api(`/fraud-check?phone=${encodeURIComponent(ph)}&refresh=1&source=${encodeURIComponent(src)}`);
        state.formFraudRes = res;
        state.formFraudMenuOpen = false;
        render();
        if (res.api_notes && res.api_notes[src]) toast(res.api_notes[src]);
        else toast(`${src === 'bdcourier' ? 'BD Courier' : 'Steadfast'} চেক সম্পন্ন ও সেভ ✓`);
      } catch (e) { toast(e.message); render(); }
    });
    if (g('f-prod-ajax')) {
      g('f-prod-ajax').oninput = (e) => {
        const q = e.target.value.trim(); state.ajaxProdQuery = q; clearTimeout(searchDebounce);
        if (q.length < 2) { state.ajaxProducts = []; const b = g('ajax-suggest-box'); if (b) b.innerHTML = ''; return; }
        searchDebounce = setTimeout(async () => {
          try { const res = await api(`/products?search=${encodeURIComponent(q)}`, { silent: true }); state.ajaxProducts = res.products || []; const b = g('ajax-suggest-box'); if (b) { b.innerHTML = renderAjaxSuggestHtml(); bindAjaxPickHandlers(); } } catch (_) {}
        }, 200);
      };
    }
    bindAjaxPickHandlers();
    const applyAiParsed = (r, respectEdits) => {
      const p = r.parsed || {};
      if (p.name && (!respectEdits || !state.aiEditedFields['f-name'])) state.formDraft.customer_name = p.name;
      if (p.phone && (!respectEdits || !state.aiEditedFields['f-phone'])) state.formDraft.phone = p.phone;
      if (p.address && (!respectEdits || !state.aiEditedFields['f-address'])) state.formDraft.address = p.address;
      if (Number(p.shipping) > 0) state.formDraft.shipping = Number(p.shipping);
      if (Number(p.discount) > 0) state.formDraft.discount = Number(p.discount);
      if (p.note && (!respectEdits || !state.aiEditedFields['f-note'])) state.formDraft.note = p.note;
      if (r.fraud) state.formFraudRes = r.fraud;
      if (Array.isArray(p.items) && p.items.length) state.formDraft.items = p.items;
    };
    const runStage2Ai = (msg, isRetry) => {
      if (!msg) return;
      state.aiCanRetry = false;
      state.aiBannerDone = false;
      state.aiBannerMsg = '🤖 AI পণ্য ও দাম মিলিয়ে দেখছে... ফর্মে কাজ চালিয়ে যান — আপনি যা বদলাবেন, AI তা বদলাবে না।';
      render();
      api('/ai/parse', { method: 'POST', body: { message: msg, stage: 'ai', retry: !!isRetry }, silent: true }).then(r2 => {
        if (state.modal !== 'new_order') return;
        syncDraftFromDom();
        applyAiParsed(r2, true);
        state.aiHasUnmatched = !!r2.has_unmatched;
        state.aiBannerDone = !!r2.ai_used;
        state.aiCanRetry = !r2.ai_used;
        state.aiBannerMsg = r2.ai_used
          ? '✓ AI মিলিয়ে দিয়েছে — একবার দেখে নিন।'
          : (r2.ai_error ? `⚠️ ${r2.ai_error}` : '⚠️ AI ব্যস্ত বা সংযোগ ব্যর্থ — আবার চেষ্টা করুন।');
        render();
      }).catch(() => {
        if (state.modal !== 'new_order') return;
        state.aiBannerDone = false;
        state.aiCanRetry = true;
        state.aiBannerMsg = '⚠️ AI সার্ভারে সংযোগ ব্যর্থ — আবার চেষ্টা করুন।';
        render();
      });
    };
    if (g('btn-ai-retry')) g('btn-ai-retry').onclick = () => {
      syncDraftFromDom();
      runStage2Ai((state.formDraft && state.formDraft.raw_message) || '', true);
    };
    if (g('btn-ai-parse')) g('btn-ai-parse').onclick = async () => {
      const msg = (g('ai-msg-input')?.value || '').trim(); if (!msg) return toast('মেসেজ পেস্ট করুন');
      state.formDraft.raw_message = msg;
      state.aiEditedFields = {};
      state.aiCanRetry = false;
      g('btn-ai-parse').textContent = 'বিশ্লেষণ হচ্ছে...';
      try {
        const r1 = await api('/ai/parse', { method: 'POST', body: { message: msg, stage: 'local' } });
        applyAiParsed(r1, false);
        state.aiHasUnmatched = !!r1.has_unmatched;
        state.aiStep = 2;
        if (r1.local_sure) {
          state.aiBannerDone = true;
          state.aiBannerMsg = '✓ মেসেজ থেকে সব তথ্য ও পণ্য নিশ্চিতভাবে মেলানো হয়েছে — একবার দেখে নিন।';
          render();
        } else if (r1.ai_pending) {
          runStage2Ai(msg);
        } else {
          state.aiBannerDone = false;
          state.aiCanRetry = true;
          state.aiBannerMsg = r1.ai_error ? `⚠️ ${r1.ai_error}` : '✓ মেসেজ থেকে ফর্ম ভরা হয়েছে — AI দিয়ে আবার চেষ্টা করতে পারেন।';
          render();
        }
      } catch (e) { toast(e.message); render(); }
    };
    ROOT.querySelectorAll('[data-item-inc]').forEach(b => b.onclick = () => { syncDraftFromDom(); state.formDraft.items[b.dataset.itemInc].qty++; render(); });
    ROOT.querySelectorAll('[data-item-dec]').forEach(b => b.onclick = () => { syncDraftFromDom(); const it = state.formDraft.items[b.dataset.itemDec]; if (it.qty > 1) it.qty--; render(); });
    ROOT.querySelectorAll('[data-item-del]').forEach(b => b.onclick = () => { syncDraftFromDom(); state.formDraft.items.splice(b.dataset.itemDel, 1); render(); });
    if (g('btn-submit-order')) g('btn-submit-order').onclick = async () => {
      syncDraftFromDom(); g('btn-submit-order').disabled = true;
      try {
        const isE = state.modal === 'edit_order';
        const r = await api(isE ? `/orders/${state.formDraft.id}` : '/orders', { method: 'POST', body: state.formDraft });
        state.modal = null; state.detailOrder = r.order; toast(isE ? 'আপডেট ✓' : 'অর্ডার তৈরি ✓'); render(); refreshOrdersBackground(true);
      } catch (e) { toast(e.message); g('btn-submit-order').disabled = false; }
    };

    // Products Tab (Upload + Full Edit + Multi-Image Gallery)
    if (g('btn-open-prod-upload')) g('btn-open-prod-upload').onclick = () => { state.productSub = 'upload'; state.uploadImgBase64 = ''; state.uploadGallery = []; render(); };
    if (g('btn-prod-back')) g('btn-prod-back').onclick = () => { state.productSub = 'list'; state.editProductData = null; render(); };
    ROOT.querySelectorAll('[data-utype]').forEach(b => b.onclick = () => { state.uploadType = b.dataset.utype; render(); });
    if (g('btn-add-var-row')) g('btn-add-var-row').onclick = () => { state.uploadVariations.push({ name: '', price: '', stock: '' }); render(); };
    ROOT.querySelectorAll('[data-vname]').forEach(i => i.oninput = () => state.uploadVariations[i.dataset.vname].name = i.value);
    ROOT.querySelectorAll('[data-vprice]').forEach(i => i.oninput = () => state.uploadVariations[i.dataset.vprice].price = i.value);
    ROOT.querySelectorAll('[data-vstock]').forEach(i => i.oninput = () => state.uploadVariations[i.dataset.vstock].stock = i.value);
    if (g('up-prod-img')) g('up-prod-img').onchange = e => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = () => { state.uploadImgBase64 = r.result; render(); }; r.readAsDataURL(f); };
    if (g('up-gal-img')) g('up-gal-img').onchange = e => {
      const files = Array.from(e.target.files || []).slice(0, 8);
      files.forEach(f => { const r = new FileReader(); r.onload = () => { state.uploadGallery.push(r.result); render(); }; r.readAsDataURL(f); });
    };
    ROOT.querySelectorAll('[data-del-gal]').forEach(b => b.onclick = () => { state.uploadGallery.splice(Number(b.dataset.delGal), 1); render(); });
    ROOT.querySelectorAll('[data-prod-edit]').forEach(b => b.onclick = async () => {
      try {
        const res = await api(`/products/${b.dataset.prodEdit}`);
        state.editProductData = Object.assign({ image_base64: '', gallery_base64: [] }, res.product || {});
        state.productSub = 'edit';
        render();
      } catch (e) { toast(e.message); }
    });
    if (g('ed-prod-img') && state.editProductData) g('ed-prod-img').onchange = e => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = () => { state.editProductData.image_base64 = r.result; render(); }; r.readAsDataURL(f); };
    if (g('ed-gal-img') && state.editProductData) g('ed-gal-img').onchange = e => {
      const files = Array.from(e.target.files || []).slice(0, 8);
      if (!Array.isArray(state.editProductData.gallery_base64)) state.editProductData.gallery_base64 = [];
      files.forEach(f => { const r = new FileReader(); r.onload = () => { state.editProductData.gallery_base64.push(r.result); render(); }; r.readAsDataURL(f); });
    };
    ROOT.querySelectorAll('[data-del-ed-old-gal]').forEach(b => b.onclick = () => { state.editProductData.gallery.splice(Number(b.dataset.delEdOldGal), 1); render(); });
    ROOT.querySelectorAll('[data-del-ed-new-gal]').forEach(b => b.onclick = () => { state.editProductData.gallery_base64.splice(Number(b.dataset.delEdNewGal), 1); render(); });
    ROOT.querySelectorAll('[data-ev-reg]').forEach(i => i.oninput = () => { if (state.editProductData && state.editProductData.variations) state.editProductData.variations[i.dataset.evReg].regular_price = i.value; });
    ROOT.querySelectorAll('[data-ev-sale]').forEach(i => i.oninput = () => { if (state.editProductData && state.editProductData.variations) state.editProductData.variations[i.dataset.evSale].sale_price = i.value; });
    ROOT.querySelectorAll('[data-ev-stk]').forEach(i => i.oninput = () => { if (state.editProductData && state.editProductData.variations) state.editProductData.variations[i.dataset.evStk].stock_quantity = i.value; });
    if (g('btn-save-edit-product') && state.editProductData) g('btn-save-edit-product').onclick = async () => {
      const btn = g('btn-save-edit-product'), ep = state.editProductData;
      btn.disabled = true; btn.textContent = 'সেভ হচ্ছে...';
      try {
        await api(`/products/${ep.id}`, { method: 'POST', body: {
          name: (g('ed-name')?.value || '').trim(),
          sku: (g('ed-sku')?.value || '').trim(),
          weight: (g('ed-weight')?.value || '').trim(),
          regular_price: g('ed-reg')?.value || '',
          sale_price: g('ed-sale')?.value || '',
          cost_price: g('ed-cost')?.value || '',
          manage_stock: !!g('ed-manage-stock')?.checked,
          stock_quantity: g('ed-stock')?.value || '',
          stock_status: g('ed-stock-st')?.value || 'instock',
          category_id: g('ed-cat')?.value || '',
          status: g('ed-status')?.value || 'publish',
          short_description: g('ed-short')?.value || '',
          description: g('ed-desc')?.value || '',
          image_base64: ep.image_base64 || '',
          keep_gallery_ids: (ep.gallery || []).map(x => x.id),
          gallery_base64: ep.gallery_base64 || [],
          variations: ep.type === 'variable' ? (ep.variations || []) : undefined,
        } });
        toast('পণ্য আপডেট হয়েছে ✓');
        state.productSub = 'list'; state.editProductData = null; render(); refreshProductsBackground(false);
      } catch (e) { toast(e.message); btn.disabled = false; btn.textContent = 'পরিবর্তন সেভ করুন ✓'; }
    };
    if (g('btn-create-product')) g('btn-create-product').onclick = async () => {
      const btn = g('btn-create-product'), name = (g('up-name')?.value || '').trim();
      if (!name) return toast('পণ্যের নাম দিন');
      btn.disabled = true; btn.textContent = 'আপলোড হচ্ছে...';
      try {
        await api('/products', { method: 'POST', body: {
          type: state.uploadType, name,
          regular_price: g('up-reg')?.value || '', sale_price: g('up-sale')?.value || '',
          cost_price: g('up-cost')?.value || '', stock_quantity: g('up-stock')?.value || '',
          attr_name: g('up-attr-name')?.value || 'Color', variations: state.uploadVariations,
          category_id: g('up-cat')?.value || '', status: g('up-status')?.value || 'publish',
          short_description: g('up-short')?.value || '', description: g('up-desc')?.value || '',
          image_base64: state.uploadImgBase64, gallery_base64: state.uploadGallery,
        } });
        toast('নতুন পণ্য পাবলিশ হয়েছে ✓'); state.productSub = 'list'; render(); refreshProductsBackground(false);
      } catch (e) { toast(e.message); btn.disabled = false; btn.textContent = 'পণ্য পাবলিশ করুন ✓'; }
    };
    if (g('btn-prod-search')) g('btn-prod-search').onclick = () => { state.productSearch = g('input-prod-search')?.value || ''; state.productPage = 1; refreshProductsBackground(false); };
    ROOT.querySelectorAll('[data-ppage]').forEach(b => b.onclick = () => {
      const p = Number(b.dataset.ppage); if (p < 1) return;
      state.productPage = p; render(); window.scrollTo(0, 0); refreshProductsBackground(false);
    });
    ROOT.querySelectorAll('[data-prod-save]').forEach(b => b.onclick = async () => { const id = b.dataset.prodSave; try { await api(`/products/${id}`, { method: 'POST', body: { regular_price: g(`pr-price-${id}`)?.value, stock_quantity: g(`pr-stock-${id}`)?.value } }); toast('আপডেট ✓'); refreshProductsBackground(true); } catch (e) { toast(e.message); } });
    ROOT.querySelectorAll('[data-prod-toggle]').forEach(b => b.onclick = async () => { try { await api(`/products/${b.dataset.prodToggle}`, { method: 'POST', body: { status: b.dataset.status } }); toast('আপডেট ✓'); refreshProductsBackground(true); } catch (e) { toast(e.message); } });

    // Profit
    ROOT.querySelectorAll('[data-prange]').forEach(b => b.onclick = () => { state.profitRange = b.dataset.prange; render(); refreshProfitBackground(false); });
    if (g('btn-refresh-profit')) g('btn-refresh-profit').onclick = () => refreshProfitBackground(false);
    if (g('btn-save-ad')) g('btn-save-ad').onclick = async () => { try { await api('/profit/ad-spend', { method: 'POST', body: { amount: Number(g('input-ad-spend')?.value || 0) } }); toast('অ্যাড খরচ সেভ ✓'); refreshProfitBackground(false); } catch (e) { toast(e.message); } };

    // Tools Sub-views & Control Center Loaders
    ROOT.querySelectorAll('[data-tsub]').forEach(el => el.onclick = async () => {
      state.toolSub = el.dataset.tsub; render();
      try {
        if (state.toolSub === 'license') { state.toolData.license = await api('/ssbp/license'); render(); }
        else if (state.toolSub === 'meta') { state.toolData.meta = await api('/ssbp/meta'); render(); }
        else if (state.toolSub === 'ai' || state.toolSub === 'app_settings') {
          if (state.boot && state.boot.user && state.boot.user.can_profit) {
            state.toolData.ai = await api('/ssbp/ai', { silent: true }); render();
          }
        }
        else if (state.toolSub === 'fraud_cfg') { state.toolData.fraudCfg = await api('/ssbp/fraud-settings'); render(); }
        else if (state.toolSub === 'courier_cfg') { state.toolData.courierCfg = await api('/ssbp/courier-settings'); render(); }
        else if (state.toolSub === 'order_tools') { state.toolData.orderTools = await api('/ssbp/order-tools'); render(); }
        else if (state.toolSub === 'site_health') { state.toolData.siteHealth = await api('/ssbp/site-health'); render(); }
        else if (state.toolSub === 'plugins') { const r = await api('/wp/plugins'); state.toolData.plugins = r.plugins || []; render(); }
        else if (state.toolSub === 'low_stock') { state.cache.lowStock = await api('/low-stock'); saveCache(); render(); }
        else if (state.toolSub === 'blocked') { const r = await api('/blocked'); state.cache.blocked = r.items || []; saveCache(); render(); }
      } catch (e) { toast(e.message); }
    });

    if (g('btn-save-cc')) g('btn-save-cc').onclick = async () => {
      try {
        await api('/ssbp/courier-settings', { method: 'POST', body: {
          steadfast_enabled: !!g('cc-sf')?.checked, pathao_enabled: !!g('cc-pt')?.checked,
          redx_enabled: !!g('cc-rx')?.checked, auto_status: !!g('cc-auto')?.checked,
          slips_per_page: g('cc-spp')?.value || '6',
          steadfast_api_key: g('cc-sf-key')?.value || '', steadfast_secret_key: g('cc-sf-sec')?.value || '',
        } });
        toast('কুরিয়ার ও স্লিপ সেটিংস সেভ হয়েছে ✓');
      } catch (e) { toast(e.message); }
    };
    if (g('btn-save-ot')) g('btn-save-ot').onclick = async () => {
      try {
        await api('/ssbp/order-tools', { method: 'POST', body: {
          invoice_enabled: !!g('ot-inv')?.checked, note_column: !!g('ot-note')?.checked,
          packing_slip_layout: g('ot-layout')?.value || 'split',
          business_name: g('ot-bname')?.value || '', business_phone: g('ot-bphone')?.value || '',
          brand_color: g('ot-color')?.value || '#0b2a78',
        } });
        toast('অর্ডার টুলস সেটিংস সেভ হয়েছে ✓');
      } catch (e) { toast(e.message); }
    };
    ROOT.querySelectorAll('[data-site-fix]').forEach(b => b.onclick = async () => {
      try {
        const r = await api('/ssbp/site-fix', { method: 'POST', body: { action: b.dataset.siteFix } });
        toast(r.message || 'সম্পন্ন ✓');
        state.toolData.siteHealth = await api('/ssbp/site-health'); render();
      } catch (e) { toast(e.message); }
    });

    if (g('btn-lic-recheck-tool')) g('btn-lic-recheck-tool').onclick = async () => { try { state.toolData.license = await api('/ssbp/license/recheck', { method: 'POST' }); toast('লাইসেন্স আপডেট ✓'); render(); } catch (e) { toast(e.message); } };
    if (g('btn-lic-renew')) g('btn-lic-renew').onclick = () => {
      const url = g('btn-lic-renew').dataset.renewUrl || 'https://ss.shopsomoy.com/ss-business-pro/';
      if (window.SSBPNative && window.SSBPNative.openExternal) window.SSBPNative.openExternal(url);
      else window.open(url, '_blank');
    };
    if (g('btn-lic-activate')) g('btn-lic-activate').onclick = async () => {
      const k = (g('lic-new-key')?.value || '').trim();
      if (!k) return toast('নতুন লাইসেন্স কী লিখুন');
      try { state.toolData.license = await api('/ssbp/license/activate', { method: 'POST', body: { license_key: k } }); toast('লাইসেন্স অ্যাক্টিভ হয়েছে ✓'); render(); } catch (e) { toast(e.message); }
    };
    if (g('btn-lic-deactivate')) g('btn-lic-deactivate').onclick = async () => {
      if (!confirm('লাইসেন্স ডিঅ্যাক্টিভ করবেন? ডিঅ্যাক্টিভ করলে অ্যাপ ও প্রো ফিচার বন্ধ হয়ে যাবে।')) return;
      try { await api('/ssbp/license/deactivate', { method: 'POST' }); toast('লাইসেন্স ডিঅ্যাক্টিভ হয়েছে'); bootApp(); } catch (e) { toast(e.message); }
    };
    if (g('btn-save-meta')) g('btn-save-meta').onclick = async () => { try { await api('/ssbp/meta', { method: 'POST', body: { fb_pixel_id: g('m-fb-id')?.value || '', fb_access_token: g('m-fb-tok')?.value || '', tiktok_pixel_id: g('m-tt-id')?.value || '', immediate_purchase: !!g('m-imm')?.checked } }); toast('Meta সেটিংস সেভ ✓'); } catch (e) { toast(e.message); } };
    if (g('btn-save-ai')) g('btn-save-ai').onclick = async () => {
      try {
        state.toolData.ai = await api('/ssbp/ai', { method: 'POST', body: { provider: g('ai-prov')?.value || 'none', api_key: g('ai-key')?.value || '', daily_limit: Number(g('ai-lim')?.value || 60) } });
        toast('AI সেটিংস সেভ হয়েছে ✓');
        render();
      } catch (e) { toast(e.message); }
    };
    if (g('btn-test-ai')) g('btn-test-ai').onclick = async () => {
      const btn = g('btn-test-ai'); btn.textContent = 'টেস্ট হচ্ছে...';
      try {
        const r = await api('/ssbp/ai/test', { method: 'POST' });
        toast(r.message || 'AI API সংযোগ সফল ✓');
      } catch (e) { toast(e.message); }
      btn.textContent = '⚡ API টেস্ট';
    };
    const runAiChat = async (question) => {
      const q = (question || '').trim();
      if (!q) return toast('প্রশ্ন লিখুন');
      const hist = state.aiChat.slice(-6).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
      state.aiChat.push({ role: 'user', text: q });
      state.aiChat.push({ role: 'bot', text: '⏳ AI উত্তর তৈরি করছে...' });
      render();
      const logEl = g('ai-chat-log'); if (logEl) logEl.scrollTop = logEl.scrollHeight;
      try {
        const r = await api('/ssbp/ai/ask', { method: 'POST', body: { question: q, history: hist }, silent: true });
        state.aiChat[state.aiChat.length - 1] = { role: 'bot', text: r.answer || 'উত্তর পাওয়া যায়নি।' };
      } catch (e) {
        state.aiChat[state.aiChat.length - 1] = { role: 'bot', text: '⚠️ ' + e.message };
      }
      render();
      const logEl2 = g('ai-chat-log'); if (logEl2) logEl2.scrollTop = logEl2.scrollHeight;
    };
    if (g('btn-ai-ask')) g('btn-ai-ask').onclick = () => runAiChat(g('ai-ask-q')?.value || '');
    if (g('ai-ask-q')) g('ai-ask-q').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); runAiChat(g('ai-ask-q').value); } };
    ROOT.querySelectorAll('[data-ai-qchip]').forEach(c => c.onclick = () => runAiChat(c.dataset.aiQchip));
    if (g('btn-ai-clear')) g('btn-ai-clear').onclick = () => { state.aiChat = []; render(); };
    if (g('btn-save-fc')) g('btn-save-fc').onclick = async () => { try { await api('/ssbp/fraud-settings', { method: 'POST', body: { phone_11_digit: !!g('fc-11')?.checked, dup_restrict: !!g('fc-dup')?.checked, dup_hours: Number(g('fc-hrs')?.value || 24) } }); toast('ফ্রড সেটিংস সেভ ✓'); } catch (e) { toast(e.message); } };
    ROOT.querySelectorAll('[data-toggle-pl]').forEach(inp => inp.onchange = async () => { try { await api('/wp/plugins/toggle', { method: 'POST', body: { file: inp.dataset.togglePl, activate: !!inp.checked } }); toast('প্লাগইন আপডেট ✓'); const r = await api('/wp/plugins'); state.toolData.plugins = r.plugins || []; render(); } catch (e) { toast(e.message); inp.checked = !inp.checked; } });
    if (g('btn-add-block')) g('btn-add-block').onclick = async () => { const ph = (g('input-block-phone')?.value || '').trim(); if (!ph) return toast('ফোন নম্বর দিন'); try { await api('/blocked', { method: 'POST', body: { type: 'phone', value: ph, action: 'block' } }); toast('ব্লক ✓'); const r = await api('/blocked'); state.cache.blocked = r.items || []; render(); } catch (e) { toast(e.message); } };
    ROOT.querySelectorAll('[data-unblock]').forEach(b => b.onclick = async () => { try { await api('/blocked', { method: 'POST', body: { type: b.dataset.btype, value: b.dataset.unblock, action: 'unblock' } }); toast('আনব্লক ✓'); const r = await api('/blocked'); state.cache.blocked = r.items || []; render(); } catch (e) { toast(e.message); } });
    if (g('btn-run-fraud')) g('btn-run-fraud').onclick = async () => { const ph = (g('input-fraud-phone')?.value || '').trim(); if (!ph) return toast('ফোন নম্বর দিন'); try { state.fraudResult = await api(`/fraud-check?phone=${encodeURIComponent(ph)}&refresh=1`); render(); } catch (e) { toast(e.message); } };
    ROOT.querySelectorAll('[data-open-lowstock-edit]').forEach(el => el.onclick = async () => {
      try {
        const res = await api(`/products/${el.dataset.openLowstockEdit}`);
        state.editProductData = Object.assign({ image_base64: '', gallery_base64: [] }, res.product || {});
        state.nav = 'products'; state.productSub = 'edit';
        render(); window.scrollTo(0, 0);
      } catch (e) { toast(e.message); }
    });
    ROOT.querySelectorAll('[data-move-dcard]').forEach(b => b.onclick = () => {
      const [idxStr, dirStr] = b.dataset.moveDcard.split(':');
      const idx = Number(idxStr), dir = Number(dirStr), nxt = idx + dir;
      const arr = Array.isArray(state.appSettings.detailCardOrder) ? state.appSettings.detailCardOrder.slice() : ['products', 'courier', 'fraud', 'customer'];
      if (nxt < 0 || nxt >= arr.length) return;
      const tmp = arr[idx]; arr[idx] = arr[nxt]; arr[nxt] = tmp;
      state.appSettings.detailCardOrder = arr;
      localStorage.setItem(APP_SETTINGS_KEY, JSON.stringify(state.appSettings));
      render();
    });
    if (g('set-dark-theme')) g('set-dark-theme').onchange = e => { applyTheme(e.target.checked ? 'dark' : 'light'); };
    if (g('sw-site-down')) g('sw-site-down').onchange = e => {
      const on = !!e.target.checked;
      if (window.SSBPNative && window.SSBPNative.setSiteDownAlert) window.SSBPNative.setSiteDownAlert(on);
      toast(on ? 'সাইট ডাউন অ্যালার্ট চালু ✓' : 'সাইট ডাউন অ্যালার্ট বন্ধ');
    };
    if (g('btn-open-notifs-3')) g('btn-open-notifs-3').onclick = () => { state.unreadNotifs = 0; state.nav = 'notifs'; state.notifTab = 'settings'; render(); };
    if (g('btn-save-app-settings')) g('btn-save-app-settings').onclick = () => {
      state.appSettings = Object.assign({}, state.appSettings, {
        ordersPerPage: Number(g('set-per-page')?.value || 15),
        defaultShipDhaka: Number(g('set-ship-dhk')?.value || 70),
        defaultShipOutside: Number(g('set-ship-out')?.value || 120),
        rotateHeroWidget: !!g('set-rot-hw')?.checked,
        showCardNotes: !!g('set-show-notes')?.checked,
        rotateCardNotes: !!g('set-rot-note')?.checked,
        compactCards: !!g('set-compact')?.checked,
      });
      state.perPage = state.appSettings.ordersPerPage;
      localStorage.setItem(APP_SETTINGS_KEY, JSON.stringify(state.appSettings));
      toast('অ্যাপ সেটিংস সেভ হয়েছে ✓');
    };
    if (g('btn-hide-mon-notif')) g('btn-hide-mon-notif').onclick = () => {
      if (window.SSBPNative && window.SSBPNative.openMonitorChannelSettings) window.SSBPNative.openMonitorChannelSettings();
      else toast('Android অ্যাপে এই বাটন কাজ করে।');
    };
    if (g('btn-clear-app-cache')) g('btn-clear-app-cache').onclick = () => {
      localStorage.removeItem(CACHE_KEY);
      state.cache = { orders: {}, profit: {}, products: [], lowStock: null, blocked: [], categories: [] };
      toast('ক্যাশ ক্লিয়ার হয়েছে — রিফ্রেশ হচ্ছে ✓');
      bootApp();
    };
    if (g('btn-open-wp-admin-sso')) g('btn-open-wp-admin-sso').onclick = async () => {
      toast('WP ড্যাশবোর্ড ওপেন হচ্ছে...');
      let targetUrl = state.boot.site_url + '/wp-admin/';
      try {
        const res = await api('/auth/wp-sso', { method: 'POST', body: {}, silent: true });
        if (res && res.url) targetUrl = res.url;
      } catch (_) {}
      if (window.SSBPNative && window.SSBPNative.openInAppBrowser) window.SSBPNative.openInAppBrowser(targetUrl, 'WP ড্যাশবোর্ড');
      else if (window.SSBPNative && window.SSBPNative.openExternal) window.SSBPNative.openExternal(targetUrl);
      else window.open(targetUrl, '_blank');
    };
    if (g('btn-req-notif-perm')) g('btn-req-notif-perm').onclick = () => {
      if (window.SSBPNative && window.SSBPNative.requestNotifPermission) window.SSBPNative.requestNotifPermission();
    };
    if (g('btn-logout-app')) g('btn-logout-app').onclick = async () => { try { await api('/auth/logout', { method: 'POST' }); } catch (_) {} saveSession(null); state.boot = null; renderLogin(); };
  }

  function openConvertOrderForm(o) {
    if (!o) return;
    state.modal = 'new_order';
    state.newOrderMode = 'manual';
    state.aiStep = 2;
    state.aiBannerDone = true;
    state.aiHasUnmatched = false;
    state.aiBannerMsg = `⏳ অসম্পূর্ণ অর্ডার #${o.id} থেকে তথ্য লোড হয়েছে — সব যাচাই করে অর্ডার তৈরি করুন।`;
    state.aiEditedFields = {};
    state.formFraudMenuOpen = false;
    state.ajaxProducts = [];
    state.ajaxProdQuery = '';
    state.formFraudRes = o.fraud || null;
    state.formDraft = {
      convert_from_id: o.id,
      customer_name: o.customer_name || '',
      phone: o.phone || '',
      address: o.address || '',
      shipping: Number(o.shipping_total || state.appSettings.defaultShipDhaka || 70),
      discount: Number(o.discount_total || 0),
      status: 'processing',
      note: o.note || o.customer_note || '',
      items: (o.items || []).map(it => ({
        product_id: Number(it.product_id || 0),
        name: it.name || 'পণ্য',
        qty: Math.max(1, Number(it.qty || 1)),
        unit_price: Number(it.unit_price || 0),
        image: it.image || '',
      })),
    };
    render();
  }

  function openEditModal() {
    const o = state.detailOrder; if (!o) return;
    state.modal = 'edit_order'; state.ajaxProducts = []; state.ajaxProdQuery = ''; state.formFraudRes = o.fraud || null;
    state.formDraft = { id: o.id, customer_name: o.customer_name, phone: o.phone, address: o.address, shipping: o.shipping_total || 0, discount: o.discount_total || 0, status: o.status, note: o.note || '', items: (o.items || []).map(it => Object.assign({}, it)) };
    render();
  }

  bootApp();
})();
