/**
 * App Store Connect Metadata Filler - Popup Script
 * 
 * Main UI logic for the extension popup.
 * Communicates with the content script in the active tab and
 * the background service worker for multi-step operations.
 */

'use strict';

// =============================================================================
// State
// =============================================================================

const state = {
  // Page info from content script
  pageInfo: null,
  isOnASCPage: false,
  
  // Languages detected on the page
  languages: [],
  currentLanguageIndex: -1,
  
  // Translation data: { [localeCode]: { promotionalText, description, whatsNew, keywords } }
  translations: {},
  
  // Saved sets
  savedSets: [],
  
  // Current save set name
  currentSetName: null,
  
  // Operation state
  isApplying: false,
  isFetching: false
};

// =============================================================================
// DOM References
// =============================================================================

const dom = {
  // Header
  appName: document.getElementById('app-name'),
  appVersion: document.getElementById('app-version'),
  
  // Messages
  notASCPage: document.getElementById('not-asc-page'),
  mainContent: document.getElementById('main-content'),
  
  // Toolbar
  savedSetsSelect: document.getElementById('saved-sets-select'),
  btnLoad: document.getElementById('btn-load'),
  btnSave: document.getElementById('btn-save'),
  btnDelete: document.getElementById('btn-delete'),
  btnExport: document.getElementById('btn-export'),
  btnImport: document.getElementById('btn-import'),
  importFileInput: document.getElementById('import-file-input'),
  btnFetch: document.getElementById('btn-fetch'),
  
  // Save dialog
  saveDialog: document.getElementById('save-dialog'),
  saveSetName: document.getElementById('save-set-name'),
  btnSaveConfirm: document.getElementById('btn-save-confirm'),
  btnSaveCancel: document.getElementById('btn-save-cancel'),
  
  // Language
  languageSelect: document.getElementById('language-select'),
  btnPrevLang: document.getElementById('btn-prev-lang'),
  btnNextLang: document.getElementById('btn-next-lang'),
  langProgress: document.getElementById('lang-progress'),
  
  // Fields
  fieldPromotionalText: document.getElementById('field-promotionalText'),
  fieldDescription: document.getElementById('field-description'),
  fieldWhatsNew: document.getElementById('field-whatsNew'),
  fieldKeywords: document.getElementById('field-keywords'),
  countPromotionalText: document.getElementById('count-promotionalText'),
  countDescription: document.getElementById('count-description'),
  countWhatsNew: document.getElementById('count-whatsNew'),
  countKeywords: document.getElementById('count-keywords'),
  
  // Actions
  btnApplyAll: document.getElementById('btn-apply-all'),
  btnCopyToAll: document.getElementById('btn-copy-to-all'),
  
  // Apply field checkboxes
  chkPromotionalText: document.getElementById('chk-promotionalText'),
  chkDescription: document.getElementById('chk-description'),
  chkWhatsNew: document.getElementById('chk-whatsNew'),
  chkKeywords: document.getElementById('chk-keywords'),
  
  // Status
  statusArea: document.getElementById('status-area'),
  progressBar: document.getElementById('progress-bar'),
  statusText: document.getElementById('status-text')
};

// =============================================================================
// Helper: Set button text without destroying SVG icon
// =============================================================================

/**
 * Sets the visible text label of a button that contains an SVG icon.
 * Finds the .btn-text span and updates it, or sets textContent if no span exists.
 */
function setBtnText(button, text) {
  const labelSpan = button.querySelector('.btn-text');
  if (labelSpan) {
    labelSpan.textContent = text;
  } else {
    // Fallback: preserve any child elements by only updating text nodes
    for (const child of button.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        child.textContent = text;
        return;
      }
    }
    // If no text node found, append one
    button.appendChild(document.createTextNode(text));
  }
}

/**
 * Sets HTML content of the button's label span, preserving the SVG icon.
 * Use for spinner states where the text needs HTML markup.
 */
function setBtnHtml(button, html) {
  const labelSpan = button.querySelector('.btn-text');
  if (labelSpan) {
    labelSpan.innerHTML = html;
  } else {
    // No .btn-text span — fall back to innerHTML (will destroy SVG)
    button.innerHTML = html;
  }
}

// =============================================================================
// Initialization
// =============================================================================

document.addEventListener('DOMContentLoaded', async () => {
  await initPopup();
  setupEventListeners();
});

