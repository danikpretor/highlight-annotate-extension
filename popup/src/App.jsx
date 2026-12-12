import React, { useEffect, useState } from "react";
import { COLORS, getColorBg } from "./shared/colors";

export default function App() {
  const [annotations, setAnnotations] = useState([]);
  const [stickyNotes, setStickyNotes] = useState([]);
  const [showComments, setShowComments] = useState(true);
  const [showStickers, setShowStickers] = useState(true);
  const [shareStatus, setShareStatus] = useState('');
  const [shareLink, setShareLink] = useState('');
  const [sharing, setSharing] = useState(false);
  const [activeTab, setActiveTab] = useState('annotations');
  const [editingAnnotation, setEditingAnnotation] = useState(null);
  const [editingSticky, setEditingSticky] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    chrome.storage.local.get(["annotations", "stickyNotes", "showComments", "showStickers"], (result) => {
      setAnnotations(result.annotations || []);
      setStickyNotes(result.stickyNotes || []);
      setShowComments(result.showComments ?? true);
      setShowStickers(result.showStickers ?? true);
    });
  }, []);

  const toggleComments = () => {
    const updated = !showComments;
    setShowComments(updated);
    chrome.runtime.sendMessage({ type: "TOGGLE_COMMENTS", enabled: updated });
  };

  const toggleStickers = () => {
    const updated = !showStickers;
    setShowStickers(updated);
    chrome.runtime.sendMessage({ type: "TOGGLE_STICKERS", enabled: updated });
  };

  const sharePage = async () => {
    setShareStatus('');
    setShareLink('');
    setSharing(true);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !/^https?:\/\//i.test(tab.url || '')) {
        setShareStatus('Откройте веб-страницу, чтобы поделиться пометками');
        return;
      }
      const response = await chrome.tabs.sendMessage(tab.id, { action: 'buildShareLink' }, { frameId: 0 });
      if (!response?.url) {
        const messages = {
          empty: 'На этой странице пока нет пометок',
          tooLong: 'Пометок слишком много для одной ссылки',
          storage: 'Не удалось прочитать пометки'
        };
        setShareStatus(messages[response?.error] || 'Не удалось создать ссылку');
        return;
      }
      try {
        await navigator.clipboard.writeText(response.url);
        setShareStatus('Ссылка скопирована');
      } catch {
        setShareLink(response.url);
        setShareStatus('Скопируйте ссылку из поля ниже');
      }
    } catch {
      setShareStatus('Обновите страницу и попробуйте снова');
    } finally {
      setSharing(false);
    }
  };

  const getColorBadge = (color) => {
    return COLORS[color]?.emoji || COLORS.yellow.emoji;
  };

  const deleteAnnotation = (index) => {
    const updated = annotations.filter((_, i) => i !== index);
    setAnnotations(updated);
    chrome.storage.local.set({ annotations: updated });
  };

  const deleteStickyNote = (index) => {
    const updated = stickyNotes.filter((_, i) => i !== index);
    setStickyNotes(updated);
    chrome.storage.local.set({ stickyNotes: updated });
  };

  const updateAnnotation = (index, newComment) => {
    const updated = [...annotations];
    updated[index] = { ...updated[index], comment: newComment };
    setAnnotations(updated);
    chrome.storage.local.set({ annotations: updated });
    setEditingAnnotation(null);
  };

  const updateStickyNote = (index, newContent) => {
    const updated = [...stickyNotes];
    updated[index] = { ...updated[index], content: newContent };
    setStickyNotes(updated);
    chrome.storage.local.set({ stickyNotes: updated });
    setEditingSticky(null);
  };

  const filteredAnnotations = annotations.filter(a =>
    (a.text || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
    (a.comment || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredStickyNotes = stickyNotes.filter(n =>
    (n.content || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const exportAnnotations = () => {
    const data = {
      annotations,
      stickyNotes,
      exportDate: new Date().toISOString()
    };
    
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `annotations-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-4 w-80 space-y-3">
      <h2 className="text-lg font-bold mb-3 text-center">Highlight & Annotate</h2>

      {/* Управление видимостью */}
      <div className="space-y-2">
        <button
          className={`w-full py-2 rounded text-white font-medium ${
            showComments ? "bg-green-500 hover:bg-green-600" : "bg-gray-400 hover:bg-gray-500"
          } transition-colors`}
          onClick={toggleComments}
        >
          {showComments ? "👁️ Скрыть все заметки" : "👁️ Показать все заметки"}
        </button>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={!showStickers} onChange={toggleStickers} />
          Скрыть стикеры
        </label>
        <button
          className="w-full py-2 rounded border border-blue-500 text-blue-600 font-medium hover:bg-blue-50 disabled:opacity-50"
          onClick={sharePage}
          disabled={sharing}
        >
          Поделиться ссылкой
        </button>
        <p className="text-xs text-gray-600" role="status">{shareStatus || 'Получателю понадобится это расширение.'}</p>
        {shareLink && (
          <input
            aria-label="Ссылка на пометки"
            className="w-full rounded border px-2 py-1 text-sm"
            value={shareLink}
            readOnly
            onFocus={(event) => event.target.select()}
          />
        )}
      </div>

      {/* Поиск */}
      <input
        type="text"
        placeholder="Поиск..."
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        className="w-full px-3 py-2 text-sm border rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
      />

      {/* Вкладки */}
      <div className="flex border-b">
        <button
          className={`flex-1 py-2 px-3 text-sm font-medium ${
            activeTab === 'annotations' 
              ? 'border-b-2 border-blue-500 text-blue-600' 
              : 'text-gray-500 hover:text-gray-700'
          }`}
          onClick={() => setActiveTab('annotations')}
        >
          Аннотации ({annotations.length})
        </button>
        <button
          className={`flex-1 py-2 px-3 text-sm font-medium ${
            activeTab === 'stickers' 
              ? 'border-b-2 border-blue-500 text-blue-600' 
              : 'text-gray-500 hover:text-gray-700'
          }`}
          onClick={() => setActiveTab('stickers')}
        >
          Стикеры ({stickyNotes.length})
        </button>
      </div>

      {/* Содержимое вкладок */}
      {activeTab === 'annotations' && (
        <div className="space-y-2">
          <div className="flex justify-between items-center">
            <h3 className="text-sm font-semibold">Выделения</h3>
            <button
              onClick={exportAnnotations}
              className="text-xs bg-blue-100 hover:bg-blue-200 px-2 py-1 rounded"
            >
              📥 Экспорт
            </button>
          </div>
          <div className="max-h-64 overflow-y-auto space-y-2">
            {filteredAnnotations.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-4">
                {searchQuery ? 'Ничего не найдено' : 'Нет аннотаций. Выделите текст и добавьте аннотацию!'}
              </p>
            ) : (
              filteredAnnotations.map((a, idx) => {
                const originalIndex = annotations.indexOf(a);
                return (
                <div key={originalIndex} className="p-2 bg-gray-50 rounded border-l-4 group" style={{borderLeftColor: getColorBg(a.color)}}>
                  <div className="flex gap-2 mb items-center justify-between-1">
                    <div className="flex items-center gap-2">
                      <span className="text-lg">{getColorBadge(a.color)}</span>
                      <span className="text-xs text-gray-500">{new Date(a.timestamp).toLocaleDateString()}</span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setEditingAnnotation(editingAnnotation === originalIndex ? null : originalIndex)}
                        className="text-blue-500 hover:text-blue-700 opacity-0 group-hover:opacity-100 transition-opacity text-sm"
                        title="Редактировать"
                      >
                        ✎
                      </button>
                      <button
                        onClick={() => deleteAnnotation(originalIndex)}
                        className="text-red-500 hover:text-red-700 opacity-0 group-hover:opacity-100 transition-opacity text-sm"
                        title="Удалить"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                  <div className="text-sm font-medium text-gray-800 mb-1">"{a.text}"</div>
                  {editingAnnotation === originalIndex ? (
                    <div className="flex gap-1">
                      <input
                        type="text"
                        defaultValue={a.comment}
                        className="flex-1 text-xs border rounded px-1 py-1"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') updateAnnotation(originalIndex, e.target.value);
                          if (e.key === 'Escape') setEditingAnnotation(null);
                        }}
                        onBlur={(e) => updateAnnotation(originalIndex, e.target.value)}
                        autoFocus
                      />
                    </div>
                  ) : (
                    <div 
                      className="text-xs text-gray-600 cursor-pointer hover:bg-gray-100 rounded px-1"
                      onClick={() => setEditingAnnotation(originalIndex)}
                    >
                      {a.comment}
                    </div>
                  )}
                </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {activeTab === 'stickers' && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Стикеры</h3>
          <div className="max-h-64 overflow-y-auto space-y-2">
            {filteredStickyNotes.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-4">
                {searchQuery ? 'Ничего не найдено' : 'Нет стикеров. Правый клик на странице → "Добавить стикер"!'}
              </p>
            ) : (
              filteredStickyNotes.map((note, idx) => {
                const originalIndex = stickyNotes.indexOf(note);
                return (
                <div key={originalIndex} className="p-2 bg-yellow-50 rounded border border-yellow-200 group">
                  <div className="flex items-center justify-between mb-1">
                    <div className="text-xs text-gray-500">
                      {new Date(note.timestamp).toLocaleDateString()}
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setEditingSticky(editingSticky === originalIndex ? null : originalIndex)}
                        className="text-blue-500 hover:text-blue-700 opacity-0 group-hover:opacity-100 transition-opacity text-sm"
                        title="Редактировать"
                      >
                        ✎
                      </button>
                      <button
                        onClick={() => deleteStickyNote(originalIndex)}
                        className="text-red-500 hover:text-red-700 opacity-0 group-hover:opacity-100 transition-opacity text-sm"
                        title="Удалить"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                  {editingSticky === originalIndex ? (
                    <input
                      type="text"
                      defaultValue={note.content}
                      className="w-full text-sm border rounded px-1 py-1"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') updateStickyNote(originalIndex, e.target.value);
                        if (e.key === 'Escape') setEditingSticky(null);
                      }}
                      onBlur={(e) => updateStickyNote(originalIndex, e.target.value)}
                      autoFocus
                    />
                  ) : (
                    <div 
                      className="text-sm cursor-pointer hover:bg-yellow-100 rounded px-1"
                      onClick={() => setEditingSticky(originalIndex)}
                    >
                      {note.content || 'Пустой стикер'}
                    </div>
                  )}
                </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Инструкции */}
      <div className="text-xs text-gray-500 space-y-1 pt-2 border-t">
        <div>Клик по выделению показывает комментарий</div>
        <div>ПКМ → «Привязать стикер к выделению» или «Добавить стрелку»</div>
        <div>На стикере: ⤷ привязка к тексту, ◐ полупрозрачность</div>
        <div>Ссылку откроет человек с этим же расширением</div>
      </div>
    </div>
  );
}
