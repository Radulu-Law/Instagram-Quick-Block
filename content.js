(() => {
  "use strict";
  const CHANNEL = "iqb-v2";
  const KEY_PATTERNS = "iqbPatterns";
  const KEY_ENABLED = "iqbHideEnabled";
  const HIDDEN_CLASS = "iqb-v2-hidden";
  let requestId = 0;
  const pending = new Map();

  // ---------- Talking to page.js (unchanged) ----------
  window.addEventListener("message", event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.type !== "BLOCK_RESULT") return;
    const callback = pending.get(msg.id);
    if (!callback) return;
    pending.delete(msg.id);
    msg.ok ? callback.resolve(msg.result) : callback.reject(new Error(msg.error || "Instagram did not confirm the block."));
  });

  function requestBlock(username) {
    return new Promise((resolve, reject) => {
      const id = ++requestId;
      pending.set(id, { resolve, reject });
      window.postMessage({ channel: CHANNEL, type: "BLOCK_REQUEST", id, username }, location.origin);
      setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error("Instagram did not respond. Refresh the page and try again."));
        }
      }, 25000);
    });
  }

  // ---------- Username helpers ----------
  function usernameFromLink(link) {
    try {
      const url = new URL(link.href, location.origin);
      if (url.origin !== location.origin) return null;
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts.length !== 1) return null;
      const name = parts[0];
      if (!/^[a-zA-Z0-9._]{1,30}$/.test(name)) return null;
      const reserved = new Set([
        "accounts", "about", "explore", "direct", "reels", "stories",
        "developer", "legal", "privacy", "terms", "web"
      ]);
      return reserved.has(name.toLowerCase()) ? null : name;
    } catch { return null; }
  }

  // ---------- Hide-by-name filter ----------
  let hideEnabled = true;
  let matchers = [];

  // Turns "*tarot*, astro*" into case-insensitive regular expressions.
  // "*" = any characters, "?" = exactly one character.
  // Separate entries with commas, semicolons or new lines.
  function parsePatterns(text) {
    return String(text || "")
      .split(/[\n,;]+/)
      .map(s => s.trim().replace(/^@/, ""))
      .filter(Boolean)
      .map(pattern => {
        const body = pattern.split("").map(ch => {
          if (ch === "*") return ".*";
          if (ch === "?") return ".";
          return ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
        }).join("");
        return new RegExp("^" + body + "$", "i");
      });
  }

  function isBlockedName(username) {
    return hideEnabled && matchers.some(re => re.test(username));
  }

  // Never hide a post the person opened on purpose (popup or direct post page).
  function hidingAllowedHere(article) {
    if (article.closest('[role="dialog"]')) return false;
    return !/^\/(p|reel|tv)\//.test(location.pathname);
  }

  function applyHiding(article) {
    const author = article.dataset.iqbAuthor;
    const shouldHide = !!author && hidingAllowedHere(article) && isBlockedName(author);
    article.classList.toggle(HIDDEN_CLASS, shouldHide);
  }

  function applyHidingToAll() {
    document.querySelectorAll("article").forEach(applyHiding);
  }

  function loadSettings(callback) {
    chrome.storage.local.get({ [KEY_PATTERNS]: "", [KEY_ENABLED]: true }, data => {
      matchers = parsePatterns(data[KEY_PATTERNS]);
      hideEnabled = data[KEY_ENABLED] !== false;
      callback && callback();
    });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !(KEY_PATTERNS in changes || KEY_ENABLED in changes)) return;
    loadSettings(applyHidingToAll);
  });

  // ---------- BLOCK button ----------
  function attachButton(link, username) {
    if (link.dataset.iqbBtn) return;
    link.dataset.iqbBtn = "1";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "iqb-v2-button";
    button.textContent = "BLOCK";
    button.setAttribute("aria-label", "Block @" + username);
    button.title = "Block @" + username + " without opening their profile";

    button.addEventListener("click", async event => {
      event.preventDefault();
      event.stopPropagation();
      if (button.disabled) return;

      const confirmed = window.confirm(
        "Block @" + username + " on Instagram?\n\nThis sends the block request through your signed-in Instagram session. Continue?"
      );
      if (!confirmed) return;

      button.disabled = true;
      button.textContent = "WORKING…";
      try {
        const result = await requestBlock(username);
        button.textContent = "BLOCKED";
        button.classList.add("iqb-v2-success");
        button.title = "Instagram accepted the block request for @" + result.username;
      } catch (error) {
        button.disabled = false;
        button.textContent = "BLOCK";
        window.alert("Instagram Quick Block: " + error.message);
      }
    });

    link.insertAdjacentElement("afterend", button);
  }

  // Finds the account link of the post's author (post header preferred).
  function findAuthor(article) {
    const candidates = [...article.querySelectorAll("a[href]")]
      .map(link => ({ link, username: usernameFromLink(link) }))
      .filter(x => x.username);
    if (!candidates.length) return null;
    return candidates.find(x => x.link.closest("header")) || candidates[0];
  }

  function processArticle(article) {
    const chosen = findAuthor(article);
    if (!chosen) return;
    article.dataset.iqbAuthor = chosen.username;
    applyHiding(article);
    attachButton(chosen.link, chosen.username);
  }

  // Adds a BLOCK button next to commenters' names.
  // A comment author link is a profile link whose visible text is exactly the
  // username (this skips "@mentions" inside comment text, and avatars).
  function processComments(scope) {
    const headerLink = scope.querySelector("header a[href]");
    const postAuthor = headerLink ? (usernameFromLink(headerLink) || "").toLowerCase() : "";

    scope.querySelectorAll("a[href]").forEach(link => {
      if (link.dataset.iqbBtn) return;
      const username = usernameFromLink(link);
      if (!username) return;
      if (link.closest("header")) return;
      if ((link.textContent || "").trim().toLowerCase() !== username.toLowerCase()) return;
      if (username.toLowerCase() === postAuthor) return; // author already has a button in the header
      attachButton(link, username);
    });
  }

  function scan() {
    document.querySelectorAll("article").forEach(processArticle);
    document.querySelectorAll('article, [role="dialog"]').forEach(processComments);
  }

  let scheduled = false;
  function scheduleScan() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => { scheduled = false; scan(); }, 100);
  }

  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  loadSettings(scan);
})();
