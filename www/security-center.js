const REASONS = [
  ["spam", "Spam veya yanıltıcı içerik"],
  ["harassment", "Taciz veya zorbalık"],
  ["hate", "Nefret söylemi"],
  ["nudity", "Uygunsuz veya çıplaklık içeren içerik"],
  ["fraud", "Dolandırıcılık veya sahte hesap"],
  ["safety", "Tehdit veya güvenlik riski"],
  ["other", "Diğer"]
];

export function initTikoraSecurityCenter(client) {
  if (!client || window.__tikoraSecurityCenterInitialized) return;
  window.__tikoraSecurityCenterInitialized = true;

  let activeUser = null;
  client.auth.getUser().then(({ data, error }) => {
    if (!error) activeUser = data?.user || null;
  }).catch(error => console.warn("Güvenlik merkezi oturumu okunamadı:", error));
  client.auth.onAuthStateChange((_event, session) => {
    activeUser = session?.user || null;
  });

  function makeButton(label, className, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className || "securityCenterAction";
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  }

  function openReportDialog(targetUserId, username) {
    if (!activeUser?.id) {
      window.alert("Şikâyet göndermek için önce giriş yapmalısın.");
      return;
    }
    if (!targetUserId || targetUserId === activeUser.id) return;
    const dialog = document.createElement("dialog");
    dialog.className = "tikoraSecurityDialog";
    const title = document.createElement("h2");
    title.textContent = "Hesabı şikâyet et";
    const subtitle = document.createElement("p");
    subtitle.textContent = "@" + (username || "kullanıcı") + " hesabını hangi nedenle bildiriyorsun?";
    const reason = document.createElement("select");
    reason.className = "securityCenterSelect";
    REASONS.forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      reason.appendChild(option);
    });
    const details = document.createElement("textarea");
    details.className = "securityCenterDetails";
    details.maxLength = 1000;
    details.rows = 4;
    details.placeholder = "İstersen ek bilgi yaz (isteğe bağlı)";
    const status = document.createElement("p");
    status.className = "securityCenterStatus";
    status.setAttribute("role", "status");
    const actions = document.createElement("div");
    actions.className = "securityCenterActions";
    const close = makeButton("Vazgeç", "secondary", () => dialog.close());
    const send = makeButton("Şikâyeti gönder", "securityCenterPrimary", async () => {
      if (!activeUser?.id) {
        status.textContent = "Oturumun sona ermiş. Yeniden giriş yap.";
        return;
      }
      send.disabled = true;
      status.textContent = "Şikâyet gönderiliyor…";
      const { error } = await client.from("reports").insert({
        reporter_id: activeUser.id,
        reported_user_id: targetUserId,
        reason: reason.value,
        details: details.value.trim() || null
      });
      if (error) {
        status.textContent = "Şikâyet gönderilemedi: " + (error.message || "Bilinmeyen hata");
        send.disabled = false;
        return;
      }
      status.textContent = "Şikâyetin alındı. Teşekkür ederiz.";
      send.disabled = true;
      close.textContent = "Kapat";
    });
    actions.append(close, send);
    dialog.append(title, subtitle, reason, details, status, actions);
    document.body.appendChild(dialog);
    dialog.addEventListener("click", event => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
  }

  function addProfileReportAction(root) {
    const profile = root.querySelector(".otherProfile");
    const actions = profile?.querySelector(".otherProfileActions");
    if (!profile || !actions || actions.querySelector("[data-security-report-user]")) return;
    const targetUserId = profile.dataset.securityUser;
    if (!targetUserId || targetUserId === activeUser?.id) return;
    const username = profile.querySelector(".otherProfileHead h2")?.textContent?.trim().replace(/^@/, "").split(/\s/)[0] || "kullanıcı";
    const button = makeButton("Hesabı şikâyet et", "securityCenterReportButton", () => openReportDialog(targetUserId, username));
    button.dataset.securityReportUser = "1";
    button.setAttribute("aria-label", "Bu hesabı şikâyet et");
    actions.appendChild(button);
  }

  function addSettingsEntry(root) {
    if (root.querySelector("[data-security-center-open]")) return;
    const group = document.createElement("section");
    group.className = "settingsGroup securityCenterGroup";
    const heading = document.createElement("h3");
    heading.textContent = "Güvenlik ve moderasyon";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "settingsRow securityCenterSettingsRow";
    button.addEventListener("click", () => openSecurityDialog());
    button.dataset.securityCenterOpen = "1";
    const glyph = document.createElement("span");
    glyph.className = "settingsGlyph";
    glyph.textContent = "🛡";
    const label = document.createElement("span");
    label.className = "settingsRowText";
    const bold = document.createElement("b");
    bold.textContent = "Engelleme, gizlilik ve içerik filtreleri";
    label.appendChild(bold);
    const arrow = document.createElement("span");
    arrow.className = "settingsChevron";
    arrow.textContent = "›";
    button.append(glyph, label, arrow);
    group.append(heading, button);
    root.appendChild(group);
  }

  function openExistingSetting(id) {
    const button = document.querySelector('#settingsHub [data-setting="' + id + '"]');
    if (button) button.click();
    else {
      const settings = document.getElementById("settingsHub");
      if (settings) {
        const note = document.createElement("p");
        note.className = "settingsInfo";
        note.textContent = "Bu ayar şu anda yüklenemedi. Ayarlar ekranını yeniden açıp tekrar dene.";
        settings.appendChild(note);
      }
    }
  }

  function openSecurityDialog() {
    const dialog = document.createElement("dialog");
    dialog.className = "tikoraSecurityDialog";
    const title = document.createElement("h2");
    title.textContent = "Güvenlik Merkezi";
    const intro = document.createElement("p");
    intro.textContent = "Hesabını ve etkileşimlerini mevcut TIKORA güvenlik ayarlarıyla yönet.";
    const actions = document.createElement("div");
    actions.className = "securityCenterLinkList";
    const links = [
      ["Engellenen hesapları yönet", "blocked"],
      ["Sessize alınan hesaplar", "muted"],
      ["Kısıtlanan hesaplar", "restricted"],
      ["Hesap gizliliği", "privacy"],
      ["Yorum filtresi ve gizli sözcükler", "comments"],
      ["Etiket ve bahsetme izinleri", "tags"],
      ["Mesaj ve hikâye yanıt izinleri", "messages"]
    ];
    links.forEach(([label, id]) => {
      actions.appendChild(makeButton(label + "  ›", "securityCenterLink", () => {
        dialog.close();
        openExistingSetting(id);
      }));
    });
    const close = makeButton("Kapat", "secondary", () => dialog.close());
    dialog.append(title, intro, actions, close);
    document.body.appendChild(dialog);
    dialog.addEventListener("click", event => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
  }

  function refresh() {
    const profileRoot = document.getElementById("searchResults");
    if (profileRoot) addProfileReportAction(profileRoot);
    const settingsRoot = document.getElementById("settingsHub");
    if (settingsRoot) addSettingsEntry(settingsRoot);
  }

  // Observe only the two roots this feature decorates. Watching the entire
  // document caused this callback to run for unrelated feed, chat and media DOM updates.
  const profileRoot = document.getElementById("searchResults");
  const settingsRoot = document.getElementById("settingsHub");
  const observer = new MutationObserver(refresh);
  if (profileRoot) observer.observe(profileRoot, { childList: true, subtree: true });
  if (settingsRoot) observer.observe(settingsRoot, { childList: true, subtree: true });
  refresh();
}