async function initPopup() {
  try {
    // Get the active tab
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const activeTab = tabs[0];
    
    if (!activeTab || !activeTab.url || !activeTab.url.includes('appstoreconnect.apple.com')) {
      showNotASCPage();
      return;
    }
    
    // Try to ping the content script and get page info
    let pageInfo;
    try {
      const response = await chrome.tabs.sendMessage(activeTab.id, { action: 'GET_PAGE_INFO' });
      if (response && response.success) {
        pageInfo = response.data;
      }
    } catch (err) {
      // Content script might not be loaded yet
      console.warn('[Popup] Could not reach content script:', err.message);
      showNotASCPage();
      return;
    }
    
    if (!pageInfo || !pageInfo.appId) {
      showNotASCPage();
      return;
    }
    
    state.pageInfo = pageInfo;
    state.isOnASCPage = true;
    
    // Update header
    dom.appName.textContent = pageInfo.appName || 'App Store Connect';
    dom.appVersion.textContent = pageInfo.version ? `v${pageInfo.version}` : '';
    
    // Show main content
    dom.notASCPage.classList.add('hidden');
    dom.mainContent.classList.remove('hidden');
    
    // Always load languages and saved data
    await loadLanguages(activeTab.id);
    await loadSavedData();
    
    if (pageInfo.pageType === 'inflight') {
      // On the Prepare for Submission page — full functionality
      await checkPendingFetch();
    } else if (pageInfo.pageType === 'deliverable') {
      // On the Ready for Distribution page — read-only, no apply
      dom.btnApplyAll.disabled = true;
      setBtnText(dom.btnApplyAll, 'Switch to Prepare for Submission to apply');
      setBtnText(dom.btnFetch, 'Read All Current Values');
      dom.btnFetch.classList.remove('btn-primary');
      dom.btnFetch.classList.add('btn-outline');
    }
    
    // Select first language
    if (state.languages.length > 0) {
      selectLanguage(0);
    }
    
  } catch (err) {
    console.error('[Popup] Init error:', err);
    showNotASCPage();
  }
}

function showNotASCPage() {
  state.isOnASCPage = false;
  dom.notASCPage.classList.remove('hidden');
  dom.mainContent.classList.add('hidden');
}

// =============================================================================
// Language Loading
// =============================================================================

async function loadLanguages(tabId) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, { action: 'GET_AVAILABLE_LANGUAGES' });
    if (response && response.success) {
      state.languages = response.data;
      
      // Populate the language dropdown
      dom.languageSelect.innerHTML = '<option value="">-- Select Language --</option>';
      state.languages.forEach((lang, index) => {
        const option = document.createElement('option');
        option.value = index;
        option.textContent = `${lang.name} (${lang.code})${lang.isPrimary ? ' ★' : ''}${lang.isLocalized ? '' : ' [+ add]'}`;
        dom.languageSelect.appendChild(option);
      });
      
      // Initialize translations for each language
      state.languages.forEach(lang => {
        if (!state.translations[lang.code]) {
          state.translations[lang.code] = {
            promotionalText: '',
            description: '',
            whatsNew: '',
            keywords: ''
          };
        }
      });
    }
  } catch (err) {
    console.warn('[Popup] Could not load languages:', err.message);
  }
}

// =============================================================================
// Saved Data Loading
// =============================================================================

async function loadSavedData() {
  try {
    const currentAppId = state.pageInfo?.appId || '';
    
    // Load list of saved sets — always populate the dropdown
    const result = await chrome.storage.local.get('translationSets');
    const sets = result.translationSets || {};
    state.savedSets = Object.keys(sets);
    
    // Populate dropdown with app name context
    dom.savedSetsSelect.innerHTML = '<option value="">-- Saved Sets --</option>';
    state.savedSets.forEach(name => {
      const option = document.createElement('option');
      option.value = name;
      const setAppName = sets[name]?.appName || '';
      // Show app name in the dropdown if it differs from current app
      if (setAppName && setAppName !== state.pageInfo?.appName) {
        option.textContent = `${name} (${setAppName})`;
      } else {
        option.textContent = name;
      }
      dom.savedSetsSelect.appendChild(option);
    });
    
    // Load last used set — only if it belongs to this app
    const lastUsedResult = await chrome.storage.local.get('lastUsedSet');
    const lastUsed = lastUsedResult.lastUsedSet;
    if (lastUsed && sets[lastUsed]) {
      const setAppId = sets[lastUsed].appId || '';
      if (!currentAppId || setAppId === currentAppId) {
        dom.savedSetsSelect.value = lastUsed;
        state.currentSetName = lastUsed;
        loadSetData(sets[lastUsed]);
        console.log('[Popup] Auto-loaded last used set:', lastUsed);
      } else {
        console.log('[Popup] Skipped auto-load — set belongs to app', setAppId, 'current is', currentAppId);
      }
    }
    
    // Try loading current work (only if it matches this app)
    const workResult = await chrome.storage.local.get('currentWork');
    if (workResult.currentWork && workResult.currentWork.translations) {
      const workAppId = workResult.currentWork.appId || '';
      if (!currentAppId || workAppId === currentAppId) {
        const saved = workResult.currentWork.translations;
        Object.keys(saved).forEach(code => {
          if (!state.translations[code]) {
            state.translations[code] = {
              promotionalText: '',
              description: '',
              whatsNew: '',
              keywords: '',
              ...saved[code]
            };
          } else {
            const current = state.translations[code];
            if (!current.promotionalText && !current.description && 
                !current.whatsNew && !current.keywords) {
              Object.assign(state.translations[code], saved[code]);
            }
          }
        });
        console.log('[Popup] Restored unsaved work from previous session');
      }
    }
  } catch (err) {
    console.error('[Popup] Failed to load saved data:', err);
    // Still populate empty dropdown so user can at least see the UI
    dom.savedSetsSelect.innerHTML = '<option value="">-- Saved Sets --</option>';
  }
}

