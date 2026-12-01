// TIKORA Communities: authenticated community directory and membership actions.
const SCREEN_ID = "tkp-groups";
let runtime = null;
let bound = false;
const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
}[ch]));

function ensureScreen() {
  const app = document.getElementById("app");
  if (!app) return false;
  if (!document.getElementById(SCREEN_ID)) {
    const section = document.createElement("section");
    section.id = SCREEN_ID;
    section.className = "screen";
    section.hidden = true;
    section.innerHTML = `
      <div class="tkp-head">
        <div><h2>Topluluk ve gruplar</h2><div class="tkp-muted">Toplulukları keşfet, katıl veya kendi grubunu oluştur</div></div>
        <button class="tkp-action" id="tkp-groups-refresh" type="button">Yenile</button>
      </div>
      <div class="tkp-card">
        <h3>Yeni topluluk oluştur</h3>
        <form id="tkp-group-form">
          <label class="tkp-muted" for="tkp-group-name">Topluluk adı</label>
          <input id="tkp-group-name" maxlength="48" minlength="3" required placeholder="Örn. Oyun severler">
          <label class="tkp-muted" for="tkp-group-description">Açıklama</label>
          <textarea id="tkp-group-description" maxlength="280" rows="3" placeholder="Topluluğunu kısaca tanıt"></textarea>
          <button class="tkp-action" id="tkp-group-create" type="submit">Topluluk oluştur</button>
          <p class="tkp-muted" id="tkp-group-message" role="status"></p>
        </form>
      </div>
      <div id="tkp-groups-list"><p class="tkp-muted">Topluluklar yükleniyor…</p></div>`;
    app.appendChild(section);
  }
  return true;
}

function setMessage(message, isError = false) {
  const target = document.getElementById("tkp-group-message");
  if (target) {
    target.textContent = message;
    target.style.color = isError ? "#b42318" : "#26734d";
  }
}

async function loadGroups() {
  const list = document.getElementById("tkp-groups-list");
  if (!runtime?.client || !runtime?.user || !list) return;
  list.innerHTML = '<p class="tkp-muted">Topluluklar yükleniyor…</p>';
  try {
    const client = runtime.client;
    const userId = runtime.user.id;
    const [groupsResult, membershipsResult] = await Promise.all([
      client.from("communities").select("id,name,description,owner_id,created_at").order("created_at", { ascending: false }).limit(100),
      client.from("community_members").select("community_id,role").eq("user_id", userId)
    ]);
    if (groupsResult.error) throw groupsResult.error;
    if (membershipsResult.error) throw membershipsResult.error;
    const memberships = new Map((membershipsResult.data || []).map(row => [row.community_id, row.role]));
    const groups = groupsResult.data || [];
    if (!groups.length) {
      list.innerHTML = '<div class="tkp-card"><b>Henüz topluluk yok.</b><p class="tkp-muted">İlk topluluğu sen oluşturabilirsin.</p></div>';
      return;
    }
    list.innerHTML = '<div class="tkp-card"><h3>Toplulukları keşfet</h3>' + groups.map(group => {
      const role = memberships.get(group.id);
      const action = role === "owner"
        ? '<span class="tkp-muted">Kurucususun</span>'
        : role
          ? '<button class="tkp-secondary" type="button" data-group-leave="' + esc(group.id) + '">Ayrıl</button>'
          : '<button class="tkp-action" type="button" data-group-join="' + esc(group.id) + '">Katıl</button>';
      return '<article class="tkp-group-row"><div class="tkp-group-copy"><b>' + esc(group.name) + '</b><p class="tkp-muted">' + esc(group.description || "Açıklama eklenmemiş") + '</p></div><div class="tkp-group-action">' + action + '</div></article>';
    }).join("") + '</div>';
  } catch (error) {
    console.warn("Topluluklar yüklenemedi:", error);
    list.innerHTML = '<div class="tkp-card"><b>Topluluklar yüklenemedi.</b><p class="tkp-muted">' + esc(error?.message || "Veritabanı bağlantısını kontrol et.") + '</p><p class="tkp-muted">Supabase SQL Editor bölümünde 20261201_communities.sql migrasyonunun uygulanmış olması gerekir.</p></div>';
  }
}

async function createGroup(event) {
  event.preventDefault();
  const nameInput = document.getElementById("tkp-group-name");
  const descriptionInput = document.getElementById("tkp-group-description");
  const button = document.getElementById("tkp-group-create");
  const name = nameInput?.value.trim() || "";
  const description = descriptionInput?.value.trim() || "";
  if (name.length < 3 || name.length > 48) {
    setMessage("Topluluk adı 3–48 karakter olmalı.", true);
    return;
  }
  if (button) button.disabled = true;
  setMessage("Topluluk oluşturuluyor…");
  try {
    const { error } = await runtime.client.from("communities").insert({
      owner_id: runtime.user.id, name, description
    });
    if (error) throw error;
    if (nameInput) nameInput.value = "";
    if (descriptionInput) descriptionInput.value = "";
    setMessage("Topluluk oluşturuldu. Kurucu üyeliğin otomatik eklendi.");
    await loadGroups();
  } catch (error) {
    console.warn("Topluluk oluşturulamadı:", error);
    setMessage(error?.message || "Topluluk oluşturulamadı. Veritabanı kurulumunu kontrol et.", true);
  } finally {
    if (button) button.disabled = false;
  }
}

async function membershipAction(groupId, action) {
  if (!runtime?.client || !runtime?.user || !groupId) return;
  try {
    const query = action === "join"
      ? runtime.client.from("community_members").insert({ community_id: groupId, user_id: runtime.user.id, role: "member" })
      : runtime.client.from("community_members").delete().eq("community_id", groupId).eq("user_id", runtime.user.id).eq("role", "member");
    const { error } = await query;
    if (error) throw error;
    await loadGroups();
  } catch (error) {
    console.warn("Topluluk üyeliği güncellenemedi:", error);
    setMessage(error?.message || "İşlem tamamlanamadı.", true);
  }
}

export function initCommunityGroups(nextRuntime) {
  if (!nextRuntime?.client || !nextRuntime?.user) return;
  runtime = nextRuntime;
  if (!ensureScreen()) return;
  if (!bound) {
    bound = true;
    document.addEventListener("submit", event => {
      if (event.target?.id === "tkp-group-form") createGroup(event);
    });
    document.addEventListener("click", event => {
      const join = event.target.closest("[data-group-join]");
      const leave = event.target.closest("[data-group-leave]");
      if (join) membershipAction(join.dataset.groupJoin, "join");
      if (leave) membershipAction(leave.dataset.groupLeave, "leave");
      if (event.target.closest("#tkp-groups-refresh")) loadGroups();
      if (event.target.closest("[data-open-groups]")) {
        runtime?.showScreen?.(SCREEN_ID);
        loadGroups();
      }
    });
  }
}
