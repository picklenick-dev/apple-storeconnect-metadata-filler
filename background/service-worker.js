/**
 * App Store Connect Metadata Filler - Background Service Worker
 * 
 * Orchestrates multi-step operations:
 * - Fetching metadata from the previous app version across all languages
 * - Coordinating page navigations and content script interactions
 */

'use strict';

// =============================================================================
// State Management
// =============================================================================

let currentOperation = null; // { type, tabId, languages, results, status }

// =============================================================================
// Message Handler
// =============================================================================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const { action, data } = message;
  
  switch (action) {
    case 'CONTENT_SCRIPT_READY': {
      handleContentScriptReady(data, sender);
      break;
    }
    
    case 'FETCH_PREVIOUS_VERSION': {
      // Acknowledge immediately - the popup will close when we navigate
      sendResponse({ success: true, data: { message: 'Fetch started. Reopen popup after completion.' } });
      // Start the actual fetch asynchronously (don't await - popup is closing)
      startFetchOperation(data, sender).catch(err => {
        console.error('[ASC Filler BG] Fetch operation failed:', err);
        try {
          chrome.storage.local.set({
            fetchStatus: { state: 'error', progress: 'Fetch failed', error: err.message }
          });
        } catch (e) { /* ignore */ }
      });
      return false;
    }
    
    case 'GET_FETCH_STATUS': {
      // Return current status from storage or operation state
      chrome.storage.local.get('fetchStatus').then(result => {
        sendResponse({ 
          success: true, 
          data: result.fetchStatus || { state: 'idle', progress: '' }
        });
      }).catch(() => {
        sendResponse({ success: true, data: { state: 'idle', progress: '' } });
      });
      return true; // Async response
    }
    
    case 'CANCEL_OPERATION': {
      cancelCurrentOperation();
      sendResponse({ success: true });
      break;
    }
    
    case 'APPLY_PROGRESS': {
      // Forward progress from content script to popup
      if (currentOperation && currentOperation.onProgress) {
        currentOperation.onProgress(data);
      }
      break;
    }
    
    default:
      // Ignore unknown messages
      break;
  }
  
  return false;
});

// =============================================================================
// Content Script Ready Handler
// =============================================================================

function handleContentScriptReady(pageInfo, sender) {
  console.log('[ASC Filler BG] Content script ready on:', pageInfo.pageType);
  
  // If there's an active fetch operation waiting for a page load, signal it
  if (currentOperation && currentOperation.type === 'fetch' && 
      currentOperation.tabId === sender.tab?.id) {
    
    if (pageInfo.pageType === 'deliverable') {
      // We arrived at the previous version page - start scraping languages
      currentOperation._pageReady = true;
      processFetchPage(sender.tab.id);
    } else if (pageInfo.pageType === 'inflight' && currentOperation._returning) {
      // We're back on the original page - fetch complete
      completeFetchOperation();
    }
  }
}

// =============================================================================
// Fetch Operation
// =============================================================================

/**
 * Start the fetch-from-previous-version operation.
 * The popup will close during this operation since we navigate tabs.
 * Results are always saved to chrome.storage for retrieval on next popup open.
 */
async function startFetchOperation(data, sender) {
  const { appId, languages } = data;
  
  if (currentOperation) {
    console.warn('[ASC Filler BG] Another operation already in progress, cancelling');
    cancelCurrentOperation();
    await sleep(500);
  }
  
  currentOperation = {
    type: 'fetch',
    tabId: sender.tab?.id,
    appId,
    languages: languages || [],
    results: {},
    currentIndex: 0,
    _pageReady: false,
    _returning: false
  };
  
  console.log('[ASC Filler BG] Starting fetch operation for app:', appId);
  
  // Save initial status
  try {
    await chrome.storage.local.set({
      fetchStatus: { state: 'running', progress: 'Navigating to previous version...' }
    });
  } catch (e) { /* ignore */ }
  
  // Navigate to the previous version (deliverable) page
  const deliverableUrl = `https://appstoreconnect.apple.com/apps/${appId}/distribution/ios/version/deliverable`;
  
  try {
    await chrome.tabs.update(currentOperation.tabId, { url: deliverableUrl });
  } catch (err) {
    currentOperation = null;
    try {
      await chrome.storage.local.set({
        fetchStatus: { state: 'error', progress: `Navigation failed: ${err.message}` }
      });
    } catch (e) { /* ignore */ }
    throw err;
  }
  
  // Set a timeout for the entire operation
  currentOperation._timeout = setTimeout(() => {
    if (currentOperation) {
      console.warn('[ASC Filler BG] Fetch timed out');
      failFetchOperation('Fetch operation timed out after 2 minutes');
    }
  }, 120000);
}

/**
 * Process the fetch: switch languages and read fields on the deliverable page.
 */
async function processFetchPage(tabId) {
  if (!currentOperation || currentOperation.type !== 'fetch') return;
  
  const { languages } = currentOperation;
  
  // If no languages provided, first get available languages from the page
  if (languages.length === 0) {
    try {
      const response = await chrome.tabs.sendMessage(tabId, {
        action: 'GET_AVAILABLE_LANGUAGES'
      });
      if (response.success) {
        currentOperation.languages = response.data.filter(l => l.isLocalized);
        console.log('[ASC Filler BG] Detected languages:', currentOperation.languages.length);
      }
    } catch (err) {
      console.error('[ASC Filler BG] Failed to get languages:', err);
      failFetchOperation('Failed to detect available languages');
      return;
    }
  }
  
  // Start processing languages one by one
  processNextLanguage(tabId);
}