function loadSetData(setData) {
  if (!setData || !setData.fields) return;
  
  const { fields } = setData;
  
  // Apply fields to translations
  ['promotionalText', 'description', 'whatsNew', 'keywords'].forEach(fieldName => {
    const fieldData = fields[fieldName] || {};
    Object.keys(fieldData).forEach(localeCode => {
      if (!state.translations[localeCode]) {
        state.translations[localeCode] = {
          promotionalText: '',
          description: '',
          whatsNew: '',
          keywords: ''
        };
      }
      state.translations[localeCode][fieldName] = fieldData[localeCode];
    });
  });
  
  // Refresh current language display
  if (state.currentLanguageIndex >= 0) {
    displayCurrentLanguage();
  }
}

function collectSetData() {
  const fields = {
    promotionalText: {},
    description: {},
    whatsNew: {},
    keywords: {}
  };
  
  Object.keys(state.translations).forEach(localeCode => {
    const t = state.translations[localeCode];
    if (t.promotionalText) fields.promotionalText[localeCode] = t.promotionalText;
    if (t.description) fields.description[localeCode] = t.description;
    if (t.whatsNew) fields.whatsNew[localeCode] = t.whatsNew;
    if (t.keywords) fields.keywords[localeCode] = t.keywords;
  });
  
  return {
    name: state.currentSetName || 'Untitled',
    appId: state.pageInfo?.appId || '',
    appName: state.pageInfo?.appName || '',
    fields,
    updatedAt: new Date().toISOString()
  };
}

// =============================================================================
// Check for Pending Fetch Results
// =============================================================================

async function checkPendingFetch() {
  try {
    const result = await chrome.storage.local.get('fetchResults');
    const fetchResults = result.fetchResults;
    
    if (fetchResults && Object.keys(fetchResults).length > 0) {
      // Merge fetch results into translations
      Object.keys(fetchResults).forEach(localeCode => {
        if (!state.translations[localeCode]) {
          state.translations[localeCode] = {
            promotionalText: '',
            description: '',
            whatsNew: '',
            keywords: ''
          };
        }
        const fetched = fetchResults[localeCode];
        if (fetched.promotionalText) {
          state.translations[localeCode].promotionalText = fetched.promotionalText;
        }
        if (fetched.description) {
          state.translations[localeCode].description = fetched.description;
        }
      });
      
      // Clear fetch results
      await chrome.storage.local.remove('fetchResults');
      await chrome.storage.local.set({ fetchStatus: { state: 'idle', progress: '' } });
      
      // Refresh display
      if (state.currentLanguageIndex >= 0) {
        displayCurrentLanguage();
      }
      
      showStatus(`Fetched data for ${Object.keys(fetchResults).length} languages`, 'success');
      setTimeout(hideStatus, 3000);
    }
  } catch (err) {
    // Ignore
  }
}

// =============================================================================
// Language Selection & Navigation
// =============================================================================

function selectLanguage(index) {
  if (index < 0 || index >= state.languages.length) return;
  
  // Save current field values to state
  saveCurrentFieldsToState();
  
  state.currentLanguageIndex = index;
  dom.languageSelect.value = index;
  displayCurrentLanguage();
  updateLanguageProgress();
}

