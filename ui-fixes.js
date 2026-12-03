// Snoway Realms – átmeneti frontend javítások
// Betöltés: a server.js beszúrja ezt a fájlt a <head/> végére.
(() => {
  "use strict";

  function addStyles() {
    if (document.getElementById("snoway-ui-fixes")) return;

    const style = document.createElement("style");
    style.id = "snoway-ui-fixes";
    style.textContent = `
      /* A bal oldali menügomb legyen puszta három vízszintes vonal. */
      .menu-toggle,
      button.menu-toggle {
        background: transparent !important;
        border: 0 !important;
        border-radius: 0 !important;
        box-shadow: none !important;
        width: 44px !important;
        height: 44px !important;
        padding: 10px !important;
      }

      .menu-toggle svg,
      button.menu-toggle svg {
        width: 24px !important;
        height: 24px !important;
        stroke-width: 2.25 !important;
      }

      /* A login gomb legyen SVG felhasználóikon. */
      .phone-login svg,
      button.phone-login svg {
        display: block;
      }

      /* Ne mutasson kör alakú buborékot a menü vagy a login gomb körül. */
      .phone-login,
      button.phone-login {
        background: transparent !important;
        border: 0 !important;
        box-shadow: none !important;
        border-radius: 0 !important;
        padding: 8px !important;
      }

      /* MOTD olvasható megjelenítése. */
      .motd {
        white-space: pre-wrap;
      }
    `;
    document.head.appendChild(style);
  }

  function decodeMotdText(value) {
    if (typeof value !== "string") return "";

    const textarea = document.createElement("textarea");
    textarea.innerHTML = value;
    let text = textarea.value;

    // Minecraft-színkódok és HTML-entitások eltávolítása/tisztítása.
    text = text
      .replace(/&(?:amp|gt|lt|quot|apos|#0*38|#x0*26);/gi, (match) => {
        const lower = match.toLowerCase();
        if (lower === "&amp;" || lower === "&#38;" || lower === "&#x26;") return "&";
        if (lower === "&gt;" || lower === "&#62;" || lower === "&#x3e;") return ">";
        if (lower === "&lt;" || lower === "&#60;" || lower === "&#x3c;") return "<";
        if (lower === "&quot;") return '"';
        if (lower === "&apos;") return "'";
        return "";
      })
      .replace(/[§&][0-9A-FK-OR]/gi, "")
      .replace(/\\u003[eE]/g, ">")
      .replace(/\\u003[cC]/g, "<")
      .replace(/\s+/g, " ")
      .trim();

    return text;
  }

  function replaceEmojiIcon(button, ariaLabel) {
    if (!button) return;

    button.setAttribute("aria-label", ariaLabel);
    button.setAttribute("title", ariaLabel);

    // Csak a szöveges emoji felhasználójeleket cseréli SVG-re.
    const textOnly = Array.from(button.childNodes).every((node) =>
      node.nodeType === Node.TEXT_NODE
    );

    if (textOnly) {
      button.textContent = "";
    } else if (button.querySelector("span") && !button.querySelector("svg")) {
      button.innerHTML = "";
    }

    if (!button.querySelector("svg")) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("width", "22");
      svg.setAttribute("height", "22");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "2");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      svg.innerHTML = `
        <path d="M20 21a8 8 0 0 0-16 0"></path>
        <circle cx="12" cy="7" r="4"></circle>
      `;
      button.appendChild(svg);
    }
  }

  function replaceMenuEmojiAndLayout() {
    const menuButtons = document.querySelectorAll(".menu-toggle, [aria-label*='Menü']");

    menuButtons.forEach((button) => {
      const svg = button.querySelector("svg");
      if (!svg) {
        const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        icon.setAttribute("width", "24");
        icon.setAttribute("height", "24");
        icon.setAttribute("viewBox", "0 0 24 24");
        icon.setAttribute("fill", "none");
        icon.setAttribute("stroke", "currentColor");
        icon.setAttribute("stroke-width", "2");
        icon.setAttribute("stroke-linecap", "round");
        icon.setAttribute("aria-hidden", "true");
        icon.innerHTML = `
          <path d="M4 6h16"></path>
          <path d="M4 12h16"></path>
          <path d="M4 18h16"></path>
        `;
        button.textContent = "";
        button.appendChild(icon);
      }

      button.addEventListener("click", () => {
        const drawer = document.querySelector(".nav-drawer");
        const scrim = document.querySelector(".nav-scrim");
        if (!drawer) return;

        const open = !drawer.classList.contains("open");
        drawer.classList.toggle("open", open);
        drawer.setAttribute("aria-hidden", String(!open));
        scrim?.classList.toggle("open", open);
        button.setAttribute("aria-expanded", String(open));
        button.setAttribute("aria-label", open ? "Menü bezárása" : "Menü megnyitása");
      });
    });
  }

  function cleanVisibleMotd() {
    document.querySelectorAll(".motd").forEach((element) => {
      const cleaned = decodeMotdText(element.textContent);
      if (cleaned) element.textContent = cleaned;
    });
  }

  function bindLoginForm() {
    const loginForm = document.querySelector(".desk-side form") ||
      document.querySelector("form.desk-card") ||
      document.querySelector("form");

    if (!loginForm || loginForm.dataset.snowayApiBound === "true") return;
    loginForm.dataset.snowayApiBound = "true";

    loginForm.addEventListener("submit", async (event) => {
      event.preventEvent?.();
      event.preventDefault();

      const inputs = loginForm.querySelectorAll("input");
      const username = (inputs[0]?.value || "").trim();
      const password = inputs[1]?.value || "";

      let errorElement = loginForm.querySelector(".desk-error");

      try {
        const response = await fetch("/api/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, password }),
        });

        const data = await response.json();
        if (!response.ok || !data.ok) {
          throw new Error(data.error || "A belépés sikertelen.");
        }

        window.dispatchEvent(new CustomEvent("snoway:login", { detail: data.player }));

        if (errorElement) errorElement.remove();
        loginForm.innerHTML = `
          <p class="desk-kicker">Fiók</p>
          <div class="desk-who">
            <span class="desk-avatar">${String(data.player.name || username).slice(0, 1).toUpperCase()}</span>
            <span><strong>${String(data.player.name || username)}</strong></span>
          </div>
        `;
      } catch (error) {
        if (!errorElement) {
          errorElement = document.createElement("p");
          errorElement.className = "desk-error";
          loginForm.appendChild(errorElement);
        }
        errorElement.textContent = error.message || "A belépés sikertelen.";
      }
    });
  }

  function run() {
    addStyles();

    replaceMenuEmojiAndLayout();

    replaceEmojiIcon(document.querySelector(".phone-login"), "Belépés");

    cleanVisibleMotd();
    bindLoginForm();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run, { once: true });
  } else {
    run();
  }

  const observer = new MutationObserver(() => {
    cleanVisibleMotd();
    replaceMenuEmojiAndLayout();

    document.querySelectorAll(".phone-login").forEach((button) => {
      replaceEmojiIcon(button, button.textContent.trim() ? "Fiók" : "Belépés");
    });

    bindLoginForm();
  });

  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
