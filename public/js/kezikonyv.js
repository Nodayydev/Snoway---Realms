(function () {
  "use strict";
  const statusEl = document.getElementById("handbookStatus");
  const rulesSec = document.getElementById("rulesSection");
  const rulesTitle = document.getElementById("rulesTitle");
  const rulesFeed = document.getElementById("rulesFeed");
  const infoSec = document.getElementById("infoSection");
  const infoTitle = document.getElementById("infoTitle");
  const infoFeed = document.getElementById("infoFeed");

  function renderEntries(container, items) {
    container.innerHTML = "";
    if (!items || !items.length) {
      const p = document.createElement("p");
      p.textContent = "Jelenleg nincs megjeleníthető bejegyzés ebben a csatornában.";
      container.appendChild(p);
      return;
    }
    for (const item of items) {
      const card = document.createElement("article");
      card.className = "mini-card";
      card.style.marginBottom = "14px";
      if (item.title) {
        const h3 = document.createElement("h3");
        h3.textContent = item.title;
        card.appendChild(h3);
      }
      const body = document.createElement("p");
      body.style.whiteSpace = "pre-line";
      body.textContent = item.body || item.rawBody || "";
      card.appendChild(body);
      container.appendChild(card);
    }
  }

  async function loadHandbook() {
    try {
      const res = await fetch("/api/content/handbook", { headers: { Accept: "application/json" } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Hiba a betöltéskor");
      if (!data.configured) {
        statusEl.textContent = "A Discord kézikönyv csatornák még nincsenek beállítva a szerveren.";
        return;
      }
      statusEl.textContent = "Frissítve a hivatalos Discord csatornák alapján.";
      if (Array.isArray(data.rules) && data.rules.length) {
        rulesTitle.textContent = `#${data.rulesChannelName || "szabályzat"}`;
        renderEntries(rulesFeed, data.rules);
        rulesSec.hidden = false;
      }
      if (Array.isArray(data.info) && data.info.length) {
        infoTitle.textContent = `#${data.infoChannelName || "információk"}`;
        renderEntries(infoFeed, data.info);
        infoSec.hidden = false;
      }
      if ((!data.rules || !data.rules.length) && (!data.info || !data.info.length) && Array.isArray(data.items)) {
        rulesTitle.textContent = `#${data.channelName || "kézikönyv"}`;
        renderEntries(rulesFeed, data.items);
        rulesSec.hidden = false;
      }
    } catch (err) {
      statusEl.textContent = err.message || "Nem sikerült betölteni a kézikönyvet.";
    }
  }

  loadHandbook();
})();