function displayCurrentLanguage() {
  const lang = state.languages[state.currentLanguageIndex];
  if (!lang) return;
  
  const t = state.translations[lang.code] || {
    promotionalText: '',
    description: '',
    whatsNew: '',
    keywords: ''
  };
  
  dom.fieldPromotionalText.value = t.promotionalText || '';
  dom.fieldDescription.value = t.description || '';
  dom.fieldWhatsNew.value = t.whatsNew || '';
  dom.fieldKeywords.value = t.keywords || '';
  
  updateCharCounts();
}

function saveCurrentFieldsToState() {
  if (state.currentLanguageIndex < 0 || state.currentLanguageIndex >= state.languages.length) return;
  
  const lang = state.languages[state.currentLanguageIndex];
  if (!lang) return;
  
  state.translations[lang.code] = {
    promotionalText: dom.fieldPromotionalText.value,
    description: dom.fieldDescription.value,
    whatsNew: dom.fieldWhatsNew.value,
    keywords: dom.fieldKeywords.value
  };
}

function updateLanguageProgress() {
  if (state.languages.length === 0) {
    dom.langProgress.textContent = '';
    return;
  }
  dom.langProgress.textContent = `${state.currentLanguageIndex + 1} / ${state.languages.length}`;
  
  // Update prev/next button states
  dom.btnPrevLang.disabled = state.currentLanguageIndex <= 0;
  dom.btnNextLang.disabled = state.currentLanguageIndex >= state.languages.length - 1;
}

// =============================================================================
// Character Counts
// =============================================================================

const CHAR_LIMITS = {
  promotionalText: 170,
  description: 4000,
  whatsNew: 4000,
  keywords: 100
};

function updateCharCounts() {
  updateCharCount('promotionalText');
  updateCharCount('description');
  updateCharCount('whatsNew');
  updateCharCount('keywords');
}

function updateCharCount(fieldName) {
  const field = dom[`field${capitalize(fieldName)}`];
  const counter = dom[`count${capitalize(fieldName)}`];
  if (!field || !counter) return;
  
  const len = field.value.length;
  const limit = CHAR_LIMITS[fieldName] || 9999;
  
  counter.textContent = `${len}/${limit}`;
  counter.classList.remove('warning', 'over');
  
  if (len >= limit) {
    counter.classList.add('over');
  } else if (len >= limit * 0.85) {
    counter.classList.add('warning');
  }
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

// =============================================================================
// Event Listeners
// =============================================================================

function setupEventListeners() {
  // Language navigation
  dom.languageSelect.addEventListener('change', () => {
    const index = parseInt(dom.languageSelect.value);
    if (!isNaN(index) && index >= 0) {
      selectLanguage(index);
    }
  });
  
  dom.btnPrevLang.addEventListener('click', () => {
    if (state.currentLanguageIndex > 0) {
      selectLanguage(state.currentLanguageIndex - 1);
    }
  });
  
  dom.btnNextLang.addEventListener('click', () => {
    if (state.currentLanguageIndex < state.languages.length - 1) {
      selectLanguage(state.currentLanguageIndex + 1);
    }
  });
  
  // Field input events (character counts + auto-save to state)
  dom.fieldPromotionalText.addEventListener('input', () => {
    updateCharCount('promotionalText');
    autoSaveCurrentWork();
  });
  dom.fieldDescription.addEventListener('input', () => {
    updateCharCount('description');
    autoSaveCurrentWork();
  });
  dom.fieldWhatsNew.addEventListener('input', () => {
    updateCharCount('whatsNew');
    autoSaveCurrentWork();
  });
  dom.fieldKeywords.addEventListener('input', () => {
    updateCharCount('keywords');
    autoSaveCurrentWork();
  });
  
  // Save/Load
  dom.btnSave.addEventListener('click', showSaveDialog);
  dom.btnSaveConfirm.addEventListener('click', handleSave);
  dom.btnSaveCancel.addEventListener('click', hideSaveDialog);
  dom.btnLoad.addEventListener('click', handleLoad);
  dom.btnDelete.addEventListener('click', handleDelete);
  
  // Export/Import
  dom.btnExport.addEventListener('click', handleExport);
  dom.btnImport.addEventListener('click', () => dom.importFileInput.click());
  dom.importFileInput.addEventListener('change', handleImport);
  
  // Fetch from previous version
  dom.btnFetch.addEventListener('click', handleFetch);
  
  // Apply all
  dom.btnApplyAll.addEventListener('click', handleApplyAll);
  
  // Copy to all
  dom.btnCopyToAll.addEventListener('click', handleCopyToAll);
  
  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey) {
      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          if (state.currentLanguageIndex > 0) selectLanguage(state.currentLanguageIndex - 1);
          break;
        case 'ArrowRight':
          e.preventDefault();
          if (state.currentLanguageIndex < state.languages.length - 1) selectLanguage(state.currentLanguageIndex + 1);
          break;
        case 's':
          e.preventDefault();
          handleApplyAll();
          break;
      }
    }
  });
}

