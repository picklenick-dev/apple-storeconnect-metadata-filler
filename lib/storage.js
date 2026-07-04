/**
 * Storage helper module for Chrome extension storage operations.
 * Uses chrome.storage.local for persisting translation sets.
 */

const STORAGE_KEYS = {
  TRANSLATION_SETS: 'translationSets',
  LAST_USED_SET: 'lastUsedSet',
  CURRENT_WORK: 'currentWork',
  FETCH_RESULTS: 'fetchResults',
  FETCH_STATUS: 'fetchStatus'
};

/**
 * Get all saved translation set names.
 * @returns {Promise<string[]>}
 */
async function listTranslationSets() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.TRANSLATION_SETS);
  const sets = result[STORAGE_KEYS.TRANSLATION_SETS] || {};
  return Object.keys(sets);
}

/**
 * Save a translation set.
 * @param {string} name - Set name
 * @param {Object} data - Translation data
 * @returns {Promise<void>}
 */
async function saveTranslationSet(name, data) {
  const result = await chrome.storage.local.get(STORAGE_KEYS.TRANSLATION_SETS);
  const sets = result[STORAGE_KEYS.TRANSLATION_SETS] || {};
  sets[name] = {
    ...data,
    updatedAt: new Date().toISOString(),
    createdAt: sets[name]?.createdAt || new Date().toISOString()
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.TRANSLATION_SETS]: sets });
}

/**
 * Load a translation set by name.
 * @param {string} name
 * @returns {Promise<Object|null>}
 */
async function loadTranslationSet(name) {
  const result = await chrome.storage.local.get(STORAGE_KEYS.TRANSLATION_SETS);
  const sets = result[STORAGE_KEYS.TRANSLATION_SETS] || {};
  return sets[name] || null;
}

/**
 * Delete a translation set.
 * @param {string} name
 * @returns {Promise<void>}
 */
async function deleteTranslationSet(name) {
  const result = await chrome.storage.local.get(STORAGE_KEYS.TRANSLATION_SETS);
  const sets = result[STORAGE_KEYS.TRANSLATION_SETS] || {};
  delete sets[name];
  await chrome.storage.local.set({ [STORAGE_KEYS.TRANSLATION_SETS]: sets });
  
  // Clear last used if it was this set
  const lastUsed = await getLastUsed();
  if (lastUsed === name) {
    await setLastUsed(null);
  }
}

/**
 * Get the last used translation set name.
 * @returns {Promise<string|null>}
 */
async function getLastUsed() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.LAST_USED_SET);
  return result[STORAGE_KEYS.LAST_USED_SET] || null;
}

/**
 * Set the last used translation set name.
 * @param {string|null} name
 * @returns {Promise<void>}
 */
async function setLastUsed(name) {
  await chrome.storage.local.set({ [STORAGE_KEYS.LAST_USED_SET]: name });
}

/**
 * Save current work-in-progress translation data (survives popup close).
 * @param {Object} data
 * @returns {Promise<void>}
 */
async function saveCurrentWork(data) {
  await chrome.storage.local.set({ [STORAGE_KEYS.CURRENT_WORK]: data });
}

/**
 * Load current work-in-progress data.
 * @returns {Promise<Object|null>}
 */
async function loadCurrentWork() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.CURRENT_WORK);
  return result[STORAGE_KEYS.CURRENT_WORK] || null;
}

/**
 * Save fetch results from background script.
 * @param {Object} data
 * @returns {Promise<void>}
 */
async function saveFetchResults(data) {
  await chrome.storage.local.set({ [STORAGE_KEYS.FETCH_RESULTS]: data });
}

/**
 * Load fetch results.
 * @returns {Promise<Object|null>}
 */
async function loadFetchResults() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.FETCH_RESULTS);
  return result[STORAGE_KEYS.FETCH_RESULTS] || null;
}

/**
 * Clear fetch results.
 * @returns {Promise<void>}
 */
async function clearFetchResults() {
  await chrome.storage.local.remove(STORAGE_KEYS.FETCH_RESULTS);
}

/**
 * Save fetch operation status.
 * @param {Object} status - { state: 'idle'|'running'|'complete'|'error', progress: string, error?: string }
 * @returns {Promise<void>}
 */
async function saveFetchStatus(status) {
  await chrome.storage.local.set({ [STORAGE_KEYS.FETCH_STATUS]: status });
}

/**
 * Load fetch operation status.
 * @returns {Promise<Object>}
 */
async function loadFetchStatus() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.FETCH_STATUS);
  return result[STORAGE_KEYS.FETCH_STATUS] || { state: 'idle', progress: '' };
}

/**
 * Export all translation sets as a JSON string.
 * @returns {Promise<string>}
 */
async function exportAllSets() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.TRANSLATION_SETS);
  return JSON.stringify(result[STORAGE_KEYS.TRANSLATION_SETS] || {}, null, 2);
}

/**
 * Import translation sets from a JSON string.
 * @param {string} jsonString
 * @returns {Promise<void>}
 */
async function importAllSets(jsonString) {
  const sets = JSON.parse(jsonString);
  await chrome.storage.local.set({ [STORAGE_KEYS.TRANSLATION_SETS]: sets });
}

// Expose as global for non-module contexts
if (typeof globalThis !== 'undefined') {
  globalThis.StorageHelper = {
    listTranslationSets,
    saveTranslationSet,
    loadTranslationSet,
    deleteTranslationSet,
    getLastUsed,
    setLastUsed,
    saveCurrentWork,
    loadCurrentWork,
    saveFetchResults,
    loadFetchResults,
    clearFetchResults,
    saveFetchStatus,
    loadFetchStatus,
    exportAllSets,
    importAllSets,
    STORAGE_KEYS
  };
}
