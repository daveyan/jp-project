// Backup export, native share-sheet handoff, and safe JSON import/merge.

import { markExported, buildBackupPayload, mergeBackupData } from './state.js';
import { showToast } from './ui.js';

function backupFileName() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `perapera-backup-${yyyy}-${mm}-${dd}.json`;
}

function makeBackupFile() {
  const payload = JSON.stringify(buildBackupPayload(), null, 2);
  const name = backupFileName();
  const blob = new Blob([payload], { type: 'application/json' });
  return { blob, name };
}

export function exportBackupDownload(onRender) {
  try {
    const { blob, name } = makeBackupFile();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    markExported();
    showToast(`Saved ${name}`);
    if (onRender) onRender();
  } catch {
    showToast('Could not export backup.');
  }
}

export async function shareBackupFile(onRender) {
  try {
    const { blob, name } = makeBackupFile();
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'PeraPera Backup' });
      markExported();
      showToast('Backup shared.');
      if (onRender) onRender();
      return;
    }
    exportBackupDownload(onRender);
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    exportBackupDownload(onRender);
  }
}

export async function handleImportFile(inputEl, { onRender, onImported } = {}) {
  const file = inputEl.files && inputEl.files[0];
  inputEl.value = '';
  if (!file) return;

  if (file.size > 1024 * 1024) {
    showToast('Backup file is too large (max 1 MB).');
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    showToast('That file isn’t valid JSON.');
    return;
  }

  if (!parsed || typeof parsed !== 'object' || parsed.app !== 'perapera') {
    showToast('Not a PeraPera backup file.');
    return;
  }

  if (parsed.schema !== 1) {
    showToast(`Unsupported backup version (${String(parsed.schema)}).`);
    return;
  }

  if (!parsed.data || typeof parsed.data !== 'object') {
    showToast('Backup file has no data.');
    return;
  }

  const { totalPhrases, newPhrases, scenesMerged } = mergeBackupData(parsed.data);
  if (onImported) onImported();
  if (totalPhrases > 0) {
    showToast(`Imported ${totalPhrases} ${totalPhrases === 1 ? 'phrase' : 'phrases'} (${newPhrases} new)`);
  } else if (scenesMerged > 0) {
    showToast(`Imported progress for ${scenesMerged} ${scenesMerged === 1 ? 'scene' : 'scenes'}`);
  } else {
    showToast('Backup already up to date.');
  }
  if (onRender) onRender();
}
