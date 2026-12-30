import { AdMob, AdmobConsentStatus, BannerAdSize, BannerAdPosition } from "@capacitor-community/admob";
import { Capacitor } from "@capacitor/core";

const ADMOB = Object.freeze({
  appId: "ca-app-pub-9350658714765757~5359460151",
  bannerId: "ca-app-pub-9350658714765757/3923793828",
  interstitialId: "ca-app-pub-9350658714765757/3596490762"
});

let initialized = false;
let initialization = null;
let bannerVisible = false;
let interstitialReady = false;
let completedReels = 0;
let adFreeEntitlement = false;
window.addEventListener('tikora:adfree', event => { adFreeEntitlement = event?.detail?.active === true; if (adFreeEntitlement) { if (bannerVisible) AdMob.hideBanner().catch(()=>{}); bannerVisible=false; clearBannerSpace(); } });

export async function initializeTikoraAds() {
  if (!Capacitor.isNativePlatform()) return false;
  if (initialized) return true;
  if (initialization) return initialization;

  initialization = (async () => {
    try {
      let consent = await AdMob.requestConsentInfo();
      if (consent.isConsentFormAvailable && consent.status === AdmobConsentStatus.REQUIRED) {
        consent = await AdMob.showConsentForm();
      }
      if (!consent.canRequestAds) {
        console.info("TIKORA reklamları kullanıcı izni tamamlanana kadar beklemede.");
        return false;
      }

      await AdMob.initialize();
      initialized = true;
      await prepareInterstitial();
      const initialScreen = document.querySelector(".screen:not([hidden])")?.id || "home";
      await updateTikoraAdsForScreen(initialScreen);
      return true;
    } catch (error) {
      console.warn("TIKORA AdMob başlatılamadı:", error);
      return false;
    } finally {
      initialization = null;
    }
  })();

  return initialization;
}

async function prepareInterstitial() {
  if (!initialized || interstitialReady) return;
  try {
    await AdMob.prepareInterstitial({ adId: ADMOB.interstitialId, isTesting: false });
    interstitialReady = true;
  } catch (error) {
    interstitialReady = false;
    console.warn("TIKORA geçiş reklamı hazırlanamadı:", error);
  }
}

function clearBannerSpace() {
  document.body.classList.remove("tikora-ad-banner-visible");
  document.documentElement.style.removeProperty("--tikora-ad-banner-height");
}

export async function updateTikoraAdsForScreen(screen) {
  if (!Capacitor.isNativePlatform()) return;
  // Retry consent/AdMob startup when a previous attempt could not request ads.
  // This keeps a temporary consent/network failure from disabling ads until the next login.
  if (!initialized) {
    const ready = await initializeTikoraAds();
    if (!ready) return;
  }
  if (adFreeEntitlement) { if (bannerVisible) { try { await AdMob.hideBanner(); } catch (_) {} bannerVisible=false; } clearBannerSpace(); return; }

  // Keep a banner visible across the three main content surfaces.
  const shouldShowBanner = screen === "home" || screen === "reels" || screen === "tikoraPlay";
  if (!shouldShowBanner) {
    if (bannerVisible) {
      try {
        await AdMob.hideBanner();
      } catch (error) {
        console.warn("Banner kapatılamadı:", error);
      }
      bannerVisible = false;
    }
    clearBannerSpace();
    return;
  }

  if (bannerVisible) return;

  try {
    let height = 50;
    try {
      const size = await AdMob.getAdaptiveBannerSize();
      if (Number.isFinite(Number(size?.height)) && Number(size.height) > 0) {
        height = Math.ceil(Number(size.height));
      }
    } catch (sizeError) {
      console.warn("Adaptif reklam yüksekliği alınamadı; güvenli varsayılan kullanılacak.", sizeError);
    }

    await AdMob.showBanner({
      adId: ADMOB.bannerId,
      adSize: BannerAdSize.ADAPTIVE_BANNER,
      position: BannerAdPosition.BOTTOM_CENTER,
      margin: 0,
      isTesting: false
    });

    document.documentElement.style.setProperty("--tikora-ad-banner-height", `${height}px`);
    document.body.classList.add("tikora-ad-banner-visible");
    bannerVisible = true;
  } catch (error) {
    bannerVisible = false;
    clearBannerSpace();
    console.warn("TIKORA banner reklamı yüklenemedi:", error);
  }
}

export async function onTikoraReelCompleted() {
  if (!Capacitor.isNativePlatform() || !initialized || adFreeEntitlement) return;
  completedReels += 1;
  if (completedReels % 6 !== 0) return;

  try {
    if (!interstitialReady) await prepareInterstitial();
    if (!interstitialReady) return;
    await AdMob.showInterstitial();
    interstitialReady = false;
    await prepareInterstitial();
  } catch (error) {
    interstitialReady = false;
    console.warn("TIKORA geçiş reklamı gösterilemedi:", error);
  }
}

export const TIKORA_ADMOB_APP_ID = ADMOB.appId;
