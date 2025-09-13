chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ showComments: true });

  chrome.contextMenus.create({
    id: "add-annotation",
    title: "Добавить аннотацию",
    contexts: ["selection"]
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "add-annotation") {
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: addAnnotation,
      args: [info.selectionText]
    });
  }
});

function addAnnotation(selectedText) {
  const span = document.createElement("span");
  span.className = "highlighted-text";
  span.textContent = selectedText;
  span.title = prompt("Комментарий к выделенному тексту:", "");
  span.style.backgroundColor = "yellow";
  span.style.borderBottom = "1px dashed orange";

  const sel = window.getSelection();
  if (!sel.rangeCount) return;

  const range = sel.getRangeAt(0);
  range.deleteContents();
  range.insertNode(span);

  chrome.storage.local.get("annotations", (result) => {
    const list = result.annotations || [];
    list.push({ text: selectedText, comment: span.title });
    chrome.storage.local.set({ annotations: list });
  });
}
