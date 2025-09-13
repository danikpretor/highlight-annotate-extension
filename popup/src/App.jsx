import React, { useEffect, useState } from "react";

export default function App() {
  const [annotations, setAnnotations] = useState([]);
  const [showComments, setShowComments] = useState(true);

  useEffect(() => {
    chrome.storage.local.get(["annotations", "showComments"], (result) => {
      setAnnotations(result.annotations || []);
      setShowComments(result.showComments ?? true);
    });
  }, []);

  const toggleComments = () => {
    const updated = !showComments;
    setShowComments(updated);
    chrome.runtime.sendMessage({ type: "TOGGLE_COMMENTS", enabled: updated });
  };

  return (
    <div className="p-4 w-64 space-y-2">
      <h2 className="text-lg font-bold mb-2">Режимы</h2>

      <button
        className={`w-full py-1 rounded text-white ${
          showComments ? "bg-green-500" : "bg-gray-400"
        }`}
        onClick={toggleComments}
      >
        {showComments ? "Скрыть комментарии" : "Показать комментарии"}
      </button>

      <button className="w-full py-1 rounded bg-yellow-100">🖊 Режим пера (в разработке)</button>
      <button className="w-full py-1 rounded bg-blue-100">➡️ Режим стрелок (в разработке)</button>
      <button className="w-full py-1 rounded bg-purple-100">⬛ Режим фигур (в разработке)</button>

      <h3 className="text-sm font-semibold mt-4">Аннотации</h3>
      <ul className="text-sm">
        {annotations.map((a, i) => (
          <li key={i} className="mb-1">
            <b>{a.text}</b>: {a.comment}
          </li>
        ))}
      </ul>
    </div>
  );
}
