const $analytics = (id) => document.getElementById(id);

function analyticsPeriodStart(period) {
  if (period === "all") return null;
  const days = Number(period);
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString();
}

function analyticsCountQuery(client, table, column, userId, since) {
  let query = client.from(table).select("id", { count: "exact", head: true }).eq(column, userId);
  if (since) query = query.gte("created_at", since);
  return query;
}

export function initTikoraCreatorAnalytics(client) {
  if (!client || document.getElementById("creatorAnalyticsDialog")) return;

  const dialog = document.createElement("dialog");
  dialog.id = "creatorAnalyticsDialog";
  dialog.className = "creatorAnalyticsDialog";
  dialog.setAttribute("aria-labelledby", "creatorAnalyticsTitle");
  dialog.innerHTML = `
    <div class="creatorAnalyticsHeader">
      <div><span class="creatorAnalyticsEyebrow">TIKORA CREATOR</span><h2 id="creatorAnalyticsTitle">İçerik istatistikleri</h2></div>
      <button type="button" class="creatorAnalyticsClose" data-analytics-close aria-label="Kapat">×</button>
    </div>
    <div class="creatorAnalyticsToolbar">
      <label for="creatorAnalyticsPeriod">Dönem</label>
      <select id="creatorAnalyticsPeriod">
        <option value="7">Son 7 gün</option>
        <option value="30" selected>Son 30 gün</option>
        <option value="90">Son 90 gün</option>
        <option value="all">Tüm zamanlar</option>
      </select>
    </div>
    <p id="creatorAnalyticsStatus" class="creatorAnalyticsStatus" role="status" aria-live="polite">İstatistikler yükleniyor…</p>
    <div id="creatorAnalyticsContent" class="creatorAnalyticsContent"></div>
    <p class="creatorAnalyticsFootnote">İstatistikler TIKORA'da kayıtlı gönderi, beğeni, yorum ve takip verilerinden hesaplanır. Gönderi görüntülenme sayısı şu anda ölçülmediği için gösterilmez.</p>
  `;
  document.body.appendChild(dialog);

  const close = () => dialog.close();
  dialog.querySelector("[data-analytics-close]").addEventListener("click", close);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) close(); });
  dialog.addEventListener("close", () => {
    const openButton = document.getElementById("creatorAnalyticsBtn");
    openButton?.focus();
  });

  const content = $analytics("creatorAnalyticsContent");
  const status = $analytics("creatorAnalyticsStatus");
  const period = $analytics("creatorAnalyticsPeriod");
  let requestId = 0;

  const makeMetric = (label, value, detail) => {
    const card = document.createElement("article");
    card.className = "creatorAnalyticsMetric";
    const title = document.createElement("span");
    title.textContent = label;
    const number = document.createElement("strong");
    number.textContent = Number(value || 0).toLocaleString("tr-TR");
    const note = document.createElement("small");
    note.textContent = detail;
    card.append(title, number, note);
    return card;
  };

  async function loadAnalytics() {
    const currentRequest = ++requestId;
    const signedIn = await client.auth.getUser();
    const userId = signedIn.data?.user?.id;
    if (signedIn.error || !userId) {
      status.textContent = "İstatistikleri görmek için yeniden giriş yap.";
      content.replaceChildren();
      return;
    }

    const since = analyticsPeriodStart(period.value);
    status.textContent = "İstatistikler hesaplanıyor…";
    content.replaceChildren();

    const postQuery = analyticsCountQuery(client, "posts", "user_id", userId, since);
    const followerQuery = analyticsCountQuery(client, "follows", "following_id", userId, since);
    const likeQuery = client.from("likes").select("id,posts!inner(user_id)", { count: "exact", head: true }).eq("posts.user_id", userId);
    const commentQuery = client.from("comments").select("id,posts!inner(user_id)", { count: "exact", head: true }).eq("posts.user_id", userId);
    if (since) {
      likeQuery.gte("created_at", since);
      commentQuery.gte("created_at", since);
    }

    const [postsResult, followersResult, likesResult, commentsResult, recentPostsResult] = await Promise.all([
      postQuery, followerQuery, likeQuery, commentQuery,
      client.from("posts").select("id,caption,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(5)
    ]);

    if (currentRequest !== requestId) return;
    const failed = [postsResult, followersResult, likesResult, commentsResult, recentPostsResult].find(result => result.error);
    if (failed) {
      status.textContent = "İstatistikler tamamen yüklenemedi. Bağlantını kontrol edip tekrar dene.";
      const detail = document.createElement("small");
      detail.className = "creatorAnalyticsError";
      detail.textContent = failed.error?.message || "Bilinmeyen veri erişim hatası";
      content.appendChild(detail);
      return;
    }

    const metrics = document.createElement("div");
    metrics.className = "creatorAnalyticsMetrics";
    metrics.append(
      makeMetric("Gönderi", postsResult.count, "Seçilen dönemde"),
      makeMetric("Yeni takipçi", followersResult.count, "Seçilen dönemde"),
      makeMetric("Alınan beğeni", likesResult.count, "Kendi gönderilerinde"),
      makeMetric("Alınan yorum", commentsResult.count, "Kendi gönderilerinde")
    );
    content.appendChild(metrics);

    const heading = document.createElement("h3");
    heading.className = "creatorAnalyticsSectionTitle";
    heading.textContent = "Son gönderilerin";
    content.appendChild(heading);

    const rows = recentPostsResult.data || [];
    if (!rows.length) {
      const empty = document.createElement("p");
      empty.className = "creatorAnalyticsEmpty";
      empty.textContent = "Henüz paylaşımın bulunmuyor.";
      content.appendChild(empty);
    } else {
      const list = document.createElement("div");
      list.className = "creatorAnalyticsPostList";
      const postStats = await Promise.all(rows.map(async post => {
        const likes = client.from("likes").select("id", { count: "exact", head: true }).eq("post_id", post.id);
        const comments = client.from("comments").select("id", { count: "exact", head: true }).eq("post_id", post.id);
        if (since) {
          likes.gte("created_at", since);
          comments.gte("created_at", since);
        }
        const [likeResult, commentResult] = await Promise.all([likes, comments]);
        return { post, likes: likeResult.count || 0, comments: commentResult.count || 0, error: likeResult.error || commentResult.error };
      }));
      if (currentRequest !== requestId) return;
      postStats.forEach(item => {
        const row = document.createElement("article");
        row.className = "creatorAnalyticsPost";
        const caption = document.createElement("p");
        caption.textContent = (item.post.caption || "Açıklamasız gönderi").slice(0, 100);
        const date = document.createElement("time");
        date.dateTime = item.post.created_at;
        date.textContent = new Date(item.post.created_at).toLocaleDateString("tr-TR");
        const engagement = document.createElement("span");
        engagement.textContent = item.error ? "Etkileşim alınamadı" : "♥ " + item.likes.toLocaleString("tr-TR") + "　◯ " + item.comments.toLocaleString("tr-TR");
        row.append(caption, date, engagement);
        list.appendChild(row);
      });
      content.appendChild(list);
    }

    status.textContent = "İstatistikler güncel.";
  }

  period.addEventListener("change", () => loadAnalytics().catch(error => {
    console.error("TIKORA içerik istatistikleri yüklenemedi:", error);
    status.textContent = "İstatistikler yüklenirken beklenmeyen bir hata oluştu.";
  }));

  document.addEventListener("click", event => {
    const button = event.target.closest("#creatorAnalyticsBtn");
    if (!button) return;
    event.preventDefault();
    if (!dialog.open) dialog.showModal();
    loadAnalytics().catch(error => {
      console.error("TIKORA içerik istatistikleri yüklenemedi:", error);
      status.textContent = "İstatistikler yüklenirken beklenmeyen bir hata oluştu.";
    });
  });

  const profileRoot = document.getElementById("myProfile");
  if (profileRoot) {
    const addButton = () => {
      const actions = profileRoot.querySelector(".profileActionButtons");
      if (!actions || actions.querySelector("#creatorAnalyticsBtn")) return;
      const button = document.createElement("button");
      button.id = "creatorAnalyticsBtn";
      button.type = "button";
      button.className = "creatorAnalyticsLaunch";
      button.textContent = "▥ İstatistikler";
      button.setAttribute("aria-haspopup", "dialog");
      actions.appendChild(button);
    };
    new MutationObserver(addButton).observe(profileRoot, { childList: true, subtree: true });
    addButton();
  }
}
