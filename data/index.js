async function loadJson(relPath) {
  const res = await fetch(new URL(relPath, import.meta.url));
  if (!res.ok) throw new Error(`Failed to load ${relPath}: ${res.status}`);
  return res.json();
}

const [VIBES_SCENES, SPEAK_SCENES] = await Promise.all([
  loadJson('./vibes-scenes.json'),
  loadJson('./speak-scenes.json')
]);

export const SCENES = [
  ...VIBES_SCENES,
  ...SPEAK_SCENES
];

export const CATEGORIES = [
  { id: 'all', label: 'All Vibes' },
  { id: 'japan', label: 'Japan Talk' },
  { id: 'watches', label: 'Watches' },
  { id: 'vtuber', label: 'VTuber / Stream' }
];

export function getSceneById(id) {
  return SCENES.find(s => s.id === id) || null;
}
