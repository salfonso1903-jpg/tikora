import { Capacitor } from "@capacitor/core";

const $ai = (id) => document.getElementById(id);

export function initTikoraAssistant(client) {
  const dialog = $ai("aiAssistantDialog");
  const openButton = $ai("aiAssistantBtn");
  const closeButton = $ai("aiAssistantClose");
  const form = $ai("aiAssistantForm");
  const prompt = $ai("aiAssistantPrompt");
  const messages = $ai("aiAssistantMessages");
  const sendButton = $ai("aiAssistantSend");
  const status = $ai("aiAssistantStatus");
  if (!client || !dialog || !openButton || !form || !prompt || !messages || !sendButton || !status) return;

  const history = [];
  const addMessage = (role, content) => {
    const item = document.createElement("div");
    item.className = "aiMessage " + (role === "user" ? "aiMessageUser" : "aiMessageAssistant");
    item.textContent = content;
    messages.append(item);
    messages.scrollTop = messages.scrollHeight;
  };

  openButton.addEventListener("click", async () => {
    const { data, error } = await client.auth.getSession();
    if (error || !data?.session) {
      status.textContent = "Yapay zekâ asistanını kullanmak için önce hesabına giriş yap.";
      return;
    }
    if (typeof dialog.showModal === "function" && !dialog.open) dialog.showModal();
    prompt.focus();
  });
  closeButton?.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = prompt.value.trim();
    if (!text || sendButton.disabled) return;
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError || !sessionData?.session) {
      status.textContent = "Oturumun sona ermiş. Yeniden giriş yap.";
      return;
    }

    addMessage("user", text);
    history.push({ role: "user", content: text });
    prompt.value = "";
    sendButton.disabled = true;
    status.textContent = "TIKORA AI yanıt hazırlıyor…";
    const waiting = document.createElement("div");
    waiting.className = "aiMessage aiMessageAssistant";
    waiting.textContent = "Düşünüyor…";
    messages.append(waiting);
    messages.scrollTop = messages.scrollHeight;

    try {
      const result = await client.functions.invoke("tikora-ai", {
        body: { messages: history.slice(-12) }
      });
      waiting.remove();
      if (result.error || !result.data?.reply) {
        const detail = result.data?.error || result.error?.message || "Bilinmeyen bir hata";
        throw new Error(detail);
      }
      history.push({ role: "assistant", content: result.data.reply });
      addMessage("assistant", result.data.reply);
      status.textContent = "Yanıt hazır. Önemli bilgileri paylaşmadan önce kontrol et.";
    } catch (error) {
      waiting.remove();
      const detail = String(error?.message || "Bağlantı kurulamadı");
      addMessage("assistant", "Şu anda yanıt veremiyorum. " + detail);
      status.textContent = "Asistan servisi hazır değil veya bağlantı kurulamadı.";
    } finally {
      sendButton.disabled = false;
      prompt.focus();
    }
  });
}
