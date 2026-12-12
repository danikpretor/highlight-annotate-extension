const DEBUG = false;
const log = {
  debug: (...args) => DEBUG && console.debug('[Highlight]', ...args),
  info: (...args) => DEBUG && console.info('[Highlight]', ...args),
  warn: (...args) => console.warn('[Highlight]', ...args),
  error: (...args) => console.error('[Highlight]', ...args)
};

const COLORS = {
  yellow: { bg: '#ffeb3b', border: '#ffc107' },
  green: { bg: '#4caf50', border: '#2e7d32' },
  blue: { bg: '#2196f3', border: '#1565c0' },
  pink: { bg: '#e91e63', border: '#ad1457' },
  orange: { bg: '#ff9800', border: '#ef6c00' },
  purple: { bg: '#9c27b0', border: '#6a1b9a' }
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const SHARE_KEYS = ['annotations', 'stickyNotes', 'arrows'];
const SHARE_LIMIT = 32000;

let notesVisible = true;
let stickersVisible = true;
let pageArrows = [];
let openPopover = null;
let arrowDraw = null;

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function debounce(fn, delay) {
  let timeoutId;
  return (...args) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delay);
  };
}

function isChromeAPIAvailable() {
  return typeof chrome !== 'undefined' && chrome.runtime && chrome.storage;
}

function stripShare(href) {
  const hashStart = href.indexOf('#');
  if (hashStart === -1) return href;
  if (hashStart === href.length - 1) return href.slice(0, hashStart);
  const parts = href.slice(hashStart + 1).split('&');
  const clean = parts.filter((part) => !part.startsWith('hlshare='));
  if (clean.length === parts.length) return href;
  return clean.join('&') ? `${href.slice(0, hashStart)}#${clean.join('&')}` : href.slice(0, hashStart);
}

function pageKey() {
  return stripShare(window.location.href);
}

function samePage(url) {
  return typeof url === 'string' && stripShare(url) === pageKey();
}

