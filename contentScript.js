chrome.storage.local.get(["showComments"], (result) => {
  const show = result.showComments ?? true;
  if (!show) return;

  const annotations = document.querySelectorAll(".highlighted-text");
  annotations.forEach(a => a.style.display = "inline");
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "TOGGLE_COMMENTS") {
    const annotations = document.querySelectorAll(".highlighted-text");
    annotations.forEach(a => {
      a.style.display = msg.enabled ? "inline" : "none";
    });
    chrome.storage.local.set({ showComments: msg.enabled });
  }
});