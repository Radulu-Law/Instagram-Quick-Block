const KEY_LEGACY = "iqbPatterns";
const KEY_KEYWORDS = "iqbKeywords";
const KEY_ACCOUNTS = "iqbAccounts";
const KEY_ENABLED = "iqbHideEnabled";
const KEY_POSTS = "iqbHiddenPosts";

const keywordsBox = document.getElementById("keywords");
const accountsBox = document.getElementById("accounts");
const enabledBox = document.getElementById("enabled");
const status = document.getElementById("status");
const countLabel = document.getElementById("count");

// ---------- Load (and one-time move from the old single list) ----------
chrome.storage.local.get({
  [KEY_LEGACY]: null, [KEY_KEYWORDS]: null, [KEY_ACCOUNTS]: null, [KEY_ENABLED]: true
}, data => {
  let keywords = data[KEY_KEYWORDS];
  let accounts = data[KEY_ACCOUNTS];
  if (keywords === null && accounts === null && typeof data[KEY_LEGACY] === "string") {
    const entries = data[KEY_LEGACY].split(/[\n,;]+/).map(x => x.trim()).filter(Boolean);
    keywords = entries.filter(x => /[*?]/.test(x)).join("\n");
    accounts = entries.filter(x => !/[*?]/.test(x)).join("\n");
    chrome.storage.local.set(
      { [KEY_KEYWORDS]: keywords, [KEY_ACCOUNTS]: accounts },
      () => chrome.storage.local.remove(KEY_LEGACY)
    );
  }
  keywordsBox.value = keywords || "";
  accountsBox.value = accounts || "";
  enabledBox.checked = data[KEY_ENABLED] !== false;
});

// ---------- Save ----------
function save() {
  chrome.storage.local.set(
    {
      [KEY_KEYWORDS]: keywordsBox.value,
      [KEY_ACCOUNTS]: accountsBox.value,
      [KEY_ENABLED]: enabledBox.checked
    },
    () => flash("Saved ✓")
  );
}

function flash(text, isError) {
  status.textContent = text;
  status.style.color = isError ? "#b3261e" : "#16834a";
  setTimeout(() => { status.textContent = ""; }, isError ? 5000 : 1500);
}

document.getElementById("save").addEventListener("click", save);
enabledBox.addEventListener("change", save);

// ---------- Sorting (one name per line, duplicates removed, ignores leading * @ ?) ----------
function entriesOf(box) {
  const seen = new Set();
  return box.value.split(/[\n,;]+/).map(s => s.trim()).filter(s => {
    const key = s.toLowerCase();
    if (!s || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function sortBox(box, direction) {
  const sortKey = s => s.replace(/^[@*?]+/, "").toLowerCase();
  const entries = entriesOf(box).sort((a, b) => direction * sortKey(a).localeCompare(sortKey(b)));
  box.value = entries.join("\n");
  save();
}

document.getElementById("sort-keywords-az").addEventListener("click", () => sortBox(keywordsBox, 1));
document.getElementById("sort-keywords-za").addEventListener("click", () => sortBox(keywordsBox, -1));
document.getElementById("sort-accounts-az").addEventListener("click", () => sortBox(accountsBox, 1));
document.getElementById("sort-accounts-za").addEventListener("click", () => sortBox(accountsBox, -1));

// ---------- Export both lists as a text file ----------
document.getElementById("export").addEventListener("click", () => {
  const text =
    "HIDDEN KEYWORDS\n" + entriesOf(keywordsBox).join("\n") +
    "\n\nHIDDEN ACCOUNTS\n" + entriesOf(accountsBox).join("\n") + "\n";
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "instagram-quick-block-lists.txt";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  flash("Exported ✓");
});

// ---------- Single posts hidden with the HIDE button ----------
function showCount() {
  chrome.storage.local.get({ [KEY_POSTS]: [] }, data => {
    countLabel.textContent = Array.isArray(data[KEY_POSTS]) ? data[KEY_POSTS].length : 0;
  });
}
showCount();

document.getElementById("restore").addEventListener("click", () => {
  chrome.storage.local.set({ [KEY_POSTS]: [] }, showCount);
});

// ---------- Import: replaces the lists with the ones in an exported text file ----------
function parseExport(text) {
  const result = { keywords: null, accounts: null };
  let current = null;
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim();
    const upper = line.toUpperCase();
    if (upper === "HIDDEN KEYWORDS") { current = "keywords"; result.keywords = []; continue; }
    if (upper === "HIDDEN ACCOUNTS") { current = "accounts"; result.accounts = []; continue; }
    if (current && line) result[current].push(line);
  }
  return result;
}

const importFile = document.getElementById("import-file");
document.getElementById("import").addEventListener("click", () => importFile.click());

importFile.addEventListener("change", async () => {
  const file = importFile.files[0];
  importFile.value = ""; // lets you pick the same file again later
  if (!file) return;
  let parsed;
  try {
    parsed = parseExport(await file.text());
  } catch {
    flash("Could not read that file.", true);
    return;
  }
  if (!parsed.keywords && !parsed.accounts) {
    flash("No HIDDEN KEYWORDS or HIDDEN ACCOUNTS found in this file.", true);
    return;
  }
  const describe = (name, list) => name + ": " + (list ? list.length + " entries" : "not in file, left unchanged");
  const ok = window.confirm(
    "Replace your current lists with the ones from this file?\n\n" +
    describe("Keywords", parsed.keywords) + "\n" + describe("Accounts", parsed.accounts)
  );
  if (!ok) return;
  if (parsed.keywords) keywordsBox.value = parsed.keywords.join("\n");
  if (parsed.accounts) accountsBox.value = parsed.accounts.join("\n");
  save();
  flash("Imported ✓");
});

// ---------- Full-tab view (the file chooser is more reliable there) ----------
if (new URLSearchParams(location.search).has("tab")) {
  document.body.classList.add("tab");
  document.getElementById("tab-hint").hidden = true;
}
document.getElementById("open-tab").addEventListener("click", event => {
  event.preventDefault();
  chrome.tabs.create({ url: chrome.runtime.getURL("popup.html?tab=1") });
  window.close();
});
