(function () {
  'use strict';

  const ROOT = document.getElementById('ssbp-app-root');
  const STORE_KEY = 'ssbp_android_session_v3';
  const CACHE_KEY = 'ssbp_android_cache_v3';
  const THEME_KEY = 'ssbp_theme_v3';
  const ALERT_PREFS_KEY = 'ssbp_alert_prefs_v3';

  const THEMES = [
    { key: 'light', name: 'লাইট থিম ☀️', bar: '#071647', grad: 'linear-gradient(135deg,#071647,#2563eb)' },
    { key: 'dark',  name: 'ডার্ক থিম 🌙', bar: '#020617', grad: 'linear-gradient(135deg,#020617,#1e293b)' },
  ];

  const state = {
    session: readJson(STORE_KEY, null),
    cache: readJson(CACHE_KEY, { orders: {}, profit: {}, products: [], lowStock: null, blocked: [], categories: [] }),
    theme: localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light',
    alertPrefs: readJson(ALERT_PREFS_KEY, { newOrder: true, courier: true, incomplete: true, lowStock: true }),
    notifications: readJson('ssbp_notif_log_v4', []),
    unreadNotifs: 0,
    notifTab: 'all',        // all | order | courier | settings
    liveMonitorOn: (window.SSBPNative && window.SSBPNative.getLiveMonitor) ? !!window.SSBPNative.getLiveMonitor() : true,
    boot: null,
    licenseLocked: false,
    licenseMsg: '',
    nav: 'orders',
    orderTab: 'pending_send',
    statusFilter: '',
    searchOpen: false,
    searchQuery: '',
    showOldOrders: false,
    detailOrder: null,
    profitRange: 'today',
    productSearch: '',
    fraudResult: null,
    toolSub: 'grid',
    lastOid: Number(localStorage.getItem('ssbp_last_oid_v3') || 0),
    lastIncId: Number(localStorage.getItem('ssbp_last_inc_v3') || 0),
    seenCourierKeys: readJson('ssbp_seen_ck_v3', []),
    modal: null,            // null | new_order | edit_order | detail_menu | status_picker | courier_picker | notif_center | theme_picker
    targetOrderId: null,
    newOrderMode: 'ai',
    formDraft: null,
    ajaxProducts: [],
    ajaxProdQuery: '',
    formFraudRes: null,
    uploadImgBase64: '',
    soundMode: 'chime_1',
    customSoundTitle: '',
  };

  // Load saved sound choice from Native layer
  try {
    if (window.SSBPNative && window.SSBPNative.getSoundInfo) {
      const si = JSON.parse(window.SSBPNative.getSoundInfo());
      state.soundMode = si.mode || 'chime_1';
      state.customSoundTitle = si.customTitle || '';
    }
  } catch (_) {}

  // Auto-scroll focused input above Android soft keyboard
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) {
      setTimeout(() => {
        try { t.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
      }, 280);
    }
  });

  window.onNativeSoundPicked = function (mode, title) {
    state.soundMode = mode || 'custom';
    state.customSoundTitle = title || 'কাস্টম সাউন্ড';
    toast(`কাস্টম সাউন্ড সেট হয়েছে: ${state.customSoundTitle} ✓`);
    if (state.nav === 'notifs') render();
  };

  let pollTimer = null;
  let searchDebounce = null;

  function readJson(k, fb) {
    try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; }
    catch (_) { return fb; }
  }
  function saveCache() { try { localStorage.setItem(CACHE_KEY, JSON.stringify(state.cache)); } catch (_) {} }

  function applyTheme(key) {
    state.theme = key === 'dark' ? 'dark' : 'light';
    document.body.setAttribute('data-theme', state.theme);
    localStorage.setItem(THEME_KEY, state.theme);
    const t = THEMES.find(x => x.key === state.theme) || THEMES[0];
    if (window.SSBPNative && window.SSBPNative.setStatusBarColor) window.SSBPNative.setStatusBarColor(t.bar);
  }
  applyTheme(state.theme);

  function saveSession(sess) {
    state.session = sess;
    if (sess) localStorage.setItem(STORE_KEY, JSON.stringify(sess));
    else {
      localStorage.removeItem(STORE_KEY);
      localStorage.removeItem(CACHE_KEY);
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
    toastTimer = setTimeout(() => { el.style.display = 'none'; }, 2500);
  }

  function pushLocalNotif(title, body, triggerSound = true, category = 'order', orderId = 0) {
    state.notifications.unshift({
      title, body, category, orderId,
      time: new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' }),
    });
    if (state.notifications.length > 50) state.notifications.pop();
    try { localStorage.setItem('ssbp_notif_log_v4', JSON.stringify(state.notifications)); } catch (_) {}
    state.unreadNotifs++;
    if (triggerSound) {
      if (window.SSBPNative && window.SSBPNative.triggerOrderNotification) {
        window.SSBPNative.triggerOrderNotification(title, body);
      } else {
        toast(`${title} — ${body}`);
      }
    }
  }

  async function api(path, opts = {}) {
    if (!state.session || !state.session.siteUrl || !state.session.token) throw new Error('লগইন করা নেই');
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
  }

  // ==================== NATIVE CALLBACKS & MULTI-EVENT POLLING ====================

  window.onNativeBack = function () {
    if (state.modal) { state.modal = null; render(); return true; }
    if (state.detailOrder) { state.detailOrder = null; render(); refreshOrdersBackground(); return true; }
    if (state.nav === 'tools' && state.toolSub !== 'grid') { state.toolSub = 'grid'; render(); return true; }
    if (state.nav !== 'orders' && state.session) { state.nav = 'orders'; render(); refreshOrdersBackground(); return true; }
    return false;
  };

  window.onNativeQrCancelled = function () { toast('QR স্ক্যান বাতিল হয়েছে'); };

  window.onNativeQrScanned = async function (rawText) {
    try {
      const parsed = JSON.parse(rawText);
      const siteUrl = normalizeSiteUrl(parsed.u || '');
      const code = String(parsed.p || '').trim();
      if (!siteUrl || !code) throw new Error('সঠিক SS Business Pro QR কোড নয়।');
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

  function syncNativeAlertPrefs() {
    if (window.SSBPNative && window.SSBPNative.saveAlertPrefs) {
      window.SSBPNative.saveAlertPrefs(!!state.alertPrefs.newOrder, !!state.alertPrefs.incomplete, !!state.alertPrefs.courier);
    }
  }

  function startMultiAlertPolling() {
    clearInterval(pollTimer);
    if (!state.session) return;
    syncNativeAlertPrefs();

    const poll = async () => {
      if (!state.session || state.licenseLocked) return;
      try {
        const res = await api('/alerts/poll');
        let changed = false;

        // 1. New Order
        if (res.latest_order && res.latest_order.id) {
          const oid = Number(res.latest_order.id);
          if (state.alertPrefs.newOrder && state.lastOid > 0 && oid > state.lastOid) {
            pushLocalNotif(`🎉 নতুন অর্ডার #${oid}`, `${res.latest_order.customer} — ${fmtTk(res.latest_order.total)}`, true, 'order', oid);
            changed = true;
          }
          state.lastOid = oid;
          localStorage.setItem('ssbp_last_oid_v3', String(oid));
          if (window.SSBPNative && window.SSBPNative.saveAuthForAlerts) {
            window.SSBPNative.saveAuthForAlerts(state.session.siteUrl, state.session.token, oid);
          }
        }

        // 2. New Incomplete Order
        if (res.latest_incomplete && res.latest_incomplete.id) {
          const iid = Number(res.latest_incomplete.id);
          if (state.alertPrefs.incomplete && state.lastIncId > 0 && iid > state.lastIncId) {
            pushLocalNotif(`💬 নতুন অসম্পূর্ণ অর্ডার #${iid}`, `${res.latest_incomplete.customer} (${res.latest_incomplete.phone})`, true, 'order', iid);
            changed = true;
          }
          state.lastIncId = iid;
          localStorage.setItem('ssbp_last_inc_v3', String(iid));
        }

        // 3. Courier Delivered / Returned / Cancelled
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

        // 4. Low Stock
        if (state.alertPrefs.lowStock && Number(res.low_stock_count || 0) > 0 && state.notifications.length === 0) {
          pushLocalNotif('⚠️ লো স্টক অ্যালার্ট', `${res.low_stock_count}টি পণ্যের স্টক কম বা শেষ`, false, 'stock', 0);
        }

        if (changed) {
          if (!state.modal && !state.detailOrder) render();
          refreshOrdersBackground();
        }
      } catch (_) {}
    };
    poll();
    pollTimer = setInterval(poll, 10000);
  }

  // ==================== SCREENS: LICENSE & LOGIN ====================

  function renderLicenseLock() {
    clearInterval(pollTimer);
    ROOT.innerHTML = `
      <div class="login-wrap">
        <div class="login-card" style="text-align:center;padding:28px 20px;">
          <img src="logo.png" alt="SS" class="login-logo-img" style="margin:0 auto 12px;display:block;">
          <h2 style="margin:0 0 8px;color:#ef4444;font-size:20px;">⚠️ লাইসেন্স সক্রিয় নয়</h2>
          <p style="font-size:14px;color:var(--muted);margin:0 0 18px;">${esc(state.licenseMsg)}</p>
          <button class="btn-primary-full" id="btn-recheck-lic" style="margin-bottom:10px;">↻ পুনরায় চেক করুন</button>
          <button class="btn-send-sm soft" id="btn-lic-logout" style="width:100%;height:42px;">অন্য দোকান কানেক্ট করুন</button>
        </div>
      </div>`;
    document.getElementById('btn-recheck-lic').onclick = () => { state.licenseLocked = false; bootApp(); };
    document.getElementById('btn-lic-logout').onclick = () => { state.licenseLocked = false; saveSession(null); renderLogin(); };
  }

  function renderLogin(errorMsg = '') {
    clearInterval(pollTimer);
    ROOT.innerHTML = `
      <div class="login-wrap">
        <div class="login-brand">
          <img src="logo.png" alt="SS Business Pro" class="login-logo-img">
          <div class="login-title">SS Business Pro</div>
          <div class="login-sub">আপনার WooCommerce দোকান কানেক্ট করুন</div>
        </div>
        <div class="login-card">
          ${errorMsg ? `<div style="background:#fee2e2;color:#b91c1c;padding:10px 12px;border-radius:12px;font-size:13px;margin-bottom:14px;">${esc(errorMsg)}</div>` : ''}
          <button class="qr-cta-btn" id="btn-scan-qr">📷 QR কোড স্ক্যান করুন</button>
          <p style="text-align:center;font-size:12px;color:var(--muted);margin:8px 0 0;">WP Admin → <strong>SS Business Pro → 📱 মোবাইল অ্যাপ</strong> পেজের QR স্ক্যান করুন</p>
          <div class="divider-row">অথবা ম্যানুয়াল লগইন</div>
          <div class="field"><label>ওয়েবসাইট URL</label><input class="input" id="login-url" type="url" placeholder="shopsomoy.com"></div>
          <div class="field"><label>WordPress ইউজারনেম</label><input class="input" id="login-user" type="text" placeholder="admin বা স্টাফ ইউজারনেম"></div>
          <div class="field"><label>পাসওয়ার্ড</label><input class="input" id="login-pass" type="password" placeholder="••••••••"></div>
          <button class="btn-primary-full" id="btn-manual-login">লগইন করুন</button>
        </div>
      </div>`;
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
        if (!res.ok || !data.token) throw new Error(data.message || 'লগইন ব্যর্থ হয়েছে');
        saveSession({ siteUrl: data.site_url || siteUrl, token: data.token, shopName: data.shop_name || 'SS Business Pro' });
        toast('লগইন সফল হয়েছে ✓');
        await bootApp();
      } catch (e) { toast(e.message); btn.disabled = false; btn.textContent = 'লগইন করুন'; }
    };
  }

  // ==================== BUTTER-SMOOTH BACKGROUND LOADERS ====================

  function currentOrdersKey() {
    const tab = state.nav === 'courier' ? 'in_courier' : state.orderTab;
    return `${tab}|${state.statusFilter}|${state.searchQuery}`;
  }

  async function bootApp() {
    if (!state.session || !state.session.token) { renderLogin(); return; }
    try {
      state.boot = await api('/bootstrap');
      render();
      refreshOrdersBackground();
      startMultiAlertPolling();
      // Pre-warm adjacent tabs & tools silently for 0ms instant switching
      setTimeout(() => {
        ['in_courier', 'incomplete', 'all'].forEach(t => {
          api(`/orders?tab=${t}`).then(d => { state.cache.orders[`${t}||`] = d; saveCache(); }).catch(() => {});
        });
        api('/low-stock').then(d => { state.cache.lowStock = d; saveCache(); }).catch(() => {});
        api('/products').then(r => { state.cache.products = r.products || []; saveCache(); }).catch(() => {});
      }, 600);
      api('/categories').then(r => { state.cache.categories = r.categories || []; saveCache(); }).catch(() => {});
      if (state.boot.user.can_profit) refreshProfitBackground();
    } catch (e) {
      if (!state.licenseLocked && state.session) {
        ROOT.innerHTML = `<div class="empty-state"><p>${esc(e.message)}</p><button class="btn-send-sm" id="btn-retry">আবার চেষ্টা করুন</button> <button class="btn-send-sm soft" id="btn-reset-sess">অন্য দোকান</button></div>`;
        const r = document.getElementById('btn-retry'); if (r) r.onclick = () => bootApp();
        const x = document.getElementById('btn-reset-sess'); if (x) x.onclick = () => { saveSession(null); renderLogin(); };
      }
    }
  }

  async function refreshOrdersBackground() {
    const key = currentOrdersKey();
    const tab = state.nav === 'courier' ? 'in_courier' : state.orderTab;
    const qs = `?tab=${encodeURIComponent(tab)}${state.statusFilter ? '&status=' + encodeURIComponent(state.statusFilter) : ''}${state.searchQuery ? '&search=' + encodeURIComponent(state.searchQuery) : ''}`;
    try {
      const data = await api('/orders' + qs);
      const prevStr = JSON.stringify(state.cache.orders[key] || null);
      const nextStr = JSON.stringify(data);
      state.cache.orders[key] = data;
      saveCache();
      if (prevStr !== nextStr && !state.detailOrder && !state.modal && (state.nav === 'orders' || state.nav === 'courier')) {
        // Surgical DOM update — zero flicker, zero animation replay, zero scroll jump!
        const listSlot = document.getElementById('orders-list-slot');
        const heroSlot = document.getElementById('hero-summary-slot');
        if (listSlot && heroSlot) {
          heroSlot.innerHTML = renderHeroSummaryInner(data.today_stats || {}, state.nav === 'courier');
          listSlot.innerHTML = renderOrdersListInner(data);
          bindOrderCardEvents();
        } else {
          const y = window.scrollY;
          render();
          window.scrollTo(0, y);
        }
      }
    } catch (_) {}
  }

  async function refreshProfitBackground() {
    try {
      const data = await api(`/profit?range=${encodeURIComponent(state.profitRange)}`);
      const prev = JSON.stringify(state.cache.profit[state.profitRange] || null);
      state.cache.profit[state.profitRange] = data;
      saveCache();
      if (prev !== JSON.stringify(data) && state.nav === 'profit' && !state.detailOrder && !state.modal) render();
    } catch (_) {}
  }

  async function refreshProductsBackground() {
    try {
      const q = state.productSearch ? `?search=${encodeURIComponent(state.productSearch)}` : '';
      const res = await api('/products' + q);
      state.cache.products = res.products || [];
      saveCache();
      if (state.nav === 'tools' && state.toolSub === 'products') render();
    } catch (_) {}
  }

  async function refreshLowStockBackground() {
    try { state.cache.lowStock = await api('/low-stock'); saveCache(); if (state.nav === 'tools' && state.toolSub === 'low_stock') render(); } catch (_) {}
  }

  async function refreshBlockedBackground() {
    try { const res = await api('/blocked'); state.cache.blocked = res.items || []; saveCache(); if (state.nav === 'tools' && state.toolSub === 'blocked') render(); } catch (_) {}
  }

  async function openOrderDetail(id) {
    try { state.detailOrder = await api(`/orders/${id}`); render(); window.scrollTo(0, 0); }
    catch (e) { toast(e.message); }
  }

  // ==================== RENDERERS ====================

  function renderDonut(stats) {
    const p = stats.pending_send || 0, c = stats.in_courier || 0, d = stats.delivered || 0;
    const total = Math.max(1, p + c + d), circ = 2 * Math.PI * 35;
    const lenP = (p / total) * circ, lenC = (c / total) * circ, lenD = (d / total) * circ;
    return `<div class="donut-wrap"><svg viewBox="0 0 90 90">
      <circle cx="45" cy="45" r="35" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="9"/>
      ${p > 0 ? `<circle cx="45" cy="45" r="35" fill="none" stroke="#fb923c" stroke-width="9" stroke-dasharray="${lenP} ${circ}" stroke-dashoffset="0"/>` : ''}
      ${c > 0 ? `<circle cx="45" cy="45" r="35" fill="none" stroke="#a78bfa" stroke-width="9" stroke-dasharray="${lenC} ${circ}" stroke-dashoffset="${-lenP}"/>` : ''}
      ${d > 0 ? `<circle cx="45" cy="45" r="35" fill="none" stroke="#34d399" stroke-width="9" stroke-dasharray="${lenD} ${circ}" stroke-dashoffset="${-(lenP + lenC)}"/>` : ''}
    </svg><div class="donut-center"><div class="donut-num">${stats.total_parcels || 0}</div><div class="donut-lbl">পার্সেল</div></div></div>`;
  }

  function renderOrderCard(o) {
    const canEdit = state.boot.user.can_edit;
    let rightBox = '';
    if (o.status === 'incomplete' && canEdit) {
      rightBox = `<button class="ctrl-courier-btn green" data-convert="${o.id}">✓ অর্ডার করুন</button>`;
    } else if (o.has_courier && o.courier) {
      const trackNum = o.courier.consignment_id || o.courier.tracking_code || 'ট্র্যাক';
      const tUrl = o.courier.tracking_url || '';
      rightBox = `<button class="ctrl-track-box" data-open-track="${esc(tUrl)}">📦 ${esc(trackNum)} ↗</button>`;
    } else if (canEdit && o.status !== 'completed' && o.status !== 'cancelled') {
      rightBox = `<button class="ctrl-courier-btn" data-open-courier-pick="${o.id}">🚚 কুরিয়ার পাঠান ▾</button>`;
    } else {
      rightBox = `<div class="ctrl-status-btn" style="justify-content:center;opacity:.75;">${esc(o.status_label)}</div>`;
    }

    return `
      <div class="order-card" data-open-order="${o.id}">
        <div class="oc-top">
          <div class="oc-id-name">
            <span class="oc-id-badge">#${o.id}</span>
            <span class="oc-name">${esc(o.customer_name)}</span>
          </div>
          <div class="oc-price">${fmtTk(o.total)}</div>
        </div>
        <div class="oc-addr">📍 ${esc(o.address || o.short_location)} · ${esc(o.time_ago)}</div>
        <div class="oc-prod"><span>📦</span><span class="oc-prod-txt">${esc(o.product_summary || 'পণ্য')}</span></div>
        <div class="oc-controls">
          <button class="ctrl-status-btn" ${canEdit ? `data-pick-status="${o.id}"` : ''}>
            <span>${esc(o.status_label)}</span><span>${canEdit ? '▾' : ''}</span>
          </button>
          ${rightBox}
        </div>
      </div>`;
  }

  function renderHeroSummaryInner(st, isCourierNav) {
    return `${renderDonut(st)}
      <div class="summary-stats">
        <div class="summary-title">${isCourierNav ? 'কুরিয়ারে পার্সেল' : 'আজকের অর্ডার'}</div>
        <div class="summary-amount">${fmtTk(st.total_amount || 0)}</div>
        <div class="summary-dots">
          <div class="dot-row"><span class="dot dot-orange"></span>${st.pending_send || 0} টা পাঠাতে বাকি</div>
          <div class="dot-row"><span class="dot dot-purple"></span>${st.in_courier || 0} টা কুরিয়ারে</div>
          <div class="dot-row"><span class="dot dot-green"></span>${st.delivered || 0} টা ডেলিভারি</div>
        </div>
      </div>`;
  }

  function renderOrdersListInner(d) {
    return `${d.orders && d.orders.length > 0 ? d.orders.map(renderOrderCard).join('') : `<div class="empty-state">এই ফিল্টারে কোনো অর্ডার নেই।</div>`}
      ${d.old_orders && d.old_orders.length > 0 ? `
        <div class="old-orders-banner" id="btn-toggle-old">
          <span>🕒 <strong>${d.old_orders.length}টা পুরনো অর্ডার</strong> ${d.old_days} দিনের বেশি পড়ে আছে</span>
          <strong>${state.showOldOrders ? 'লুকান ▲' : 'দেখুন ▼'}</strong>
        </div>
        ${state.showOldOrders ? `<div style="margin-top:10px;">${d.old_orders.map(renderOrderCard).join('')}</div>` : ''}` : ''}`;
  }

  function renderOrdersView() {
    const b = state.boot;
    const d = state.cache.orders[currentOrdersKey()] || { counts: {}, today_stats: {}, orders: [], old_orders: [], old_days: 14 };
    const st = d.today_stats || {}, c = d.counts || {}, isCourierNav = state.nav === 'courier';
    const todayProfit = state.cache.profit && state.cache.profit.today ? state.cache.profit.today.final_profit : null;

    return `
      <div class="hero-header">
        <div class="hero-top">
          <div><div class="hero-greeting">${esc(b.greeting)}</div><div class="hero-shop">${esc(b.shop_name)}</div></div>
          <div class="hero-actions">
            <button class="icon-circle-btn" id="btn-toggle-search" title="খুঁজুন">🔍</button>
            <button class="icon-circle-btn" id="btn-toggle-theme" title="ডার্ক / লাইট থিম">${state.theme === 'dark' ? '☀️' : '🌙'}</button>
            <button class="icon-circle-btn" id="btn-open-notifs" title="নোটিফিকেশন">
              🔔${state.unreadNotifs > 0 ? `<span class="notif-badge">${state.unreadNotifs > 9 ? '9+' : state.unreadNotifs}</span>` : ''}
            </button>
          </div>
        </div>
        ${state.searchOpen ? `<div class="header-search-wrap"><input class="header-search-input" id="input-order-search" type="search" placeholder="অর্ডার #, নাম বা ফোন নম্বর..." value="${esc(state.searchQuery)}"><button class="icon-circle-btn" id="btn-do-search">→</button></div>` : ''}
        <div class="hero-summary" id="hero-summary-slot">${renderHeroSummaryInner(st, isCourierNav)}</div>
        ${!isCourierNav ? `
          <div class="hero-widgets">
            ${b.user.can_profit
              ? `<button class="hw-pill" id="hw-profit"><div class="hw-lbl">💰 আজকের লাভ</div><div class="hw-val">${todayProfit !== null ? fmtTk(todayProfit) : 'দেখুন →'}</div></button>`
              : `<button class="hw-pill" id="hw-products"><div class="hw-lbl">📦 পণ্য</div><div class="hw-val">ম্যানেজার</div></button>`}
            <button class="hw-pill" id="hw-incomplete"><div class="hw-lbl">💬 অসম্পূর্ণ</div><div class="hw-val">${c.incomplete || 0} টি লিড</div></button>
            <button class="hw-pill" id="hw-fraud"><div class="hw-lbl">🛡️ ফ্রড চেক</div><div class="hw-val">দ্রুত চেক</div></button>
          </div>` : ''}
      </div>

      ${!isCourierNav ? `
        <div class="filter-bar">
          <button class="filter-tab ${!state.statusFilter && state.orderTab === 'pending_send' ? 'active' : ''}" data-otab="pending_send">পাঠাতে বাকি <span class="filter-badge">${c.pending_send || 0}</span></button>
          <button class="filter-tab ${!state.statusFilter && state.orderTab === 'in_courier' ? 'active' : ''}" data-otab="in_courier">কুরিয়ারে <span class="filter-badge">${c.in_courier || 0}</span></button>
          <button class="filter-tab ${!state.statusFilter && state.orderTab === 'incomplete' ? 'active' : ''}" data-otab="incomplete">অসম্পূর্ণ <span class="filter-badge">${c.incomplete || 0}</span></button>
          <button class="filter-tab ${!state.statusFilter && state.orderTab === 'all' ? 'active' : ''}" data-otab="all">সব</button>
        </div>
        <div class="status-chip-bar">
          <button class="st-chip ${state.statusFilter === '' ? 'active' : ''}" data-stfilter="">সব স্ট্যাটাস</button>
          ${(b.statuses || []).map(s => `<button class="st-chip ${state.statusFilter === s.slug ? 'active' : ''}" data-stfilter="${esc(s.slug)}">${esc(s.label)}</button>`).join('')}
        </div>` : '<div style="height:10px;"></div>'}

      <div class="page-body" id="orders-list-slot">${renderOrdersListInner(d)}</div>
      ${b.user.can_edit ? `<button class="fab-btn" id="btn-new-order">＋ নতুন অর্ডার</button>` : ''}`;
  }

  function renderOrderDetailView() {
    const o = state.detailOrder, canEdit = state.boot.user.can_edit, f = o.fraud || {};
    const rate = f.success_rate !== null && f.success_rate !== undefined ? f.success_rate : null;
    const ringColor = f.risk === 'danger' ? '#ef4444' : (f.risk === 'warn' ? '#f59e0b' : '#10b981');
    const circ = 2 * Math.PI * 23, dash = rate !== null ? (rate / 100) * circ : 0;

    let courierSection = '';
    if (o.has_courier && o.courier) {
      const tl = o.courier.timeline;
      courierSection = `
        <div class="card">
          <div class="card-title">
            <span>🚚 কুরিয়ার ট্র্যাকিং (${esc((o.courier.provider || '').toUpperCase())})</span>
            ${canEdit ? `<button class="btn-send-sm soft" id="btn-refresh-courier">↻ রিফ্রেশ</button>` : ''}
          </div>
          <div class="big-track-card" data-open-track="${esc(o.courier.tracking_url || '')}" style="cursor:pointer;">
            <div>
              <div style="font-size:11.5px;color:var(--muted);">ট্র্যাকিং নম্বর (ট্যাপ করে ট্র্যাক করুন)</div>
              <div class="big-track-num">${esc(o.courier.consignment_id || o.courier.tracking_code)}</div>
            </div>
            <span style="font-size:20px;font-weight:700;color:#059669;">↗</span>
          </div>
          ${tl ? `<div class="timeline">${tl.steps.map((lbl, idx) => {
            let cls = '', ico = idx + 1;
            if (tl.is_problem && idx === tl.current_step) { cls = 'problem'; ico = '✕'; }
            else if (idx < tl.current_step) { cls = 'done'; ico = '✓'; }
            else if (idx === tl.current_step) { cls = 'active'; ico = '🚚'; }
            return `<div class="tl-step ${cls}"><div class="tl-dot">${ico}</div><div class="tl-text">${esc(lbl)}</div></div>`;
          }).join('')}${tl.is_problem ? `<div class="tl-step problem"><div class="tl-dot">!</div><div class="tl-text">${esc(tl.problem_label)}</div></div>` : ''}</div>` : ''}
        </div>`;
    }

    return `<div class="detail-view-anim">
      <div class="detail-header">
        <div class="detail-topbar">
          <div class="detail-title-wrap"><button class="icon-circle-btn" id="btn-back-orders">‹</button><div class="detail-id">অর্ডার #${o.id}</div></div>
          <button class="status-chip" ${canEdit ? `data-pick-status="${o.id}"` : ''}>${esc(o.status_label)} ${canEdit ? '▾' : ''}</button>
        </div>
        <div class="detail-customer-row">
          <div class="detail-avatar">${esc(o.initial)}</div>
          <div><div class="detail-cname">${esc(o.customer_name)}</div><div class="detail-cphone">${esc(o.phone || 'ফোন নেই')}</div></div>
        </div>
      </div>
      <div class="quick-3-grid">
        <a class="quick-action-card" href="tel:${esc(o.phone)}"><span class="qa-ico qa-call">📞</span>কল</a>
        <a class="quick-action-card" href="${esc(o.whatsapp_url || '#')}"><span class="qa-ico qa-wa">💬</span>WhatsApp</a>
        <button class="quick-action-card" id="btn-copy-addr"><span class="qa-ico qa-addr">📍</span>ঠিকানা</button>
      </div>

      ${courierSection}

      <div class="card">
        <div class="card-title"><span>🛡️ কুরিয়ার হিস্ট্রি (Steadfast + BD Courier)</span><button class="btn-send-sm soft" id="btn-check-fraud" data-phone="${esc(o.phone)}">↻ লাইভ চেক</button></div>
        <div class="fraud-row">
          <div class="fraud-ring"><svg viewBox="0 0 58 58"><circle cx="29" cy="29" r="23" fill="none" stroke="var(--border)" stroke-width="6"/>${rate !== null ? `<circle cx="29" cy="29" r="23" fill="none" stroke="${ringColor}" stroke-width="6" stroke-dasharray="${dash} ${circ}"/>` : ''}</svg><div class="fraud-ring-val" style="color:${rate !== null ? ringColor : 'var(--muted)'}">${rate !== null ? rate + '%' : 'নতুন'}</div></div>
          <div class="fraud-desc">
            ${f.blocked ? '<strong style="color:#ef4444;">🚫 ব্লকড কাস্টমার।</strong><br>' : ''}
            ${f.steadfast_rate !== null && f.steadfast_rate !== undefined ? `<div><strong>Steadfast Score:</strong> ${f.steadfast_rate}% ডেলিভারি${f.steadfast_range ? ` (${esc(f.steadfast_range)} পার্সেল)` : ''}</div>` : ''}
            ${f.total_parcels > 0 ? `<div><strong>BD Courier:</strong> ${f.total_parcels} পার্সেল (${f.delivered} ডেলিভারি · ${f.returned} ফেরত)</div>` : (f.steadfast_rate === null || f.steadfast_rate === undefined ? 'কোনো রেকর্ড নেই — "↻ লাইভ চেক" চাপুন।' : '')}
          </div>
        </div>
        ${(f.couriers && f.couriers.length > 0) ? `
          <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border);font-size:12px;">
            ${f.couriers.map(cr => `<div class="line-row" style="padding:4px 0;font-size:12px;"><span>${esc(cr.name)}</span><strong>${cr.ratio}% (${cr.total > 0 ? `${cr.delivered}/${cr.total}` : (cr.range || '—')})</strong></div>`).join('')}
          </div>` : ''}
        ${(o.related_orders && o.related_orders.length > 0) ? `
          <div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--border);font-size:12px;">
            <strong style="color:var(--muted);">আপনার দোকানে আগের অর্ডার (${o.related_orders.length}):</strong>
            ${o.related_orders.map(r => `<div class="line-row" style="padding:5px 0;font-size:12px;"><span>#${r.id} · ${esc(r.date)}</span><strong>${fmtTk(r.total)} (${esc(r.status_label)})</strong></div>`).join('')}
          </div>` : ''}
      </div>

      ${o.profit_estimate ? `
        <div class="card">
          <div class="card-title"><span>💰 এই অর্ডারে সম্ভাব্য লাভ (SS Business Pro)</span></div>
          <div class="grid-2">
            <div style="background:rgba(16,185,129,0.1);padding:10px;border-radius:11px;text-align:center;">
              <div style="font-size:11px;color:var(--muted);">ডেলিভারি হলে</div>
              <div style="font-size:16px;font-weight:700;color:#10b981;">${fmtTk(o.profit_estimate.if_delivered || 0)}</div>
            </div>
            <div style="background:rgba(239,68,68,0.1);padding:10px;border-radius:11px;text-align:center;">
              <div style="font-size:11px;color:var(--muted);">রিটার্ন হলে</div>
              <div style="font-size:16px;font-weight:700;color:#ef4444;">${fmtTk(o.profit_estimate.if_returned || 0)}</div>
            </div>
          </div>
        </div>` : ''}

      <div class="card">
        <div class="card-title">📦 পণ্য ও হিসাব</div>
        ${(o.items || []).map(it => `<div class="line-row"><div><div style="font-weight:600;">${esc(it.name)}</div><div style="font-size:12px;color:var(--muted);">×${it.qty} (${fmtTk(it.unit_price)})</div></div><div style="font-weight:700;">${fmtTk(it.total)}</div></div>`).join('')}
        <div class="line-row" style="margin-top:4px;padding-top:10px;border-top:1.5px dashed var(--border);"><div style="font-size:12px;color:var(--muted);">ডেলিভারি ${fmtTk(o.shipping_total)} সহ</div><div style="font-size:18px;font-weight:700;">${fmtTk(o.total)}</div></div>
      </div>

      <div class="card">
        <div class="card-title">📍 ঠিকানা ও কাস্টম অর্ডার নোট</div>
        <div style="font-size:13.5px;margin-bottom:10px;">${esc(o.address || 'ঠিকানা নেই')}</div>
        ${canEdit ? `
          <div style="display:flex;gap:8px;">
            <input class="input" id="detail-inline-note" value="${esc(o.note || '')}" placeholder="SS Business Pro কাস্টম নোট লিখুন...">
            <button class="btn-send-sm" id="btn-save-inline-note">সেভ</button>
          </div>` : (o.note ? `<div style="font-size:13px;color:var(--muted);">📝 ${esc(o.note)}</div>` : '')}
      </div>

      ${canEdit ? `
        <div class="sticky-cta-bar">
          <button class="btn-more" id="btn-detail-menu">•••</button>
          ${o.status === 'incomplete'
            ? `<button class="btn-primary-full" id="btn-detail-convert">আসল অর্ডারে রূপান্তর — ${fmtTk(o.total)}</button>`
            : (!o.has_courier ? `<button class="btn-primary-full" data-open-courier-pick="${o.id}">🚚 কুরিয়ারে পাঠান — ${fmtTk(o.total)}</button>` : `<button class="btn-primary-full" id="btn-open-edit">✏️ অর্ডার এডিট করুন</button>`)}
        </div>` : ''}</div>`;
  }

  function renderProfitView() {
    const p = state.cache.profit[state.profitRange];
    return `
      <div class="hero-header" style="padding-bottom:24px;">
        <div class="hero-top" style="margin-bottom:6px;"><div><div class="hero-greeting">${esc(state.boot.shop_name)}</div><div class="hero-shop">আসল হিসাব ও লাভ</div></div><button class="icon-circle-btn" id="btn-refresh-profit">↻</button></div>
      </div>
      <div class="filter-bar">
        <button class="filter-tab ${state.profitRange === 'today' ? 'active' : ''}" data-prange="today">আজ</button>
        <button class="filter-tab ${state.profitRange === '7d' ? 'active' : ''}" data-prange="7d">৭ দিন</button>
        <button class="filter-tab ${state.profitRange === '30d' ? 'active' : ''}" data-prange="30d">৩০ দিন</button>
        <button class="filter-tab ${state.profitRange === 'month' ? 'active' : ''}" data-prange="month">এই মাস</button>
      </div>
      <div class="page-body">
        ${!p ? '<div class="empty-state">হিসাব লোড হচ্ছে...</div>' : `
          <div class="kpi-grid">
            <div class="kpi-box"><div class="kpi-lbl">পাকা লাভ</div><div class="kpi-val ${p.final_profit >= 0 ? 'pos' : 'neg'}">${fmtTk(p.final_profit)}</div></div>
            <div class="kpi-box"><div class="kpi-lbl">পথে থাকা (আন্দাজ)</div><div class="kpi-val" style="color:var(--accent);">${fmtTk(p.open_expected)}</div></div>
            <div class="kpi-box"><div class="kpi-lbl">আদায় / বিক্রি</div><div class="kpi-val">${fmtTk(p.collected)}</div></div>
            <div class="kpi-box"><div class="kpi-lbl">অর্ডার · ডেলিভারি · ফেরত</div><div class="kpi-val" style="font-size:15px;">${p.orders} · <span style="color:#10b981;">${p.delivered}</span> · <span style="color:#ef4444;">${p.returned}</span></div></div>
          </div>
          <div class="card" style="margin:0 0 11px;">
            <div class="card-title">খরচের বিস্তারিত</div>
            <div class="line-row"><span>পণ্যের কেনা দাম</span><strong>${fmtTk(-p.product_cost)}</strong></div>
            <div class="line-row"><span>কুরিয়ার ও রিটার্ন</span><strong>${fmtTk(-p.delivery_cost)}</strong></div>
            <div class="line-row"><span>COD চার্জ</span><strong>${fmtTk(-p.cod_fee)}</strong></div>
            <div class="line-row"><span>প্যাকেজিং ও অন্যান্য</span><strong>${fmtTk(-p.packaging)}</strong></div>
            <div class="line-row"><span>অ্যাড খরচ</span><strong>${fmtTk(-p.ad_cost)}</strong></div>
          </div>
          <div class="card" style="margin:0;">
            <div class="card-title">আজকের অ্যাড খরচ বসান</div>
            <div style="display:flex;gap:8px;"><input class="input" type="number" id="input-ad-spend" value="${p.today_ad || ''}" placeholder="যেমন: 1500"><button class="btn-send-sm" id="btn-save-ad">সেভ</button></div>
          </div>`}
      </div>`;
  }

  function renderToolsView() {
    const u = state.boot.user;
    if (state.toolSub === 'upload_product') {
      const cats = state.cache.categories || [];
      return `
        <div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">নতুন পণ্য আপলোড</div></div></div></div>
        <div class="page-body">
          <div class="card" style="margin:0;">
            <div class="field"><label>পণ্যের ছবি</label>
              <label class="img-upload-box">${state.uploadImgBase64 ? `<img src="${state.uploadImgBase64}" class="img-upload-preview"><br>` : `<div style="font-size:28px;">📸</div>`}<div style="font-size:13px;font-weight:600;color:var(--accent);">${state.uploadImgBase64 ? 'ছবি পরিবর্তন করুন' : 'গ্যালারি থেকে ছবি বাছাই করুন'}</div><input type="file" id="up-prod-img" accept="image/*" style="display:none;"></label>
            </div>
            <div class="field"><label>পণ্যের নাম *</label><input class="input" id="up-name" placeholder="যেমন: পোর্টেবল হিটিং ফ্যান"></div>
            <div class="grid-2"><div class="field"><label>রেগুলার দাম (৳) *</label><input class="input" type="number" id="up-reg"></div><div class="field"><label>সেল দাম (৳)</label><input class="input" type="number" id="up-sale"></div></div>
            <div class="grid-2"><div class="field"><label>কেনা দাম (৳)</label><input class="input" type="number" id="up-cost"></div><div class="field"><label>স্টক</label><input class="input" type="number" id="up-stock"></div></div>
            <div class="grid-2"><div class="field"><label>ক্যাটাগরি</label><select class="select" id="up-cat"><option value="">নির্বাচন করুন</option>${cats.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div><div class="field"><label>স্ট্যাটাস</label><select class="select" id="up-status"><option value="publish">পাবলিশ</option><option value="draft">ড্রাফট</option></select></div></div>
            <div class="field"><label>সংক্ষিপ্ত বিবরণ</label><textarea class="textarea" id="up-desc" rows="3"></textarea></div>
            <button class="btn-primary-full" id="btn-create-product">পণ্য পাবলিশ করুন ✓</button>
          </div>
        </div>`;
    }
    if (state.toolSub === 'products') {
      const list = state.cache.products || [];
      return `
        <div class="detail-header" style="padding-bottom:16px;">
          <div class="detail-topbar" style="margin-bottom:10px;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">পণ্য ম্যানেজার</div></div>${u.can_edit ? `<button class="btn-send-sm green" data-tsub="upload_product">＋ নতুন</button>` : ''}</div>
          <div class="header-search-wrap" style="margin-bottom:0;"><input class="header-search-input" id="input-prod-search" placeholder="পণ্য খুঁজুন..." value="${esc(state.productSearch)}"><button class="icon-circle-btn" id="btn-prod-search">🔍</button></div>
        </div>
        <div class="page-body">
          ${list.length === 0 ? '<div class="empty-state">কোনো পণ্য পাওয়া যায়নি।</div>' : list.map(pr => `
            <div class="order-card" style="cursor:default;">
              <div style="display:flex;gap:10px;align-items:center;margin-bottom:8px;">
                ${pr.image ? `<img src="${esc(pr.image)}" style="width:42px;height:42px;border-radius:10px;object-fit:cover;flex-shrink:0;">` : `<div style="width:42px;height:42px;border-radius:10px;background:var(--card-soft);display:flex;align-items:center;justify-content:center;">📦</div>`}
                <div style="flex:1;min-width:0;"><div style="font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(pr.name)}</div><span class="pill-tag ${pr.status === 'publish' ? 'pill-good' : 'pill-warn'}">${pr.status === 'publish' ? 'চালু' : 'বন্ধ'}</span></div>
              </div>
              <div class="grid-2" style="margin-bottom:8px;"><div><label style="font-size:11px;color:var(--muted);">দাম (৳)</label><input class="input" type="number" id="pr-price-${pr.id}" value="${esc(pr.regular_price || pr.price)}"></div><div><label style="font-size:11px;color:var(--muted);">স্টক</label><input class="input" type="number" id="pr-stock-${pr.id}" value="${pr.stock_quantity !== null ? pr.stock_quantity : ''}" placeholder="Unlimited"></div></div>
              ${u.can_edit ? `<div style="display:flex;gap:8px;justify-content:flex-end;"><button class="btn-send-sm soft" data-prod-toggle="${pr.id}" data-status="${pr.status === 'publish' ? 'draft' : 'publish'}">${pr.status === 'publish' ? 'বন্ধ করুন' : 'চালু করুন'}</button><button class="btn-send-sm" data-prod-save="${pr.id}">সেভ</button></div>` : ''}
            </div>`).join('')}
        </div>`;
    }
    if (state.toolSub === 'low_stock') {
      const ls = state.cache.lowStock || { low_stock: [], out_of_stock: [] };
      return `<div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">লো স্টক অ্যালার্ট</div></div></div></div>
        <div class="page-body">
          <div class="card" style="margin:0 0 11px;"><div class="card-title">🔴 স্টক শেষ (${ls.out_of_stock.length})</div>${ls.out_of_stock.length === 0 ? '<div style="font-size:13px;color:var(--muted);">সব পণ্যে স্টক আছে ✓</div>' : ls.out_of_stock.map(p => `<div class="line-row"><span>${esc(p.name)}</span><strong style="color:#ef4444;">স্টক ০</strong></div>`).join('')}</div>
          <div class="card" style="margin:0;"><div class="card-title">🟡 স্টক কম (${ls.low_stock.length})</div>${ls.low_stock.length === 0 ? '<div style="font-size:13px;color:var(--muted);">কোনো লো-স্টক নেই ✓</div>' : ls.low_stock.map(p => `<div class="line-row"><span>${esc(p.name)}</span><strong style="color:#f59e0b;">বাকি ${p.stock}টি</strong></div>`).join('')}</div>
        </div>`;
    }
    if (state.toolSub === 'blocked') {
      const bl = state.cache.blocked || [];
      return `<div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">ব্লকড কাস্টমার</div></div></div></div>
        <div class="page-body">${u.can_edit ? `<div class="card" style="margin:0 0 11px;"><div class="card-title">নম্বর ব্লক করুন</div><div style="display:flex;gap:8px;"><input class="input" id="input-block-phone" placeholder="01XXXXXXXXX"><button class="btn-send-sm" style="background:#dc2626;" id="btn-add-block">ব্লক</button></div></div>` : ''}${bl.length === 0 ? '<div class="empty-state">কোনো ব্লকড কাস্টমার নেই।</div>' : bl.map(b => `<div class="order-card" style="cursor:default;display:flex;justify-content:space-between;align-items:center;"><div><strong>${esc(b.data_value)}</strong><div style="font-size:12px;color:var(--muted);">${esc(b.data_type)}</div></div>${u.can_edit ? `<button class="btn-send-sm soft" data-unblock="${esc(b.data_value)}" data-btype="${esc(b.data_type)}">আনব্লক</button>` : ''}</div>`).join('')}</div>`;
    }
    if (state.toolSub === 'fraud') {
      const f = state.fraudResult;
      return `<div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">ফ্রড চেকার (Steadfast + BD Courier)</div></div></div></div>
        <div class="page-body"><div class="card" style="margin:0 0 11px;"><div class="card-title">ফোন নম্বর দিন</div><div style="display:flex;gap:8px;"><input class="input" id="input-fraud-phone" placeholder="01XXXXXXXXX"><button class="btn-send-sm" id="btn-run-fraud">চেক</button></div></div>${f ? `<div class="card" style="margin:0;">
          <div class="card-title">${esc(f.phone)} ${f.blocked ? '· 🚫 ব্লকড' : ''}</div>
          ${f.steadfast_rate !== null && f.steadfast_rate !== undefined ? `<div class="line-row"><span>Steadfast Score</span><strong>${f.steadfast_rate}% ${f.steadfast_range ? `(${esc(f.steadfast_range)})` : ''}</strong></div>` : ''}
          <div class="line-row"><span>BD Courier রেট</span><strong>${f.bdcourier_rate !== null && f.bdcourier_rate !== undefined ? f.bdcourier_rate + '%' : 'তথ্য নেই'}</strong></div>
          <div class="line-row"><span>মোট / ডেলিভারি / ফেরত</span><strong>${f.total_parcels} / ${f.delivered} / ${f.returned}</strong></div>
          <div class="line-row"><span>আপনার দোকানে অর্ডার</span><strong>${f.store_orders || 0}</strong></div>
          ${(f.couriers && f.couriers.length > 0) ? f.couriers.map(cr => `<div class="line-row" style="font-size:12.5px;"><span>📦 ${esc(cr.name)}</span><strong>${cr.ratio}% (${cr.total > 0 ? `${cr.delivered}/${cr.total}` : (cr.range || '—')})</strong></div>`).join('') : ''}
        </div>` : ''}</div>`;
    }

    return `
      <div class="hero-header" style="padding-bottom:22px;">
        <div class="hero-greeting">${esc(u.role_label)}</div>
        <div class="hero-shop">${esc(u.name)}</div>
        <div style="font-size:12px;opacity:0.84;margin-top:2px;">${esc(state.boot.site_url)} · SSBP v${esc(state.boot.ssbp_version)}</div>
      </div>
      <div class="page-body">
        <div class="tools-grid">
          ${u.can_edit ? `<div class="tool-tile" data-tsub="upload_product"><div class="tool-ico" style="background:rgba(16,185,129,0.15);">➕</div><div class="tool-name">নতুন পণ্য আপলোড</div><div class="tool-desc">ছবি, দাম ও স্টকসহ</div></div>` : ''}
          <div class="tool-tile" data-tsub="products"><div class="tool-ico" style="background:rgba(37,99,235,0.15);">📦</div><div class="tool-name">পণ্য ম্যানেজার</div><div class="tool-desc">দাম, স্টক ও চালু/বন্ধ</div></div>
          <div class="tool-tile" id="tool-incomplete"><div class="tool-ico" style="background:rgba(14,165,233,0.15);">💬</div><div class="tool-name">অসম্পূর্ণ অর্ডার</div><div class="tool-desc">কল, WhatsApp ও রূপান্তর</div></div>
          <div class="tool-tile" data-tsub="low_stock"><div class="tool-ico" style="background:rgba(245,158,11,0.15);">⚠️</div><div class="tool-name">লো স্টক অ্যালার্ট</div><div class="tool-desc">কম ও শেষ হওয়া স্টক</div></div>
          <div class="tool-tile" data-tsub="fraud"><div class="tool-ico" style="background:rgba(99,102,241,0.15);">🛡️</div><div class="tool-name">ফ্রড চেকার</div><div class="tool-desc">Steadfast + BD Courier</div></div>
          <div class="tool-tile" data-tsub="blocked"><div class="tool-ico" style="background:rgba(239,68,68,0.15);">🚫</div><div class="tool-name">ব্লকড কাস্টমার</div><div class="tool-desc">নম্বর ব্লক ও আনব্লক</div></div>
          ${u.can_profit ? `<div class="tool-tile" id="tool-ad-spend"><div class="tool-ico" style="background:rgba(168,85,247,0.15);">📢</div><div class="tool-name">আজকের অ্যাড খরচ</div><div class="tool-desc">দ্রুত অ্যাড খরচ এন্ট্রি</div></div>` : ''}
          <div class="tool-tile" id="btn-open-notifs-2"><div class="tool-ico" style="background:rgba(236,72,153,0.15);">🔔</div><div class="tool-name">সাউন্ড ও অ্যালার্ট</div><div class="tool-desc">কাস্টম সাউন্ড ও সেটিংস</div></div>
          <div class="tool-tile" id="btn-toggle-theme-2"><div class="tool-ico" style="background:rgba(249,115,22,0.15);">${state.theme === 'dark' ? '☀️' : '🌙'}</div><div class="tool-name">${state.theme === 'dark' ? 'লাইট থিম' : 'ডার্ক থিম'}</div><div class="tool-desc">১ ট্যাপে থিম বদলান</div></div>
          <div class="tool-tile" id="tool-sync-cache"><div class="tool-ico" style="background:rgba(20,184,166,0.15);">↻</div><div class="tool-name">ডেটা সিঙ্ক</div><div class="tool-desc">সব ক্যাশ রিফ্রেশ করুন</div></div>
        </div>
        <div class="card" style="margin:0;padding:6px 14px;">
          <div class="line-row" style="cursor:pointer;color:#ef4444;" id="btn-logout-app"><span>🚪 ডিসকানেক্ট / লগআউট</span><span>›</span></div>
        </div>
      </div>`;
  }

  function renderModal() {
    if (!state.modal) return '';

    if (state.modal === 'theme_picker') {
      return `<div class="sheet-backdrop"><div class="sheet-box">
        <div class="sheet-head"><div class="sheet-title">🎨 অ্যাপের থিম বেছে নিন</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        <div class="theme-grid">
          ${THEMES.map(t => `<button class="theme-btn ${state.theme === t.key ? 'active' : ''}" data-pick-theme="${t.key}"><span class="theme-swatch" style="background:${t.grad};"></span><span>${esc(t.name)}</span></button>`).join('')}
        </div>
      </div></div>`;
    }

    if (state.modal === 'notif_center') {
      const ap = state.alertPrefs;
      const sm = state.soundMode || 'chime_1';
      return `<div class="sheet-backdrop"><div class="sheet-box">
        <div class="sheet-head"><div class="sheet-title">🔔 নোটিফিকেশন ও সাউন্ড</div><button class="sheet-close" id="btn-close-modal">✕</button></div>

        <div style="font-size:12px;font-weight:700;color:var(--accent);margin-bottom:6px;">🔊 নোটিফিকেশন সাউন্ড বেছে নিন</div>
        <div class="sound-grid">
          <button class="sound-btn ${sm === 'chime_1' ? 'active' : ''}" data-sound-mode="chime_1">💰 ক্যাশ সাউন্ড ১ (ডিফল্ট)</button>
          <button class="sound-btn ${sm === 'chime_2' ? 'active' : ''}" data-sound-mode="chime_2">💰 ক্যাশ সাউন্ড ২</button>
          <button class="sound-btn ${sm === 'chime_3' ? 'active' : ''}" data-sound-mode="chime_3">💰 ক্যাশ সাউন্ড ৩</button>
          <button class="sound-btn ${sm === 'custom' ? 'active' : ''}" id="btn-pick-device-sound">📱 ${sm === 'custom' && state.customSoundTitle ? esc(state.customSoundTitle) : 'ফোন থেকে বেছে নিন'}</button>
        </div>

        <div style="background:var(--card-soft);border-radius:14px;padding:10px 12px;margin-bottom:14px;border:1px solid var(--border);">
          <div class="line-row" style="padding:6px 0;"><span>🛒 নতুন অর্ডার এলে</span><button class="btn-send-sm ${ap.newOrder ? 'green' : 'soft'}" data-apref="newOrder">${ap.newOrder ? 'চালু' : 'বন্ধ'}</button></div>
          <div class="line-row" style="padding:6px 0;"><span>🚚 কুরিয়ার ডেলিভারি/রিটার্ন</span><button class="btn-send-sm ${ap.courier ? 'green' : 'soft'}" data-apref="courier">${ap.courier ? 'চালু' : 'বন্ধ'}</button></div>
          <div class="line-row" style="padding:6px 0;"><span>💬 অসম্পূর্ণ অর্ডার এলে</span><button class="btn-send-sm ${ap.incomplete ? 'green' : 'soft'}" data-apref="incomplete">${ap.incomplete ? 'চালু' : 'বন্ধ'}</button></div>
          <div class="line-row" style="padding:6px 0;"><span>⚠️ লো স্টক অ্যালার্ট</span><button class="btn-send-sm ${ap.lowStock ? 'green' : 'soft'}" data-apref="lowStock">${ap.lowStock ? 'চালু' : 'বন্ধ'}</button></div>
          <button class="btn-primary-full" id="btn-test-chime" style="height:40px;margin-top:8px;font-size:13.5px;">🔊 সাউন্ড ও নোটিফিকেশন টেস্ট করুন</button>
        </div>
        <div style="font-size:12.5px;font-weight:700;color:var(--muted);margin-bottom:6px;">সাম্প্রতিক নোটিফিকেশন</div>
        ${state.notifications.length === 0 ? '<div class="empty-state" style="padding:18px;">কোনো নতুন নোটিফিকেশন নেই।</div>' : state.notifications.map(n => `<div class="line-row"><div><div style="font-weight:700;font-size:13px;">${esc(n.title)}</div><div style="font-size:12px;color:var(--muted);">${esc(n.body)}</div></div><span style="font-size:11px;color:var(--muted);">${esc(n.time)}</span></div>`).join('')}
      </div></div>`;
    }

    if (state.modal === 'status_picker' && state.targetOrderId) {
      return `<div class="sheet-backdrop"><div class="sheet-box">
        <div class="sheet-head"><div class="sheet-title">অর্ডার #${state.targetOrderId} — স্ট্যাটাস পরিবর্তন</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        ${(state.boot.statuses || []).map(st => `<div class="line-row" style="cursor:pointer;padding:11px 4px;" data-set-status="${esc(st.slug)}"><span style="font-weight:600;">${esc(st.label)}</span><span>›</span></div>`).join('')}
      </div></div>`;
    }

    if (state.modal === 'courier_picker' && state.targetOrderId) {
      const list = (state.boot.couriers && state.boot.couriers.length) ? state.boot.couriers : [{ key: 'steadfast', label: 'Steadfast' }, { key: 'pathao', label: 'Pathao' }, { key: 'redx', label: 'RedX' }];
      return `<div class="sheet-backdrop"><div class="sheet-box">
        <div class="sheet-head"><div class="sheet-title">🚚 কুরিয়ার সিলেক্ট করুন (#${state.targetOrderId})</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        ${list.map(c => `<button class="btn-primary-full" style="margin-bottom:10px;width:100%;" data-send-via="${esc(c.key)}">${esc(c.label)}-এ পাঠান →</button>`).join('')}
      </div></div>`;
    }

    if (state.modal === 'detail_menu' && state.detailOrder) {
      const o = state.detailOrder, isB = o.fraud && o.fraud.blocked;
      return `<div class="sheet-backdrop"><div class="sheet-box"><div class="sheet-head"><div class="sheet-title">অর্ডার #${o.id}</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        <div class="line-row" style="cursor:pointer;" id="act-edit-order"><span>✏️ অর্ডার এডিট করুন</span><span>›</span></div>
        <div class="line-row" style="cursor:pointer;" id="act-toggle-block"><span>${isB ? '✅ আনব্লক করুন' : '🚫 কাস্টমার ব্লক করুন'}</span><span>›</span></div>
        ${o.has_courier ? `<div class="line-row" style="cursor:pointer;color:#ef4444;" id="act-reset-courier"><span>↺ কুরিয়ার তথ্য রিসেট</span><span>›</span></div>` : ''}
      </div></div>`;
    }

    if (state.modal === 'new_order' || state.modal === 'edit_order') {
      const isEdit = state.modal === 'edit_order';
      const f = state.formDraft || { customer_name: '', phone: '', address: '', shipping: 70, discount: 0, note: '', status: 'processing', items: [] };
      const sub = (f.items || []).reduce((s, it) => s + (Number(it.unit_price) || 0) * (Number(it.qty) || 1), 0);
      const grand = Math.max(0, sub + (Number(f.shipping) || 0) - (Number(f.discount) || 0));
      const fr = state.formFraudRes;

      return `<div class="sheet-backdrop"><div class="sheet-box" style="max-height:95vh;">
        <div class="sheet-head"><div class="sheet-title">${isEdit ? 'অর্ডার এডিট #' + f.id : 'নতুন অর্ডার এন্ট্রি'}</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        ${!isEdit ? `<div style="display:flex;gap:6px;margin-bottom:12px;"><button class="filter-tab ${state.newOrderMode === 'ai' ? 'active' : ''}" data-nmode="ai" style="border:1px solid var(--border);">🤖 AI মেসেজ</button><button class="filter-tab ${state.newOrderMode === 'manual' ? 'active' : ''}" data-nmode="manual" style="border:1px solid var(--border);">✍️ ম্যানুয়াল</button></div>
          ${state.newOrderMode === 'ai' ? `<div class="field"><textarea class="textarea" id="ai-msg-input" rows="3" placeholder="কাস্টমারের মেসেজ পেস্ট করুন..."></textarea><button class="btn-send-sm" id="btn-ai-parse" style="margin-top:6px;width:100%;padding:10px;">✨ AI দিয়ে অটো ফর্ম ভরুন</button></div>` : ''}` : ''}

        <div style="font-size:12px;font-weight:700;color:var(--accent);margin:8px 0 6px;">১. কাস্টমার ও ফ্রড চেক</div>
        <div class="field"><input class="input" id="f-name" placeholder="কাস্টমারের নাম" value="${esc(f.customer_name)}"></div>
        <div class="field">
          <div style="display:flex;gap:6px;">
            <input class="input" id="f-phone" placeholder="ফোন নম্বর (01XXXXXXXXX)" value="${esc(f.phone)}">
            <button class="btn-send-sm soft" id="btn-form-fraud">🛡️ চেক</button>
          </div>
          ${fr ? `<div style="margin-top:6px;padding:7px 10px;border-radius:10px;font-size:12px;background:${fr.risk === 'danger' ? '#fee2e2' : 'var(--card-soft)'};color:${fr.risk === 'danger' ? '#b91c1c' : 'var(--text)'};">
            ${fr.blocked ? '🚫 <strong>ব্লকড নম্বর!</strong> · ' : ''}
            ${fr.steadfast_rate !== null && fr.steadfast_rate !== undefined ? `<strong>Steadfast: ${fr.steadfast_rate}%</strong>${fr.steadfast_range ? ` (${esc(fr.steadfast_range)})` : ''} · ` : ''}
            ${fr.total_parcels > 0 ? `BD Courier: <strong>${fr.bdcourier_rate ?? fr.success_rate}%</strong> (${fr.delivered}/${fr.total_parcels})` : (fr.steadfast_rate === null || fr.steadfast_rate === undefined ? 'নতুন নম্বর (আগের কুরিয়ার রেকর্ড নেই)' : '')}
          </div>` : ''}
        </div>
        <div class="field"><textarea class="textarea" id="f-address" rows="2" placeholder="সম্পূর্ণ ঠিকানা">${esc(f.address)}</textarea></div>

        <div style="font-size:12px;font-weight:700;color:var(--accent);margin:10px 0 6px;">২. পণ্য নির্বাচন (লিখলেই অটো সাজেশন আসবে)</div>
        <div class="field">
          <input class="input" id="f-prod-ajax" placeholder="পণ্যের ২-৩ অক্ষর লিখুন..." value="${esc(state.ajaxProdQuery)}" autocomplete="off">
          <div id="ajax-suggest-box">${renderAjaxSuggestHtml()}</div>
        </div>
        ${(f.items || []).map((it, idx) => `<div class="line-row" style="background:var(--card-soft);padding:8px 10px;border-radius:10px;margin-bottom:6px;"><div style="flex:1;"><strong>${esc(it.name)}</strong><div style="font-size:12px;color:var(--muted);">${fmtTk(it.unit_price)} × ${it.qty} = ${fmtTk(it.unit_price * it.qty)}</div></div><div style="display:flex;gap:5px;"><button class="btn-send-sm soft" data-item-dec="${idx}">−</button><button class="btn-send-sm soft" data-item-inc="${idx}">＋</button><button class="btn-send-sm soft" style="color:#ef4444;" data-item-del="${idx}">✕</button></div></div>`).join('')}

        <div style="font-size:12px;font-weight:700;color:var(--accent);margin:10px 0 6px;">৩. ডেলিভারি ও হিসাব</div>
        <div class="grid-2"><div class="field"><label>ডেলিভারি (৳)</label><input class="input" type="number" id="f-shipping" value="${f.shipping || 0}"></div><div class="field"><label>ছাড় (৳)</label><input class="input" type="number" id="f-discount" value="${f.discount || 0}"></div></div>
        <div class="preset-row"><button class="preset-btn" data-ship-preset="70">ঢাকা ৳70</button><button class="preset-btn" data-ship-preset="120">বাইরে ৳120</button><button class="preset-btn" data-ship-preset="0">ফ্রি ৳0</button></div>
        ${isEdit ? `<div class="field"><label>স্ট্যাটাস</label><select class="select" id="f-status">${(state.boot.statuses || []).map(st => `<option value="${esc(st.slug)}" ${st.slug === f.status ? 'selected' : ''}>${esc(st.label)}</option>`).join('')}</select></div>` : ''}
        <div class="field"><input class="input" id="f-note" placeholder="কাস্টম নোট" value="${esc(f.note || '')}"></div>
        <button class="btn-primary-full" id="btn-submit-order">${isEdit ? 'সেভ করুন' : `অর্ডার তৈরি করুন — ${fmtTk(grand)}`}</button>
      </div></div>`;
    }
    return '';
  }

  function renderAjaxSuggestHtml() {
    if (!state.ajaxProducts || state.ajaxProducts.length === 0) return '';
    return `<div class="suggest-list">${state.ajaxProducts.map(pr => `
      <div class="suggest-item" data-pick-prod="${pr.id}" data-pick-name="${esc(pr.name)}" data-pick-price="${pr.price}">
        ${pr.image ? `<img src="${esc(pr.image)}" style="width:34px;height:34px;border-radius:8px;object-fit:cover;">` : `<span>📦</span>`}
        <div style="flex:1;min-width:0;"><div style="font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(pr.name)}</div><div style="font-size:11px;color:var(--muted);">স্টক: ${pr.stock_quantity !== null ? pr.stock_quantity : '∞'}</div></div>
        <strong style="color:var(--accent);">${fmtTk(pr.price)} ＋</strong>
      </div>`).join('')}</div>`;
  }

  function renderBottomNav() {
    if (state.detailOrder) return '';
    const canProfit = state.boot && state.boot.user && state.boot.user.can_profit;
    return `<nav class="bottom-nav">
      <button class="nav-item ${state.nav === 'orders' ? 'active' : ''}" data-nav="orders"><span class="nav-ico">🛍️</span><span>অর্ডার</span></button>
      <button class="nav-item ${state.nav === 'courier' ? 'active' : ''}" data-nav="courier"><span class="nav-ico">🚚</span><span>কুরিয়ার</span></button>
      ${canProfit ? `<button class="nav-item ${state.nav === 'profit' ? 'active' : ''}" data-nav="profit"><span class="nav-ico">📊</span><span>হিসাব</span></button>` : ''}
      <button class="nav-item ${state.nav === 'tools' ? 'active' : ''}" data-nav="tools"><span class="nav-ico">⚡</span><span>টুলস</span></button>
    </nav>`;
  }

  function renderNotifsPage() {
    const ap = state.alertPrefs;
    const sm = state.soundMode || 'chime_1';
    const nt = state.notifTab || 'all';
    const filtered = state.notifications.filter(n => {
      if (nt === 'all') return true;
      if (nt === 'order') return (n.category === 'order' || !n.category);
      if (nt === 'courier') return n.category === 'courier';
      return false;
    });

    return `<div class="detail-view-anim">
      <div class="detail-header" style="padding-bottom:24px;">
        <div class="detail-topbar" style="margin-bottom:4px;">
          <div class="detail-title-wrap">
            <button class="icon-circle-btn" id="btn-notifs-back">‹</button>
            <div class="detail-id">🔔 নোটিফিকেশন সেন্টার</div>
          </div>
          ${state.notifications.length > 0 && nt !== 'settings' ? `<button class="status-chip" id="btn-clear-notifs">সব মুছুন</button>` : ''}
        </div>
      </div>

      <div class="filter-bar">
        <button class="filter-tab ${nt === 'all' ? 'active' : ''}" data-ntab="all">সব <span class="filter-badge">${state.notifications.length}</span></button>
        <button class="filter-tab ${nt === 'order' ? 'active' : ''}" data-ntab="order">🛒 অর্ডার</button>
        <button class="filter-tab ${nt === 'courier' ? 'active' : ''}" data-ntab="courier">🚚 কুরিয়ার</button>
        <button class="filter-tab ${nt === 'settings' ? 'active' : ''}" data-ntab="settings">⚙️ সাউন্ড</button>
      </div>

      <div class="page-body">
        ${nt === 'settings' ? `
          <div class="card" style="margin:0 0 12px;">
            <div class="card-title">🔴 রিয়েল-টাইম ব্যাকগ্রাউন্ড মনিটর</div>
            <div class="line-row" style="padding:4px 0;">
              <div>
                <div style="font-weight:700;font-size:13.5px;">অ্যাপ বন্ধ থাকলেও লাইভ অ্যালার্ট</div>
                <div style="font-size:11.5px;color:var(--muted);">প্রতি ১২ সেকেন্ডে নতুন অর্ডার চেক করবে</div>
              </div>
              <button class="btn-send-sm ${state.liveMonitorOn ? 'green' : 'soft'}" id="btn-toggle-live-mon">${state.liveMonitorOn ? 'চালু' : 'বন্ধ'}</button>
            </div>
          </div>

          <div class="card" style="margin:0 0 12px;">
            <div class="card-title">🔊 নোটিফিকেশন সাউন্ড বাছাই করুন</div>
            <div class="sound-grid">
              <button class="sound-btn ${sm === 'chime_1' ? 'active' : ''}" data-sound-mode="chime_1">💰 ক্যাশ সাউন্ড ১ (ডিফল্ট)</button>
              <button class="sound-btn ${sm === 'chime_2' ? 'active' : ''}" data-sound-mode="chime_2">💰 ক্যাশ সাউন্ড ২</button>
              <button class="sound-btn ${sm === 'chime_3' ? 'active' : ''}" data-sound-mode="chime_3">💰 ক্যাশ সাউন্ড ৩</button>
              <button class="sound-btn ${sm === 'custom' ? 'active' : ''}" id="btn-pick-device-sound">📱 ${sm === 'custom' && state.customSoundTitle ? esc(state.customSoundTitle) : 'ফোন থেকে বেছে নিন'}</button>
            </div>
            <button class="btn-primary-full" id="btn-test-chime" style="height:42px;font-size:14px;">🔊 সাউন্ড ও নোটিফিকেশন টেস্ট করুন</button>
          </div>

          <div class="card" style="margin:0;">
            <div class="card-title">কোন কোন ঘটনায় নোটিফিকেশন পাবেন</div>
            <div class="line-row"><span>🛒 নতুন অর্ডার এলে</span><button class="btn-send-sm ${ap.newOrder ? 'green' : 'soft'}" data-apref="newOrder">${ap.newOrder ? 'চালু' : 'বন্ধ'}</button></div>
            <div class="line-row"><span>🚚 কুরিয়ার ডেলিভারি / রিটার্ন</span><button class="btn-send-sm ${ap.courier ? 'green' : 'soft'}" data-apref="courier">${ap.courier ? 'চালু' : 'বন্ধ'}</button></div>
            <div class="line-row"><span>💬 নতুন অসম্পূর্ণ অর্ডার</span><button class="btn-send-sm ${ap.incomplete ? 'green' : 'soft'}" data-apref="incomplete">${ap.incomplete ? 'চালু' : 'বন্ধ'}</button></div>
            <div class="line-row"><span>⚠️ লো স্টক অ্যালার্ট</span><button class="btn-send-sm ${ap.lowStock ? 'green' : 'soft'}" data-apref="lowStock">${ap.lowStock ? 'চালু' : 'বন্ধ'}</button></div>
          </div>
        ` : (filtered.length === 0
          ? `<div class="empty-state">এই বিভাগে কোনো নোটিফিকেশন নেই।<br><br><button class="btn-send-sm" data-ntab="settings">⚙️ সাউন্ড ও সেটিংস দেখুন</button></div>`
          : filtered.map(n => `
              <div class="order-card" ${n.orderId ? `data-open-order="${n.orderId}"` : 'style="cursor:default;"'}>
                <div class="oc-top" style="margin-bottom:4px;">
                  <div style="font-weight:700;font-size:14px;">${esc(n.title)}</div>
                  <span style="font-size:11px;color:var(--muted);">${esc(n.time)}</span>
                </div>
                <div style="font-size:13px;color:var(--muted);">${esc(n.body)}</div>
              </div>`).join('')
        )}
      </div>
    </div>`;
  }

  function render() {
    if (!state.boot || state.licenseLocked) return;
    let html = state.detailOrder ? renderOrderDetailView()
      : (state.nav === 'notifs' ? renderNotifsPage()
      : ((state.nav === 'orders' || state.nav === 'courier') ? renderOrdersView()
      : (state.nav === 'profit' ? renderProfitView() : renderToolsView())));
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
    if (g('f-status')) state.formDraft.status = g('f-status').value;
  }

  function bindAjaxPickHandlers() {
    ROOT.querySelectorAll('[data-pick-prod]').forEach(r => r.onclick = () => {
      syncDraftFromDom();
      state.formDraft.items.push({ product_id: Number(r.dataset.pickProd), name: r.dataset.pickName, qty: 1, unit_price: Number(r.dataset.pickPrice) || 0 });
      state.ajaxProducts = []; state.ajaxProdQuery = '';
      render();
    });
  }

  function bindOrderCardEvents() {
    const g = id => document.getElementById(id);
    if (g('btn-toggle-old')) g('btn-toggle-old').onclick = () => { state.showOldOrders = !state.showOldOrders; render(); };
    ROOT.querySelectorAll('[data-open-order]').forEach(c => c.onclick = e => { if (!e.target.closest('button')) openOrderDetail(c.dataset.openOrder); });
    ROOT.querySelectorAll('[data-pick-status]').forEach(b => b.onclick = e => { e.stopPropagation(); state.targetOrderId = b.dataset.pickStatus; state.modal = 'status_picker'; render(); });
    ROOT.querySelectorAll('[data-open-courier-pick]').forEach(b => b.onclick = e => { e.stopPropagation(); state.targetOrderId = b.dataset.openCourierPick; state.modal = 'courier_picker'; render(); });
    ROOT.querySelectorAll('[data-open-track]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      const url = b.dataset.openTrack;
      if (!url) return toast('ট্র্যাকিং লিংক পাওয়া যায়নি');
      if (window.SSBPNative && window.SSBPNative.openExternal) window.SSBPNative.openExternal(url);
      else window.open(url, '_blank');
    });
    ROOT.querySelectorAll('[data-convert]').forEach(b => b.onclick = async e => { e.stopPropagation(); try { await api(`/orders/${b.dataset.convert}/convert`, { method: 'POST' }); toast('আসল অর্ডারে রূপান্তর হয়েছে ✓'); refreshOrdersBackground(); } catch (err) { toast(err.message); } });
  }

  function bindEvents() {
    const g = id => document.getElementById(id);

    // Hero Quick Widgets
    if (g('hw-profit')) g('hw-profit').onclick = () => { state.nav = 'profit'; render(); refreshProfitBackground(); };
    if (g('hw-products')) g('hw-products').onclick = () => { state.nav = 'tools'; state.toolSub = 'products'; render(); refreshProductsBackground(); };
    if (g('hw-incomplete')) g('hw-incomplete').onclick = () => { state.nav = 'orders'; state.orderTab = 'incomplete'; state.statusFilter = ''; render(); refreshOrdersBackground(); };
    if (g('hw-fraud')) g('hw-fraud').onclick = () => { state.nav = 'tools'; state.toolSub = 'fraud'; render(); };

    // Extra Tools Shortcuts
    if (g('tool-incomplete')) g('tool-incomplete').onclick = () => { state.nav = 'orders'; state.orderTab = 'incomplete'; state.statusFilter = ''; render(); refreshOrdersBackground(); };
    if (g('tool-ad-spend')) g('tool-ad-spend').onclick = () => { state.nav = 'profit'; render(); refreshProfitBackground(); };
    if (g('tool-sync-cache')) g('tool-sync-cache').onclick = () => {
      toast('সব ডেটা সিঙ্ক হচ্ছে...');
      refreshOrdersBackground();
      if (state.boot && state.boot.user.can_profit) refreshProfitBackground();
      refreshLowStockBackground();
      refreshProductsBackground();
    };

    // Sound Mode Picker & Device Custom Sound Picker
    ROOT.querySelectorAll('[data-sound-mode]').forEach(b => b.onclick = () => {
      state.soundMode = b.dataset.soundMode;
      if (window.SSBPNative && window.SSBPNative.setSoundMode) window.SSBPNative.setSoundMode(state.soundMode);
      toast('সাউন্ড পরিবর্তন হয়েছে ✓');
      render();
    });
    if (g('btn-pick-device-sound')) g('btn-pick-device-sound').onclick = () => {
      if (window.SSBPNative && window.SSBPNative.pickCustomSound) window.SSBPNative.pickCustomSound();
      else toast('কাস্টম সাউন্ড পিকার Android অ্যাপে কাজ করে।');
    };

    bindOrderCardEvents();

    ROOT.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => {
      state.nav = b.dataset.nav; state.detailOrder = null; state.toolSub = 'grid';
      render();
      if (state.nav === 'orders' || state.nav === 'courier') refreshOrdersBackground();
      else if (state.nav === 'profit') refreshProfitBackground();
    });

    ROOT.querySelectorAll('[data-otab]').forEach(b => b.onclick = () => { state.orderTab = b.dataset.otab; state.statusFilter = ''; state.showOldOrders = false; render(); refreshOrdersBackground(); });
    ROOT.querySelectorAll('[data-stfilter]').forEach(b => b.onclick = () => { state.statusFilter = b.dataset.stfilter; render(); refreshOrdersBackground(); });

    // 1-Tap Light / Dark Theme Toggle
    const toggleTheme = () => {
      const next = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      render();
      toast(next === 'dark' ? 'ডার্ক থিম চালু হয়েছে 🌙' : 'লাইট থিম চালু হয়েছে ☀️');
    };
    if (g('btn-toggle-theme')) g('btn-toggle-theme').onclick = toggleTheme;
    if (g('btn-toggle-theme-2')) g('btn-toggle-theme-2').onclick = toggleTheme;

    const openNotifs = () => { state.unreadNotifs = 0; state.nav = 'notifs'; state.notifTab = 'all'; state.detailOrder = null; render(); };
    if (g('btn-open-notifs')) g('btn-open-notifs').onclick = openNotifs;
    if (g('btn-open-notifs-2')) g('btn-open-notifs-2').onclick = () => { state.unreadNotifs = 0; state.nav = 'notifs'; state.notifTab = 'settings'; state.detailOrder = null; render(); };
    if (g('btn-notifs-back')) g('btn-notifs-back').onclick = () => { state.nav = 'orders'; render(); refreshOrdersBackground(); };
    if (g('btn-clear-notifs')) g('btn-clear-notifs').onclick = () => { state.notifications = []; localStorage.removeItem('ssbp_notif_log_v4'); render(); toast('সব নোটিফিকেশন মুছে ফেলা হয়েছে'); };
    ROOT.querySelectorAll('[data-ntab]').forEach(b => b.onclick = () => { state.notifTab = b.dataset.ntab; render(); });
    if (g('btn-toggle-live-mon')) g('btn-toggle-live-mon').onclick = () => {
      state.liveMonitorOn = !state.liveMonitorOn;
      if (window.SSBPNative && window.SSBPNative.setLiveMonitor) window.SSBPNative.setLiveMonitor(state.liveMonitorOn);
      toast(state.liveMonitorOn ? 'লাইভ ব্যাকগ্রাউন্ড মনিটর চালু হয়েছে ✓' : 'লাইভ মনিটর বন্ধ হয়েছে');
      render();
    };
    ROOT.querySelectorAll('[data-apref]').forEach(b => b.onclick = () => {
      const k = b.dataset.apref; state.alertPrefs[k] = !state.alertPrefs[k];
      localStorage.setItem(ALERT_PREFS_KEY, JSON.stringify(state.alertPrefs));
      syncNativeAlertPrefs(); render();
    });
    if (g('btn-test-chime')) g('btn-test-chime').onclick = () => {
      pushLocalNotif('🎉 টেস্ট অর্ডার #99999', 'Shop Somoy — ৳1,890 (সাউন্ড টেস্ট সফল!)', true, 'order', 0);
      render();
    };

    // Inline Status Picker
    ROOT.querySelectorAll('[data-pick-status]').forEach(b => b.onclick = e => { e.stopPropagation(); state.targetOrderId = b.dataset.pickStatus; state.modal = 'status_picker'; render(); });
    ROOT.querySelectorAll('[data-set-status]').forEach(r => r.onclick = async () => {
      const id = state.targetOrderId, st = r.dataset.setStatus;
      state.modal = null; render(); toast('স্ট্যাটাস আপডেট হচ্ছে...');
      try {
        const res = await api(`/orders/${id}/status`, { method: 'POST', body: { status: st } });
        if (state.detailOrder && String(state.detailOrder.id) === String(id)) state.detailOrder = res.order;
        toast('স্ট্যাটাস পরিবর্তন হয়েছে ✓'); render(); refreshOrdersBackground();
      } catch (e) { toast(e.message); }
    });

    // Inline Courier Selector Dropdown & Direct Tracking Link
    ROOT.querySelectorAll('[data-open-courier-pick]').forEach(b => b.onclick = e => { e.stopPropagation(); state.targetOrderId = b.dataset.openCourierPick; state.modal = 'courier_picker'; render(); });
    ROOT.querySelectorAll('[data-send-via]').forEach(b => b.onclick = async () => {
      const id = state.targetOrderId, courier = b.dataset.sendVia;
      b.disabled = true; b.textContent = 'পাঠানো হচ্ছে...';
      try {
        const res = await api(`/orders/${id}/courier`, { method: 'POST', body: { courier } });
        state.modal = null;
        if (state.detailOrder && String(state.detailOrder.id) === String(id)) state.detailOrder = res.order;
        toast('কুরিয়ারে পাঠানো হয়েছে ✓'); render(); refreshOrdersBackground();
      } catch (e) { toast(e.message); b.disabled = false; b.textContent = 'আবার চেষ্টা করুন'; }
    });
    ROOT.querySelectorAll('[data-open-track]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      const url = b.dataset.openTrack;
      if (!url) return toast('ট্র্যাকিং লিংক পাওয়া যায়নি');
      if (window.SSBPNative && window.SSBPNative.openExternal) window.SSBPNative.openExternal(url);
      else window.open(url, '_blank');
    });

    // Search & Old orders
    if (g('btn-toggle-search')) g('btn-toggle-search').onclick = () => { state.searchOpen = !state.searchOpen; render(); };
    if (g('btn-do-search')) g('btn-do-search').onclick = () => { state.searchQuery = (g('input-order-search')?.value || '').trim(); render(); refreshOrdersBackground(); };
    if (g('btn-toggle-old')) g('btn-toggle-old').onclick = () => { state.showOldOrders = !state.showOldOrders; render(); };

    ROOT.querySelectorAll('[data-open-order]').forEach(c => c.onclick = e => { if (!e.target.closest('button')) openOrderDetail(c.dataset.openOrder); });
    ROOT.querySelectorAll('[data-convert]').forEach(b => b.onclick = async e => { e.stopPropagation(); try { await api(`/orders/${b.dataset.convert}/convert`, { method: 'POST' }); toast('আসল অর্ডারে রূপান্তর হয়েছে ✓'); refreshOrdersBackground(); } catch (err) { toast(err.message); } });

    // Order Detail actions
    if (g('btn-back-orders')) g('btn-back-orders').onclick = () => { state.detailOrder = null; render(); refreshOrdersBackground(); };
    if (g('btn-copy-addr') && state.detailOrder) g('btn-copy-addr').onclick = () => {
      const txt = `${state.detailOrder.customer_name}\n${state.detailOrder.phone}\n${state.detailOrder.address}`;
      if (window.SSBPNative && window.SSBPNative.copyText) window.SSBPNative.copyText(txt);
      else if (navigator.clipboard) navigator.clipboard.writeText(txt);
      toast('ঠিকানা কপি হয়েছে ✓');
    };
    if (g('btn-save-inline-note') && state.detailOrder) g('btn-save-inline-note').onclick = async () => {
      const note = g('detail-inline-note')?.value || '';
      try { await api(`/orders/${state.detailOrder.id}/note`, { method: 'POST', body: { note } }); state.detailOrder.note = note; toast('কাস্টম নোট সেভ হয়েছে ✓'); }
      catch (e) { toast(e.message); }
    };
    if (g('btn-check-fraud')) g('btn-check-fraud').onclick = async () => { toast('লাইভ চেক হচ্ছে...'); try { state.detailOrder.fraud = await api(`/fraud-check?phone=${encodeURIComponent(g('btn-check-fraud').dataset.phone)}&refresh=1`); render(); toast('আপডেট হয়েছে ✓'); } catch (e) { toast(e.message); } };
    if (g('btn-detail-convert')) g('btn-detail-convert').onclick = async () => { try { const r = await api(`/orders/${state.detailOrder.id}/convert`, { method: 'POST' }); state.detailOrder = r.order; toast('রূপান্তর হয়েছে ✓'); render(); } catch (e) { toast(e.message); } };
    if (g('btn-refresh-courier')) g('btn-refresh-courier').onclick = async () => { toast('চেক হচ্ছে...'); try { const r = await api(`/orders/${state.detailOrder.id}/courier-refresh`, { method: 'POST' }); state.detailOrder = r.order; toast('আপডেট হয়েছে ✓'); render(); } catch (e) { toast(e.message); } };
    if (g('btn-detail-menu')) g('btn-detail-menu').onclick = () => { state.modal = 'detail_menu'; render(); };
    if (g('btn-open-edit')) g('btn-open-edit').onclick = () => openEditModal();
    if (g('act-edit-order')) g('act-edit-order').onclick = () => openEditModal();
    if (g('act-toggle-block')) g('act-toggle-block').onclick = async () => { const isB = state.detailOrder.fraud && state.detailOrder.fraud.blocked; try { await api('/blocked', { method: 'POST', body: { type: 'phone', value: state.detailOrder.phone, action: isB ? 'unblock' : 'block' } }); state.modal = null; toast(isB ? 'আনব্লক হয়েছে ✓' : 'ব্লক হয়েছে ✓'); openOrderDetail(state.detailOrder.id); } catch (e) { toast(e.message); } };
    if (g('act-reset-courier')) g('act-reset-courier').onclick = async () => { if (!confirm('কুরিয়ার তথ্য রিসেট করবেন?')) return; try { const r = await api(`/orders/${state.detailOrder.id}/courier-reset`, { method: 'POST' }); state.detailOrder = r.order; state.modal = null; toast('রিসেট হয়েছে ✓'); render(); } catch (e) { toast(e.message); } };

    // New / Edit Order + Live AJAX Auto-Suggest + Manual Fraud Check
    if (g('btn-new-order')) g('btn-new-order').onclick = () => {
      state.modal = 'new_order'; state.newOrderMode = state.boot.has_ai ? 'ai' : 'manual';
      state.ajaxProducts = []; state.ajaxProdQuery = ''; state.formFraudRes = null;
      state.formDraft = { customer_name: '', phone: '', address: '', shipping: 70, discount: 0, note: '', items: [] };
      render();
    };
    if (g('btn-close-modal')) g('btn-close-modal').onclick = () => { state.modal = null; render(); };
    ROOT.querySelectorAll('[data-nmode]').forEach(b => b.onclick = () => { syncDraftFromDom(); state.newOrderMode = b.dataset.nmode; render(); });
    ROOT.querySelectorAll('[data-ship-preset]').forEach(b => b.onclick = () => { syncDraftFromDom(); state.formDraft.shipping = Number(b.dataset.shipPreset); render(); });

    if (g('btn-form-fraud')) g('btn-form-fraud').onclick = async () => {
      syncDraftFromDom();
      const ph = (state.formDraft.phone || '').trim();
      if (ph.length < 10) return toast('সঠিক ফোন নম্বর দিন');
      toast('কুরিয়ার রেকর্ড চেক হচ্ছে...');
      try { state.formFraudRes = await api(`/fraud-check?phone=${encodeURIComponent(ph)}&refresh=1`); render(); }
      catch (e) { toast(e.message); }
    };

    if (g('f-prod-ajax')) {
      g('f-prod-ajax').oninput = (e) => {
        const q = e.target.value.trim();
        state.ajaxProdQuery = q;
        clearTimeout(searchDebounce);
        if (q.length < 2) {
          state.ajaxProducts = [];
          const box = g('ajax-suggest-box'); if (box) box.innerHTML = '';
          return;
        }
        searchDebounce = setTimeout(async () => {
          try {
            const res = await api(`/products?search=${encodeURIComponent(q)}`);
            state.ajaxProducts = res.products || [];
            const box = g('ajax-suggest-box');
            if (box) { box.innerHTML = renderAjaxSuggestHtml(); bindAjaxPickHandlers(); }
          } catch (_) {}
        }, 220);
      };
    }
    bindAjaxPickHandlers();

    if (g('btn-ai-parse')) g('btn-ai-parse').onclick = async () => { const msg = (g('ai-msg-input')?.value || '').trim(); if (!msg) return toast('মেসেজ পেস্ট করুন'); g('btn-ai-parse').textContent = 'বিশ্লেষণ হচ্ছে...'; try { const r = await api('/ai/parse', { method: 'POST', body: { message: msg } }); const p = r.parsed || {}; state.formDraft.customer_name = p.name || state.formDraft.customer_name; state.formDraft.phone = p.phone || state.formDraft.phone; state.formDraft.address = p.address || state.formDraft.address; state.formDraft.shipping = Number(p.shipping) || state.formDraft.shipping; state.formDraft.discount = Number(p.discount) || state.formDraft.discount; state.formDraft.raw_message = msg; state.formFraudRes = r.fraud || null; if (Array.isArray(p.items) && p.items.length) state.formDraft.items = p.items.map(it => ({ product_id: it.product_id || 0, name: it.name || 'পণ্য', qty: Number(it.qty) || 1, unit_price: Number(it.price || it.unit_price) || 0 })); toast('ফর্ম ভরে দেওয়া হয়েছে ✓'); render(); } catch (e) { toast(e.message); render(); } };
    ROOT.querySelectorAll('[data-item-inc]').forEach(b => b.onclick = () => { syncDraftFromDom(); state.formDraft.items[b.dataset.itemInc].qty++; render(); });
    ROOT.querySelectorAll('[data-item-dec]').forEach(b => b.onclick = () => { syncDraftFromDom(); const it = state.formDraft.items[b.dataset.itemDec]; if (it.qty > 1) it.qty--; render(); });
    ROOT.querySelectorAll('[data-item-del]').forEach(b => b.onclick = () => { syncDraftFromDom(); state.formDraft.items.splice(b.dataset.itemDel, 1); render(); });
    if (g('btn-submit-order')) g('btn-submit-order').onclick = async () => { syncDraftFromDom(); g('btn-submit-order').disabled = true; try { const isE = state.modal === 'edit_order'; const r = await api(isE ? `/orders/${state.formDraft.id}` : '/orders', { method: 'POST', body: state.formDraft }); state.modal = null; state.detailOrder = r.order; toast(isE ? 'আপডেট হয়েছে ✓' : 'অর্ডার তৈরি হয়েছে ✓'); render(); refreshOrdersBackground(); } catch (e) { toast(e.message); g('btn-submit-order').disabled = false; } };

    // Profit & Tools
    ROOT.querySelectorAll('[data-prange]').forEach(b => b.onclick = () => { state.profitRange = b.dataset.prange; render(); refreshProfitBackground(); });
    if (g('btn-refresh-profit')) g('btn-refresh-profit').onclick = () => { toast('রিফ্রেশ হচ্ছে...'); refreshProfitBackground(); };
    if (g('btn-save-ad')) g('btn-save-ad').onclick = async () => { try { await api('/profit/ad-spend', { method: 'POST', body: { amount: Number(g('input-ad-spend')?.value || 0) } }); toast('সেভ হয়েছে ✓'); refreshProfitBackground(); } catch (e) { toast(e.message); } };

    ROOT.querySelectorAll('[data-tsub]').forEach(el => el.onclick = () => {
      state.toolSub = el.dataset.tsub; state.uploadImgBase64 = ''; render();
      if (state.toolSub === 'products') refreshProductsBackground();
      else if (state.toolSub === 'low_stock') refreshLowStockBackground();
      else if (state.toolSub === 'blocked') refreshBlockedBackground();
    });
    if (g('up-prod-img')) g('up-prod-img').onchange = e => { const f = e.target.files && e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { state.uploadImgBase64 = r.result; render(); }; r.readAsDataURL(f); };
    if (g('btn-create-product')) g('btn-create-product').onclick = async () => {
      const btn = g('btn-create-product'), name = (g('up-name')?.value || '').trim(), reg = g('up-reg')?.value || '';
      if (!name || !reg) return toast('পণ্যের নাম ও দাম দিন');
      btn.disabled = true; btn.textContent = 'আপলোড হচ্ছে...';
      try {
        await api('/products', { method: 'POST', body: { name, regular_price: reg, sale_price: g('up-sale')?.value || '', cost_price: g('up-cost')?.value || '', stock_quantity: g('up-stock')?.value || '', category_id: g('up-cat')?.value || '', status: g('up-status')?.value || 'publish', short_description: g('up-desc')?.value || '', image_base64: state.uploadImgBase64 } });
        toast('নতুন পণ্য আপলোড হয়েছে ✓'); state.uploadImgBase64 = ''; state.toolSub = 'products'; render(); refreshProductsBackground();
      } catch (e) { toast(e.message); btn.disabled = false; btn.textContent = 'পণ্য পাবলিশ করুন ✓'; }
    };
    if (g('btn-prod-search')) g('btn-prod-search').onclick = () => { state.productSearch = g('input-prod-search')?.value || ''; refreshProductsBackground(); };
    ROOT.querySelectorAll('[data-prod-save]').forEach(b => b.onclick = async () => { const id = b.dataset.prodSave; try { await api(`/products/${id}`, { method: 'POST', body: { regular_price: g(`pr-price-${id}`)?.value, stock_quantity: g(`pr-stock-${id}`)?.value } }); toast('আপডেট হয়েছে ✓'); refreshProductsBackground(); } catch (e) { toast(e.message); } });
    ROOT.querySelectorAll('[data-prod-toggle]').forEach(b => b.onclick = async () => { try { await api(`/products/${b.dataset.prodToggle}`, { method: 'POST', body: { status: b.dataset.status } }); toast('আপডেট হয়েছে ✓'); refreshProductsBackground(); } catch (e) { toast(e.message); } });
    if (g('btn-add-block')) g('btn-add-block').onclick = async () => { const ph = (g('input-block-phone')?.value || '').trim(); if (!ph) return toast('ফোন নম্বর দিন'); try { await api('/blocked', { method: 'POST', body: { type: 'phone', value: ph, action: 'block' } }); toast('ব্লক হয়েছে ✓'); refreshBlockedBackground(); } catch (e) { toast(e.message); } };
    ROOT.querySelectorAll('[data-unblock]').forEach(b => b.onclick = async () => { try { await api('/blocked', { method: 'POST', body: { type: b.dataset.btype, value: b.dataset.unblock, action: 'unblock' } }); toast('আনব্লক হয়েছে ✓'); refreshBlockedBackground(); } catch (e) { toast(e.message); } });
    if (g('btn-run-fraud')) g('btn-run-fraud').onclick = async () => { const ph = (g('input-fraud-phone')?.value || '').trim(); if (!ph) return toast('ফোন নম্বর দিন'); toast('চেক হচ্ছে...'); try { state.fraudResult = await api(`/fraud-check?phone=${encodeURIComponent(ph)}&refresh=1`); render(); } catch (e) { toast(e.message); } };
    if (g('btn-logout-app')) g('btn-logout-app').onclick = async () => { try { await api('/auth/logout', { method: 'POST' }); } catch (_) {} saveSession(null); state.boot = null; renderLogin(); };
  }

  function openEditModal() {
    const o = state.detailOrder; if (!o) return;
    state.modal = 'edit_order'; state.ajaxProducts = []; state.ajaxProdQuery = ''; state.formFraudRes = o.fraud || null;
    state.formDraft = { id: o.id, customer_name: o.customer_name, phone: o.phone, address: o.address, shipping: o.shipping_total || 0, discount: o.discount_total || 0, status: o.status, note: o.note || '', items: (o.items || []).map(it => Object.assign({}, it)) };
    render();
  }

  bootApp();
})();
