// TIKORA Reels enhancement: viewport-based, muted autoplay.
// Additive module: does not modify app state, database records, or existing player controls.
(() => {
  "use strict";
  const feed = document.getElementById("videoFeed");
  const screen = document.getElementById("reels");
  if (!feed || !screen || !("IntersectionObserver" in window)) return;

  const players = new WeakSet();
  let activeVideo = null;

  const pauseActive = () => {
    if (activeVideo) {
      activeVideo.pause();
      activeVideo = null;
    }
  };

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const video = entry.target;
      if (entry.isIntersecting && entry.intersectionRatio >= 0.65 &&
          !screen.hidden && document.visibilityState === "visible") {
        if (activeVideo && activeVideo !== video) activeVideo.pause();
        activeVideo = video;
        // Muted playback is required by mobile browser autoplay policies.
        video.muted = true;
        const result = video.play();
        if (result && typeof result.catch === "function") result.catch(() => {});
      } else {
        video.pause();
        if (activeVideo === video) activeVideo = null;
      }
    }
  }, { threshold: [0, 0.65, 1] });

  const register = (root = feed) => {
    root.querySelectorAll("video").forEach((video) => {
      if (players.has(video)) return;
      players.add(video);
      video.setAttribute("playsinline", "");
      observer.observe(video);
    });
  };

  const mutationObserver = new MutationObserver(() => register());
  mutationObserver.observe(feed, { childList: true, subtree: true });
  register();

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") pauseActive();
    else if (!screen.hidden) register();
  });

  const screenObserver = new MutationObserver(() => {
    if (screen.hidden) pauseActive();
    else register();
  });
  screenObserver.observe(screen, { attributes: true, attributeFilter: ["hidden"] });

  window.addEventListener("pagehide", () => {
    pauseActive();
    observer.disconnect();
    mutationObserver.disconnect();
    screenObserver.disconnect();
  }, { once: true });
})();
