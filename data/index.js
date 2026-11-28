async function loadJson(relPath) {
  const res = await fetch(new URL(relPath, import.meta.url));
  if (!res.ok) throw new Error(`Failed to load ${relPath} (${res.status})`);
  return res.json();
}

let scenes = [];
let loadError = null;

try {
  const [vibesScenes, speakScenes] = await Promise.all([
    loadJson('./vibes-scenes.json'),
    loadJson('./speak-scenes.json')
  ]);
  scenes = [...vibesScenes, ...speakScenes];
} catch (err) {
  loadError = err?.message || 'Unable to load scenes.';
}

export const SCENES = scenes;
export const LOAD_ERROR = loadError;

export const CATEGORIES = [
  { id: 'all', label: 'All Vibes' },
  { id: 'japan', label: 'Japan Talk' },
  { id: 'watches', label: 'Watches' },
  { id: 'vtuber', label: 'VTuber / Stream' }
];

export function getSceneById(id) {
  return SCENES.find(s => s.id === id) || null;
}
