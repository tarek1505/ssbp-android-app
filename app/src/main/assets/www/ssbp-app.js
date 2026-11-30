(function () {
  'use strict';

  const ROOT = document.getElementById('ssbp-app-root');
  const STORE_KEY = 'ssbp_android_session_v1';

  const state = {
    session: loadSession(), // { siteUrl, token, shopName }
    boot: null,
    nav: 'orders',
    orderTab: 'pending_send',
    searchOpen: false,
    searchQuery: '',
    ordersData: null,
    showOldOrders: false,
    detailOrder: null,
    profitRange: 'today',
    profitData: null,
    products: [],
    productSearch: '',
    blocked: [],
    fraudResult: null,
    profileSub: 'menu',
    modal: null,
    newOrderMode: 'ai',
    formDraft: null,
    productPickerResults: [],
  };

  function loadSession() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }

  function saveSession(sess) {
    state.session = sess;
    if (sess) localStorage.setItem(STORE_KEY, JSON.stringify(sess));
    else localStorage.removeItem(STORE_KEY);
  }

  function normalizeSiteUrl(u) {
    let url = String(u || '').trim().replace(/\/+$/, '');
    if (!url) return '';
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    return url;
  }

  function getDeviceName() {
    if (window.SSBPNative && typeof window.SSBPNative.getDeviceName === 'function') {
      return window.SSBPNative.getDeviceName() || 'Android Device';
    }
    return 'Android App';
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtTk(n) {
    const num = Math.round(Number(n) || 0);
    return (num < 0 ? '−' : '') + '৳' + Math.abs(num).toLocaleString('en-US');
  }

  let toastTimer = null;
  function toast(msg) {
    let el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.style.display = 'none'; }, 2800);
  }

  async function api(path, opts = {}) {
    if (!state.session || !state.session.siteUrl || !state.session.token) {
      throw new Error('লগইন করা নেই');
    }
    const url = state.session.siteUrl + '/wp-json/ssbp-app/v1' + path;
    const res = await fetch(url, {
      method: opts.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-SSBP-Token': state.session.token,
        'Authorization': 'Bearer ' + state.session.token,
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      saveSession(null);
      state.boot = null;
      renderLogin('সেশনের মেয়াদ শেষ হয়েছে। আবার লগইন করুন।');
      throw new Error(data.message || 'সেশন মেয়াদ শেষ');
    }
    if (!res.ok) throw new Error(data.message || 'সার্ভার ত্রুটি হয়েছে');
    return data;
  }

  // ==================== NATIVE CALLBACKS ====================

  window.onNativeBack = function () {
    if (state.modal) { state.modal = null; render(); return true; }
    if (state.detailOrder) { state.detailOrder = null; loadOrders(); return true; }
    if (state.nav === 'profile' && state.profileSub !== 'menu') { state.profileSub = 'menu'; render(); return true; }
    if (state.nav !== 'orders' && state.session) { state.nav = 'orders'; loadOrders(); return true; }
    return false;
  };

  window.onNativeQrCancelled = function () {
    toast('QR স্ক্যান বাতিল করা হয়েছে');
  };

  window.onNativeQrScanned = async function (rawText) {
    try {
      const parsed = JSON.parse(rawText);
      const siteUrl = normalizeSiteUrl(parsed.u || '');
      const code = String(parsed.p || '').trim();
      if (!siteUrl || !code) throw new Error('এটি SS Business Pro-এর সঠিক QR কোড নয়।');

      toast('দোকানের সাথে কানেক্ট হচ্ছে...');
      const res = await fetch(siteUrl + '/wp-json/ssbp-app/v1/auth/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, device: getDeviceName() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) throw new Error(data.message || 'QR কানেক্ট ব্যর্থ হয়েছে।');

      saveSession({ siteUrl: data.site_url || siteUrl, token: data.token, shopName: data.shop_name || 'SS Business Pro' });
      toast('সফলভাবে কানেক্ট হয়েছে ✓');
      await bootApp();
    } catch (err) {
      toast(err.message || 'অবৈধ QR কোড');
    }
  };

  // ==================== LOGIN SCREEN ====================

  function renderLogin(errorMsg = '') {
    ROOT.innerHTML = `
      <div class="login-wrap">
        <div class="login-brand">
          <div class="login-logo">SS</div>
          <div class="login-title">SS Business Pro</div>
          <div class="login-sub">আপনার WooCommerce দোকান কানেক্ট করুন</div>
        </div>

        <div class="login-card">
          ${errorMsg ? `<div style="background:#fee2e2;color:#b91c1c;padding:10px 12px;border-radius:12px;font-size:13px;margin-bottom:14px;">${esc(errorMsg)}</div>` : ''}

          <button class="qr-cta-btn" id="btn-scan-qr">📷 QR কোড স্ক্যান করুন</button>
          <p style="text-align:center;font-size:12px;color:#64748b;margin:8px 0 0;">
            WP Admin → <strong>SS Business Pro → 📱 মোবাইল অ্যাপ</strong> পেজের QR স্ক্যান করুন
          </p>

          <div class="divider-row">অথবা ম্যানুয়াল লগইন</div>

          <div class="field">
            <label>ওয়েবসাইট URL</label>
            <input class="input" id="login-url" type="url" placeholder="shopsomoy.com">
          </div>
          <div class="field">
            <label>WordPress ইউজারনেম</label>
            <input class="input" id="login-user" type="text" placeholder="admin বা স্টাফ ইউজারনেম">
          </div>
          <div class="field">
            <label>পাসওয়ার্ড</label>
            <input class="input" id="login-pass" type="password" placeholder="••••••••">
          </div>
          <button class="btn-primary-full" id="btn-manual-login">লগইন করুন</button>
        </div>
      </div>
    `;

    document.getElementById('btn-scan-qr').onclick = () => {
      if (window.SSBPNative && typeof window.SSBPNative.scanQr === 'function') {
        window.SSBPNative.scanQr();
      } else {
        toast('QR স্ক্যানার শুধু Android APK অ্যাপে কাজ করে। ম্যানুয়াল লগইন ব্যবহার করুন।');
      }
    };

    document.getElementById('btn-manual-login').onclick = async () => {
      const btn = document.getElementById('btn-manual-login');
      const siteUrl = normalizeSiteUrl(document.getElementById('login-url').value);
      const username = document.getElementById('login-user').value.trim();
      const password = document.getElementById('login-pass').value;
      if (!siteUrl || !username || !password) return toast('সব তথ্য পূরণ করুন');

      btn.disabled = true;
      btn.textContent = 'লগইন হচ্ছে...';
      try {
        const res = await fetch(siteUrl + '/wp-json/ssbp-app/v1/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password, device: getDeviceName() }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.token) throw new Error(data.message || 'লগইন ব্যর্থ হয়েছে');
        saveSession({ siteUrl: data.site_url || siteUrl, token: data.token, shopName: data.shop_name || 'SS Business Pro' });
        toast('লগইন সফল হয়েছে ✓');
        await bootApp();
      } catch (err) {
        toast(err.message);
        btn.disabled = false;
        btn.textContent = 'লগইন করুন';
      }
    };
  }

  // ==================== APP LOADERS ====================

  async function bootApp() {
    if (!state.session || !state.session.token) {
      renderLogin();
      return;
    }
    try {
      state.boot = await api('/bootstrap');
      await loadOrders();
    } catch (e) {
      if (state.session) {
        ROOT.innerHTML = `<div class="empty-state"><p>${esc(e.message)}</p><button class="btn-send-sm" id="btn-retry">আবার চেষ্টা করুন</button> <button class="btn-send-sm soft" id="btn-reset-sess">অন্য দোকান</button></div>`;
        const r = document.getElementById('btn-retry'); if (r) r.onclick = () => bootApp();
        const x = document.getElementById('btn-reset-sess'); if (x) x.onclick = () => { saveSession(null); renderLogin(); };
      }
    }
  }

  async function loadOrders() {
    const tab = state.nav === 'courier' ? 'in_courier' : state.orderTab;
    const q = state.searchQuery ? `&search=${encodeURIComponent(state.searchQuery)}` : '';
    state.ordersData = await api(`/orders?tab=${encodeURIComponent(tab)}${q}`);
    render();
  }

  async function openOrderDetail(id) {
    toast('লোড হচ্ছে...');
    try { state.detailOrder = await api(`/orders/${id}`); render(); window.scrollTo(0, 0); }
    catch (e) { toast(e.message); }
  }

  async function loadProfit() {
    try { state.profitData = await api(`/profit?range=${encodeURIComponent(state.profitRange)}`); render(); }
    catch (e) { toast(e.message); }
  }

  async function loadProducts() {
    try {
      const q = state.productSearch ? `?search=${encodeURIComponent(state.productSearch)}` : '';
      const res = await api(`/products${q}`);
      state.products = res.products || [];
      render();
    } catch (e) { toast(e.message); }
  }

  async function loadBlocked() {
    try { const res = await api('/blocked'); state.blocked = res.items || []; render(); }
    catch (e) { toast(e.message); }
  }

  // ==================== RENDERERS (Design B) ====================

  function renderDonut(stats) {
    const p = stats.pending_send || 0, c = stats.in_courier || 0, d = stats.delivered || 0;
    const total = Math.max(1, p + c + d), circ = 2 * Math.PI * 38;
    const lenP = (p / total) * circ, lenC = (c / total) * circ, lenD = (d / total) * circ;
    return `
      <div class="donut-wrap">
        <svg viewBox="0 0 96 96">
          <circle cx="48" cy="48" r="38" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="10"/>
          ${p > 0 ? `<circle cx="48" cy="48" r="38" fill="none" stroke="#fb923c" stroke-width="10" stroke-dasharray="${lenP} ${circ}" stroke-dashoffset="0"/>` : ''}
          ${c > 0 ? `<circle cx="48" cy="48" r="38" fill="none" stroke="#a78bfa" stroke-width="10" stroke-dasharray="${lenC} ${circ}" stroke-dashoffset="${-lenP}"/>` : ''}
          ${d > 0 ? `<circle cx="48" cy="48" r="38" fill="none" stroke="#34d399" stroke-width="10" stroke-dasharray="${lenD} ${circ}" stroke-dashoffset="${-(lenP + lenC)}"/>` : ''}
        </svg>
        <div class="donut-center"><div class="donut-num">${stats.total_parcels || 0}</div><div class="donut-lbl">পার্সেল</div></div>
      </div>`;
  }

  function fraudPillHtml(fraud, statusLabel) {
    if (fraud && fraud.blocked) return `<span class="pill-tag pill-danger">🚫 ব্লকড</span>`;
    if (fraud && fraud.success_rate !== null) {
      if (fraud.risk === 'danger') return `<span class="pill-tag pill-danger">রেকর্ড ${fraud.success_rate}% — সাবধান</span>`;
      if (fraud.risk === 'warn') return `<span class="pill-tag pill-warn">রেকর্ড ${fraud.success_rate}%</span>`;
      return `<span class="pill-tag pill-good">রেকর্ড ${fraud.success_rate}% ✓</span>`;
    }
    return `<span class="pill-tag pill-new">${esc(statusLabel || 'নতুন')}</span>`;
  }

  function renderOrderCard(o) {
    const avClass = o.fraud && o.fraud.risk === 'danger' ? 'danger' : (o.fraud && o.fraud.risk === 'warn' ? 'warn' : '');
    let actionBtn = '';
    if (o.status === 'incomplete' && state.boot.user.can_edit) actionBtn = `<button class="btn-send-sm green" data-convert="${o.id}">অর্ডার করুন</button>`;
    else if (!o.has_courier && state.boot.user.can_edit && o.status !== 'completed' && o.status !== 'cancelled') actionBtn = `<button class="btn-send-sm" data-quick-send="${o.id}">পাঠান ›</button>`;
    else if (o.has_courier) actionBtn = `<span class="pill-tag pill-info">${esc(o.courier.provider || 'কুরিয়ার')} · ${esc(o.courier.timeline ? o.courier.timeline.status_label : o.courier.status)}</span>`;
    else actionBtn = `<span class="pill-tag pill-info">${esc(o.status_label)}</span>`;

    return `
      <div class="order-card" data-open-order="${o.id}">
        <div class="order-card-head">
          <div class="avatar-sq ${avClass}">${esc(o.initial)}</div>
          <div class="order-meta">
            <div class="order-name">${esc(o.customer_name)}</div>
            <div class="order-sub">${esc(o.short_location)} — ${esc(o.time_ago)}</div>
          </div>
          <div class="order-price">${fmtTk(o.total)}</div>
        </div>
        <div class="order-product-box"><div class="prod-mini-icon">📦</div><div class="order-product-text">${esc(o.product_summary || 'পণ্য')}</div></div>
        <div class="order-card-foot">${fraudPillHtml(o.fraud, o.status_label)}${actionBtn}</div>
      </div>`;
  }

  function renderOrdersView() {
    const b = state.boot, d = state.ordersData || { counts: {}, today_stats: {}, orders: [], old_orders: [], old_days: 14 };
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
          <button class="filter-tab ${state.orderTab === 'pending_send' ? 'active' : ''}" data-otab="pending_send">পাঠাতে বাকি <span class="filter-badge">${c.pending_send || 0}</span></button>
          <button class="filter-tab ${state.orderTab === 'in_courier' ? 'active' : ''}" data-otab="in_courier">কুরিয়ারে <span class="filter-badge">${c.in_courier || 0}</span></button>
          <button class="filter-tab ${state.orderTab === 'incomplete' ? 'active' : ''}" data-otab="incomplete">অসম্পূর্ণ <span class="filter-badge">${c.incomplete || 0}</span></button>
          <button class="filter-tab ${state.orderTab === 'all' ? 'active' : ''}" data-otab="all">সব</button>
        </div>` : '<div style="height:12px;"></div>'}
      <div class="page-body">
        ${d.orders && d.orders.length > 0 ? d.orders.map(renderOrderCard).join('') : `<div class="empty-state">এই তালিকায় কোনো অর্ডার নেই।</div>`}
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
          <div class="card-title">
            <span>🚚 কুরিয়ার টাইমলাইন (#${esc(o.courier.consignment_id)})</span>
            ${canEdit ? `<button class="btn-send-sm soft" id="btn-refresh-courier">↻ রিফ্রেশ</button>` : ''}
          </div>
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
          <span class="status-chip">${esc(o.status_label)}</span>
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
          <div class="fraud-ring">
            <svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="24" fill="none" stroke="#e2e8f0" stroke-width="6"/>${rate !== null ? `<circle cx="30" cy="30" r="24" fill="none" stroke="${ringColor}" stroke-width="6" stroke-dasharray="${dash} ${circ}"/>` : ''}</svg>
            <div class="fraud-ring-val" style="color:${rate !== null ? ringColor : '#64748b'}">${rate !== null ? rate + '%' : 'নতুন'}</div>
          </div>
          <div class="fraud-desc">${f.blocked ? '<strong style="color:#b91c1c;">🚫 ব্লক করা আছে।</strong><br>' : ''}${f.total_parcels > 0 ? `${f.total_parcels}টা পার্সেলে ${f.delivered}টা ডেলিভারি, ${f.returned}টা ফেরত।` : 'কোনো পুরনো কুরিয়ার রেকর্ড নেই।'}</div>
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
    const p = state.profitData;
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

  function renderProfileView() {
    const u = state.boot.user;
    if (state.profileSub === 'products') {
      return `
        <div class="detail-header" style="padding-bottom:16px;">
          <div class="detail-topbar" style="margin-bottom:10px;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-psub="menu">‹</button><div class="detail-id">পণ্য ম্যানেজার</div></div></div>
          <div class="header-search-wrap" style="margin-bottom:0;"><input class="header-search-input" id="input-prod-search" placeholder="পণ্য খুঁজুন..." value="${esc(state.productSearch)}"><button class="icon-circle-btn" id="btn-prod-search">🔍</button></div>
        </div>
        <div class="page-body">
          ${state.products.length === 0 ? '<div class="empty-state">কোনো পণ্য পাওয়া যায়নি।</div>' : state.products.map(pr => `
            <div class="order-card" style="cursor:default;">
              <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:8px;"><div style="font-weight:700;font-size:14px;">${esc(pr.name)}</div><span class="pill-tag ${pr.status === 'publish' ? 'pill-good' : 'pill-warn'}">${pr.status === 'publish' ? 'চালু' : 'বন্ধ'}</span></div>
              <div class="grid-2" style="margin-bottom:8px;">
                <div><label style="font-size:11px;color:#64748b;">দাম (৳)</label><input class="input" type="number" id="pr-price-${pr.id}" value="${esc(pr.regular_price || pr.price)}"></div>
                <div><label style="font-size:11px;color:#64748b;">স্টক</label><input class="input" type="number" id="pr-stock-${pr.id}" value="${pr.stock_quantity !== null ? pr.stock_quantity : ''}" placeholder="Unlimited"></div>
              </div>
              ${u.can_edit ? `<div style="display:flex;gap:8px;justify-content:flex-end;"><button class="btn-send-sm soft" data-prod-toggle="${pr.id}" data-status="${pr.status === 'publish' ? 'draft' : 'publish'}">${pr.status === 'publish' ? 'বন্ধ করুন' : 'চালু করুন'}</button><button class="btn-send-sm" data-prod-save="${pr.id}">সেভ</button></div>` : ''}
            </div>`).join('')}
        </div>`;
    }
    if (state.profileSub === 'blocked') {
      return `
        <div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-psub="menu">‹</button><div class="detail-id">ব্লকড কাস্টমার</div></div></div></div>
        <div class="page-body">
          ${u.can_edit ? `<div class="card" style="margin:0 0 12px;"><div class="card-title">নম্বর ব্লক করুন</div><div style="display:flex;gap:8px;"><input class="input" id="input-block-phone" placeholder="01XXXXXXXXX"><button class="btn-send-sm" style="background:#dc2626;" id="btn-add-block">ব্লক</button></div></div>` : ''}
          ${state.blocked.length === 0 ? '<div class="empty-state">কোনো ব্লকড কাস্টমার নেই।</div>' : state.blocked.map(b => `<div class="order-card" style="cursor:default;display:flex;justify-content:space-between;align-items:center;"><div><strong>${esc(b.data_value)}</strong><div style="font-size:12px;color:#64748b;">${esc(b.data_type)}</div></div>${u.can_edit ? `<button class="btn-send-sm soft" data-unblock="${esc(b.data_value)}" data-btype="${esc(b.data_type)}">আনব্লক</button>` : ''}</div>`).join('')}
        </div>`;
    }
    if (state.profileSub === 'fraud') {
      const f = state.fraudResult;
      return `
        <div class="detail-header" style="padding-bottom:16px;"><div class="detail-topbar" style="margin-bottom:0;"><div class="detail-title-wrap"><button class="icon-circle-btn" data-psub="menu">‹</button><div class="detail-id">কুইক ফ্রড চেকার</div></div></div></div>
        <div class="page-body">
          <div class="card" style="margin:0 0 12px;"><div class="card-title">ফোন নম্বর দিন</div><div style="display:flex;gap:8px;"><input class="input" id="input-fraud-phone" placeholder="01XXXXXXXXX"><button class="btn-send-sm" id="btn-run-fraud">চেক</button></div></div>
          ${f ? `<div class="card" style="margin:0;"><div class="card-title">${esc(f.phone)}</div><div class="line-row"><span>সাকসেস রেট</span><strong>${f.success_rate !== null ? f.success_rate + '%' : 'তথ্য নেই'}</strong></div><div class="line-row"><span>মোট / ডেলিভারি / ফেরত</span><strong>${f.total_parcels} / ${f.delivered} / ${f.returned}</strong></div></div>` : ''}
        </div>`;
    }
    return `
      <div class="hero-header" style="padding-bottom:22px;">
        <div class="hero-greeting">${esc(u.role_label)}</div>
        <div class="hero-shop">${esc(u.name)}</div>
        <div style="font-size:12px;opacity:0.8;margin-top:2px;">${esc(state.boot.site_url)} · SSBP v${esc(state.boot.ssbp_version)}</div>
      </div>
      <div class="page-body">
        <div class="card" style="margin:0 0 12px;padding:6px 14px;">
          <div class="line-row" style="cursor:pointer;" data-psub="products"><span>📦 পণ্য ম্যানেজার (স্টক ও দাম)</span><span>›</span></div>
          <div class="line-row" style="cursor:pointer;" data-psub="fraud"><span>🛡️ কুইক ফ্রড চেকার</span><span>›</span></div>
          <div class="line-row" style="cursor:pointer;" data-psub="blocked"><span>🚫 ব্লকড কাস্টমার তালিকা</span><span>›</span></div>
          <div class="line-row" style="cursor:pointer;color:#dc2626;" id="btn-logout-app"><span>🚪 ডিসকানেক্ট / লগআউট</span><span>›</span></div>
        </div>
      </div>`;
  }

  function renderModal() {
    if (!state.modal) return '';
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
      const f = state.formDraft || { customer_name: '', phone: '', address: '', shipping: 0, discount: 0, note: '', status: 'processing', items: [] };
      return `<div class="sheet-backdrop"><div class="sheet-box">
        <div class="sheet-head"><div class="sheet-title">${isEdit ? 'অর্ডার এডিট #' + f.id : 'নতুন অর্ডার'}</div><button class="sheet-close" id="btn-close-modal">✕</button></div>
        ${!isEdit ? `<div style="display:flex;gap:6px;margin-bottom:12px;"><button class="filter-tab ${state.newOrderMode === 'ai' ? 'active' : ''}" data-nmode="ai" style="border:1px solid #e2e8f0;">🤖 AI মেসেজ</button><button class="filter-tab ${state.newOrderMode === 'manual' ? 'active' : ''}" data-nmode="manual" style="border:1px solid #e2e8f0;">✍️ ম্যানুয়াল</button></div>
          ${state.newOrderMode === 'ai' ? `<div class="field"><textarea class="textarea" id="ai-msg-input" rows="3" placeholder="কাস্টমারের মেসেজ পেস্ট করুন..."></textarea><button class="btn-send-sm" id="btn-ai-parse" style="margin-top:6px;width:100%;padding:10px;">✨ AI দিয়ে ফর্ম ভরুন</button></div>` : ''}` : ''}
        <div class="field"><label>নাম</label><input class="input" id="f-name" value="${esc(f.customer_name)}"></div>
        <div class="field"><label>ফোন</label><input class="input" id="f-phone" value="${esc(f.phone)}"><div id="f-phone-fraud" style="font-size:12px;margin-top:4px;color:#475569;"></div></div>
        <div class="field"><label>ঠিকানা</label><textarea class="textarea" id="f-address" rows="2">${esc(f.address)}</textarea></div>
        <div class="field"><label>পণ্য যোগ করুন</label><div style="display:flex;gap:6px;"><input class="input" id="f-prod-q" placeholder="পণ্যের নাম..."><button class="btn-send-sm soft" id="btn-f-prod-search">খুঁজুন</button></div>
          ${state.productPickerResults.length > 0 ? `<div style="margin-top:6px;border:1px solid #e2e8f0;border-radius:10px;max-height:130px;overflow-y:auto;">${state.productPickerResults.map(pr => `<div class="line-row" style="padding:7px 10px;cursor:pointer;" data-pick-prod="${pr.id}" data-pick-name="${esc(pr.name)}" data-pick-price="${pr.price}"><span>${esc(pr.name)}</span><strong>${fmtTk(pr.price)} ＋</strong></div>`).join('')}</div>` : ''}
        </div>
        ${(f.items || []).map((it, idx) => `<div class="line-row" style="background:#f8fafc;padding:8px 10px;border-radius:10px;margin-bottom:6px;"><div style="flex:1;"><strong>${esc(it.name)}</strong><div style="font-size:12px;color:#64748b;">${fmtTk(it.unit_price)} × ${it.qty}</div></div><div style="display:flex;gap:5px;"><button class="btn-send-sm soft" data-item-dec="${idx}">−</button><button class="btn-send-sm soft" data-item-inc="${idx}">＋</button><button class="btn-send-sm soft" style="color:#dc2626;" data-item-del="${idx}">✕</button></div></div>`).join('')}
        <div class="grid-2"><div class="field"><label>ডেলিভারি (৳)</label><input class="input" type="number" id="f-shipping" value="${f.shipping || 0}"></div><div class="field"><label>ছাড় (৳)</label><input class="input" type="number" id="f-discount" value="${f.discount || 0}"></div></div>
        ${isEdit ? `<div class="field"><label>স্ট্যাটাস</label><select class="select" id="f-status">${(state.boot.statuses || []).map(st => `<option value="${esc(st.slug)}" ${st.slug === f.status ? 'selected' : ''}>${esc(st.label)}</option>`).join('')}</select></div>` : ''}
        <div class="field"><label>নোট</label><input class="input" id="f-note" value="${esc(f.note || '')}"></div>
        <button class="btn-primary-full" id="btn-submit-order">${isEdit ? 'সেভ করুন' : 'অর্ডার তৈরি করুন'}</button>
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
      <button class="nav-item ${state.nav === 'profile' ? 'active' : ''}" data-nav="profile"><span class="nav-ico">👤</span><span>আমি</span></button>
    </nav>`;
  }

  function render() {
    if (!state.boot) return;
    let html = state.detailOrder ? renderOrderDetailView()
      : ((state.nav === 'orders' || state.nav === 'courier') ? renderOrdersView()
      : (state.nav === 'profit' ? renderProfitView() : renderProfileView()));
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
    ROOT.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => {
      state.nav = b.dataset.nav; state.detailOrder = null; state.profileSub = 'menu';
      if (state.nav === 'orders' || state.nav === 'courier') loadOrders();
      else if (state.nav === 'profit') loadProfit();
      else render();
    });
    ROOT.querySelectorAll('[data-otab]').forEach(b => b.onclick = () => { state.orderTab = b.dataset.otab; state.showOldOrders = false; loadOrders(); });
    const g = id => document.getElementById(id);
    if (g('btn-toggle-search')) g('btn-toggle-search').onclick = () => { state.searchOpen = !state.searchOpen; render(); };
    if (g('btn-do-search')) g('btn-do-search').onclick = () => { state.searchQuery = (g('input-order-search')?.value || '').trim(); loadOrders(); };
    if (g('btn-refresh-orders')) g('btn-refresh-orders').onclick = () => { toast('রিফ্রেশ হচ্ছে...'); loadOrders(); };
    if (g('btn-toggle-old')) g('btn-toggle-old').onclick = () => { state.showOldOrders = !state.showOldOrders; render(); };
    ROOT.querySelectorAll('[data-open-order]').forEach(c => c.onclick = e => { if (!e.target.closest('button')) openOrderDetail(c.dataset.openOrder); });
    ROOT.querySelectorAll('[data-quick-send]').forEach(b => b.onclick = e => { e.stopPropagation(); openOrderDetail(b.dataset.quickSend); });
    ROOT.querySelectorAll('[data-convert]').forEach(b => b.onclick = async e => { e.stopPropagation(); try { await api(`/orders/${b.dataset.convert}/convert`, { method: 'POST' }); toast('রূপান্তর হয়েছে ✓'); loadOrders(); } catch (err) { toast(err.message); } });
    if (g('btn-back-orders')) g('btn-back-orders').onclick = () => { state.detailOrder = null; loadOrders(); };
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
    if (g('btn-new-order')) g('btn-new-order').onclick = () => { state.modal = 'new_order'; state.newOrderMode = state.boot.has_ai ? 'ai' : 'manual'; state.productPickerResults = []; state.formDraft = { customer_name: '', phone: '', address: '', shipping: 0, discount: 0, note: '', items: [] }; render(); };
    if (g('btn-close-modal')) g('btn-close-modal').onclick = () => { state.modal = null; render(); };
    ROOT.querySelectorAll('[data-nmode]').forEach(b => b.onclick = () => { syncDraftFromDom(); state.newOrderMode = b.dataset.nmode; render(); });
    if (g('btn-ai-parse')) g('btn-ai-parse').onclick = async () => { const msg = (g('ai-msg-input')?.value || '').trim(); if (!msg) return toast('মেসেজ পেস্ট করুন'); g('btn-ai-parse').textContent = 'বিশ্লেষণ হচ্ছে...'; try { const r = await api('/ai/parse', { method: 'POST', body: { message: msg } }); const p = r.parsed || {}; state.formDraft.customer_name = p.name || state.formDraft.customer_name; state.formDraft.phone = p.phone || state.formDraft.phone; state.formDraft.address = p.address || state.formDraft.address; state.formDraft.shipping = Number(p.shipping) || state.formDraft.shipping; state.formDraft.discount = Number(p.discount) || state.formDraft.discount; state.formDraft.raw_message = msg; if (Array.isArray(p.items) && p.items.length) state.formDraft.items = p.items.map(it => ({ product_id: it.product_id || 0, name: it.name || 'পণ্য', qty: Number(it.qty) || 1, unit_price: Number(it.price || it.unit_price) || 0 })); toast('ফর্ম ভরে দেওয়া হয়েছে ✓'); render(); } catch (e) { toast(e.message); render(); } };
    if (g('f-phone')) g('f-phone').onblur = async () => { const ph = g('f-phone').value.trim(); if (ph.length < 10) return; try { const f = await api(`/fraud-check?phone=${encodeURIComponent(ph)}`); if (g('f-phone-fraud')) g('f-phone-fraud').textContent = f.total_parcels > 0 ? `কুরিয়ার রেকর্ড: ${f.success_rate}% (${f.delivered} ডেলিভারি / ${f.returned} ফেরত)` : 'নতুন নম্বর'; } catch (_) {} };
    if (g('btn-f-prod-search')) g('btn-f-prod-search').onclick = async () => { syncDraftFromDom(); const r = await api(`/products?search=${encodeURIComponent((g('f-prod-q')?.value || '').trim())}`); state.productPickerResults = r.products || []; render(); };
    ROOT.querySelectorAll('[data-pick-prod]').forEach(r => r.onclick = () => { syncDraftFromDom(); state.formDraft.items.push({ product_id: Number(r.dataset.pickProd), name: r.dataset.pickName, qty: 1, unit_price: Number(r.dataset.pickPrice) || 0 }); state.productPickerResults = []; render(); });
    ROOT.querySelectorAll('[data-item-inc]').forEach(b => b.onclick = () => { syncDraftFromDom(); state.formDraft.items[b.dataset.itemInc].qty++; render(); });
    ROOT.querySelectorAll('[data-item-dec]').forEach(b => b.onclick = () => { syncDraftFromDom(); const it = state.formDraft.items[b.dataset.itemDec]; if (it.qty > 1) it.qty--; render(); });
    ROOT.querySelectorAll('[data-item-del]').forEach(b => b.onclick = () => { syncDraftFromDom(); state.formDraft.items.splice(b.dataset.itemDel, 1); render(); });
    if (g('btn-submit-order')) g('btn-submit-order').onclick = async () => { syncDraftFromDom(); g('btn-submit-order').disabled = true; try { const isE = state.modal === 'edit_order'; const r = await api(isE ? `/orders/${state.formDraft.id}` : '/orders', { method: 'POST', body: state.formDraft }); state.modal = null; state.detailOrder = r.order; toast(isE ? 'আপডেট হয়েছে ✓' : 'অর্ডার তৈরি হয়েছে ✓'); render(); } catch (e) { toast(e.message); g('btn-submit-order').disabled = false; } };
    ROOT.querySelectorAll('[data-prange]').forEach(b => b.onclick = () => { state.profitRange = b.dataset.prange; loadProfit(); });
    if (g('btn-refresh-profit')) g('btn-refresh-profit').onclick = () => loadProfit();
    if (g('btn-save-ad')) g('btn-save-ad').onclick = async () => { try { await api('/profit/ad-spend', { method: 'POST', body: { amount: Number(g('input-ad-spend')?.value || 0) } }); toast('সেভ হয়েছে ✓'); loadProfit(); } catch (e) { toast(e.message); } };
    ROOT.querySelectorAll('[data-psub]').forEach(el => el.onclick = () => { state.profileSub = el.dataset.psub; if (state.profileSub === 'products') loadProducts(); else if (state.profileSub === 'blocked') loadBlocked(); else render(); });
    if (g('btn-prod-search')) g('btn-prod-search').onclick = () => { state.productSearch = g('input-prod-search')?.value || ''; loadProducts(); };
    ROOT.querySelectorAll('[data-prod-save]').forEach(b => b.onclick = async () => { const id = b.dataset.prodSave; try { await api(`/products/${id}`, { method: 'POST', body: { regular_price: g(`pr-price-${id}`)?.value, stock_quantity: g(`pr-stock-${id}`)?.value } }); toast('আপডেট হয়েছে ✓'); loadProducts(); } catch (e) { toast(e.message); } });
    ROOT.querySelectorAll('[data-prod-toggle]').forEach(b => b.onclick = async () => { try { await api(`/products/${b.dataset.prodToggle}`, { method: 'POST', body: { status: b.dataset.status } }); toast('আপডেট হয়েছে ✓'); loadProducts(); } catch (e) { toast(e.message); } });
    if (g('btn-add-block')) g('btn-add-block').onclick = async () => { const ph = (g('input-block-phone')?.value || '').trim(); if (!ph) return toast('ফোন নম্বর দিন'); try { await api('/blocked', { method: 'POST', body: { type: 'phone', value: ph, action: 'block' } }); toast('ব্লক হয়েছে ✓'); loadBlocked(); } catch (e) { toast(e.message); } };
    ROOT.querySelectorAll('[data-unblock]').forEach(b => b.onclick = async () => { try { await api('/blocked', { method: 'POST', body: { type: b.dataset.btype, value: b.dataset.unblock, action: 'unblock' } }); toast('আনব্লক হয়েছে ✓'); loadBlocked(); } catch (e) { toast(e.message); } });
    if (g('btn-run-fraud')) g('btn-run-fraud').onclick = async () => { const ph = (g('input-fraud-phone')?.value || '').trim(); if (!ph) return toast('ফোন নম্বর দিন'); toast('চেক হচ্ছে...'); try { state.fraudResult = await api(`/fraud-check?phone=${encodeURIComponent(ph)}&refresh=1`); render(); } catch (e) { toast(e.message); } };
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
