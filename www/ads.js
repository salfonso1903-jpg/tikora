import { AdMob, AdmobConsentStatus, BannerAdSize, BannerAdPosition } from "@capacitor-community/admob";
import { Capacitor } from "@capacitor/core";

const ADMOB = Object.freeze({
  appId: "ca-app-pub-9350658714765757~5359460151",
  bannerId: "ca-app-pub-9350658714765757/8661692176",
  interstitialId: "ca-app-pub-9350658714765757/8557750399"
});

let initialized = false;
let initialization = null;
let bannerVisible = false;
let interstitialReady = false;
let completedReels = 0;
let lastScreen = "";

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
      if (!consent.canRequestAds) return false;
      await AdMob.initialize();
      initialized = true;
      await prepareInterstitial();
      await updateTikoraAdsForScreen(document.querySelector(".screen:not([hidden])")?.id || "home");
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

export async function updateTikoraAdsForScreen(screen) {
  if (!Capacitor.isNativePlatform()) return;
  lastScreen = screen;
  // A first consent/network attempt can fail or finish before the Home screen is ready.
  // Retry initialization on the next eligible screen instead of silently giving up.
  if (!initialized) {
    const ready = await initializeTikoraAds();
    if (!ready || !initialized) return;
  }
  const shouldShowBanner = screen === "home" || screen === "reels";
  if (!shouldShowBanner) {
    if (bannerVisible) {
      try { await AdMob.hideBanner(); } catch (error) { console.warn("Banner kapatılamadı:", error); }
      bannerVisible = false;
      document.body.classList.remove("tikora-ad-banner-visible");
    }
    return;
  }
  if (bannerVisible) return;
  try {
    await AdMob.showBanner({
      adId: ADMOB.bannerId,
      adSize: BannerAdSize.ADAPTIVE_BANNER,
      position: BannerAdPosition.BOTTOM_CENTER,
      margin: 72,
      isTesting: false
    });
    bannerVisible = true;
    document.body.classList.add("tikora-ad-banner-visible");
  } catch (error) {
    console.warn("TIKORA banner reklamı yüklenemedi:", error);
  }
}

export async function onTikoraReelCompleted() {
  if (!Capacitor.isNativePlatform() || !initialized) return;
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