/**
 * Process the next language in the queue.
 */
async function processNextLanguage(tabId) {
  if (!currentOperation || currentOperation.type !== 'fetch') return;
  
  const { languages, currentIndex, results } = currentOperation;
  
  if (currentIndex >= languages.length) {
    // All languages processed - navigate back to inflight page
    returnToInflightPage(tabId);
    return;
  }
  
  const lang = languages[currentIndex];
  console.log(`[ASC Filler BG] Processing language ${currentIndex + 1}/${languages.length}: ${lang.name}`);
  
  try {
    // Switch to this language on the page
    const switchResponse = await chrome.tabs.sendMessage(tabId, {
      action: 'SWITCH_LANGUAGE',
      data: { localeCode: lang.code }
    });
    
    if (!switchResponse || !switchResponse.success) {
      console.warn(`[ASC Filler BG] Failed to switch to ${lang.name}, skipping`);
      currentOperation.currentIndex++;
      processNextLanguage(tabId);
      return;
    }
    
    // Small delay to ensure form is fully rendered
    await sleep(500);
    
    // Read the field values
    const readResponse = await chrome.tabs.sendMessage(tabId, {
      action: 'READ_FIELDS'
    });
    
    if (readResponse && readResponse.success) {
      currentOperation.results[lang.code] = readResponse.data;
      console.log(`[ASC Filler BG] Fetched fields for ${lang.name}:`, 
        Object.entries(readResponse.data)
          .filter(([, v]) => v)
          .map(([k]) => k)
          .join(', ') || 'all empty');
    }
    
    // Update progress in storage so popup can poll
    saveFetchProgress();
    
  } catch (err) {
    console.error(`[ASC Filler BG] Error processing ${lang.name}:`, err);
  }
  
  // Move to next language
  currentOperation.currentIndex++;
  processNextLanguage(tabId);
}

/**
 * Navigate back to the inflight (Prepare for Submission) page.
 */
async function returnToInflightPage(tabId) {
  if (!currentOperation) return;
  
  currentOperation._returning = true;
  const inflightUrl = `https://appstoreconnect.apple.com/apps/${currentOperation.appId}/distribution/ios/version/inflight`;
  
  try {
    await chrome.tabs.update(tabId, { url: inflightUrl });
  } catch (err) {
    console.error('[ASC Filler BG] Failed to return to inflight page:', err);
    completeFetchOperation();
  }
}

/**
 * Complete the fetch operation - save results to storage for popup to retrieve.
 */
function completeFetchOperation() {
  if (!currentOperation) return;
  
  clearTimeout(currentOperation._timeout);
  
  const results = { ...currentOperation.results };
  const appId = currentOperation.appId;
  
  console.log('[ASC Filler BG] Fetch complete. Languages fetched:', Object.keys(results).length);
  
  // Store results in chrome.storage for popup retrieval
  try {
    chrome.storage.local.set({ 
      fetchResults: results,
      fetchStatus: { 
        state: 'complete', 
        progress: `Fetched ${Object.keys(results).length} languages`,
        appId
      }
    });
    
    // Show a notification if the API is available
    if (chrome.notifications) {
      chrome.notifications.create({
        type: 'basic',
        iconUrl: 'icons/icon48.png',
        title: 'ASC Metadata Filler',
        message: `Fetched metadata for ${Object.keys(results).length} languages from previous version. Reopen the extension to use the data.`
      }).catch(() => {});
    }
  } catch (e) {
    console.error('[ASC Filler BG] Failed to save results:', e);
  }
  
  currentOperation = null;
}

/**
 * Fail the fetch operation - save error state to storage.
 */
function failFetchOperation(error) {
  if (!currentOperation) return;
  
  clearTimeout(currentOperation._timeout);
  
  currentOperation = null;
  
  try {
    chrome.storage.local.set({
      fetchStatus: { state: 'error', progress: 'Fetch failed', error }
    });
  } catch (e) {
    // Ignore
  }
}

/**
 * Cancel the current operation.
 */
function cancelCurrentOperation() {
  if (currentOperation) {
    clearTimeout(currentOperation._timeout);
    currentOperation = null;
    console.log('[ASC Filler BG] Operation cancelled');
  }
}

/**
 * Save fetch progress to storage for popup polling.
 */
function saveFetchProgress() {
  if (!currentOperation) return;
  
  const { languages, currentIndex, results } = currentOperation;
  try {
    chrome.storage.local.set({
      fetchStatus: {
        state: 'running',
        progress: `Fetched ${currentIndex}/${languages.length} languages`,
        current: currentIndex,
        total: languages.length
      },
      fetchResults: results
    });
  } catch (e) {
    // Ignore
  }
}

// =============================================================================
// Utilities
// =============================================================================

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// =============================================================================
// Tab Close Handler
// =============================================================================

chrome.tabs.onRemoved.addListener((tabId) => {
  if (currentOperation && currentOperation.tabId === tabId) {
    cancelCurrentOperation();
  }
});

console.log('[ASC Filler BG] Background service worker started');
