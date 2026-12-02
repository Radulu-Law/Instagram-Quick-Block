const KEY_PATTERNS = "iqbPatterns";
const KEY_ENABLED = "iqbHideEnabled";

const patternsBox = document.getElementById("patterns");
const enabledBox = document.getElementById("enabled");
const status = document.getElementById("status");

chrome.storage.local.get({ [KEY_PATTERNS]: "", [KEY_ENABLED]: true }, data => {
  patternsBox.value = data[KEY_PATTERNS];
  enabledBox.checked = data[KEY_ENABLED] !== false;
});

function save() {
  chrome.storage.local.set(
    { [KEY_PATTERNS]: patternsBox.value, [KEY_ENABLED]: enabledBox.checked },
    () => {
      status.textContent = "Saved ✓";
      setTimeout(() => { status.textContent = ""; }, 1500);
    }
  );
}

document.getElementById("save").addEventListener("click", save);
enabledBox.addEventListener("change", save);
