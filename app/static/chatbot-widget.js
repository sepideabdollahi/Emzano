(() => {
  if (document.getElementById("emzano-chat-root")) return;

  const API_CHAT = "/ai/chat";
  const API_SUG  = "/ai/suggestions";
  const PAGE = (location.pathname.split("/").pop() || "").trim() || "unknown";

  // UI tuning
  const PANEL_WIDTH_DESKTOP = 460; // عریض‌تر
  const PANEL_MARGIN = 16;
  const QUICK_LIMIT = 8;

  // storage keys (نسخه جدید برای جلوگیری از تداخل با قبلی‌ها)
  const LS_STATE   = "emzano_chat_widget_state_v4";
  const LS_HISTORY = "emzano_chat_history_v4";
  const LS_UNREAD  = "emzano_chat_unread_v4";

  const state = (() => { try { return JSON.parse(localStorage.getItem(LS_STATE) || "{}"); } catch { return {}; } })();
  let unread  = (() => { try { return parseInt(localStorage.getItem(LS_UNREAD) || "0", 10) || 0; } catch { return 0; } })();

  // base font + scrollbar
  const style = document.createElement("style");
  style.textContent = `
    #emzano-chat-root { font-family: Vazirmatn, system-ui, -apple-system, Segoe UI, Roboto, Arial; }
    #emzano-chat-log::-webkit-scrollbar{width:10px}
    #emzano-chat-log::-webkit-scrollbar-thumb{background:rgba(0,0,0,.18);border-radius:999px}
    .emz-btn{transition:all .15s ease}
    .emz-btn:active{transform:scale(.98)}
  `;
  document.head.appendChild(style);

  const saveState = (patch) => {
    const next = { ...state, ...patch };
    Object.assign(state, next);
    localStorage.setItem(LS_STATE, JSON.stringify(next));
  };

  const setUnread = (n) => {
    unread = Math.max(0, n|0);
    localStorage.setItem(LS_UNREAD, String(unread));
    const badge = document.getElementById("emzano-chat-badge");
    if (badge) {
      badge.textContent = String(unread);
      badge.style.display = unread ? "grid" : "none";
    }
  };

  // root
  const root = document.createElement("div");
  root.id = "emzano-chat-root";
  root.style.position = "fixed";
  root.style.left = "0";
  root.style.bottom = "0";
  root.style.zIndex = "99999";
  document.body.appendChild(root);

  // responsive width
  const panelWidth = Math.min(PANEL_WIDTH_DESKTOP, Math.floor(window.innerWidth * 0.92));

  root.innerHTML = `
    <!-- overlay -->
    <div id="emzano-chat-overlay"
      style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.35);backdrop-filter:blur(2px);"></div>

    <!-- Side drawer panel (LEFT) -->
    <div id="emzano-chat-panel" dir="ltr"
      style="position:fixed; top:${PANEL_MARGIN}px; bottom:${PANEL_MARGIN}px; left:${PANEL_MARGIN}px;
      width:${panelWidth}px; max-width:92vw; background:#fff; border-radius:18px; overflow:hidden;
      box-shadow:0 18px 60px rgba(0,0,0,.28); border:1px solid rgba(255,255,255,.35);
      display:flex; flex-direction:column;
      transform:translateX(calc(-100% - 24px)); opacity:0; pointer-events:none;
      transition:transform .22s ease, opacity .18s ease;">
      
      <div style="padding:12px 14px;background:linear-gradient(270deg,#047857,#065f46);color:#fff;
        display:flex;align-items:center;justify-content:space-between;">
        <div style="display:flex;gap:10px;align-items:center;">
          <div style="width:38px;height:38px;border-radius:12px;background:rgba(255,255,255,.18);
            display:grid;place-items:center;font-weight:800;">AI</div>
          <div dir="rtl" style="display:flex;flex-direction:column;gap:2px;">
            <div style="font-weight:800;line-height:1.2;">پشتیبانی امضانو</div>
            <div style="font-size:12px;opacity:.9;">پنل کناری • پیشنهادهای هوشمند</div>
          </div>
        </div>

        <div style="display:flex;gap:8px;">
          <button id="emzano-chat-min" class="emz-btn" title="مینیمایز"
            style="width:34px;height:34px;border-radius:12px;border:none;background:rgba(255,255,255,.18);
            color:#fff;cursor:pointer;">–</button>
          <button id="emzano-chat-close" class="emz-btn" title="بستن"
            style="width:34px;height:34px;border-radius:12px;border:none;background:rgba(255,255,255,.18);
            color:#fff;cursor:pointer;">×</button>
        </div>
      </div>

      <!-- Suggestions -->
      <div style="padding:12px; border-bottom:1px solid #e5e7eb; background:#ffffff;">
        <div dir="rtl" style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <div style="font-size:12px;color:#6b7280;">سوال‌های پیشنهادی (بدون تایپ)</div>
          <button id="emzano-chat-refresh" class="emz-btn"
            style="border:none;background:#ecfdf5;color:#065f46;border:1px solid #d1fae5;
            border-radius:999px;padding:6px 10px;cursor:pointer;font-size:12px;">
            تازه‌سازی
          </button>
        </div>
        <div id="emzano-chat-quick" dir="rtl"
          style="margin-top:10px; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px;"></div>
      </div>

      <!-- Chat log -->
      <div id="emzano-chat-log"
        style="flex:1; overflow:auto; padding:12px; background:linear-gradient(180deg,#ffffff,#ecfdf5);
        display:flex; flex-direction:column; gap:10px;"></div>

      <!-- Type-ahead suggestions -->
      <div id="emzano-chat-sugbar" style="display:none;padding:10px 12px;background:#fff;border-top:1px solid #e5e7eb;">
        <div dir="rtl" style="font-size:12px;color:#6b7280;margin-bottom:8px;">پیشنهاد هنگام تایپ</div>
        <div id="emzano-chat-sugchips" dir="rtl" style="display:flex;flex-wrap:wrap;gap:8px;"></div>
      </div>

      <!-- Composer -->
      <div style="padding:12px;border-top:1px solid #e5e7eb;background:#fff;">
        <div style="display:flex;gap:8px;align-items:center;">
          <input id="emzano-chat-input" dir="rtl"
            style="flex:1;border:1px solid #d1d5db;border-radius:14px;padding:11px 12px;outline:none;"
            placeholder="سوال را بنویس یا از پیشنهادها انتخاب کن..." />
          <button id="emzano-chat-send" class="emz-btn"
            style="border:none;border-radius:14px;padding:11px 14px;background:#047857;color:#fff;cursor:pointer;">
            ارسال
          </button>
        </div>
        <div dir="rtl" style="margin-top:8px;display:flex;justify-content:space-between;font-size:12px;color:#6b7280;">
          <span>Enter برای ارسال</span>
          <button id="emzano-chat-clear" class="emz-btn"
            style="border:none;background:transparent;color:#047857;cursor:pointer;">پاک کردن گفتگو</button>
        </div>
      </div>
    </div>

    <!-- Floating button (LEFT) -->
    <button id="emzano-chat-fab" title="پشتیبانی هوشمند"
      class="emz-btn"
      style="position:fixed; left:${PANEL_MARGIN}px; bottom:${PANEL_MARGIN}px;
      width:56px;height:56px;border-radius:999px;border:none;background:#047857;color:#fff;cursor:pointer;
      box-shadow:0 16px 44px rgba(0,0,0,.26);display:grid;place-items:center;">
      <span id="emzano-chat-badge"
        style="display:none;position:absolute;right:-6px;top:-6px;min-width:22px;height:22px;padding:0 6px;
        border-radius:999px;background:#dc2626;color:#fff;font-size:12px;place-items:center;box-shadow:0 10px 22px rgba(0,0,0,.25);">
        0
      </span>
      <svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6"
          d="M8 10h8m-8 4h5m-7 7 2.2-3.2c-2.7-1.4-4.2-3.7-4.2-6.4C4 7 7.6 4 12 4s8 3 8 7-3.6 7-8 7c-1.3 0-2.5-.2-3.6-.6L4 21z"/>
      </svg>
    </button>
  `;

  const panel      = document.getElementById("emzano-chat-panel");
  const overlay    = document.getElementById("emzano-chat-overlay");
  const fab        = document.getElementById("emzano-chat-fab");
  const btnMin     = document.getElementById("emzano-chat-min");
  const btnClose   = document.getElementById("emzano-chat-close");
  const btnClear   = document.getElementById("emzano-chat-clear");
  const btnRefresh = document.getElementById("emzano-chat-refresh");

  const log      = document.getElementById("emzano-chat-log");
  const quick    = document.getElementById("emzano-chat-quick");
  const sugbar   = document.getElementById("emzano-chat-sugbar");
  const sugchips = document.getElementById("emzano-chat-sugchips");

  const input   = document.getElementById("emzano-chat-input");
  const btnSend = document.getElementById("emzano-chat-send");

  setUnread(unread);

  const escapeHtml = (s) => (s || "").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  const scrollBottom = () => { log.scrollTop = log.scrollHeight; };

  const bubble = (role, text) => {
    const wrap = document.createElement("div");
    wrap.style.display = "flex";
    wrap.style.width = "100%";

    const b = document.createElement("div");
    b.dir = "rtl";
    b.style.maxWidth = "88%";
    b.style.padding = "10px 12px";
    b.style.borderRadius = "16px";
    b.style.fontSize = "14px";
    b.style.lineHeight = "1.9";
    b.innerHTML = escapeHtml(text);

    if (role === "user") {
      wrap.style.justifyContent = "flex-end";
      b.style.background = "#047857";
      b.style.color = "white";
      b.style.borderTopRightRadius = "6px";
      b.style.boxShadow = "0 10px 22px rgba(0,0,0,.12)";
    } else {
      wrap.style.justifyContent = "flex-start";
      b.style.background = "white";
      b.style.color = "#111827";
      b.style.border = "1px solid #e5e7eb";
      b.style.borderTopLeftRadius = "6px";
    }
    wrap.appendChild(b);
    return wrap;
  };

  const typing = () => {
    const wrap = document.createElement("div");
    wrap.id = "emzano-chat-typing";
    wrap.style.display = "flex";
    wrap.style.justifyContent = "flex-start";
    wrap.style.width = "100%";
    wrap.innerHTML = `
      <div dir="rtl" style="max-width:70%;background:#fff;border:1px solid #e5e7eb;border-radius:16px;border-top-left-radius:6px;
      padding:10px 12px;color:#6b7280;font-size:13px;">
        در حال پاسخ...
      </div>`;
    return wrap;
  };

  const saveHistory = () => {
    const items = [];
    log.querySelectorAll("[data-role]").forEach(n => {
      items.push({ role: n.getAttribute("data-role"), text: n.getAttribute("data-text") });
    });
    localStorage.setItem(LS_HISTORY, JSON.stringify(items));
  };

  const append = (role, text, persist=true) => {
    const node = bubble(role, text);
    node.setAttribute("data-role", role);
    node.setAttribute("data-text", text);
    log.appendChild(node);
    scrollBottom();
    if (persist) saveHistory();
    if (role === "bot" && panel.style.pointerEvents === "none") setUnread(unread + 1);
  };

  const loadHistory = () => {
    try {
      const raw = localStorage.getItem(LS_HISTORY);
      if (!raw) return false;
      const items = JSON.parse(raw);
      items.forEach(m => append(m.role, m.text, false));
      return items.length > 0;
    } catch { return false; }
  };

  const setQuickButtons = (items) => {
    quick.innerHTML = "";
    (items || []).slice(0, QUICK_LIMIT).forEach(it => {
      const q = typeof it === "string" ? it : it.q;
      const btn = document.createElement("button");
      btn.dir = "rtl";
      btn.textContent = q;
      btn.className = "emz-btn";
      btn.style.border = "1px solid #e5e7eb";
      btn.style.background = "#f9fafb";
      btn.style.borderRadius = "14px";
      btn.style.padding = "10px 10px";
      btn.style.cursor = "pointer";
      btn.style.fontSize = "13px";
      btn.style.textAlign = "right";
      btn.onclick = () => sendMessage(q);
      quick.appendChild(btn);
    });
  };

  const setTypeSuggestions = (items) => {
    if (!items || !items.length) {
      sugbar.style.display = "none";
      sugchips.innerHTML = "";
      return;
    }
    sugbar.style.display = "block";
    sugchips.innerHTML = "";
    items.forEach(it => {
      const q = it.q || it;
      const btn = document.createElement("button");
      btn.dir = "rtl";
      btn.textContent = q;
      btn.className = "emz-btn";
      btn.style.border = "1px solid #d1fae5";
      btn.style.background = "#ecfdf5";
      btn.style.color = "#065f46";
      btn.style.borderRadius = "999px";
      btn.style.padding = "6px 10px";
      btn.style.cursor = "pointer";
      btn.style.fontSize = "12px";
      btn.onclick = () => sendMessage(q);
      sugchips.appendChild(btn);
    });
  };

  const fetchSuggestions = async ({limit=8, query=null} = {}) => {
    const u = new URL(API_SUG, location.origin);
    u.searchParams.set("limit", String(limit));
    u.searchParams.set("page", PAGE);
    if (query) u.searchParams.set("query", query);
    const res = await fetch(u.toString());
    const data = await res.json();
    return data.items || [];
  };

  const openPanel = async () => {
    overlay.style.display = "block";
    panel.style.transform = "translateX(0)";
    panel.style.opacity = "1";
    panel.style.pointerEvents = "auto";
    setUnread(0);
    saveState({ open: true });
    try { setQuickButtons(await fetchSuggestions({limit: QUICK_LIMIT})); } catch {}
    input.focus();
  };

  const closePanel = () => {
    overlay.style.display = "none";
    sugbar.style.display = "none";
    panel.style.transform = "translateX(calc(-100% - 24px))";
    panel.style.opacity = "0";
    panel.style.pointerEvents = "none";
    saveState({ open: false });
  };

  const sendMessage = async (text) => {
    const t = (text || "").trim();
    if (!t) return;

    setTypeSuggestions(null);
    append("user", t);
    input.value = "";

    const ti = typing();
    log.appendChild(ti);
    scrollBottom();

    try {
      const res = await fetch(API_CHAT, {
        method: "POST",
        headers: {"Content-Type":"application/json"},
        body: JSON.stringify({ message: t, page: PAGE })
      });
      const data = await res.json();
      ti.remove();

      append("bot", data.reply || "پاسخی دریافت نشد.");

      if (data.suggestions?.length) setQuickButtons(data.suggestions);
      else setQuickButtons(await fetchSuggestions({limit: QUICK_LIMIT}));

    } catch {
      ti.remove();
      append("bot", "مشکل اتصال به سرور. لطفاً دوباره تلاش کنید.");
    }
  };

  // events
  fab.onclick = openPanel;
  btnMin.onclick = closePanel;
  btnClose.onclick = closePanel;
  overlay.onclick = closePanel;

  btnSend.onclick = () => sendMessage(input.value);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); sendMessage(input.value); }
  });

  btnClear.onclick = () => {
    localStorage.removeItem(LS_HISTORY);
    log.innerHTML = "";
    setTypeSuggestions(null);
    append("bot", "گفتگو پاک شد. از سوال‌های پیشنهادی استفاده کن یا سوالت را بنویس.", true);
    openPanel();
  };

  btnRefresh.onclick = async () => {
    try { setQuickButtons(await fetchSuggestions({limit: QUICK_LIMIT})); } catch {}
  };

  // autocomplete
  let tmr = null;
  input.addEventListener("input", () => {
    const v = input.value.trim();
    clearTimeout(tmr);
    if (v.length < 2) return setTypeSuggestions(null);
    tmr = setTimeout(async () => {
      try { setTypeSuggestions(await fetchSuggestions({limit: 6, query: v})); }
      catch { setTypeSuggestions(null); }
    }, 180);
  });

  // init
  const hasHistory = loadHistory();
  if (!hasHistory) append("bot", "سلام! سوال‌های پیشنهادی بالا را با یک کلیک بفرست 🙂", true);

  setUnread(unread);
  if (state.open) openPanel(); else closePanel();
})();