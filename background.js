const DEBUG = false;
const log = {
  debug: (...args) => DEBUG && console.debug('[Highlight]', ...args),
  info: (...args) => DEBUG && console.info('[Highlight]', ...args),
  warn: (...args) => console.warn('[Highlight]', ...args),
  error: (...args) => console.error('[Highlight]', ...args)
};

function isChromeAPIAvailable() {
  return typeof chrome !== 'undefined' && chrome.runtime && chrome.storage && chrome.contextMenus;
}

function registerMenus() {
  chrome.contextMenus.removeAll(() => {
    const items = [
      { id: 'add-annotation', title: 'Добавить аннотацию', contexts: ['selection'] },
      { id: 'bind-sticky', title: 'Привязать стикер к выделению', contexts: ['selection'] },
      { id: 'add-sticky-note', title: 'Добавить стикер', contexts: ['page'] },
      { id: 'add-arrow', title: 'Добавить стрелку', contexts: ['page'] }
    ];
    items.forEach((item) => {
      chrome.contextMenus.create(item, () => {
        if (chrome.runtime.lastError) log.error('Ошибка создания меню:', chrome.runtime.lastError);
      });
    });
  });
}

function initStorage() {
  chrome.storage.local.get(['showComments', 'showStickers'], (result) => {
    const patch = {};
    if (result.showComments === undefined) patch.showComments = true;
    if (result.showStickers === undefined) patch.showStickers = true;
    if (Object.keys(patch).length) chrome.storage.local.set(patch);
  });
}

function broadcast(message) {
  chrome.tabs.query({}, (tabs) => {
    (tabs || []).forEach((tab) => {
      if (!tab.id) return;
      chrome.tabs.sendMessage(tab.id, message).catch(() => {});
    });
  });
}

function sendToTab(tab, message) {
  if (!tab?.id) return;
  chrome.tabs.sendMessage(tab.id, message).catch((error) => {
    log.error('Ошибка отправки сообщения на вкладку:', error);
  });
}

chrome.runtime.onInstalled.addListener(() => {
  if (!isChromeAPIAvailable()) return;
  initStorage();
  registerMenus();
});

registerMenus();

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!isChromeAPIAvailable()) return;
  if (info.menuItemId === 'add-annotation') {
    sendToTab(tab, { action: 'addAnnotation', text: info.selectionText });
  } else if (info.menuItemId === 'bind-sticky') {
    sendToTab(tab, { action: 'bindSticky', text: info.selectionText });
  } else if (info.menuItemId === 'add-sticky-note') {
    sendToTab(tab, { action: 'addStickyNote' });
  } else if (info.menuItemId === 'add-arrow') {
    sendToTab(tab, { action: 'addArrow' });
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (!isChromeAPIAvailable() || !message?.type) return;

  if (message.type === 'TOGGLE_COMMENTS') {
    chrome.storage.local.set({ showComments: message.enabled }, () => {
      broadcast({ action: 'toggleComments', enabled: message.enabled });
    });
  } else if (message.type === 'TOGGLE_STICKERS') {
    chrome.storage.local.set({ showStickers: message.enabled }, () => {
      broadcast({ action: 'toggleStickers', enabled: message.enabled });
    });
  }
});
