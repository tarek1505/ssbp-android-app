(function () {
  'use strict';

  const ROOT = document.getElementById('ssbp-app-root');
  const STORE_KEY = 'ssbp_android_session_v2';
  const CACHE_KEY = 'ssbp_android_cache_v2';

  const state = {
    session: readJson(STORE_KEY, null),
    cache: readJson(CACHE_KEY, { orders: {}, profit: {}, products: [], lowStock: null, blocked: [], categories: [] }),
    boot: null,
    licenseLocked: false,
    licenseMsg: '',
    nav: 'orders',          // orders | courier | profit | tools
    orderTab: 'pending_send',
    statusFilter: '',       // '' or specific WC status slug
    searchOpen: false,
    searchQuery: '',
    showOldOrders: false,
    detailOrder: null,
    profitRange: 'today',
    productSearch: '',
    fraudResult: null,
    toolSub: 'grid',        // grid | products | upload_product | low_stock | blocked | fraud
    alertsEnabled: localStorage.getItem('ssbp_alerts_on') !== '0',
    lastKnownOrderId: Number(localStorage.getItem('ssbp_last_oid') || 0),
    modal: null,            // null | new_order | edit_order | detail_menu | status_picker
    statusTargetId: null,
    newOrderMode: 'ai',
    formDraft: null,
    productPickerResults: [],
    uploadImgBase64: '',
    syncing: false,
  };

  let pollTimer = null;

  function readJson(k, fallback) {
    try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; }
    catch (_) { return fallback; }
  }

  function saveCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(state.cache)); } catch (_) {}
  }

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
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.style.display = 'none'; }, 2600);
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
      state.licenseLocked = true;
      state.licenseMsg = data.message || 'SS Business Pro লাইসেন্স অ্যাক্টিভ নয়।';
      renderLicenseLock();
      throw new Error(state.licenseMsg);
    }
    if (res.status === 401) {
      saveSession(null);
      state.boot = null;
      renderLogin('সেশনের মেয়াদ শেষ। অনুগ্রহ করে আবার লগইন করুন।');
      throw new Error(data.message || 'সেশন মেয়াদ শেষ');
    }
    if (!res.ok) throw new Error(data.message || 'সার্ভার ত্রুটি হয়েছে');
    return data;
  }

  // ==================== NATIVE CALLBACKS & POLLING ====================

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

  function startOrderAlertPolling() {
    clearInterval(pollTimer);
    if (!state.alertsEnabled || !state.session) return;
    const check = async () => {
      if (!state.session || state.licenseLocked) return;
      try {
        const res = await api('/orders/latest');
        const lid = Number(res.latest_id || 0);
        if (lid > 0) {
          if (state.lastKnownOrderId > 0 && lid > state.lastKnownOrderId) {
            const title = `🎉 নতুন অর্ডার #${lid}`;
            const body = `${res.latest_customer || 'কাস্টমার'} — ${fmtTk(res.latest_total || 0)}`;
            if (window.SSBPNative && window.SSBPNative.triggerOrderNotification) {
              window.SSBPNative.triggerOrderNotification(title, body);
            } else {
              toast(`${title}: ${body}`);
            }
            refreshOrdersBackground();
          }
          state.lastKnownOrderId = lid;
          localStorage.setItem('ssbp_last_oid', String(lid));
          if (window.SSBPNative && window.SSBPNative.saveAuthForAlerts) {
            window.SSBPNative.saveAuthForAlerts(state.session.siteUrl, state.session.token, lid);
          }
        }
      } catch (_) {}
    };
    check();
    pollTimer = setInterval(check, 25000);
  }

  // ==================== SCREENS: LICENSE LOCK & LOGIN ====================

  function renderLicenseLock() {
    clearInterval(pollTimer);
    ROOT.innerHTML = `
      <div class="login-wrap" style="justify-content:center;">
        <div class="login-card" style="text-align:center;padding:28px 20px;">
          <img src="logo.png" alt="SS" class="login-logo-img" style="margin:0 auto 12px;display:block;">
          <h2 style="margin:0 0 8px;color:#b91c1c;font-size:20px;">⚠️ লাইসেন্স সক্রিয় নয়</h2>
          <p style="font-size:14px;color:#475569;margin:0 0 18px;">${esc(state.licenseMsg || 'SS Business Pro লাইসেন্স অ্যাক্টিভ না থাকলে এই অ্যাপ ব্যবহার করা যাবে না।')}</p>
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
          <p style="text-align:center;font-size:12px;color:#64748b;margin:8px 0 0;">WP Admin → <strong>SS Business Pro → 📱 মোবাইল অ্যাপ</strong> পেজের QR স্ক্যান করুন</p>
          <div class="divider-row">অথবা ম্যানুয়াল লগইন</div>
          <div class="field"><label>ওয়েবসাইট URL</label><input class="input" id="login-url" type="url" placeholder="shopsomoy.com"></div>
          <div class="field"><label>WordPress ইউজারনেম</label><input class="input" id="login-user" type="text" placeholder="admin বা স্টাফ ইউজারনেম"></div>
          <div class="field"><label>পাসওয়ার্ড</label><input class="input" id="login-pass" type="password" placeholder="••••••••"></div>
          <button class="btn-primary-full" id="btn-manual-login">লগইন করুন</button>
        </div>
      </div>`;
    document.getElementById('btn-scan-qr').onclick = () => {
      if (window.SSBPNative && window.SSBPNative.scanQr) window.SSBPNative.scanQr();
      else toast('QR স্ক্যানার Android অ্যাপে কাজ করে।');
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

  // ==================== STALE-WHILE-REVALIDATE LOADERS ====================

  function currentOrdersKey() {
    const tab = state.nav === 'courier' ? 'in_courier' : state.orderTab;
    return `${tab}|${state.statusFilter}|${state.searchQuery}`;
  }

  async function bootApp() {
    if (!state.session || !state.session.token) { renderLogin(); return; }
    try {
      state.boot = await api('/bootstrap');
      // Render instantly from cached orders if available, then refresh silently!
      render();
      refreshOrdersBackground();
      startOrderAlertPolling();
      // Pre-warm categories & profit silently for zero-lag switching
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
      state.cache.orders[key] = data;
      saveCache();
      if (!state.detailOrder && !state.modal && (state.nav === 'orders' || state.nav === 'courier')) render();
    } catch (_) {}
  }

  async function refreshProfitBackground() {
    try {
      const data = await api(`/profit?range=${encodeURIComponent(state.profitRange)}`);
      state.cache.profit[state.profitRange] = data;
      saveCache();
      if (state.nav === 'profit' && !state.detailOrder && !state.modal) render();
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
    try {
      state.cache.lowStock = await api('/low-stock');
      saveCache();
      if (state.nav === 'tools' && state.toolSub === 'low_stock') render();
    } catch (_) {}
  }

  async function refreshBlockedBackground() {
    try {
      const res = await api('/blocked');
      state.cache.blocked = res.items || [];
      saveCache();
      if (state.nav === 'tools' && state.toolSub === 'blocked') render();
    } catch (_) {}
  }

  async function openOrderDetail(id) {
    try {
      state.detailOrder = await api(`/orders/${id}`);
      render();
      window.scrollTo(0, 0);
    } catch (e) { toast(e.message); }
  }

  // ==================== RENDERERS ====================

  function renderDonut(stats) {
    const p = stats.pending_send || 0, c = stats.in_courier || 0, d = stats.delivered || 0;
    const total = Math.max(1, p + c + d), circ = 2 * Math.PI * 38;
    const lenP = (p / total) * circ, lenC = (c / total) * circ, lenD = (d / total) * circ;
    return `<div class="donut-wrap"><svg viewBox="0 0 96 96">
      <circle cx="48" cy="48" r="38" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="10"/>
      ${p > 0 ? `<circle cx="48" cy="48" r="38" fill="none" stroke="#fb923c" stroke-width="10" stroke-dasharray="${lenP} ${circ}" stroke-dashoffset="0"/>` : ''}
      ${c > 0 ? `<circle cx="48" cy="48" r="38" fill="none" stroke="#a78bfa" stroke-width="10" stroke-dasharray="${lenC} ${circ}" stroke-dashoffset="${-lenP}"/>` : ''}
      ${d > 0 ? `<circle cx="48" cy="48" r="38" fill="none" stroke="#34d399" stroke-width="10" stroke-dasharray="${lenD} ${circ}" stroke-dashoffset="${-(lenP + lenC)}"/>` : ''}
    </svg><div class="donut-center"><div class="donut-num">${stats.total_parcels || 0}</div><div class="donut-lbl">পার্সেল</div></div></div>`;
  }

  function fraudPillHtml(fraud) {
    if (fraud && fraud.blocked) return `<span class="pill-tag pill-danger">🚫 ব্লকড</span>`;
    if (fraud && fraud.success_rate !== null) {
      if (fraud.risk === 'danger') return `<span class="pill-tag pill-danger">রেকর্ড ${fraud.success_rate}% — সাবধান</span>`;
      if (fraud.risk === 'warn') return `<span class="pill-tag pill-warn">রেকর্ড ${fraud.success_rate}%</span>`;
      return `<span class="pill-tag pill-good">রেকর্ড ${fraud.success_rate}% ✓</span>`;
    }
    return `<span class="pill-tag pill-new">নতুন</span>`;
  }

  function renderOrderCard(o) {
    const canEdit = state.boot.user.can_edit;
    const avClass = o.fraud && o.fraud.risk === 'danger' ? 'danger' : (o.fraud && o.fraud.risk === 'warn' ? 'warn' : '');
    let actionBtn = '';
    if (o.status === 'incomplete' && canEdit) actionBtn = `<button class="btn-send-sm green" data-convert="${o.id}">অর্ডার করুন</button>`;
    else if (!o.has_courier && canEdit && o.status !== 'completed' && o.status !== 'cancelled') actionBtn = `<button class="btn-send-sm" data-quick-send="${o.id}">পাঠান ›</button>`;
    else if (o.has_courier) actionBtn = `<span class="pill-tag pill-info">${esc(o.courier.provider || 'কুরিয়ার')} · ${esc(o.courier.timeline ? o.courier.timeline.status_label : o.courier.status)}</span>`;

    return `
      <div class="order-card" data-open-order="${o.id}">
        <div class="order-card-head">
          <div class="avatar-sq ${avClass}">${esc(o.initial)}</div>
          <div class="order-meta">
            <div class="order-name">#${o.id} · ${esc(o.customer_name)}</div>
            <div class="order-sub">${esc(o.short_location)} — ${esc(o.time_ago)}</div>
          </div>
          <div style="text-align:right;">
            <div class="order-price">${fmtTk(o.total)}</div>
            ${canEdit ? `<button class="status-pill-btn" data-pick-status="${o.id}">${esc(o.status_label)} ▾</button>` : `<span style="font-size:11px;color:#64748b;">${esc(o.status_label)}</span>`}
          </div>
        </div>
        <div class="order-product-box"><div class="prod-mini-icon">📦</div><div class="order-product-text">${esc(o.product_summary || 'পণ্য')}</div></div>
        <div class="order-card-foot">${fraudPillHtml(o.fraud)}${actionBtn}</div>
      </div>`;
  }

  function renderOrdersView() {
    const b = state.boot;
    const d = state.cache.orders[currentOrdersKey()] || { counts: {}, today_stats: {}, orders: [], old_orders: [], old_days: 14 };
    const st = d.today_stats || {}, c = d.counts || {}, isCourierNav = state.nav === 'courier';

    return `
      <div class="hero-header">
        <div class="hero-top">
          <div><div class="hero-greeting">${esc(b.greeting)}</div><div class="hero-shop">${esc(b.shop_name)}</div></div>
          <div class="hero-actions">
            <button class="icon-circle-btn" id="btn-toggle-search">🔍</button>
            <button class="icon-circle-btn" id="btn-refresh-orders">↻</button>
          </div>
        </div>
        ${state.searchOpen ? `<div class="header-search-wrap"><input class="header-search-input" id="input-order-search" type="search" placeholder="অর্ডার #, নাম বা ফোন..." value="${esc(state.searchQuery)}"><button class="icon-circle-btn" id="btn-do-search">→</button></div>` : ''}
        <div class="hero-summary">
          ${renderDonut(st)}
          <div class="summary-stats">
            <div class="summary-title">${isCourierNav ? 'কুরিয়ারে পার্সেল' : 'আজকের অর্ডার'}</div>
            <div class="summary-amount">${fmtTk(st.total_amount || 0)}</div>
            <div class="summary-dots">
              <div class="dot-row"><span class="dot dot-orange"></span>${st.pending_send || 0} টা পাঠাতে বাকি</div>
              <div class="dot-row"><span class="dot dot-purple"></span>${st.in_courier || 0} টা কুরিয়ারে</div>
              <div class="dot-row"><span class="dot dot-green"></span>${st.delivered || 0} টা ডেলিভারি</div>
            </div>
          </div>
        </div>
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
        </div>
      ` : '<div style="height:10px;"></div>'}

      <div class="page-body" style="padding-top:6px;">
        ${d.orders && d.orders.length > 0 ? d.orders.map(renderOrderCard).join('') : `<div class="empty-state">এই ফিল্টারে কোনো অর্ডার নেই।</div>`}
        ${d.old_orders && d.old_orders.length > 0 ? `
          <div class="old-orders-banner" id="btn-toggle-old">
            <span>🕒 <strong>${d.old_orders.length}টা পুরনো অর্ডার</strong> ${d.old_days} দিনের বেশি পড়ে আছে</span>
            <strong>${state.showOldOrders ? 'লুকান ▲' : 'দেখুন ▼'}</strong>
          </div>
          ${state.showOldOrders ? `<div style="margin-top:10px;">${d.old_orders.map(renderOrderCard).join('')}</div>` : ''}` : ''}
      </div>
      ${b.user.can_edit ? `<button class="fab-btn" id="btn-new-order">＋ নতুন অর্ডার</button>` : ''}`;
  }

  function renderOrderDetailView() {
    const o = state.detailOrder, canEdit = state.boot.user.can_edit, f = o.fraud || {};
    const rate = f.success_rate !== null && f.success_rate !== undefined ? f.success_rate : null;
    const ringColor = f.risk === 'danger' ? '#ef4444' : (f.risk === 'warn' ? '#f59e0b' : '#10b981');
    const circ = 2 * Math.PI * 24, dash = rate !== null ? (rate / 100) * circ : 0;
    const defaultCourier = (state.boot.couriers && state.boot.couriers[0]) ? state.boot.couriers[0] : { key: 'steadfast', label: 'Steadfast' };

    let timelineHtml = '';
    if (o.has_courier && o.courier && o.courier.timeline) {
      const tl = o.courier.timeline;
      timelineHtml = `
        <div class="card">
          <div class="card-title"><span>🚚 কুরিয়ার টাইমলাইন (#${esc(o.courier.consignment_id)})</span>${canEdit ? `<button class="btn-send-sm soft" id="btn-refresh-courier">↻ রিফ্রেশ</button>` : ''}</div>
          <div class="timeline">
            ${tl.steps.map((lbl, idx) => {
              let cls = '', ico = idx + 1;
              if (tl.is_problem && idx === tl.current_step) { cls = 'problem'; ico = '✕'; }
              else if (idx < tl.current_step) { cls = 'done'; ico = '✓'; }
              else if (idx === tl.current_step) { cls = 'active'; ico = '🚚'; }
              return `<div class="tl-step ${cls}"><div class="tl-dot">${ico}</div><div class="tl-text">${esc(lbl)}</div></div>`;
            }).join('')}
            ${tl.is_problem ? `<div class="tl-step problem"><div class="tl-dot">!</div><div class="tl-text">${esc(tl.problem_label)}</div></div>` : ''}
          </div>
        </div>`;
    }

    return `
      <div class="detail-header">
        <div class="detail-topbar">
          <div class="detail-title-wrap"><button class="icon-circle-btn" id="btn-back-orders">‹</button><div class="detail-id">অর্ডার #${o.id}</div></div>
          <button class="status-chip" style="border:none;cursor:pointer;" ${canEdit ? `data-pick-status="${o.id}"` : ''}>${esc(o.status_label)} ${canEdit ? '▾' : ''}</button>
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
      <div class="card">
        <div class="card-title"><span>কুরিয়ার রেকর্ড</span><button class="btn-send-sm soft" id="btn-check-fraud" data-phone="${esc(o.phone)}">↻ চেক</button></div>
        <div class="fraud-row">
          <div class="fraud-ring"><svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="24" fill="none" stroke="#e2e8f0" stroke-width="6"/>${rate !== null ? `<circle cx="30" cy="30" r="24" fill="none" stroke="${ringColor}" stroke-width="6" stroke-dasharray="${dash} ${circ}"/>` : ''}</svg><div class="fraud-ring-val" style="color:${rate !== null ? ringColor : '#64748b'}">${rate !== null ? rate + '%' : 'নতুন'}</div></div>
          <div class="fraud-desc">${f.blocked ? '<strong style="color:#b91c1c;">🚫 ব্লকড।</strong><br>' : ''}${f.total_parcels > 0 ? `${f.total_parcels}টা পার্সেলে ${f.delivered}টা ডেলিভারি, ${f.returned}টা ফেরত।` : 'কোনো পুরনো কুরিয়ার রেকর্ড নেই।'}</div>
        </div>
      </div>
      ${timelineHtml}
      <div class="card">
        <div class="card-title">পণ্য</div>
        ${(o.items || []).map(it => `<div class="line-row"><div><div style="font-weight:600;">${esc(it.name)}</div><div style="font-size:12px;color:#64748b;">×${it.qty} (${fmtTk(it.unit_price)})</div></div><div style="font-weight:700;">${fmtTk(it.total)}</div></div>`).join('')}
        <div class="line-row" style="margin-top:4px;padding-top:10px;border-top:1.5px dashed #e2e8f0;"><div style="font-size:12px;color:#64748b;">ডেলিভারি ${fmtTk(o.shipping_total)} সহ</div><div style="font-size:18px;font-weight:700;">${fmtTk(o.total)}</div></div>
      </div>
      <div class="card">
        <div class="card-title">ঠিকানা ও নোট</div>
        <div style="font-size:14px;">${esc(o.address || 'ঠিকানা নেই')}</div>
        ${o.note ? `<div style="margin-top:8px;padding:8px 10px;background:#fefce8;border-radius:10px;font-size:13px;color:#854d0e;">📝 নোট: ${esc(o.note)}</div>` : ''}
      </div>
      ${canEdit ? `
        <div class="sticky-cta-bar">
          <button class="btn-more" id="btn-detail-menu">•••</button>
          ${o.status === 'incomplete'
            ? `<button class="btn-primary-full" id="btn-detail-convert">আসল অর্ডারে রূপান্তর — ${fmtTk(o.total)}</button>`
            : (!o.has_courier ? `<button class="btn-primary-full" id="btn-detail-send" data-courier="${esc(defaultCourier.key)}">${esc(defaultCourier.label)}-এ পাঠান — ${fmtTk(o.total)}</button>` : `<button class="btn-primary-full" id="btn-open-edit">অর্ডার এডিট করুন</button>`)}
        </div>` : ''}`;
  }

  function renderProfitView() {
    const p = state.cache.profit[state.profitRange];
    return `
      <div class="hero-header" style="padding-bottom:22px;">
        <div class="hero-top" style="margin-bottom:10px;"><div><div class="hero-greeting">${esc(state.boot.shop_name)}</div><div class="hero-shop">আসল হিসাব ও লাভ</div></div><button class="icon-circle-btn" id="btn-refresh-profit">↻</button></div>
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
            <div class="kpi-box"><div class="kpi-lbl">পথে থাকা (আন্দাজ)</div><div class="kpi-val" style="color:#4f46e5;">${fmtTk(p.open_expected)}</div></div>
            <div class="kpi-box"><div class="kpi-lbl">আদায় / বিক্রি</div><div class="kpi-val">${fmtTk(p.collected)}</div></div>
            <div class="kpi-box"><div class="kpi-lbl">অর্ডার · ডেলিভারি · ফেরত</div><div class="kpi-val" style="font-size:15px;">${p.orders} · <span style="color:#059669;">${p.delivered}</span> · <span style="color:#dc2626;">${p.returned}</span></div></div>
          </div>
          <div class="card" style="margin:0 0 12px;">
            <div class="card-title">খরচের বিস্তারিত</div>
            <div class="line-row"><span>পণ্যের কেনা দাম</span><strong>${fmtTk(-p.product_cost)}</strong></div>
            <div class="line-row"><span>কুরিয়ার ও রিটার্ন</span><strong>${fmtTk(-p.delivery_cost)}</strong></div>
            <div class="line-row"><span>COD চার্জ</span><strong>${fmtTk(-p.cod_fee)}</strong></div>
            <div class="line-row"><span>প্যাকেজিং ও অন্যান্য</span><strong>${fmtTk(-p.packaging)}</strong></div>
            <div class="line-row"><span>অ্যাড খরচ</span><strong>${fmtTk(-p.ad_cost)}</strong></div>
          </div>
          <div class="card" style="margin:0 0 12px;">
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
            <div class="field">
              <label>পণ্যের ছবি (ফোন গ্যালারি থেকে)</label>
              <label class="img-upload-box" style="display:block;">
                ${state.uploadImgBase64 ? `<img src="${state.uploadImgBase64}" class="img-upload-preview"><br>` : `<div style="font-size:28px;">📸</div>`}
                <div style="font-size:13px;font-weight:600;color:#1d4ed8;">${state.uploadImgBase64 ? 'ছবি পরিবর্তন করুন' : 'ছবি বাছাই করতে ট্যাপ করুন'}</div>
                <input type="file" id="up-prod-img" accept="image/*" style="display:none;">
              </label>
            </div>
            <div class="field"><label>পণ্যের নাম *</label><input class="input" id="up-name" placeholder="যেমন: পোর্টেবল হিটিং ফ্যান"></div>
            <div class="grid-2">
              <div class="field"><label>রেগুলার দাম (৳) *</label><input class="input" type="number" id="up-reg" placeholder="1490"></div>
              <div class="field"><label>সেল দাম (৳)</label><input class="input" type="number" id="up-sale" placeholder="1190"></div>
            </div>
            <div class="grid-2">
              <div class="field"><label>কেনা দাম / Cost (৳)</label><input class="input" type="number" id="up-cost" placeholder="650"></div>
              <div class="field"><label>স্টক পরিমাণ</label><input class="input" type="number" id="up-stock" placeholder="20"></div>
            </div>
            <div class="grid-2">
              <div class="field"><label>ক্যাটাগরি</label><select class="select" id="up-cat"><option value="">নির্বাচন করুন</option>${cats.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
              <div class="field"><label>স্ট্যাটাস</label><select class="select" id="up-status"><option value="publish">পাবলিশ (চালু)</option><option value="draft">ড্রাফট (বন্ধ)</option></select></div>
            </div>
            <div class="field"><label>সংক্ষিপ্ত বিবরণ</label><textarea class="textarea" id="up-desc" rows="3" placeholder="পণ্যের বৈশিষ্ট্য লিখুন..."></textarea></div>
            <button class="btn-primary-full" id="btn-create-product">পণ্য পাবলিশ করুন ✓</button>
          </div>
        </div>`;
    }

    if (state.toolSub === 'products') {
      const list = state.cache.products || [];
      return `
        <div class="detail-header" style="padding-bottom:16px;">
          <div class="detail-topbar" style="margin-bottom:10px;">
            <div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">পণ্য ম্যানেজার</div></div>
            ${u.can_edit ? `<button class="btn-send-sm green" data-tsub="upload_product">＋ নতুন</button>` : ''}
          </div>
          <div class="header-search-wrap" style="margin-bottom:0;"><input class="header-search-input" id="input-prod-search" placeholder="পণ্য খুঁজুন..." value="${esc(state.productSearch)}"><button class="icon-circle-btn" id="btn-prod-search">🔍</button></div>
        </div>
        <div class="page-body">
          ${list.length === 0 ? '<div class="empty-state">কোনো পণ্য পাওয়া যায়নি।</div>' : list.map(pr => `
            <div class="order-card" style="cursor:default;">
              <div style="display:flex;gap:10px;align-items:center;margin-bottom:8px;">
                ${pr.image ? `<img src="${esc(pr.image)}" style="width:42px;height:42px;border-radius:10px;object-fit:cover;flex-shrink:0;">` : `<div class="avatar-sq">📦</div>`}
                <div style="flex:1;min-width:0;"><div style="font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(pr.name)}</div><span class="pill-tag ${pr.status === 'publish' ? 'pill-good' : 'pill-warn'}">${pr.status === 'publish' ? 'চালু' : 'বন্ধ'}</span></div>
              </div>
              <div class="grid-2" style="margin-bottom:8px;">
                <div><label style="font-size:11px;color:#64748b;">দাম (৳)</label><input class="input" type="number" id="pr-price-${pr.id}" value="${esc(pr.regular_price || pr.price)}"></div>
                <div><label style="font-size:11px;color:#64748b;">স্টক</label><input class="input" type="number" id="pr-stock-${pr.id}" value="${pr.stock_quantity !== null ? pr.stock_quantity : ''}" placeholder="Unlimited"></div>
              </div>
              ${u.can_edit ? `<div style="display:flex;gap:8px;justify-content:flex-end;"><button class="btn-send-sm soft" data-prod-toggle="${pr.id}" data-status="${pr.status === 'publish' ? 'draft' : 'publish'}">${pr.status === 'publish' ? 'বন্ধ করুন' : 'চালু করুন'}</button><button class="btn-send-sm" data-prod-save="${pr.id}">সেভ</button></div>` : ''}
            </div>`).join('')}
        </div>`;
    }

    if (state.toolSub === 'low_stock') {
      const ls = state.cache.lowStock || { low_stock: [], out_of_stock: [] };
      return `
        <div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">লো স্টক অ্যালার্ট</div></div></div></div>
        <div class="page-body">
          <div class="card" style="margin:0 0 12px;">
            <div class="card-title">🔴 স্টক শেষ (${ls.out_of_stock.length})</div>
            ${ls.out_of_stock.length === 0 ? '<div style="font-size:13px;color:#64748b;">সব পণ্যে স্টক আছে ✓</div>' : ls.out_of_stock.map(p => `<div class="line-row"><span>${esc(p.name)}</span><strong style="color:#dc2626;">স্টক ০</strong></div>`).join('')}
          </div>
          <div class="card" style="margin:0;">
            <div class="card-title">🟡 স্টক কম (${ls.low_stock.length})</div>
            ${ls.low_stock.length === 0 ? '<div style="font-size:13px;color:#64748b;">কোনো লো-স্টক পণ্য নেই ✓</div>' : ls.low_stock.map(p => `<div class="line-row"><span>${esc(p.name)}</span><strong style="color:#d97706;">বাকি ${p.stock}টি</strong></div>`).join('')}
          </div>
        </div>`;
    }

    if (state.toolSub === 'blocked') {
      const bl = state.cache.blocked || [];
      return `
        <div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">ব্লকড কাস্টমার</div></div></div></div>
        <div class="page-body">
          ${u.can_edit ? `<div class="card" style="margin:0 0 12px;"><div class="card-title">নম্বর ব্লক করুন</div><div style="display:flex;gap:8px;"><input class="input" id="input-block-phone" placeholder="01XXXXXXXXX"><button class="btn-send-sm" style="background:#dc2626;" id="btn-add-block">ব্লক</button></div></div>` : ''}
          ${bl.length === 0 ? '<div class="empty-state">কোনো ব্লকড কাস্টমার নেই।</div>' : bl.map(b => `<div class="order-card" style="cursor:default;display:flex;justify-content:space-between;align-items:center;"><div><strong>${esc(b.data_value)}</strong><div style="font-size:12px;color:#64748b;">${esc(b.data_type)}</div></div>${u.can_edit ? `<button class="btn-send-sm soft" data-unblock="${esc(b.data_value)}" data-btype="${esc(b.data_type)}">আনব্লক</button>` : ''}</div>`).join('')}
        </div>`;
    }

    if (state.toolSub === 'fraud') {
      const f = state.fraudResult;
      return `
        <div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-tsub="grid">‹</button><div class="detail-id">কুইক ফ্রড চেকার</div></div></div></div>
        <div class="page-body">
          <div class="card" style="margin:0 0 12px;"><div class="card-title">ফোন নম্বর দিন</div><div style="display:flex;gap:8px;"><input class="input" id="input-fraud-phone" placeholder="01XXXXXXXXX"><button class="btn-send-sm" id="btn-run-fraud">চেক</button></div></div>
          ${f ? `<div class="card" style="margin:0;"><div class="card-title">${esc(f.phone)}</div><div class="line-row"><span>সাকসেস রেট</span><strong>${f.success_rate !== null ? f.success_rate + '%' : 'তথ্য নেই'}</strong></div><div class="line-row"><span>মোট / ডেলিভারি / ফেরত</span><strong>${f.total_parcels} / ${f.delivered} / ${f.returned}</strong></div><div class="line-row"><span>আপনার দোকানে অর্ডার</span><strong>${f.store_orders || 0}</strong></div></div>` : ''}
        </div>`;
    }

    return `
      <div class="hero-header" style="padding-bottom:22px;">
        <div class="hero-greeting">${esc(u.role_label)}</div>
        <div class="hero-shop">${esc(u.name)}</div>
        <div style="font-size:12px;opacity:0.82;margin-top:2px;">${esc(state.boot.site_url)} · SSBP v${esc(state.boot.ssbp_version)}</div>
      </div>
      <div class="page-body">
        <div class="tools-grid">
          ${u.can_edit ? `<div class="tool-tile" data-tsub="upload_product"><div class="tool-ico" style="background:#dcfce7;">➕</div><div class="tool-name">নতুন পণ্য আপলোড</div><div class="tool-desc">ছবি, দাম ও স্টকসহ</div></div>` : ''}
          <div class="tool-tile" data-tsub="products"><div class="tool-ico">📦</div><div class="tool-name">পণ্য ম্যানেজার</div><div class="tool-desc">দাম, স্টক ও চালু/বন্ধ</div></div>
          <div class="tool-tile" data-tsub="low_stock"><div class="tool-ico" style="background:#fef3c7;">⚠️</div><div class="tool-name">লো স্টক অ্যালার্ট</div><div class="tool-desc">কম ও শেষ হওয়া স্টক</div></div>
          <div class="tool-tile" data-tsub="fraud"><div class="tool-ico" style="background:#e0e7ff;">🛡️</div><div class="tool-name">ফ্রড চেকার</div><div class="tool-desc">নম্বর দিয়ে রেকর্ড চেক</div></div>
          <div class="tool-tile" data-tsub="blocked"><div class="tool-ico" style="background:#fee2e2;">🚫</div><div class="tool-name">ব্লকড কাস্টমার</div><div class="tool-desc">নম্বর ব্লক ও আনব্লক</div></div>
          <div class="tool-tile" id="btn-test-notif"><div class="tool-ico" style="background:#f3e8ff;">🔔</div><div class="tool-name">অর্ডার সাউন্ড টেস্ট</div><div class="tool-desc">নোটিফিকেশন বাজিয়ে দেখুন</div></div>
        </div>
        <div class="card" style="margin:0;padding:6px 14px;">
          <div class="line-row">
            <span>🔔 নতুন অর্ডার অ্যালার্ট ও সাউন্ড</span>
            <button class="btn-send-sm ${state.alertsEnabled ? 'green' : 'soft'}" id="btn-toggle-alerts">${state.alertsEnabled ? 'চালু' : 'বন্ধ'}</button>
          </div>
          <div class="line-row" style="cursor:pointer;color:#dc2626;" id="btn-logout-app"><span>🚪 ডিসকানেক্ট / লগআউট</span><span>›</span></div>
        </div>
      </div>`;
  }

  function renderModal() {
    if (!state.modal) return '';

    if (state.modal === 'status_picker' && state.statusTargetId) {
      return `<div class="sheet-backdrop"><div class="sheet-box">
        <div class="sheet-head"><div class="sheet-title">অর্ডার #${state.statusTargetId} — স্ট্যাটাস পরিবর্তন</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        ${(state.boot.statuses || []).map(st => `<div class="line-row" style="cursor:pointer;padding:11px 4px;" data-set-status="${esc(st.slug)}"><span style="font-weight:600;">${esc(st.label)}</span><span>›</span></div>`).join('')}
      </div></div>`;
    }

    if (state.modal === 'detail_menu' && state.detailOrder) {
      const o = state.detailOrder, isB = o.fraud && o.fraud.blocked;
      return `<div class="sheet-backdrop"><div class="sheet-box"><div class="sheet-head"><div class="sheet-title">অর্ডার #${o.id}</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        <div class="line-row" style="cursor:pointer;" id="act-edit-order"><span>✏️ অর্ডার এডিট করুন</span><span>›</span></div>
        <div class="line-row" style="cursor:pointer;" id="act-toggle-block"><span>${isB ? '✅ আনব্লক করুন' : '🚫 কাস্টমার ব্লক করুন'}</span><span>›</span></div>
        ${o.has_courier ? `<div class="line-row" style="cursor:pointer;color:#dc2626;" id="act-reset-courier"><span>↺ কুরিয়ার তথ্য রিসেট</span><span>›</span></div>` : ''}
      </div></div>`;
    }

    if (state.modal === 'new_order' || state.modal === 'edit_order') {
      const isEdit = state.modal === 'edit_order';
      const f = state.formDraft || { customer_name: '', phone: '', address: '', shipping: 70, discount: 0, note: '', status: 'processing', items: [] };
      const sub = (f.items || []).reduce((s, it) => s + (Number(it.unit_price) || 0) * (Number(it.qty) || 1), 0);
      const grand = Math.max(0, sub + (Number(f.shipping) || 0) - (Number(f.discount) || 0));

      return `<div class="sheet-backdrop"><div class="sheet-box" style="max-height:95vh;">
        <div class="sheet-head"><div class="sheet-title">${isEdit ? 'অর্ডার এডিট #' + f.id : 'নতুন অর্ডার এন্ট্রি'}</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        ${!isEdit ? `<div style="display:flex;gap:6px;margin-bottom:12px;"><button class="filter-tab ${state.newOrderMode === 'ai' ? 'active' : ''}" data-nmode="ai" style="border:1px solid #e2e8f0;">🤖 AI মেসেজ</button><button class="filter-tab ${state.newOrderMode === 'manual' ? 'active' : ''}" data-nmode="manual" style="border:1px solid #e2e8f0;">✍️ ম্যানুয়াল</button></div>
          ${state.newOrderMode === 'ai' ? `<div class="field"><textarea class="textarea" id="ai-msg-input" rows="3" placeholder="কাস্টমারের মেসেজ পেস্ট করুন..."></textarea><button class="btn-send-sm" id="btn-ai-parse" style="margin-top:6px;width:100%;padding:10px;">✨ AI দিয়ে অটো ফর্ম ভরুন</button></div>` : ''}` : ''}

        <div style="font-size:12px;font-weight:700;color:#1d4ed8;margin:8px 0 6px;">১. কাস্টমার তথ্য</div>
        <div class="field"><input class="input" id="f-name" placeholder="কাস্টমারের নাম" value="${esc(f.customer_name)}"></div>
        <div class="field"><input class="input" id="f-phone" placeholder="ফোন নম্বর (01XXXXXXXXX)" value="${esc(f.phone)}"><div id="f-phone-fraud" style="font-size:12px;margin-top:4px;color:#475569;"></div></div>
        <div class="field"><textarea class="textarea" id="f-address" rows="2" placeholder="সম্পূর্ণ ঠিকানা">${esc(f.address)}</textarea></div>

        <div style="font-size:12px;font-weight:700;color:#1d4ed8;margin:10px 0 6px;">২. পণ্য নির্বাচন</div>
        <div class="field"><div style="display:flex;gap:6px;"><input class="input" id="f-prod-q" placeholder="পণ্যের নাম লিখে খুঁজুন..."><button class="btn-send-sm soft" id="btn-f-prod-search">খুঁজুন</button></div>
          ${state.productPickerResults.length > 0 ? `<div style="margin-top:6px;border:1px solid #e2e8f0;border-radius:10px;max-height:130px;overflow-y:auto;">${state.productPickerResults.map(pr => `<div class="line-row" style="padding:7px 10px;cursor:pointer;" data-pick-prod="${pr.id}" data-pick-name="${esc(pr.name)}" data-pick-price="${pr.price}"><span>${esc(pr.name)}</span><strong>${fmtTk(pr.price)} ＋</strong></div>`).join('')}</div>` : ''}
        </div>
        ${(f.items || []).map((it, idx) => `<div class="line-row" style="background:#f8fafc;padding:8px 10px;border-radius:10px;margin-bottom:6px;"><div style="flex:1;"><strong>${esc(it.name)}</strong><div style="font-size:12px;color:#64748b;">${fmtTk(it.unit_price)} × ${it.qty} = ${fmtTk(it.unit_price * it.qty)}</div></div><div style="display:flex;gap:5px;"><button class="btn-send-sm soft" data-item-dec="${idx}">−</button><button class="btn-send-sm soft" data-item-inc="${idx}">＋</button><button class="btn-send-sm soft" style="color:#dc2626;" data-item-del="${idx}">✕</button></div></div>`).join('')}

        <div style="font-size:12px;font-weight:700;color:#1d4ed8;margin:10px 0 6px;">৩. ডেলিভারি ও হিসাব</div>
        <div class="grid-2">
          <div class="field"><label>ডেলিভারি (৳)</label><input class="input" type="number" id="f-shipping" value="${f.shipping || 0}"></div>
          <div class="field"><label>ছাড় (৳)</label><input class="input" type="number" id="f-discount" value="${f.discount || 0}"></div>
        </div>
        <div class="preset-row" style="margin-bottom:10px;">
          <button class="preset-btn" data-ship-preset="70">ঢাকা ৳70</button>
          <button class="preset-btn" data-ship-preset="120">বাইরে ৳120</button>
          <button class="preset-btn" data-ship-preset="0">ফ্রি ৳0</button>
        </div>
        ${isEdit ? `<div class="field"><label>স্ট্যাটাস</label><select class="select" id="f-status">${(state.boot.statuses || []).map(st => `<option value="${esc(st.slug)}" ${st.slug === f.status ? 'selected' : ''}>${esc(st.label)}</option>`).join('')}</select></div>` : ''}
        <div class="field"><input class="input" id="f-note" placeholder="কুরিয়ার বা স্টাফের জন্য নোট" value="${esc(f.note || '')}"></div>
        <button class="btn-primary-full" id="btn-submit-order">${isEdit ? 'সেভ করুন' : `অর্ডার তৈরি করুন — ${fmtTk(grand)}`}</button>
      </div></div>`;
    }
    return '';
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

  function render() {
    if (!state.boot || state.licenseLocked) return;
    let html = state.detailOrder ? renderOrderDetailView()
      : ((state.nav === 'orders' || state.nav === 'courier') ? renderOrdersView()
      : (state.nav === 'profit' ? renderProfitView() : renderToolsView()));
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

  function bindEvents() {
    const g = id => document.getElementById(id);

    // Zero-lag tab switch: render cache instantly, refresh silently in background!
    ROOT.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => {
      state.nav = b.dataset.nav; state.detailOrder = null; state.toolSub = 'grid';
      render();
      if (state.nav === 'orders' || state.nav === 'courier') refreshOrdersBackground();
      else if (state.nav === 'profit') refreshProfitBackground();
    });

    ROOT.querySelectorAll('[data-otab]').forEach(b => b.onclick = () => {
      state.orderTab = b.dataset.otab; state.statusFilter = ''; state.showOldOrders = false;
      render();
      refreshOrdersBackground();
    });

    ROOT.querySelectorAll('[data-stfilter]').forEach(b => b.onclick = () => {
      state.statusFilter = b.dataset.stfilter;
      render();
      refreshOrdersBackground();
    });

    // 1-Tap Quick Status Picker
    ROOT.querySelectorAll('[data-pick-status]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      state.statusTargetId = b.dataset.pickStatus;
      state.modal = 'status_picker';
      render();
    });
    ROOT.querySelectorAll('[data-set-status]').forEach(row => row.onclick = async () => {
      const id = state.statusTargetId, st = row.dataset.setStatus;
      state.modal = null; render();
      toast('স্ট্যাটাস আপডেট হচ্ছে...');
      try {
        const res = await api(`/orders/${id}/status`, { method: 'POST', body: { status: st } });
        if (state.detailOrder && String(state.detailOrder.id) === String(id)) state.detailOrder = res.order;
        toast('স্ট্যাটাস পরিবর্তন হয়েছে ✓');
        render();
        refreshOrdersBackground();
      } catch (err) { toast(err.message); }
    });

    if (g('btn-toggle-search')) g('btn-toggle-search').onclick = () => { state.searchOpen = !state.searchOpen; render(); };
    if (g('btn-do-search')) g('btn-do-search').onclick = () => { state.searchQuery = (g('input-order-search')?.value || '').trim(); render(); refreshOrdersBackground(); };
    if (g('btn-refresh-orders')) g('btn-refresh-orders').onclick = () => { toast('রিফ্রেশ হচ্ছে...'); refreshOrdersBackground(); };
    if (g('btn-toggle-old')) g('btn-toggle-old').onclick = () => { state.showOldOrders = !state.showOldOrders; render(); };

    ROOT.querySelectorAll('[data-open-order]').forEach(c => c.onclick = e => { if (!e.target.closest('button')) openOrderDetail(c.dataset.openOrder); });
    ROOT.querySelectorAll('[data-quick-send]').forEach(b => b.onclick = e => { e.stopPropagation(); openOrderDetail(b.dataset.quickSend); });
    ROOT.querySelectorAll('[data-convert]').forEach(b => b.onclick = async e => { e.stopPropagation(); try { await api(`/orders/${b.dataset.convert}/convert`, { method: 'POST' }); toast('আসল অর্ডারে রূপান্তর হয়েছে ✓'); refreshOrdersBackground(); } catch (err) { toast(err.message); } });

    if (g('btn-back-orders')) g('btn-back-orders').onclick = () => { state.detailOrder = null; render(); refreshOrdersBackground(); };
    if (g('btn-copy-addr') && state.detailOrder) g('btn-copy-addr').onclick = () => {
      const txt = `${state.detailOrder.customer_name}\n${state.detailOrder.phone}\n${state.detailOrder.address}`;
      if (window.SSBPNative && window.SSBPNative.copyText) window.SSBPNative.copyText(txt);
      else if (navigator.clipboard) navigator.clipboard.writeText(txt);
      toast('ঠিকানা কপি হয়েছে ✓');
    };
    if (g('btn-check-fraud')) g('btn-check-fraud').onclick = async () => { toast('চেক হচ্ছে...'); try { state.detailOrder.fraud = await api(`/fraud-check?phone=${encodeURIComponent(g('btn-check-fraud').dataset.phone)}&refresh=1`); render(); toast('আপডেট হয়েছে ✓'); } catch (e) { toast(e.message); } };
    if (g('btn-detail-send')) g('btn-detail-send').onclick = async () => { const b = g('btn-detail-send'); b.disabled = true; b.textContent = 'পাঠানো হচ্ছে...'; try { const r = await api(`/orders/${state.detailOrder.id}/courier`, { method: 'POST', body: { courier: b.dataset.courier || 'steadfast' } }); state.detailOrder = r.order; toast('কুরিয়ারে পাঠানো হয়েছে ✓'); render(); } catch (e) { toast(e.message); b.disabled = false; render(); } };
    if (g('btn-detail-convert')) g('btn-detail-convert').onclick = async () => { try { const r = await api(`/orders/${state.detailOrder.id}/convert`, { method: 'POST' }); state.detailOrder = r.order; toast('রূপান্তর হয়েছে ✓'); render(); } catch (e) { toast(e.message); } };
    if (g('btn-refresh-courier')) g('btn-refresh-courier').onclick = async () => { toast('চেক হচ্ছে...'); try { const r = await api(`/orders/${state.detailOrder.id}/courier-refresh`, { method: 'POST' }); state.detailOrder = r.order; toast('আপডেট হয়েছে ✓'); render(); } catch (e) { toast(e.message); } };
    if (g('btn-detail-menu')) g('btn-detail-menu').onclick = () => { state.modal = 'detail_menu'; render(); };
    if (g('btn-open-edit')) g('btn-open-edit').onclick = () => openEditModal();
    if (g('act-edit-order')) g('act-edit-order').onclick = () => openEditModal();
    if (g('act-toggle-block')) g('act-toggle-block').onclick = async () => { const isB = state.detailOrder.fraud && state.detailOrder.fraud.blocked; try { await api('/blocked', { method: 'POST', body: { type: 'phone', value: state.detailOrder.phone, action: isB ? 'unblock' : 'block' } }); state.modal = null; toast(isB ? 'আনব্লক হয়েছে ✓' : 'ব্লক হয়েছে ✓'); openOrderDetail(state.detailOrder.id); } catch (e) { toast(e.message); } };
    if (g('act-reset-courier')) g('act-reset-courier').onclick = async () => { if (!confirm('কুরিয়ার তথ্য রিসেট করবেন?')) return; try { const r = await api(`/orders/${state.detailOrder.id}/courier-reset`, { method: 'POST' }); state.detailOrder = r.order; state.modal = null; toast('রিসেট হয়েছে ✓'); render(); } catch (e) { toast(e.message); } };

    if (g('btn-new-order')) g('btn-new-order').onclick = () => { state.modal = 'new_order'; state.newOrderMode = state.boot.has_ai ? 'ai' : 'manual'; state.productPickerResults = []; state.formDraft = { customer_name: '', phone: '', address: '', shipping: 70, discount: 0, note: '', items: [] }; render(); };
    if (g('btn-close-modal')) g('btn-close-modal').onclick = () => { state.modal = null; render(); };
    ROOT.querySelectorAll('[data-nmode]').forEach(b => b.onclick = () => { syncDraftFromDom(); state.newOrderMode = b.dataset.nmode; render(); });
    ROOT.querySelectorAll('[data-ship-preset]').forEach(b => b.onclick = () => { syncDraftFromDom(); state.formDraft.shipping = Number(b.dataset.shipPreset); render(); });

    if (g('btn-ai-parse')) g('btn-ai-parse').onclick = async () => { const msg = (g('ai-msg-input')?.value || '').trim(); if (!msg) return toast('মেসেজ পেস্ট করুন'); g('btn-ai-parse').textContent = 'বিশ্লেষণ হচ্ছে...'; try { const r = await api('/ai/parse', { method: 'POST', body: { message: msg } }); const p = r.parsed || {}; state.formDraft.customer_name = p.name || state.formDraft.customer_name; state.formDraft.phone = p.phone || state.formDraft.phone; state.formDraft.address = p.address || state.formDraft.address; state.formDraft.shipping = Number(p.shipping) || state.formDraft.shipping; state.formDraft.discount = Number(p.discount) || state.formDraft.discount; state.formDraft.raw_message = msg; if (Array.isArray(p.items) && p.items.length) state.formDraft.items = p.items.map(it => ({ product_id: it.product_id || 0, name: it.name || 'পণ্য', qty: Number(it.qty) || 1, unit_price: Number(it.price || it.unit_price) || 0 })); toast('ফর্ম ভরে দেওয়া হয়েছে ✓'); render(); } catch (e) { toast(e.message); render(); } };
    if (g('f-phone')) g('f-phone').onblur = async () => { const ph = g('f-phone').value.trim(); if (ph.length < 10) return; try { const f = await api(`/fraud-check?phone=${encodeURIComponent(ph)}`); if (g('f-phone-fraud')) g('f-phone-fraud').textContent = f.total_parcels > 0 ? `কুরিয়ার রেকর্ড: ${f.success_rate}% (${f.delivered} ডেলিভারি / ${f.returned} ফেরত)` : 'নতুন নম্বর'; } catch (_) {} };
    if (g('btn-f-prod-search')) g('btn-f-prod-search').onclick = async () => { syncDraftFromDom(); const r = await api(`/products?search=${encodeURIComponent((g('f-prod-q')?.value || '').trim())}`); state.productPickerResults = r.products || []; render(); };
    ROOT.querySelectorAll('[data-pick-prod]').forEach(r => r.onclick = () => { syncDraftFromDom(); state.formDraft.items.push({ product_id: Number(r.dataset.pickProd), name: r.dataset.pickName, qty: 1, unit_price: Number(r.dataset.pickPrice) || 0 }); state.productPickerResults = []; render(); });
    ROOT.querySelectorAll('[data-item-inc]').forEach(b => b.onclick = () => { syncDraftFromDom(); state.formDraft.items[b.dataset.itemInc].qty++; render(); });
    ROOT.querySelectorAll('[data-item-dec]').forEach(b => b.onclick = () => { syncDraftFromDom(); const it = state.formDraft.items[b.dataset.itemDec]; if (it.qty > 1) it.qty--; render(); });
    ROOT.querySelectorAll('[data-item-del]').forEach(b => b.onclick = () => { syncDraftFromDom(); state.formDraft.items.splice(b.dataset.itemDel, 1); render(); });
    if (g('btn-submit-order')) g('btn-submit-order').onclick = async () => { syncDraftFromDom(); g('btn-submit-order').disabled = true; try { const isE = state.modal === 'edit_order'; const r = await api(isE ? `/orders/${state.formDraft.id}` : '/orders', { method: 'POST', body: state.formDraft }); state.modal = null; state.detailOrder = r.order; toast(isE ? 'আপডেট হয়েছে ✓' : 'অর্ডার তৈরি হয়েছে ✓'); render(); refreshOrdersBackground(); } catch (e) { toast(e.message); g('btn-submit-order').disabled = false; } };

    // Profit
    ROOT.querySelectorAll('[data-prange]').forEach(b => b.onclick = () => { state.profitRange = b.dataset.prange; render(); refreshProfitBackground(); });
    if (g('btn-refresh-profit')) g('btn-refresh-profit').onclick = () => { toast('রিফ্রেশ হচ্ছে...'); refreshProfitBackground(); };
    if (g('btn-save-ad')) g('btn-save-ad').onclick = async () => { try { await api('/profit/ad-spend', { method: 'POST', body: { amount: Number(g('input-ad-spend')?.value || 0) } }); toast('সেভ হয়েছে ✓'); refreshProfitBackground(); } catch (e) { toast(e.message); } };

    // Tools Sub-views
    ROOT.querySelectorAll('[data-tsub]').forEach(el => el.onclick = () => {
      state.toolSub = el.dataset.tsub;
      state.uploadImgBase64 = '';
      render();
      if (state.toolSub === 'products') refreshProductsBackground();
      else if (state.toolSub === 'low_stock') refreshLowStockBackground();
      else if (state.toolSub === 'blocked') refreshBlockedBackground();
    });

    if (g('up-prod-img')) {
      g('up-prod-img').onchange = (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => { state.uploadImgBase64 = reader.result; render(); };
        reader.readAsDataURL(file);
      };
    }

    if (g('btn-create-product')) {
      g('btn-create-product').onclick = async () => {
        const btn = g('btn-create-product');
        const name = (g('up-name')?.value || '').trim();
        const reg = g('up-reg')?.value || '';
        if (!name || !reg) return toast('পণ্যের নাম ও দাম দিন');
        btn.disabled = true; btn.textContent = 'আপলোড হচ্ছে...';
        try {
          await api('/products', {
            method: 'POST',
            body: {
              name,
              regular_price: reg,
              sale_price: g('up-sale')?.value || '',
              cost_price: g('up-cost')?.value || '',
              stock_quantity: g('up-stock')?.value || '',
              category_id: g('up-cat')?.value || '',
              status: g('up-status')?.value || 'publish',
              short_description: g('up-desc')?.value || '',
              image_base64: state.uploadImgBase64,
            },
          });
          toast('নতুন পণ্য আপলোড হয়েছে ✓');
          state.uploadImgBase64 = '';
          state.toolSub = 'products';
          render();
          refreshProductsBackground();
        } catch (err) { toast(err.message); btn.disabled = false; btn.textContent = 'পণ্য পাবলিশ করুন ✓'; }
      };
    }

    if (g('btn-prod-search')) g('btn-prod-search').onclick = () => { state.productSearch = g('input-prod-search')?.value || ''; refreshProductsBackground(); };
    ROOT.querySelectorAll('[data-prod-save]').forEach(b => b.onclick = async () => { const id = b.dataset.prodSave; try { await api(`/products/${id}`, { method: 'POST', body: { regular_price: g(`pr-price-${id}`)?.value, stock_quantity: g(`pr-stock-${id}`)?.value } }); toast('আপডেট হয়েছে ✓'); refreshProductsBackground(); } catch (e) { toast(e.message); } });
    ROOT.querySelectorAll('[data-prod-toggle]').forEach(b => b.onclick = async () => { try { await api(`/products/${b.dataset.prodToggle}`, { method: 'POST', body: { status: b.dataset.status } }); toast('আপডেট হয়েছে ✓'); refreshProductsBackground(); } catch (e) { toast(e.message); } });
    if (g('btn-add-block')) g('btn-add-block').onclick = async () => { const ph = (g('input-block-phone')?.value || '').trim(); if (!ph) return toast('ফোন নম্বর দিন'); try { await api('/blocked', { method: 'POST', body: { type: 'phone', value: ph, action: 'block' } }); toast('ব্লক হয়েছে ✓'); refreshBlockedBackground(); } catch (e) { toast(e.message); } };
    ROOT.querySelectorAll('[data-unblock]').forEach(b => b.onclick = async () => { try { await api('/blocked', { method: 'POST', body: { type: b.dataset.btype, value: b.dataset.unblock, action: 'unblock' } }); toast('আনব্লক হয়েছে ✓'); refreshBlockedBackground(); } catch (e) { toast(e.message); } });
    if (g('btn-run-fraud')) g('btn-run-fraud').onclick = async () => { const ph = (g('input-fraud-phone')?.value || '').trim(); if (!ph) return toast('ফোন নম্বর দিন'); toast('চেক হচ্ছে...'); try { state.fraudResult = await api(`/fraud-check?phone=${encodeURIComponent(ph)}&refresh=1`); render(); } catch (e) { toast(e.message); } };

    if (g('btn-toggle-alerts')) g('btn-toggle-alerts').onclick = () => {
      state.alertsEnabled = !state.alertsEnabled;
      localStorage.setItem('ssbp_alerts_on', state.alertsEnabled ? '1' : '0');
      if (window.SSBPNative && window.SSBPNative.setAlertsEnabled) window.SSBPNative.setAlertsEnabled(state.alertsEnabled);
      if (state.alertsEnabled) startOrderAlertPolling(); else clearInterval(pollTimer);
      toast(state.alertsEnabled ? 'অর্ডার অ্যালার্ট চালু হয়েছে ✓' : 'অর্ডার অ্যালার্ট বন্ধ হয়েছে');
      render();
    };
    if (g('btn-test-notif')) g('btn-test-notif').onclick = () => {
      if (window.SSBPNative && window.SSBPNative.triggerOrderNotification) {
        window.SSBPNative.triggerOrderNotification('🎉 টেস্ট অর্ডার #99999', 'Shop Somoy — ৳1,890 (সাউন্ড ঠিক আছে!)');
      } else {
        toast('🔔 টেস্ট নোটিফিকেশন (Android APK-তে সাউন্ড বাজবে)');
      }
    };
    if (g('btn-logout-app')) g('btn-logout-app').onclick = async () => { try { await api('/auth/logout', { method: 'POST' }); } catch (_) {} saveSession(null); state.boot = null; renderLogin(); };
  }

  function openEditModal() {
    const o = state.detailOrder; if (!o) return;
    state.modal = 'edit_order'; state.productPickerResults = [];
    state.formDraft = { id: o.id, customer_name: o.customer_name, phone: o.phone, address: o.address, shipping: o.shipping_total || 0, discount: o.discount_total || 0, status: o.status, note: o.note || '', items: (o.items || []).map(it => Object.assign({}, it)) };
    render();
  }

  bootApp();
})();