function encodeShare(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeShare(token) {
  const pad = token.length % 4 === 0 ? '' : '='.repeat(4 - (token.length % 4));
  const b64 = token.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const binary = atob(b64);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

function shareItem(key, item) {
  if (!item || typeof item.id !== 'string' || !item.id || item.id.length > 200) return null;
  const { id } = item;
  const timestamp = typeof item.timestamp === 'string' ? item.timestamp : undefined;
  if (key === 'annotations' && typeof item.text === 'string' && item.text.trim()) {
    return {
      id, timestamp, text: item.text,
      comment: typeof item.comment === 'string' ? item.comment : '',
      color: Object.hasOwn(COLORS, item.color) ? item.color : 'yellow'
    };
  }
  if (key === 'stickyNotes' && typeof item.content === 'string') {
    const { x, y } = item.position || {};
    return {
      id, timestamp, content: item.content,
      position: Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined,
      anchorId: typeof item.anchorId === 'string' ? item.anchorId : '',
      transparent: item.transparent === true
    };
  }
  if (key === 'arrows') {
    const { x1, y1, x2, y2 } = item;
    if ([x1, y1, x2, y2].every(Number.isFinite)) return { id, x1, y1, x2, y2 };
  }
  return null;
}

function mergeSharedItems(current, incoming, url) {
  const occupied = new Map(current.map((item) => [item.id, item]));
  const ids = new Map();
  const added = [];
  for (const item of incoming) {
    if (ids.has(item.id)) continue;
    let id = item.id;
    let suffix = 0;
    while (occupied.has(id) && stripShare(occupied.get(id).url || '') !== url) {
      id = `${item.id}:${++suffix}`;
    }
    ids.set(item.id, id);
    if (occupied.has(id)) continue;
    const entry = { ...item, id, url };
    occupied.set(id, entry);
    added.push(entry);
  }
  return { ids, added };
}

function showHint(text, persist = false) {
  let hint = document.getElementById('hl-hint');
  if (!hint) {
    hint = document.createElement('div');
    hint.id = 'hl-hint';
    hint.style.cssText = `
      position: fixed !important;
      top: 12px !important;
      left: 50% !important;
      transform: translateX(-50%) !important;
      z-index: 2147483647 !important;
      background: #1a1a1a !important;
      color: #fff !important;
      padding: 10px 14px !important;
      border-radius: 8px !important;
      font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
      box-shadow: 0 6px 20px rgba(0,0,0,.25) !important;
      max-width: min(420px, calc(100vw - 24px)) !important;
    `;
    document.documentElement.appendChild(hint);
  }
  hint.textContent = text;
  clearTimeout(showHint.timer);
  if (!persist) {
    showHint.timer = setTimeout(() => hint.remove(), 3200);
  }
}

function hideHint() {
  clearTimeout(showHint.timer);
  document.getElementById('hl-hint')?.remove();
}

function createCommentModal(selectedText, callback) {
  const existingModal = document.getElementById('annotation-modal');
  if (existingModal) existingModal.remove();

  const modal = document.createElement('div');
  modal.id = 'annotation-modal';
  modal.style.cssText = `
    position: fixed !important;
    top: 0 !important;
    left: 0 !important;
    width: 100vw !important;
    height: 100vh !important;
    background-color: rgba(0, 0, 0, 0.5) !important;
    display: flex !important;
    justify-content: center !important;
    align-items: center !important;
    z-index: 2147483647 !important;
    margin: 0 !important;
    padding: 0 !important;
    border: none !important;
    box-sizing: border-box !important;
  `;

  const modalContent = document.createElement('div');
  modalContent.style.cssText = `
    background: white !important;
    padding: 20px !important;
    border-radius: 8px !important;
    box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1) !important;
    min-width: 300px !important;
    max-width: 500px !important;
    position: relative !important;
    z-index: 2147483647 !important;
    margin: 0 !important;
    border: none !important;
    box-sizing: border-box !important;
  `;

  modalContent.innerHTML = `
    <h3 style="margin: 0 0 15px 0; color: #333;">Добавить аннотацию</h3>
    <p style="margin: 0 0 10px 0; color: #666; font-size: 14px;">Выделенный текст: "${escapeHtml(selectedText)}"</p>
    <div style="margin-bottom: 15px;">
      <label style="display: block; margin-bottom: 8px; font-weight: 500; color: #333;">Цвет выделения:</label>
      <div id="color-picker" style="display: flex; gap: 8px; flex-wrap: wrap;">
        <div class="color-option" data-color="yellow" style="width: 30px; height: 30px; border-radius: 50%; background-color: #ffeb3b; border: 3px solid #ffc107; cursor: pointer; box-shadow: 0 2px 4px rgba(0,0,0,0.2);"></div>
        <div class="color-option" data-color="green" style="width: 30px; height: 30px; border-radius: 50%; background-color: #4caf50; cursor: pointer; box-shadow: 0 2px 4px rgba(0,0,0,0.2);"></div>
        <div class="color-option" data-color="blue" style="width: 30px; height: 30px; border-radius: 50%; background-color: #2196f3; cursor: pointer; box-shadow: 0 2px 4px rgba(0,0,0,0.2);"></div>
        <div class="color-option" data-color="pink" style="width: 30px; height: 30px; border-radius: 50%; background-color: #e91e63; cursor: pointer; box-shadow: 0 2px 4px rgba(0,0,0,0.2);"></div>
        <div class="color-option" data-color="orange" style="width: 30px; height: 30px; border-radius: 50%; background-color: #ff9800; cursor: pointer; box-shadow: 0 2px 4px rgba(0,0,0,0.2);"></div>
        <div class="color-option" data-color="purple" style="width: 30px; height: 30px; border-radius: 50%; background-color: #9c27b0; cursor: pointer; box-shadow: 0 2px 4px rgba(0,0,0,0.2);"></div>
      </div>
    </div>
    <div style="margin-bottom: 15px;">
      <label style="display: block; margin-bottom: 8px; font-weight: 500; color: #333;">Комментарий:</label>
      <textarea id="comment-input" placeholder="Введите ваш комментарий..." style="width: 100%; height: 80px; padding: 8px; border: 1px solid #ddd; border-radius: 4px; resize: vertical; font-family: inherit;"></textarea>
    </div>
    <div style="margin-top: 15px; text-align: right;">
      <button id="cancel-btn" style="margin-right: 10px; padding: 8px 16px; border: 1px solid #ddd; background: white; border-radius: 4px; cursor: pointer;">Отмена</button>
      <button id="save-btn" style="padding: 8px 16px; background: #007bff; color: white; border: none; border-radius: 4px; cursor: pointer;">Сохранить</button>
    </div>
  `;

  modal.appendChild(modalContent);
  document.body.appendChild(modal);

  const commentInput = modalContent.querySelector('#comment-input');
  const cancelBtn = modalContent.querySelector('#cancel-btn');
  const saveBtn = modalContent.querySelector('#save-btn');
  const colorOptions = modalContent.querySelectorAll('.color-option');
  let selectedColor = 'yellow';

  colorOptions.forEach((option) => {
    option.addEventListener('click', () => {
      colorOptions.forEach((opt) => {
        opt.style.border = '2px solid transparent';
        opt.style.transform = 'scale(1)';
      });
      option.style.border = '3px solid #333';
      option.style.transform = 'scale(1.1)';
      selectedColor = option.dataset.color;
    });
  });

  colorOptions[0].style.border = '3px solid #333';
  colorOptions[0].style.transform = 'scale(1.1)';
  setTimeout(() => commentInput.focus(), 100);

  const cleanup = () => modal.remove();
  cancelBtn.addEventListener('click', cleanup);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) cleanup();
  });

  const save = () => {
    callback(commentInput.value.trim(), selectedColor);
    cleanup();
  };
  saveBtn.addEventListener('click', save);
  commentInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.ctrlKey) save();
    else if (e.key === 'Escape') cleanup();
  });
}