// =============================================================================
// Auto-save current work (debounced)
// =============================================================================

let autoSaveTimeout;
function autoSaveCurrentWork() {
  saveCurrentFieldsToState();
  
  clearTimeout(autoSaveTimeout);
  autoSaveTimeout = setTimeout(async () => {
    try {
      await chrome.storage.local.set({
        currentWork: {
          translations: state.translations,
          appId: state.pageInfo?.appId || '',
          appName: state.pageInfo?.appName || '',
          timestamp: Date.now()
        }
      });
    } catch (e) {
      // Ignore
    }
  }, 500);
}

// =============================================================================
// Save/Load/Delete Handlers
// =============================================================================

function showSaveDialog() {
  saveCurrentFieldsToState();
  
  if (state.currentSetName) {
    dom.saveSetName.value = state.currentSetName;
  } else {
    dom.saveSetName.value = state.pageInfo?.appName 
      ? `${state.pageInfo.appName} v${state.pageInfo.version || '1.0'}`
      : '';
  }
  
  dom.saveDialog.classList.remove('hidden');
  dom.saveSetName.focus();
  dom.saveSetName.select();
}

function hideSaveDialog() {
  dom.saveDialog.classList.add('hidden');
}

async function handleSave() {
  const name = dom.saveSetName.value.trim();
  if (!name) {
    alert('Please enter a name for the translation set.');
    return;
  }
  
  const data = collectSetData();
  data.name = name;
  data.appId = state.pageInfo?.appId || '';
  data.updatedAt = new Date().toISOString();
  
  try {
    // Save to chrome.storage
    const result = await chrome.storage.local.get('translationSets');
    const sets = result.translationSets || {};
    sets[name] = data;
    await chrome.storage.local.set({ translationSets: sets });
    await chrome.storage.local.set({ lastUsedSet: name });
    
    // Verify the save actually persisted
    const verify = await chrome.storage.local.get('translationSets');
    const verifiedSets = verify.translationSets || {};
    if (!verifiedSets[name]) {
      throw new Error('Save verification failed — data was not persisted to storage');
    }
    
    state.currentSetName = name;
    state.savedSets = Object.keys(verifiedSets);
    
    // Refresh dropdown
    dom.savedSetsSelect.innerHTML = '<option value="">-- Saved Sets --</option>';
    state.savedSets.forEach(n => {
      const option = document.createElement('option');
      option.value = n;
      option.textContent = n;
      dom.savedSetsSelect.appendChild(option);
    });
    dom.savedSetsSelect.value = name;
    
    hideSaveDialog();
    showStatus(`Saved "${name}"`, 'success');
    setTimeout(hideStatus, 2000);
  } catch (err) {
    console.error('[Popup] Save error:', err);
    showStatus(`Save failed: ${err.message}`, 'error');
  }
}

async function handleLoad() {
  const name = dom.savedSetsSelect.value;
  if (!name) {
    showStatus('Please select a set to load', 'error');
    setTimeout(hideStatus, 2000);
    return;
  }
  
  try {
    const result = await chrome.storage.local.get('translationSets');
    const sets = result.translationSets || {};
    const setData = sets[name];
    
    if (!setData) {
      showStatus('Set not found', 'error');
      return;
    }
    
    state.currentSetName = name;
    await chrome.storage.local.set({ lastUsedSet: name });
    
    // Clear existing translations
    state.translations = {};
    state.languages.forEach(lang => {
      state.translations[lang.code] = {
        promotionalText: '',
        description: '',
        whatsNew: '',
        keywords: ''
      };
    });
    
    // Load set data
    loadSetData(setData);
    
    // Refresh display
    if (state.currentLanguageIndex >= 0) {
      displayCurrentLanguage();
    }
    
    showStatus(`Loaded "${name}"`, 'success');
    setTimeout(hideStatus, 2000);
  } catch (err) {
    showStatus(`Load failed: ${err.message}`, 'error');
  }
}

