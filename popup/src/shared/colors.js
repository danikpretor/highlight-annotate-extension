export const COLORS = {
  yellow: { bg: '#ffeb3b', border: '#ffc107', emoji: '🟡' },
  green: { bg: '#4caf50', border: '#2e7d32', emoji: '🟢' },
  blue: { bg: '#2196f3', border: '#1565c0', emoji: '🔵' },
  pink: { bg: '#e91e63', border: '#ad1457', emoji: '🩷' },
  orange: { bg: '#ff9800', border: '#ef6c00', emoji: '🟠' },
  purple: { bg: '#9c27b0', border: '#6a1b9a', emoji: '🟣' }
};

export const COLOR_LIST = Object.keys(COLORS);

export function getColorBg(color) {
  return COLORS[color]?.bg || COLORS.yellow.bg;
}

export function getColorBorder(color) {
  return COLORS[color]?.border || COLORS.yellow.border;
}

export function getColorEmoji(color) {
  return COLORS[color]?.emoji || COLORS.yellow.emoji;
}