function highlightText(selectedText, comment, color = 'yellow', annotationId = null) {
  try {
    if (!selectedText) return false;
    const id = annotationId || Date.now().toString();
    const selectedColorStyle = COLORS[color] || COLORS.yellow;
    const safeComment = comment || '';

    const span = document.createElement('span');
    span.className = 'highlighted-text';
    span.textContent = selectedText;
    span.title = safeComment || 'Без комментария';
    span.dataset.annotationId = id;
    span.dataset.comment = safeComment;
    span.dataset.color = color;
    span.style.backgroundColor = selectedColorStyle.bg;
    span.style.borderBottom = `2px dashed ${selectedColorStyle.border}`;
    span.style.cursor = 'pointer';
    span.style.padding = '2px 4px';
    span.style.borderRadius = '3px';

    const sel = window.getSelection();
    if (sel && sel.rangeCount && sel.getRangeAt(0).toString() === selectedText) {
      const range = sel.getRangeAt(0);
      try {
        range.deleteContents();
        range.insertNode(span);
        sel.removeAllRanges();
        return true;
      } catch (rangeError) {
        log.debug('Ошибка при работе с range:', rangeError);
      }
    }

    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode: (node) => {
          if (!node.parentElement) return NodeFilter.FILTER_REJECT;
          if (node.parentElement.closest('.highlighted-text, .sticky-note, #annotation-modal, #hl-hint')) {
            return NodeFilter.FILTER_REJECT;
          }
          const style = window.getComputedStyle(node.parentElement);
          if (style.display === 'none' || style.visibility === 'hidden') return NodeFilter.FILTER_REJECT;
          return node.textContent.includes(selectedText) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        }
      }
    );

    let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent;
      const index = text.indexOf(selectedText);
      if (index === -1) continue;
      const parent = node.parentNode;
      parent.insertBefore(document.createTextNode(text.slice(0, index)), node);
      parent.insertBefore(span, node);
      parent.insertBefore(document.createTextNode(text.slice(index + selectedText.length)), node);
      parent.removeChild(node);
      return true;
    }
  } catch (error) {
    log.error('Ошибка при выделении текста:', error);
  }
  return false;
}

