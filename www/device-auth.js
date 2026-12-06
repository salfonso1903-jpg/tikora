import { BiometricAuth } from "@aparajita/capacitor-biometric-auth";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";

const STORAGE_KEY = "tikora.device-auth.enabled";

export function initTikoraDeviceAuth(client) {
  if (!client || window.__tikoraDeviceAuthInitialized || !Capacitor.isNativePlatform()) return;
  window.__tikoraDeviceAuthInitialized = true;
  let promptActive = false;
  let signedIn = false;

  const enabled = () => {
    try { return localStorage.getItem(STORAGE_KEY) === "1"; } catch { return false; }
  };

  async function authenticate(reason = "TIKORA hesabını aç") {
    if (promptActive || !enabled() || !signedIn) return true;
    promptActive = true;
    try {
      await BiometricAuth.authenticate({
        reason,
        allowDeviceCredential: true,
        cancelTitle: "İptal",
        androidTitle: "TIKORA güvenliği",
        androidSubtitle: "Parmak izi, yüz veya telefon kilidiyle doğrula",
        androidConfirmationRequired: false
      });
      return true;
    } catch (error) {
      console.warn("TIKORA cihaz doğrulaması tamamlanmadı:", error);
      try { await client.auth.signOut({ scope: "local" }); } catch {}
      window.location.reload();
      return false;
    } finally {
      promptActive = false;
    }
  }

  async function refreshUser() {
    try {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      signedIn = !!data?.session?.user;
      return signedIn;
    } catch (error) {
      console.warn("TIKORA cihaz oturumu kontrol edilemedi:", error);
      signedIn = false;
      return false;
    }
  }

  async function renderSetting() {
    const root = document.getElementById("settingsHub");
    if (!root || root.querySelector("[data-tikora-device-auth]")) return;
    const group = document.createElement("section");
    group.className = "settingsGroup";
    group.dataset.tikoraDeviceAuth = "1";
    const heading = document.createElement("h3");
    heading.textContent = "Cihaz güvenliği";
    const row = document.createElement("div");
    row.className = "settingsRow";
    row.style.display = "flex";
    row.style.alignItems = "center";
    row.style.justifyContent = "space-between";
    row.style.gap = "12px";
    const copy = document.createElement("span");
    copy.className = "settingsRowText";
    const title = document.createElement("b");
    title.textContent = "Parmak izi, yüz veya telefon kilidi";
    const detail = document.createElement("small");
    detail.textContent = "TIKORA tekrar açıldığında cihaz doğrulaması ister.";
    copy.append(title, detail);
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = enabled();
    toggle.setAttribute("aria-label", "Cihaz doğrulamasını etkinleştir");
    toggle.addEventListener("change", async () => {
      toggle.disabled = true;
      if (!toggle.checked) {
        try { localStorage.removeItem(STORAGE_KEY); } catch {}
        detail.textContent = "Cihaz doğrulaması kapatıldı.";
        toggle.disabled = false;
        return;
      }
      try {
        const info = await BiometricAuth.checkBiometry();
        if (!info.isAvailable && !info.deviceIsSecure) {
          throw new Error("Telefonda kayıtlı parmak izi, yüz veya ekran kilidi bulunamadı.");
        }
        await BiometricAuth.authenticate({
          reason: "TIKORA cihaz doğrulamasını etkinleştir",
          allowDeviceCredential: true,
          cancelTitle: "İptal",
          androidTitle: "TIKORA güvenliği",
          androidSubtitle: "Cihaz kilidini doğrula",
          androidConfirmationRequired: false
        });
        localStorage.setItem(STORAGE_KEY, "1");
        detail.textContent = "Cihaz doğrulaması etkin.";
      } catch (error) {
        toggle.checked = false;
        detail.textContent = error?.message || "Doğrulama etkinleştirilemedi.";
      } finally {
        toggle.disabled = false;
      }
    });
    row.append(copy, toggle);
    group.append(heading, row);
    root.appendChild(group);
  }

  const observer = new MutationObserver(() => renderSetting());
  observer.observe(document.body, { childList: true, subtree: true });
  renderSetting();

  client.auth.onAuthStateChange((_event, session) => {
    signedIn = !!session?.user;
  });

  App.addListener("appStateChange", async ({ isActive }) => {
    if (!isActive || !enabled() || promptActive) return;
    if (await refreshUser()) await authenticate();
  }).catch(error => console.warn("TIKORA cihaz kilidi dinleyicisi başlatılamadı:", error));

  refreshUser().then(async hasSession => {
    if (hasSession && enabled()) await authenticate();
  });
}
