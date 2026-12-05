const NOTICE_GROUPS = [
  ["all", "Tümü"],
  ["social", "Etkileşimler"],
  ["messages", "Mesajlar"],
  ["live", "Canlı yayın"],
  ["requests", "İstekler"]
];

const NOTICE_PREFS = [
  ["notice_likes", "Beğeni bildirimleri"],
  ["notice_comments", "Yorum bildirimleri"],
  ["notice_follows", "Yeni takipçiler"],
  ["notice_messages", "Mesaj bildirimleri"],
  ["notice_live", "Canlı yayın bildirimleri"],
  ["notice_requests", "Arkadaşlık istekleri"]
];

const TYPE_GROUP = {
  like: "social", comment: "social", follow: "social",
  message: "messages", live: "live",
  friend_request: "requests", friend_request_accepted: "requests"
};

const TYPE_PREF = {
  like: "notice_likes", comment: "notice_comments", follow: "notice_follows",
  message: "notice_messages", live: "notice_live",
  friend_request: "notice_requests", friend_request_accepted: "notice_requests"
};

export function initTikoraAdvancedNotifications(client) {
  if (!client || window.__tikoraAdvancedNotificationsInitialized) return;
  window.__tikoraAdvancedNotificationsInitialized = true;

  let activeUser = null;
  let selectedGroup = "all";
  let unreadOnly = false;
  let refreshQueued = false;

  client.auth.getUser().then(({ data, error }) => {
    if (!error) activeUser = data?.user || null;
  }).catch(error => console.warn("Bildirim oturumu okunamadı:", error));
  client.auth.onAuthStateChange((_event, session) => {
    activeUser = session?.user || null;
  });

  function prefEnabled(type) {
    const key = TYPE_PREF[type];
    if (!key) return true;
    try {
      const prefs = window.tikoraUserPreferences || {};
      return prefs[key] !== false;
    } catch (_) {
      return true;
    }
  }

  window.tikoraShouldShowNotificationToast = type => {
    const prefs = window.tikoraUserPreferences || {};
    return prefs.notifications_enabled !== false &&
      prefs.quiet_notifications !== true &&
      prefEnabled(type);
  };

  function createButton(label, className, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  }

  async function savePreference(key, value, status) {
    if (!activeUser?.id) {
      status.textContent = "Oturum bulunamadı. Yeniden giriş yap.";
      return false;
    }
    const prefs = { ...(window.tikoraUserPreferences || {}) };
    prefs[key] = value;
    const { error } = await client.from("user_settings").upsert({
      user_id: activeUser.id,
      preferences: prefs,
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });
    if (error) {
      status.textContent = "Ayar kaydedilemedi: " + error.message;
      return false;
    }
    const sharedPrefs = window.tikoraUserPreferences || {};
    Object.assign(sharedPrefs, prefs);
    window.tikoraUserPreferences = sharedPrefs;
    status.textContent = "Bildirim tercihin kaydedildi.";
    return true;
  }

  function openPreferences() {
    const dialog = document.createElement("dialog");
    dialog.className = "advancedNoticeDialog";
    const title = document.createElement("h2");
    title.textContent = "Bildirim tercihleri";
    const intro = document.createElement("p");
    intro.textContent = "Hangi bildirimleri almak istediğini seç. Değişiklikler hesabına kaydedilir.";
    const list = document.createElement("div");
    list.className = "advancedNoticePreferenceList";
    const status = document.createElement("p");
    status.className = "advancedNoticeStatus";
    status.setAttribute("role", "status");
    NOTICE_PREFS.forEach(([key, label]) => {
      const row = document.createElement("label");
      row.className = "advancedNoticePreference";
      const text = document.createElement("span");
      text.textContent = label;
      const toggle = document.createElement("input");
      toggle.type = "checkbox";
      toggle.checked = (window.tikoraUserPreferences || {})[key] !== false;
      toggle.addEventListener("change", async () => {
        toggle.disabled = true;
        const ok = await savePreference(key, toggle.checked, status);
        if (!ok) toggle.checked = !toggle.checked;
        toggle.disabled = false;
      });
      row.append(text, toggle);
      list.appendChild(row);
    });
    const masterRow = document.createElement("label");
    masterRow.className = "advancedNoticePreference";
    const masterText = document.createElement("span");
    masterText.textContent = "Uygulama içi bildirimleri göster";
    const master = document.createElement("input");
    master.type = "checkbox";
    master.checked = (window.tikoraUserPreferences || {}).notifications_enabled !== false;
    master.addEventListener("change", async () => {
      master.disabled = true;
      const ok = await savePreference("notifications_enabled", master.checked, status);
      if (!ok) master.checked = !master.checked;
      master.disabled = false;
    });
    masterRow.append(masterText, master);
    list.prepend(masterRow);
    const close = createButton("Kapat", "secondary", () => dialog.close());
    dialog.append(title, intro, list, status, close);
    document.body.appendChild(dialog);
    dialog.addEventListener("click", event => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
  }

  async function markAllRead() {
    if (!activeUser?.id) return;
    const button = document.querySelector("[data-advanced-notice-read-all]");
    if (button) button.disabled = true;
    const { error } = await client.from("notifications")
      .update({ is_read: true })
      .eq("user_id", activeUser.id)
      .eq("is_read", false);
    if (error) {
      if (button) button.disabled = false;
      window.alert("Bildirimler okundu olarak işaretlenemedi: " + error.message);
      return;
    }
    document.querySelectorAll("#notificationList [data-notice]").forEach(item => {
      item.classList.add("read");
      item.dataset.read = "true";
      const fresh = item.querySelector("[data-notice-new]");
      if (fresh) fresh.remove();
    });
    document.dispatchEvent(new CustomEvent("tikora:notifications-read"));
    applyFilter();
  }

  function categoryFor(type) {
    return TYPE_GROUP[type] || "social";
  }

  function applyFilter() {
    const box = document.getElementById("notificationList");
    if (!box) return;
    box.querySelectorAll("[data-notice]").forEach(item => {
      const group = categoryFor(item.dataset.type || "");
      const isRead = item.classList.contains("read") || item.dataset.read === "true";
      const visible = (selectedGroup === "all" || selectedGroup === group) && (!unreadOnly || !isRead);
      item.hidden = !visible;
    });
    const empty = box.querySelector("[data-advanced-filter-empty]");
    const visibleItems = [...box.querySelectorAll("[data-notice]")].some(item => !item.hidden);
    if (!visibleItems && box.querySelector("[data-notice]")) {
      if (!empty) {
        const note = document.createElement("p");
        note.className = "empty";
        note.dataset.advancedFilterEmpty = "1";
        note.textContent = unreadOnly ? "Bu filtrede okunmamış bildirim yok." : "Bu kategoride bildirim yok.";
        box.appendChild(note);
      }
    } else if (empty) empty.remove();
  }

  function ensureToolbar() {
    const screen = document.getElementById("notifications");
    const box = document.getElementById("notificationList");
    if (!screen || !box) return;
    let toolbar = screen.querySelector("[data-advanced-notice-toolbar]");
    if (!toolbar) {
      toolbar = document.createElement("div");
      toolbar.className = "advancedNoticeToolbar";
      toolbar.dataset.advancedNoticeToolbar = "1";
      const filters = document.createElement("div");
      filters.className = "advancedNoticeFilters";
      NOTICE_GROUPS.forEach(([value, label]) => {
        const button = createButton(label, "advancedNoticeFilter", () => {
          selectedGroup = value;
          filters.querySelectorAll("button").forEach(item => {
            const active = item.dataset.group === selectedGroup;
            item.classList.toggle("active", active);
            item.setAttribute("aria-pressed", String(active));
          });
          applyFilter();
        });
        button.dataset.group = value;
        button.setAttribute("aria-pressed", String(value === selectedGroup));
        if (value === selectedGroup) button.classList.add("active");
        filters.appendChild(button);
      });
      const controls = document.createElement("div");
      controls.className = "advancedNoticeControls";
      const unread = createButton("Okunmamışlar", "advancedNoticeUnread", () => {
        unreadOnly = !unreadOnly;
        unread.classList.toggle("active", unreadOnly);
        unread.setAttribute("aria-pressed", String(unreadOnly));
        applyFilter();
      });
      unread.setAttribute("aria-pressed", "false");
      const readAll = createButton("Tümünü okundu işaretle", "advancedNoticeReadAll", markAllRead);
      readAll.dataset.advancedNoticeReadAll = "1";
      const preferences = createButton("Bildirim ayarları", "advancedNoticePreferences", openPreferences);
      controls.append(unread, readAll, preferences);
      toolbar.append(filters, controls);
      screen.insertBefore(toolbar, box);
    }
    applyFilter();
  }

  function scheduleRefresh() {
    if (refreshQueued) return;
    refreshQueued = true;
    requestAnimationFrame(() => {
      refreshQueued = false;
      ensureToolbar();
    });
  }

  const observer = new MutationObserver(scheduleRefresh);
  const startObserver = () => {
    const screen = document.getElementById("notifications");
    if (!screen || observer.__started) return;
    observer.observe(screen, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    observer.__started = true;
    scheduleRefresh();
  };
  // The notifications screen is part of the initial document, so start once
  // and avoid a second observer over the whole application body.
  startObserver();
}