function showCommentPopover(span) {
  if (openPopover?.dataset.forId === span.dataset.annotationId) {
    openPopover.remove();
    openPopover = null;
    return;
  }
  openPopover?.remove();

  const pop = document.createElement('div');
  pop.className = 'hl-comment-popover';
  pop.dataset.forId = span.dataset.annotationId || '';
  pop.textContent = span.dataset.comment?.trim() || 'Без комментария';
  pop.style.cssText = `
    position: fixed !important;
    z-index: 2147483647 !important;
    max-width: 280px !important;
    background: #fff !important;
    color: #1a1a1a !important;
    border: 1px solid #e1e5e9 !important;
    border-radius: 8px !important;
    padding: 10px 12px !important;
    box-shadow: 0 8px 24px rgba(0,0,0,.18) !important;
    font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
    white-space: pre-wrap !important;
  `;
  document.documentElement.appendChild(pop);

  const rect = span.getBoundingClientRect();
  const width = pop.offsetWidth;
  const height = pop.offsetHeight;
  const below = rect.bottom + 8;
  const top = below + height > window.innerHeight - 8 ? Math.max(8, rect.top - height - 8) : below;
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
  pop.style.top = `${top}px`;
  pop.style.left = `${left}px`;
  openPopover = pop;
}

function applyVisibility() {
  document.querySelectorAll('.highlighted-text').forEach((el) => {
    el.style.display = notesVisible ? '' : 'none';
  });
  document.querySelectorAll('.sticky-note').forEach((el) => {
    el.style.display = notesVisible && stickersVisible ? '' : 'none';
  });
  if (!notesVisible && openPopover) {
    openPopover.remove();
    openPopover = null;
  }
  renderArrows();
}

