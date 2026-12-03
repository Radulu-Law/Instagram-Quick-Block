(() => {
  "use strict";
  if (window.__instagramQuickBlockV2) return;
  window.__instagramQuickBlockV2 = true;

  const CHANNEL = "iqb-v2";
  const APP_ID = "936619743392459";
  const BLOCK_DOC_ID = "9575321849242740";
  const FRIENDLY_NAME = "usePolarisBlockManyMutation";
  const captured = Object.create(null);
  const keys = [
    "av", "__s", "__hsi", "__rev", "__spin_r", "__spin_b", "__spin_t",
    "__comet_req", "__ccg", "__crn", "dpr", "fb_dtsg", "jazoest", "lsd"
  ];

  const nativeFetch = window.fetch.bind(window);

  function isGraphql(url) {
    return /\/(graphql\/query|api\/graphql)\/?(\?|$)/.test(String(url || ""));
  }

  function capture(url, body) {
    if (!isGraphql(url)) return;
    let params;
    if (typeof body === "string") params = new URLSearchParams(body);
    else if (body instanceof URLSearchParams) params = body;
    else return;
    for (const key of keys) {
      if (params.has(key)) captured[key] = params.get(key);
    }
    if (params.get("fb_api_req_friendly_name") === FRIENDLY_NAME && params.get("doc_id")) {
      try { localStorage.setItem("iqb-v2-doc-id", params.get("doc_id")); } catch {}
    }
  }

  window.fetch = function(input, init) {
    try {
      const url = typeof input === "string" ? input : input && input.url;
      capture(url, init && init.body);
    } catch {}
    return nativeFetch(input, init);
  };

  const xhrOpen = XMLHttpRequest.prototype.open;
  const xhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url) {
    this.__iqbUrl = url;
    return xhrOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function(body) {
    try { capture(this.__iqbUrl, body); } catch {}
    return xhrSend.apply(this, arguments);
  };

  function cookie(name) {
    const m = document.cookie.match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }

  function scrapeTokens() {
    const scripts = [...document.scripts].map(s => s.textContent || "").join("\n");
    const find = (...patterns) => {
      for (const re of patterns) {
        const m = scripts.match(re);
        if (m) return m[1];
      }
      return null;
    };
    return {
      fb_dtsg: find(/"DTSGInitialData",\[\],\{"token":"([^"]+)"/, /"dtsg":\{"token":"([^"]+)"/),
      lsd: find(/"LSD",\[\],\{"token":"([^"]+)"/),
      __hsi: find(/"hsi":"(\d+)"/),
      __spin_r: find(/"__spin_r":(\d+)/),
      __spin_b: find(/"__spin_b":"([^"]+)"/),
      __spin_t: find(/"__spin_t":(\d+)/),
      __rev: find(/"server_revision":(\d+)/, /"__spin_r":(\d+)/)
    };
  }

  function fromRequire(name) {
    try {
      const mod = typeof window.require === "function" && window.require(name);
      return (mod && mod.token) || null;
    } catch { return null; }
  }

  function sumDtsg(s) {
    let n = 0;
    for (let i = 0; i < s.length; i++) n += s.charCodeAt(i);
    return "2" + n;
  }

  function tokens() {
    const scraped = scrapeTokens();
    const pick = (k, ...fallbacks) => captured[k] || fallbacks.find(Boolean) || null;
    const viewerId = cookie("ds_user_id");
    const dtsg = pick("fb_dtsg", fromRequire("DTSGInitialData"), scraped.fb_dtsg);
    const lsd = pick("lsd", fromRequire("LSD"), scraped.lsd);
    let docId = null;
    try { docId = localStorage.getItem("iqb-v2-doc-id"); } catch {}
    return {
      csrftoken: cookie("csrftoken"),
      viewerId,
      av: pick("av", viewerId),
      fb_dtsg: dtsg,
      lsd,
      jazoest: pick("jazoest", dtsg && sumDtsg(dtsg)),
      __s: pick("__s"),
      __hsi: pick("__hsi", scraped.__hsi),
      __rev: pick("__rev", scraped.__rev),
      __spin_r: pick("__spin_r", scraped.__spin_r),
      __spin_b: pick("__spin_b", scraped.__spin_b, "trunk"),
      __spin_t: pick("__spin_t", scraped.__spin_t, String(Math.floor(Date.now()/1000))),
      __comet_req: pick("__comet_req", "7"),
      __ccg: pick("__ccg", "EXCELLENT"),
      dpr: pick("dpr", String(window.devicePixelRatio || 1)),
      docId: docId || BLOCK_DOC_ID
    };
  }

  async function lookup(username) {
    const q = String(username || "").trim().replace(/^@/, "");
    if (!/^[a-zA-Z0-9._]{1,30}$/.test(q)) throw new Error("Invalid Instagram username.");

    // Current session search is used instead of the unreliable web_profile_info endpoint.
    const search = await nativeFetch(
      "/web/search/topsearch/?context=blended&include_reel=false&query=" + encodeURIComponent(q),
      {
        credentials: "include",
        headers: {
          "X-IG-App-ID": APP_ID,
          "X-Requested-With": "XMLHttpRequest",
          "X-CSRFToken": cookie("csrftoken") || ""
        }
      }
    );

    if (search.ok) {
      const data = await search.json();
      const hit = (data.users || []).map(x => x.user).find(
        u => u && String(u.username).toLowerCase() === q.toLowerCase()
      );
      const id = hit && (hit.pk || hit.pk_id || hit.id);
      if (id) return { id: String(id), username: hit.username };
    }

    // Fallback: inspect the public profile HTML without sending the logged-in cookies.
    const profile = await nativeFetch("/" + encodeURIComponent(q) + "/", {
      credentials: "omit",
      headers: { "Accept": "text/html,application/xhtml+xml" }
    });
    if (!profile.ok) throw new Error("Could not resolve this account (HTTP " + profile.status + ").");
    const html = await profile.text();
    const match = html.match(/"xig_user_by_username":\{"pk":"(\d+)","username":"([^"]+)"/);
    if (match && match[2].toLowerCase() === q.toLowerCase()) {
      return { id: match[1], username: match[2] };
    }
    throw new Error("Instagram did not provide a verified account ID. Try again later or check the username.");
  }

  async function block(username) {
    const target = await lookup(username);
    const t = tokens();
    const required = ["csrftoken", "viewerId", "fb_dtsg", "lsd"];
    const missing = required.filter(k => !t[k]);
    if (missing.length) {
      throw new Error("Instagram session data is incomplete (" + missing.join(", ") + "). Reload Instagram and try again.");
    }
    if (target.id === t.viewerId) throw new Error("You cannot block your own account.");

    const body = new URLSearchParams({
      av: t.av,
      __d: "www",
      __user: t.viewerId,
      __a: "1",
      __req: "1",
      dpr: t.dpr,
      __ccg: t.__ccg,
      __comet_req: t.__comet_req,
      fb_dtsg: t.fb_dtsg,
      jazoest: t.jazoest,
      lsd: t.lsd,
      __spin_b: t.__spin_b,
      __spin_t: t.__spin_t,
      __crn: "comet.igweb.PolarisProfilePostsTabRoute",
      fb_api_caller_class: "RelayModern",
      fb_api_req_friendly_name: FRIENDLY_NAME,
      variables: JSON.stringify({ target_user_ids: [target.id] }),
      server_timestamps: "true",
      doc_id: t.docId
    });

    for (const k of ["__s", "__hsi", "__rev", "__spin_r"]) {
      if (t[k]) body.set(k, t[k]);
    }

    const response = await nativeFetch("/graphql/query/", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "X-CSRFToken": t.csrftoken,
        "X-FB-LSD": t.lsd,
        "X-IG-App-ID": APP_ID,
        "X-FB-Friendly-Name": FRIENDLY_NAME,
        "X-Root-Field-Name": "xdt_block_many"
      },
      body: body.toString()
    });

    const raw = await response.text();
    let json;
    try { json = JSON.parse(raw.replace(/^for \(;;\);/, "")); }
    catch { throw new Error("Instagram returned an unexpected response. The blocking interface may have changed."); }

    if (!response.ok) throw new Error("Instagram returned HTTP " + response.status + ".");
    if (json.errors && json.errors.length) {
      throw new Error(json.errors.map(e => e.message || e.summary || "Unknown Instagram error").join("; "));
    }
    if (!json.data || !Object.prototype.hasOwnProperty.call(json.data, "xdt_block_many")) {
      throw new Error("Instagram did not confirm the block. No success has been reported.");
    }
    return { username: target.username, confirmed: true };
  }

  window.addEventListener("message", async event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.type !== "BLOCK_REQUEST" || !msg.id) return;
    const reply = { channel: CHANNEL, type: "BLOCK_RESULT", id: msg.id };
    try {
      reply.result = await block(msg.username);
      reply.ok = true;
    } catch (e) {
      reply.ok = false;
      reply.error = e && e.message ? e.message : String(e);
    }
    window.postMessage(reply, location.origin);
  });
})();