async function handleDelete() {
  const name = dom.savedSetsSelect.value;
  if (!name) return;
  
  if (!confirm(`Delete translation set "${name}"?`)) return;
  
  try {
    const result = await chrome.storage.local.get('translationSets');
    const sets = result.translationSets || {};
    delete sets[name];
    await chrome.storage.local.set({ translationSets: sets });
    
    if (state.currentSetName === name) {
      state.currentSetName = null;
    }
    
    // Refresh
    state.savedSets = Object.keys(sets);
    dom.savedSetsSelect.innerHTML = '<option value="">-- Saved Sets --</option>';
    state.savedSets.forEach(n => {
      const option = document.createElement('option');
      option.value = n;
      option.textContent = n;
      dom.savedSetsSelect.appendChild(option);
    });
    
    showStatus(`Deleted "${name}"`, 'success');
    setTimeout(hideStatus, 2000);
  } catch (err) {
    showStatus(`Delete failed: ${err.message}`, 'error');
  }
}

// =============================================================================
// Export/Import Handlers
// =============================================================================

async function handleExport() {
  saveCurrentFieldsToState();
  const data = collectSetData();
  const json = JSON.stringify(data, null, 2);
  
  // Create download
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${data.name.replace(/[^a-zA-Z0-9]/g, '_')}.json`;
  a.click();
  URL.revokeObjectURL(url);
  
  showStatus('Exported successfully', 'success');
  setTimeout(hideStatus, 2000);
}

function handleImport(event) {
  const file = event.target.files[0];
  if (!file) return;
  
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const data = JSON.parse(e.target.result);
      
      if (!data.fields) {
        throw new Error('Invalid format: missing "fields" property');
      }
      
      // Load into state
      state.currentSetName = data.name || 'Imported';
      state.translations = {};
      state.languages.forEach(lang => {
        state.translations[lang.code] = {
          promotionalText: '',
          description: '',
          whatsNew: '',
          keywords: ''
        };
      });
      
      loadSetData(data);
      
      // Refresh display
      if (state.currentLanguageIndex >= 0) {
        displayCurrentLanguage();
      }
      
      // Save to storage
      const result = await chrome.storage.local.get('translationSets');
      const sets = result.translationSets || {};
      sets[data.name || 'Imported'] = data;
      await chrome.storage.local.set({ translationSets: sets });
      
      // Refresh dropdown
      state.savedSets = Object.keys(sets);
      dom.savedSetsSelect.innerHTML = '<option value="">-- Saved Sets --</option>';
      state.savedSets.forEach(n => {
        const option = document.createElement('option');
        option.value = n;
        option.textContent = n;
        dom.savedSetsSelect.appendChild(option);
      });
      dom.savedSetsSelect.value = data.name || 'Imported';
      
      showStatus('Imported successfully', 'success');
      setTimeout(hideStatus, 2000);
    } catch (err) {
      showStatus(`Import failed: ${err.message}`, 'error');
    }
  };
  reader.readAsText(file);
  
  // Reset file input
  event.target.value = '';
}

// =============================================================================
// Fetch from Previous Version
// =============================================================================

async function handleFetch() {
  if (state.isFetching) return;
  
  if (!state.pageInfo || state.pageInfo.pageType === 'deliverable') {
    // On deliverable page, just read current values for all languages
    await readCurrentPageForAllLanguages();
    return;
  }
  
  if (!state.pageInfo.appId) {
    showStatus('Cannot detect app ID', 'error');
    return;
  }
  
  // Confirm
  if (!confirm(
    'The extension will navigate to the previous version of your app to fetch metadata.\n\n' +
    'The popup will close during this process. Once complete, you will be returned to this page.\n\n' +
    'Simply reopen this popup to see the fetched data.\n\nContinue?'
  )) return;
  
  state.isFetching = true;
  dom.btnFetch.disabled = true;
  setBtnHtml(dom.btnFetch, '<span class="spinner"></span> Starting fetch...');
  showStatus('Navigating to previous version... Popup will close. Reopen after.', 'info');
  
  try {
    // Get the list of localized language codes
    const localizedLangs = state.languages
      .filter(l => l.isLocalized)
      .map(l => ({ code: l.code, name: l.name }));
    
    if (localizedLangs.length === 0 && state.languages.length > 0) {
      // If none marked as localized, use all
      localizedLangs.push(...state.languages.map(l => ({ code: l.code, name: l.name })));
    }
    
    // Save current work before navigating away
    saveCurrentFieldsToState();
    await chrome.storage.local.set({
      currentWork: {
        translations: state.translations,
        appId: state.pageInfo?.appId || '',
        appName: state.pageInfo?.appName || '',
        timestamp: Date.now()
      }
    });
    
    // Send fetch request to background - don't await since popup will close
    chrome.runtime.sendMessage({
      action: 'FETCH_PREVIOUS_VERSION',
      data: {
        appId: state.pageInfo.appId,
        languages: localizedLangs
      }
    });
    
    // The popup will close shortly when the tab navigates.
    // Results will be available via chrome.storage when the user reopens.
    
  } catch (err) {
    console.error('[Popup] Fetch error:', err);
    showStatus(`Fetch error: ${err.message}`, 'error');
    state.isFetching = false;
    dom.btnFetch.disabled = false;
    setBtnText(dom.btnFetch, 'Fetch from Previous Version');
  }
}

/**
 * On deliverable page: read current field values for all languages.
 */
async function readCurrentPageForAllLanguages() {
  if (state.isFetching) return;
  
  state.isFetching = true;
  dom.btnFetch.disabled = true;
  setBtnHtml(dom.btnFetch, '<span class="spinner"></span> Reading...');
  
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabId = tabs[0]?.id;
  if (!tabId) {
    showStatus('Cannot access tab', 'error');
    state.isFetching = false;
    dom.btnFetch.disabled = false;
    setBtnText(dom.btnFetch, 'Read All Current Values');
    return;
  }
  
  const localizedLangs = state.languages.filter(l => l.isLocalized);
  const languagesToRead = localizedLangs.length > 0 ? localizedLangs : state.languages;
  
  let count = 0;
  for (const lang of languagesToRead) {
    try {
      // Switch language
      await chrome.tabs.sendMessage(tabId, {
        action: 'SWITCH_LANGUAGE',
        data: { localeCode: lang.code }
      });
      
      // Wait for form to update
      await sleep(800);
      
      // Read fields
      const response = await chrome.tabs.sendMessage(tabId, { action: 'READ_FIELDS' });
      if (response && response.success) {
        if (!state.translations[lang.code]) {
          state.translations[lang.code] = {
            promotionalText: '',
            description: '',
            whatsNew: '',
            keywords: ''
          };
        }
        state.translations[lang.code] = response.data;
        count++;
      }
      
      showStatus(`Reading ${lang.name}... (${count}/${languagesToRead.length})`, 'info');
    } catch (err) {
      console.warn(`[Popup] Failed to read ${lang.name}:`, err);
    }
  }
  
  // Refresh display
  if (state.currentLanguageIndex >= 0) {
    displayCurrentLanguage();
  }
  
  showStatus(`Read values for ${count} languages`, 'success');
  setTimeout(hideStatus, 3000);
  
  state.isFetching = false;
  dom.btnFetch.disabled = false;
  setBtnText(dom.btnFetch, 'Read All Current Values');
}

// =============================================================================
// Apply All Translations
// =============================================================================

async function handleApplyAll() {
  if (state.isApplying) return;
  if (!state.pageInfo || state.pageInfo.pageType !== 'inflight') {
    showStatus('Please navigate to the Prepare for Submission page', 'error');
    return;
  }
  
  // Save current field values
  saveCurrentFieldsToState();
  
  // Read which fields the user wants to apply
  const enabledFields = [];
  if (dom.chkPromotionalText.checked) enabledFields.push('promotionalText');
  if (dom.chkDescription.checked) enabledFields.push('description');
  if (dom.chkWhatsNew.checked) enabledFields.push('whatsNew');
  if (dom.chkKeywords.checked) enabledFields.push('keywords');
  
  if (enabledFields.length === 0) {
    showStatus('Select at least one field to apply', 'error');
    setTimeout(hideStatus, 3000);
    return;
  }
  
  // Count translations that have content in the enabled fields
  const languagesWithContent = Object.entries(state.translations)
    .filter(([, fields]) => enabledFields.some(f => fields[f])
    );
  
  if (languagesWithContent.length === 0) {
    showStatus('No translations to apply for the selected fields. Fill in some fields first.', 'error');
    setTimeout(hideStatus, 3000);
    return;
  }
  
  const fieldNames = enabledFields.map(f => {
    const map = { promotionalText: 'Promotional Text', description: 'Description', whatsNew: "What's New", keywords: 'Keywords' };
    return map[f] || f;
  }).join(', ');
  
  if (!confirm(
    `Apply translations to ${languagesWithContent.length} language(s)?\n\n` +
    `Fields: ${fieldNames}\n\n` +
    `This will overwrite the fields on the current page.`
  )) return;
  
  state.isApplying = true;
  dom.btnApplyAll.disabled = true;
  setBtnHtml(dom.btnApplyAll, '<span class="spinner"></span> Applying...');
  
  // Build translations object — only include enabled fields
  const translations = {};
  languagesWithContent.forEach(([code, fields]) => {
    const filtered = {};
    enabledFields.forEach(f => {
      if (fields[f]) filtered[f] = fields[f];
    });
    if (Object.keys(filtered).length > 0) {
      translations[code] = filtered;
    }
  });
  
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabId = tabs[0]?.id;
  
  if (!tabId) {
    showStatus('Cannot access tab', 'error');
    resetApplyButton();
    return;
  }
  
  // Show progress
  dom.statusArea.classList.remove('hidden');
  dom.progressBar.style.width = '0%';
  dom.statusText.textContent = 'Starting...';
  
  // Apply translations one by one (content script handles the iteration)
  try {
    const response = await chrome.tabs.sendMessage(tabId, {
      action: 'APPLY_ALL_LANGUAGES',
      data: {
        translations,
        onProgress: true
      }
    });
    
    if (response && response.success) {
      const { success, failed } = response.data;
      
      if (failed.length === 0) {
        showStatus(`Applied ${success.length} languages. Remember to save your changes.`, 'success');
        dom.progressBar.style.width = '100%';
      } else {
        showStatus(
          `Applied ${success.length}/${success.length + failed.length} languages. Failed: ${failed.join(', ')}`,
          'error'
        );
        dom.progressBar.style.width = `${(success.length / (success.length + failed.length)) * 100}%`;
      }
    } else {
      showStatus(`Apply failed: ${response?.error || 'Unknown error'}`, 'error');
    }
  } catch (err) {
    console.error('[Popup] Apply error:', err);
    showStatus(`Apply failed: ${err.message}`, 'error');
  }
  
  resetApplyButton();
}

function resetApplyButton() {
  state.isApplying = false;
  dom.btnApplyAll.disabled = false;
  setBtnText(dom.btnApplyAll, 'Apply All Translations');
}

// =============================================================================
// Copy to All Languages
// =============================================================================

async function handleCopyToAll() {
  saveCurrentFieldsToState();
  
  if (state.currentLanguageIndex < 0) {
    showStatus('Select a language first', 'error');
    setTimeout(hideStatus, 2000);
    return;
  }
  
  const currentLang = state.languages[state.currentLanguageIndex];
  const currentFields = state.translations[currentLang.code];
  
  if (!currentFields) return;
  
  if (!confirm(
    `Copy all field values from ${currentLang.name} to ALL other languages?\n\n` +
    `This will overwrite existing translations for other languages.`
  )) return;
  
  let count = 0;
  state.languages.forEach(lang => {
    if (lang.code !== currentLang.code) {
      state.translations[lang.code] = { ...currentFields };
      count++;
    }
  });
  
  // Refresh display
  displayCurrentLanguage();
  
  // Auto-save
  autoSaveCurrentWork();
  
  showStatus(`Copied to ${count} languages`, 'success');
  setTimeout(hideStatus, 2000);
}

// =============================================================================
// Status Display
// =============================================================================

function showStatus(message, type) {
  dom.statusArea.classList.remove('hidden');
  dom.statusText.textContent = message;
  
  // Color the text based on type
  switch (type) {
    case 'success':
      dom.statusText.style.color = '#34c759';
      break;
    case 'error':
      dom.statusText.style.color = '#ff3b30';
      break;
    case 'info':
      dom.statusText.style.color = '#0070c9';
      break;
    default:
      dom.statusText.style.color = '#6e6e73';
  }
}

function hideStatus() {
  dom.statusArea.classList.add('hidden');
  dom.progressBar.style.width = '0%';
}

// =============================================================================
// Listen for progress updates from content script (via background)
// =============================================================================

chrome.runtime.onMessage.addListener((message) => {
  if (message.action === 'APPLY_PROGRESS') {
    const { current, total, language, status: langStatus } = message.data;
    dom.progressBar.style.width = `${(current / total) * 100}%`;
    
    if (langStatus === 'success') {
      dom.statusText.textContent = `Applied ${language} (${current}/${total})`;
      dom.statusText.style.color = '#34c759';
    } else {
      dom.statusText.textContent = `Failed: ${language} (${current}/${total})`;
      dom.statusText.style.color = '#ff3b30';
    }
  }
});

// =============================================================================
// Utility
// =============================================================================

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