function rectCenter(rect) {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function edgePoint(rect, toward) {
  const c = rectCenter(rect);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (!dx && !dy) return c;
  const scaleX = dx !== 0 ? (rect.width / 2) / Math.abs(dx) : Infinity;
  const scaleY = dy !== 0 ? (rect.height / 2) / Math.abs(dy) : Infinity;
  const scale = Math.min(scaleX, scaleY);
  return { x: c.x + dx * scale, y: c.y + dy * scale };
}

function ensureOverlay() {
  let svg = document.getElementById('hl-arrow-layer');
  if (svg) return svg;
  svg = document.createElementNS(SVG_NS, 'svg');
  svg.id = 'hl-arrow-layer';
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.style.cssText = `
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100vh !important;
    overflow: visible !important;
    pointer-events: none !important;
    z-index: 2147483646 !important;
  `;
  const defs = document.createElementNS(SVG_NS, 'defs');
  const marker = document.createElementNS(SVG_NS, 'marker');
  marker.id = 'hl-arrowhead';
  marker.setAttribute('markerWidth', '10');
  marker.setAttribute('markerHeight', '8');
  marker.setAttribute('refX', '9');
  marker.setAttribute('refY', '4');
  marker.setAttribute('orient', 'auto');
  const head = document.createElementNS(SVG_NS, 'path');
  head.setAttribute('d', 'M0,0 L10,4 L0,8 Z');
  head.setAttribute('fill', '#e65100');
  marker.appendChild(head);
  defs.appendChild(marker);
  svg.appendChild(defs);
  document.documentElement.appendChild(svg);
  return svg;
}

function addArrowLine(svg, from, to, id, removable) {
  const line = document.createElementNS(SVG_NS, 'line');
  line.setAttribute('class', 'hl-arrow');
  line.setAttribute('x1', from.x);
  line.setAttribute('y1', from.y);
  line.setAttribute('x2', to.x);
  line.setAttribute('y2', to.y);
  line.setAttribute('stroke', '#e65100');
  line.setAttribute('stroke-width', '2.5');
  line.setAttribute('marker-end', 'url(#hl-arrowhead)');
  if (removable) {
    line.style.pointerEvents = 'stroke';
    line.style.cursor = 'pointer';
    line.addEventListener('dblclick', (event) => {
      event.preventDefault();
      event.stopPropagation();
      pageArrows = pageArrows.filter((item) => item.id !== id);
      chrome.storage.local.get('arrows', (result) => {
        const list = (result.arrows || []).filter((item) => item.id !== id);
        chrome.storage.local.set({ arrows: list });
      });
      renderArrows();
    });
  }
  svg.appendChild(line);
}

function renderArrows() {
  const svg = ensureOverlay();
  svg.querySelectorAll('.hl-arrow').forEach((node) => node.remove());
  if (!notesVisible) return;

  pageArrows.forEach((arrow) => {
    addArrowLine(
      svg,
      { x: arrow.x1 - window.scrollX, y: arrow.y1 - window.scrollY },
      { x: arrow.x2 - window.scrollX, y: arrow.y2 - window.scrollY },
      arrow.id,
      true
    );
  });

  if (!stickersVisible) return;
  document.querySelectorAll('.sticky-note').forEach((note) => {
    if (note.style.display === 'none' || !note.dataset.anchorId) return;
    const target = document.querySelector(`[data-annotation-id="${CSS.escape(note.dataset.anchorId)}"]`);
    if (!target || target.style.display === 'none') return;
    const fromRect = note.getBoundingClientRect();
    const toRect = target.getBoundingClientRect();
    addArrowLine(svg, edgePoint(fromRect, rectCenter(toRect)), edgePoint(toRect, rectCenter(fromRect)), `link-${note.dataset.stickyId}`, false);
  });
}

function persistArrow(arrow) {
  chrome.storage.local.get('arrows', (result) => {
    const list = result.arrows || [];
    const index = list.findIndex((item) => item.id === arrow.id);
    if (index >= 0) list[index] = arrow;
    else list.push(arrow);
    chrome.storage.local.set({ arrows: list });
  });
}

function startArrowDraw() {
  if (arrowDraw) return;
  showHint('Протяните стрелку мышью. Esc — отмена. Двойной клик по стрелке удаляет её.', true);
  const state = { origin: null };
  arrowDraw = state;

  const preview = document.createElementNS(SVG_NS, 'line');
  preview.id = 'hl-arrow-preview';
  preview.setAttribute('stroke', '#e65100');
  preview.setAttribute('stroke-width', '2.5');
  preview.setAttribute('stroke-dasharray', '5 4');
  preview.setAttribute('marker-end', 'url(#hl-arrowhead)');
  ensureOverlay().appendChild(preview);

  const stop = () => {
    document.removeEventListener('mousedown', onDown, true);
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('mouseup', onUp, true);
    document.removeEventListener('keydown', onKey, true);
    preview.remove();
    arrowDraw = null;
    hideHint();
  };

  const onDown = (event) => {
    if (event.button !== 0) return;
    if (event.target.closest?.('.sticky-note, #annotation-modal, #hl-hint, .hl-comment-popover')) return;
    state.origin = { x: event.pageX, y: event.pageY };
    event.preventDefault();
  };

  const onMove = (event) => {
    if (!state.origin) return;
    preview.setAttribute('x1', state.origin.x - window.scrollX);
    preview.setAttribute('y1', state.origin.y - window.scrollY);
    preview.setAttribute('x2', event.clientX);
    preview.setAttribute('y2', event.clientY);
  };

  const onUp = (event) => {
    if (!state.origin) return;
    const arrow = {
      id: Date.now().toString(),
      x1: state.origin.x,
      y1: state.origin.y,
      x2: event.pageX,
      y2: event.pageY,
      url: pageKey()
    };
    stop();
    if (Math.hypot(arrow.x2 - arrow.x1, arrow.y2 - arrow.y1) < 12) return;
    pageArrows.push(arrow);
    persistArrow(arrow);
    renderArrows();
  };

  const onKey = (event) => {
    if (event.key === 'Escape') stop();
  };

  document.addEventListener('mousedown', onDown, true);
  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('mouseup', onUp, true);
  document.addEventListener('keydown', onKey, true);
}

function findHighlight(text) {
  return [...document.querySelectorAll('.highlighted-text')].find((el) => el.textContent === text) || null;
}

function ensureAnnotation(text, callback) {
  const existing = findHighlight(text);
  if (existing?.dataset.annotationId) {
    callback(existing.dataset.annotationId, existing.getBoundingClientRect());
    return;
  }

  const id = Date.now().toString();
  const selection = window.getSelection();
  let rect = null;
  if (selection && selection.rangeCount && selection.toString() === text) {
    rect = selection.getRangeAt(0).getBoundingClientRect();
  }
  if (!highlightText(text, '', 'yellow', id)) {
    showHint('Не удалось найти этот текст на странице');
    return;
  }
  const span = document.querySelector(`[data-annotation-id="${CSS.escape(id)}"]`);
  chrome.storage.local.get('annotations', (result) => {
    const list = result.annotations || [];
    list.push({
      id,
      text,
      comment: '',
      color: 'yellow',
      url: pageKey(),
      timestamp: new Date().toISOString()
    });
    chrome.storage.local.set({ annotations: list }, () => {
      callback(id, rect || span.getBoundingClientRect());
    });
  });
}

function createStickyNote(stickyData = null) {
  const stickyNote = document.createElement('div');
  stickyNote.className = 'sticky-note';

  const noteId = stickyData?.id || Date.now().toString();
  const persist = !stickyData || stickyData._persist;
  let anchorId = stickyData?.anchorId || '';
  let transparent = !!stickyData?.transparent;
  let xOffset = stickyData?.position?.x ?? Math.max(16, window.innerWidth / 2 - 125);
  let yOffset = stickyData?.position?.y ?? Math.max(16, window.innerHeight / 2 - 75);

  stickyNote.dataset.stickyId = noteId;
  if (anchorId) stickyNote.dataset.anchorId = anchorId;
  stickyNote.style.cssText = `
    position: fixed !important;
    top: ${yOffset}px !important;
    left: ${xOffset}px !important;
    width: 250px !important;
    min-height: 150px !important;
    background: #ffeb3b !important;
    border: 2px solid #ffc107 !important;
    border-radius: 8px !important;
    box-shadow: 0 4px 8px rgba(0,0,0,0.3) !important;
    z-index: 2147483647 !important;
    padding: 15px !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
    cursor: move !important;
    resize: both !important;
    overflow: auto !important;
    display: ${notesVisible && stickersVisible ? 'block' : 'none'} !important;
  `;

  stickyNote.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid #ffc107; padding-bottom: 8px; gap: 8px;">
      <span style="font-weight: bold; color: #333;">Стикер</span>
      <span style="display: flex; gap: 4px;">
        <button type="button" class="hl-sticky-bind" title="Привязать к выделенному тексту" style="background: none; border: none; cursor: pointer; color: #333; font-size: 16px;">⤷</button>
        <button type="button" class="hl-sticky-ghost" title="Полупрозрачный стикер" style="background: none; border: none; cursor: pointer; color: #333; font-size: 16px;">◐</button>
        <button type="button" class="hl-sticky-close" title="Удалить" style="background: none; border: none; cursor: pointer; color: #666; font-size: 18px;">&times;</button>
      </span>
    </div>
    <textarea class="hl-sticky-text" placeholder="Введите текст стикера..." style="width: 100%; height: 100px; border: none; background: transparent; resize: none; outline: none; font-family: inherit; font-size: 14px;"></textarea>
  `;

  const content = stickyNote.querySelector('.hl-sticky-text');
  content.value = stickyData?.content || '';
  document.body.appendChild(stickyNote);

  const ghostBtn = stickyNote.querySelector('.hl-sticky-ghost');
  const applyTransparency = () => {
    stickyNote.style.background = transparent ? 'rgba(255, 235, 59, 0.4)' : '#ffeb3b';
    stickyNote.style.borderColor = transparent ? 'rgba(255, 193, 7, 0.55)' : '#ffc107';
    ghostBtn.title = transparent ? 'Сделать стикер непрозрачным' : 'Сделать стикер полупрозрачным';
  };
  applyTransparency();

  const saveSticky = () => {
    const saved = {
      id: noteId,
      content: content.value,
      position: { x: xOffset, y: yOffset },
      anchorId: anchorId || '',
      transparent,
      url: pageKey(),
      timestamp: stickyData?.timestamp || new Date().toISOString()
    };
    chrome.storage.local.get('stickyNotes', (result) => {
      const list = result.stickyNotes || [];
      const index = list.findIndex((note) => note.id === noteId);
      if (index >= 0) list[index] = saved;
      else list.push(saved);
      chrome.storage.local.set({ stickyNotes: list });
    });
  };

  stickyNote.querySelector('.hl-sticky-close').addEventListener('click', () => {
    stickyNote.remove();
    chrome.storage.local.get('stickyNotes', (result) => {
      const list = (result.stickyNotes || []).filter((note) => note.id !== noteId);
      chrome.storage.local.set({ stickyNotes: list });
    });
    renderArrows();
  });

  ghostBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    transparent = !transparent;
    applyTransparency();
    saveSticky();
  });

  stickyNote.querySelector('.hl-sticky-bind').addEventListener('click', (event) => {
    event.stopPropagation();
    const text = window.getSelection()?.toString().trim();
    if (!text) {
      showHint('Сначала выделите текст на странице, затем нажмите ⤷');
      return;
    }
    ensureAnnotation(text, (id) => {
      anchorId = id;
      stickyNote.dataset.anchorId = id;
      saveSticky();
      renderArrows();
      showHint('Стикер привязан к выделению');
    });
  });

  if (!stickyData) setTimeout(() => content.focus(), 100);

  let isDragging = false;
  let dragOriginX = 0;
  let dragOriginY = 0;

  stickyNote.addEventListener('mousedown', (event) => {
    if (event.target.closest('button, textarea')) return;
    dragOriginX = event.clientX - stickyNote.offsetLeft;
    dragOriginY = event.clientY - stickyNote.offsetTop;
    isDragging = true;
  });

  document.addEventListener('mousemove', (event) => {
    if (!isDragging) return;
    event.preventDefault();
    xOffset = event.clientX - dragOriginX;
    yOffset = event.clientY - dragOriginY;
    stickyNote.style.left = `${xOffset}px`;
    stickyNote.style.top = `${yOffset}px`;
    renderArrows();
  });

  document.addEventListener('mouseup', () => {
    if (!isDragging) return;
    isDragging = false;
    saveSticky();
  });

  const debouncedSave = debounce(saveSticky, 1000);
  content.addEventListener('input', debouncedSave);
  content.addEventListener('blur', saveSticky);

  if (persist) saveSticky();
  renderArrows();
}

function createLinkedSticky(text) {
  ensureAnnotation(text, (id, rect) => {
    createStickyNote({
      _persist: true,
      id: `${Date.now()}-sticky`,
      content: '',
      anchorId: id,
      transparent: false,
      position: {
        x: Math.min(Math.max(8, rect.right + 12), window.innerWidth - 270),
        y: Math.min(Math.max(8, rect.top), window.innerHeight - 180)
      },
      timestamp: new Date().toISOString()
    });
    showHint('Стикер привязан. Стрелка ведёт к выделенному тексту.');
  });
}

function loadAnnotations(done) {
  chrome.storage.local.get('annotations', (result) => {
    (result.annotations || [])
      .filter((ann) => samePage(ann.url))
      .forEach((ann) => highlightText(ann.text, ann.comment, ann.color, ann.id));
    if (done) done();
  });
}

function loadStickyNotes(done) {
  chrome.storage.local.get('stickyNotes', (result) => {
    (result.stickyNotes || [])
      .filter((note) => samePage(note.url))
      .forEach((note) => createStickyNote(note));
    if (done) done();
  });
}

function loadArrows(done) {
  chrome.storage.local.get('arrows', (result) => {
    pageArrows = (result.arrows || []).filter((arrow) => samePage(arrow.url));
    if (done) done();
  });
}

function saveAnnotation(selectedText, comment, color) {
  const id = Date.now().toString();
  const success = highlightText(selectedText, comment, color, id);
  if (!success) return;
  chrome.storage.local.get('annotations', (result) => {
    const list = result.annotations || [];
    list.push({
      id,
      text: selectedText,
      comment: comment || '',
      color: color || 'yellow',
      url: pageKey(),
      timestamp: new Date().toISOString()
    });
    chrome.storage.local.set({ annotations: list });
  });
}

function buildShareLink(sendResponse) {
  const url = pageKey();
  if (!/^https?:\/\//i.test(url)) {
    sendResponse({ error: 'unsupported' });
    return;
  }
  chrome.storage.local.get(SHARE_KEYS, (result) => {
    if (chrome.runtime.lastError) {
      sendResponse({ error: 'storage' });
      return;
    }
    const payload = { v: 1 };
    for (const key of SHARE_KEYS) {
      payload[key] = (result[key] || []).filter((item) => (
        typeof item.url === 'string' && stripShare(item.url) === url
      )).map((item) => shareItem(key, item)).filter(Boolean);
    }
    if (SHARE_KEYS.every((key) => payload[key].length === 0)) {
      sendResponse({ error: 'empty' });
      return;
    }
    const separator = url.includes('#') ? '&' : '#';
    const link = `${url}${separator}hlshare=${encodeShare(payload)}`;
    sendResponse(link.length <= SHARE_LIMIT ? { url: link } : { error: 'tooLong' });
  });
}

async function importShareFromLocation() {
  const href = window.location.href;
  if (!/^https?:\/\//i.test(href)) return;
  const match = window.location.hash.slice(1).match(/(?:^|&)hlshare=([^&]*)/);
  if (!match) return;
  const url = stripShare(href);
  try {
    if (href.length > SHARE_LIMIT || !/^[\w-]+$/.test(match[1])) throw new Error('Invalid share token');
    const payload = decodeShare(match[1]);
    if (payload?.v !== 1) throw new Error('Invalid share version');
    const incoming = {};
    for (const key of SHARE_KEYS) {
      const items = payload[key] ?? [];
      if (!Array.isArray(items)) throw new Error('Invalid share collection');
      incoming[key] = items.map((item) => shareItem(key, item)).filter(Boolean);
    }
    if (SHARE_KEYS.every((key) => incoming[key].length === 0)) throw new Error('Empty share');

    const result = await chrome.storage.local.get(SHARE_KEYS);
    const added = {};
    const patch = {};
    const annotations = mergeSharedItems(result.annotations || [], incoming.annotations, url);
    for (const key of SHARE_KEYS) {
      const current = result[key] || [];
      const merged = key === 'annotations' ? annotations : mergeSharedItems(current, incoming[key], url);
      added[key] = merged.added;
      if (key === 'stickyNotes') {
        for (const note of added[key]) note.anchorId = annotations.ids.get(note.anchorId) || note.anchorId;
      }
      if (added[key].length) patch[key] = [...current, ...added[key]];
    }
    if (Object.keys(patch).length) await chrome.storage.local.set(patch);
    if (href === window.location.href) {
      history.replaceState(history.state, '', url);
      showHint(Object.keys(patch).length ? 'Пометки из ссылки добавлены' : 'Эти пометки уже добавлены');
    }
    return url === pageKey() ? added : undefined;
  } catch (error) {
    log.error('Не удалось прочитать ссылку с пометками:', error);
    showHint('Не удалось добавить пометки из ссылки');
  }
}

async function boot() {
  await importShareFromLocation();
  return new Promise((resolve) => {
    chrome.storage.local.get(['showComments', 'showStickers'], (settings) => {
      notesVisible = settings.showComments !== false;
      stickersVisible = settings.showStickers !== false;
      loadAnnotations(() => {
        loadStickyNotes(() => {
          loadArrows(() => {
            applyVisibility();
            resolve();
          });
        });
      });
    });
  });
}

document.addEventListener('click', (event) => {
  if (event.target.closest?.('.hl-comment-popover')) return;
  const span = event.target.closest?.('.highlighted-text');
  if (span) {
    showCommentPopover(span);
    return;
  }
  if (openPopover) {
    openPopover.remove();
    openPopover = null;
  }
}, true);

window.addEventListener('scroll', () => renderArrows(), true);
window.addEventListener('resize', () => renderArrows());

if (isChromeAPIAvailable()) {
  let importQueue = boot();
  window.addEventListener('hashchange', () => {
    importQueue = importQueue.then(async () => {
      const added = await importShareFromLocation();
      if (!added) return;
      added.annotations.forEach((ann) => highlightText(ann.text, ann.comment, ann.color, ann.id));
      added.stickyNotes.forEach((note) => createStickyNote(note));
      pageArrows.push(...added.arrows);
      applyVisibility();
    });
  });
} else {
  log.warn('Chrome API недоступен. Расширение не будет работать.');
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  try {
    if (!isChromeAPIAvailable()) return;

    if (message.action === 'addAnnotation' && message.text) {
      createCommentModal(message.text, (comment, color) => saveAnnotation(message.text, comment, color));
    } else if (message.action === 'toggleComments') {
      notesVisible = !!message.enabled;
      applyVisibility();
    } else if (message.action === 'toggleStickers') {
      stickersVisible = !!message.enabled;
      applyVisibility();
    } else if (message.action === 'addStickyNote') {
      createStickyNote();
    } else if (message.action === 'bindSticky' && message.text) {
      createLinkedSticky(message.text);
    } else if (message.action === 'addArrow') {
      startArrowDraw();
    } else if (message.action === 'buildShareLink') {
      buildShareLink(sendResponse);
      return true;
    }
  } catch (error) {
    log.error('Ошибка в обработчике сообщений:', error);
  }
});
