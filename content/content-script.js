/**
 * App Store Connect Content Script
 * 
 * Injected into appstoreconnect.apple.com pages.
 * Handles: page detection, React input manipulation, language switching,
 * field reading/writing, and SPA navigation detection.
 */

'use strict';

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Set a value on a React-controlled input/textarea element.
 * Uses the native value setter + dispatches input/change events
 * to trigger React's synthetic event system.
 */
function setReactValue(element, value) {
  if (!element) return;
  
  // Determine the correct prototype based on element type
  const tagName = element.tagName.toLowerCase();
  const proto = tagName === 'textarea' 
    ? window.HTMLTextAreaElement.prototype 
    : window.HTMLInputElement.prototype;
  
  // Use the native setter
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value');
  if (nativeSetter && nativeSetter.set) {
    nativeSetter.set.call(element, value);
  }
  
  // Dispatch events that React listens to
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  
  // For React 16+, also try to trigger the synthetic event
  // by focusing and blurring
  element.focus();
  element.blur();
}

/**
 * Get the native value from a React-controlled input.
 */
function getReactValue(element) {
  if (!element) return '';
  return element.value;
}

/**
 * Wait for an element matching a selector to appear in the DOM.
 */
function waitForElement(selector, timeout = 5000) {
  return new Promise((resolve, reject) => {
    // Check if already exists
    const existing = document.querySelector(selector);
    if (existing) return resolve(existing);
    
    const observer = new MutationObserver(() => {
      const element = document.querySelector(selector);
      if (element) {
        observer.disconnect();
        resolve(element);
      }
    });
    
    observer.observe(document.body, { childList: true, subtree: true });
    
    setTimeout(() => {
      observer.disconnect();
      reject(new Error(`Timeout waiting for element: ${selector}`));
    }, timeout);
  });
}

/**
 * Wait for a specified number of milliseconds.
 */
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Wait for the React form to stabilize after a language switch.
 * Uses a polling approach on the promotionalText field.
 */
async function waitForFormStabilize(timeout = 5000) {
  const startTime = Date.now();
  let lastValue = '';
  let stableCount = 0;
  
  while (Date.now() - startTime < timeout) {
    const textarea = document.querySelector('#promotionalText');
    const currentValue = textarea ? textarea.value : '';
    
    if (currentValue === lastValue) {
      stableCount++;
      if (stableCount >= 3) {
        // Value has been stable for 3 consecutive checks (300ms)
        return true;
      }
    } else {
      stableCount = 0;
      lastValue = currentValue;
    }
    
    await delay(100);
  }
  
  // Timed out but may still be usable
  return false;
}

// =============================================================================
// Page Detection
// =============================================================================

/**
 * Extract app information from the current page URL and DOM.
 */
function detectPageInfo() {
  const url = window.location.href;
  const pathname = window.location.pathname;
  
  // Extract app ID from URL: /apps/{appId}/...
  const appIdMatch = pathname.match(/\/apps\/(\d+)/);
  const appId = appIdMatch ? appIdMatch[1] : null;
  
  // Determine page type
  let pageType = 'unknown';
  if (pathname.includes('/version/inflight')) {
    pageType = 'inflight'; // Prepare for Submission
  } else if (pathname.includes('/version/deliverable')) {
    pageType = 'deliverable'; // Ready for Distribution
  }
  
  // Extract version number from the page heading
  let version = '';
  const headingEl = document.querySelector('h2');
  if (headingEl) {
    const versionMatch = headingEl.textContent.match(/Version\s+([\d.]+)/);
    if (versionMatch) {
      version = versionMatch[1];
    }
  }
  
  // Get app name from sidebar or page
  let appName = '';
  const appIcon = document.querySelector('[role="img"][aria-label]');
  if (appIcon) {
    appName = appIcon.getAttribute('aria-label') || '';
  }
  
  // Detect current language from the language button
  let currentLanguage = '';
  const langButton = document.querySelector('button[aria-haspopup="menu"] span');
  if (langButton) {
    currentLanguage = langButton.textContent.trim();
  }
  
  return {
    url,
    appId,
    pageType,
    version,
    appName,
    currentLanguage
  };
}

// =============================================================================
// Language Name → Locale Code Lookup Table
// Built from Apple's supported languages on App Store Connect.
// Used because the deliverable page does NOT include data-id attributes on menuitems.
// =============================================================================

const LANGUAGE_NAME_TO_CODE = {
  'Norwegian': 'no',
  'Arabic': 'ar-SA',
  'Bangla': 'bn-BD',
  'Catalan': 'ca',
  'Chinese (Simplified)': 'zh-Hans',
  'Chinese (Traditional)': 'zh-Hant',
  'Croatian': 'hr',
  'Czech': 'cs',
  'Danish': 'da',
  'Dutch': 'nl-NL',
  'English (Australia)': 'en-AU',
  'English (Canada)': 'en-CA',
  'English (U.K.)': 'en-GB',
  'English (U.S.)': 'en-US',
  'Finnish': 'fi',
  'French': 'fr-FR',
  'French (Canada)': 'fr-CA',
  'German': 'de-DE',
  'Greek': 'el',
  'Gujarati': 'gu-IN',
  'Hebrew': 'he',
  'Hindi': 'hi',
  'Hungarian': 'hu',
  'Indonesian': 'id',
  'Italian': 'it',
  'Japanese': 'ja',
  'Kannada': 'kn-IN',
  'Korean': 'ko',
  'Malay': 'ms',
  'Malayalam': 'ml-IN',
  'Marathi': 'mr-IN',
  'Odia': 'or-IN',
  'Polish': 'pl',
  'Portuguese (Brazil)': 'pt-BR',
  'Portuguese (Portugal)': 'pt-PT',
  'Punjabi': 'pa-IN',
  'Romanian': 'ro',
  'Russian': 'ru',
  'Slovak': 'sk',
  'Slovenian': 'sl-SI',
  'Spanish (Mexico)': 'es-MX',
  'Spanish (Spain)': 'es-ES',
  'Swedish': 'sv',
  'Tamil': 'ta-IN',
  'Telugu': 'te-IN',
  'Thai': 'th',
  'Turkish': 'tr',
  'Ukrainian': 'uk',
  'Urdu': 'ur-PK',
  'Vietnamese': 'vi'
};

/**
 * Reverse lookup: locale code → language name
 */
const LANGUAGE_CODE_TO_NAME = {};
for (const [name, code] of Object.entries(LANGUAGE_NAME_TO_CODE)) {
  LANGUAGE_CODE_TO_NAME[code] = name;
}

/**
 * Get locale code from language display name.
 */
function getCodeFromName(name) {
  return LANGUAGE_NAME_TO_CODE[name] || null;
}

/**
 * Get language display name from locale code.
 */
function getNameFromCode(code) {
  return LANGUAGE_CODE_TO_NAME[code] || code;
}

// =============================================================================
// Language Detection
// =============================================================================

/**
 * Open the language popover and extract the list of available languages.
 * Works on both inflight (data-id based) and deliverable (name-only) pages.
 * Leaves the popover open after returning (caller should close it).
 */
async function getAvailableLanguages() {
  // Find the language button
  const langButton = document.querySelector('button[aria-haspopup="menu"]');
  if (!langButton) {
    console.warn('[ASC Filler] Language button not found');
    return [];
  }
  
  // Check if the popover is already open
  const isExpanded = langButton.getAttribute('aria-expanded') === 'true';
  
  if (!isExpanded) {
    // Click to open the popover
    langButton.click();
    // Wait for the menu to appear
    await delay(500);
  }
  
  // Wait for the menu to be in the DOM
  let menu;
  try {
    menu = await waitForElement('[role="menu"]', 3000);
  } catch (e) {
    console.warn('[ASC Filler] Language menu did not appear');
    return [];
  }
  
  // Parse menu items
  const languages = [];
  const menuItems = menu.querySelectorAll('button[role="menuitem"]');
  
  menuItems.forEach(item => {
    const dataId = item.getAttribute('data-id') || '';
    const ariaLabel = item.getAttribute('aria-label') || '';
    const textContent = item.textContent.trim();
    
    if (!textContent) return;
    
    // Try to get locale code from data-id first (inflight page format)
    let localeCode = null;
    const removeMatch = dataId.match(/^removeLocale_(.+)$/);
    const addMatch = dataId.match(/^addLocale_(.+)$/);
    
    if (removeMatch) {
      localeCode = removeMatch[1];
    } else if (addMatch) {
      localeCode = addMatch[1];
    } else {
      // Fallback: use name→code lookup (deliverable page format)
      localeCode = getCodeFromName(textContent);
    }
    
    // Check if it's the primary language
    const isPrimary = ariaLabel.includes('Primary');
    
    // Check if it's selected (has a checkmark SVG, or aria-label says "selected")
    const hasCheckmark = item.querySelector('svg path[d*="103.5 251.7"]') !== null
      || ariaLabel.includes('selected');
    
    // Determine if already localized: on inflight page, "removeLocale" means localized;
    // on deliverable page, all visible items are localized
    const isLocalized = !!removeMatch || (!dataId); // if no data-id, it's on deliverable page = localized
    
    if (localeCode && textContent) {
      languages.push({
        name: textContent,
        code: localeCode,
        isLocalized,
        isPrimary,
        isSelected: hasCheckmark,
        dataId
      });
    }
  });
  
  return languages;
}

/**
 * Close the language popover.
 */
function closeLanguagePopover() {
  // Method 1: Press Escape to close the popover
  document.dispatchEvent(new KeyboardEvent('keydown', { 
    key: 'Escape', 
    code: 'Escape', 
    keyCode: 27, 
    which: 27, 
    bubbles: true 
  }));
  
  // Method 2: Click the overlay/backdrop if it exists
  const backdrop = document.querySelector('.tb-modal__bk');
  if (backdrop) {
    backdrop.click();
  }
  
  // Method 3: Click the language button again to toggle closed
  const langButton = document.querySelector('button[aria-haspopup="menu"]');
  if (langButton && langButton.getAttribute('aria-expanded') === 'true') {
    // Click outside the popover area instead
    document.body.click();
  }
}

// =============================================================================
// Language Switching
// =============================================================================

/**
 * Switch the page to display a different language.
 * Works on both inflight and deliverable pages.
 * @param {string} localeCode - e.g., "uk", "fr-FR"
 * @returns {Promise<boolean>} success
 */
async function switchLanguage(localeCode) {
  try {
    // Get target language name from code
    const targetName = getNameFromCode(localeCode);
    
    // Get available languages first
    const languages = await getAvailableLanguages();
    
    // Find the target language by code
    const targetLang = languages.find(l => l.code === localeCode);
    if (!targetLang) {
      console.warn(`[ASC Filler] Language not available: ${localeCode} (${targetName})`);
      closeLanguagePopover();
      return false;
    }
    
    // If already selected, no need to switch
    if (targetLang.isSelected) {
      closeLanguagePopover();
      return true;
    }
    
    // Find the menuitem button for this language in the open menu
    const menu = document.querySelector('[role="menu"]');
    if (!menu) {
      return false;
    }
    
    // Find by text content (most reliable across both page types)
    const allItems = menu.querySelectorAll('button[role="menuitem"]');
    let found = null;
    for (const item of allItems) {
      if (item.textContent.trim() === targetLang.name) {
        found = item;
        break;
      }
    }
    
    if (!found) {
      console.warn(`[ASC Filler] Could not find menu item for: ${targetLang.name}`);
      closeLanguagePopover();
      return false;
    }
    
    // Click the language
    found.click();
    
    // Wait for the form to re-render with the new language
    await delay(800);
    await waitForFormStabilize(3000);
    
    // Verify the language changed by checking the button text
    const langButton = document.querySelector('button[aria-haspopup="menu"] span');
    if (langButton) {
      const currentText = langButton.textContent.trim();
      if (currentText !== targetLang.name) {
        console.warn(`[ASC Filler] Language switch may have failed. Expected "${targetLang.name}", got "${currentText}"`);
        // Don't fail - the form might still have updated correctly
      }
    }
    
    return true;
  } catch (err) {
    console.error('[ASC Filler] Error switching language:', err);
    return false;
  }
}

// =============================================================================
// Field Reading
// =============================================================================

/**
 * Read the current values of all metadata fields.
 */
function readFields() {
  const fields = {
    promotionalText: '',
    description: '',
    whatsNew: '',
    keywords: ''
  };
  
  const promotionalEl = document.querySelector('#promotionalText');
  const descriptionEl = document.querySelector('#description');
  const whatsNewEl = document.querySelector('#whatsNew');
  const keywordsEl = document.querySelector('#keywords');
  
  if (promotionalEl) fields.promotionalText = getReactValue(promotionalEl);
  if (descriptionEl) fields.description = getReactValue(descriptionEl);
  if (whatsNewEl) fields.whatsNew = getReactValue(whatsNewEl);
  if (keywordsEl) fields.keywords = getReactValue(keywordsEl);
  
  return fields;
}

// =============================================================================
// Field Writing
// =============================================================================

/**
 * Write values to all metadata fields.
 * @param {Object} fields - { promotionalText, description, whatsNew, keywords }
 */
function writeFields(fields) {
  if (!fields) return;
  
  if (fields.promotionalText !== undefined) {
    const el = document.querySelector('#promotionalText');
    if (el) setReactValue(el, fields.promotionalText);
  }
  
  if (fields.description !== undefined) {
    const el = document.querySelector('#description');
    if (el) setReactValue(el, fields.description);
  }
  
  if (fields.whatsNew !== undefined) {
    const el = document.querySelector('#whatsNew');
    if (el) setReactValue(el, fields.whatsNew);
  }
  
  if (fields.keywords !== undefined) {
    const el = document.querySelector('#keywords');
    if (el) setReactValue(el, fields.keywords);
  }
}

// =============================================================================
// Navigation
// =============================================================================

/**
 * Navigate to a specific version page within the SPA.
 * @param {string} targetType - 'inflight' or 'deliverable'
 * @param {string} appId
 */
function navigateToVersion(targetType, appId) {
  const path = targetType === 'inflight' 
    ? `/apps/${appId}/distribution/ios/version/inflight`
    : `/apps/${appId}/distribution/ios/version/deliverable`;
  
  window.location.href = path;
}

// =============================================================================
// Apply All Languages (in-page, no navigation)
// =============================================================================

/**
 * Apply translations to all specified languages on the current page.
 * This iterates through languages, switches to each, fills fields, and moves on.
 * 
 * @param {Object} translations - { [localeCode]: { promotionalText, description, whatsNew, keywords } }
 * @returns {Promise<Object>} - { success: string[], failed: string[] }
 */
async function applyAllLanguages(translations) {
  const results = { success: [], failed: [] };
  const languageCodes = Object.keys(translations);
  
  for (let i = 0; i < languageCodes.length; i++) {
    const code = languageCodes[i];
    const fields = translations[code];
    
    try {
      // Switch to this language
      const switched = await switchLanguage(code);
      if (!switched) {
        results.failed.push(code);
        continue;
      }
      
      // Small extra delay to ensure form is ready
      await delay(300);
      
      // Write the fields
      writeFields(fields);
      
      // Brief delay to let React process the changes
      await delay(200);
      
      results.success.push(code);
      
      // Report progress back to the caller
      if (typeof progressCallback === 'function') {
        progressCallback({
          current: i + 1,
          total: languageCodes.length,
          language: code,
          status: 'success'
        });
      }
    } catch (err) {
      console.error(`[ASC Filler] Failed to apply for ${code}:`, err);
      results.failed.push(code);
    }
  }
  
  return results;
}

// Progress callback (set by message handler)
let progressCallback = null;

// =============================================================================
// Message Handler
// =============================================================================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const { action, data } = message;
  
  switch (action) {
    case 'GET_PAGE_INFO': {
      const info = detectPageInfo();
      sendResponse({ success: true, data: info });
      break;
    }
    
    case 'GET_AVAILABLE_LANGUAGES': {
      getAvailableLanguages()
        .then(languages => {
          closeLanguagePopover();
          sendResponse({ success: true, data: languages });
        })
        .catch(err => {
          sendResponse({ success: false, error: err.message });
        });
      return true; // Keep message channel open for async response
    }
    
    case 'SWITCH_LANGUAGE': {
      switchLanguage(data.localeCode)
        .then(success => {
          sendResponse({ success });
        })
        .catch(err => {
          sendResponse({ success: false, error: err.message });
        });
      return true;
    }
    
    case 'READ_FIELDS': {
      const fields = readFields();
      sendResponse({ success: true, data: fields });
      break;
    }
    
    case 'WRITE_FIELDS': {
      writeFields(data.fields);
      sendResponse({ success: true });
      break;
    }
    
    case 'APPLY_ALL_LANGUAGES': {
      // Set up progress callback
      if (data.onProgress) {
        progressCallback = (progress) => {
          chrome.runtime.sendMessage({
            action: 'APPLY_PROGRESS',
            data: progress
          }).catch(() => {}); // Ignore if no listener
        };
      }
      
      applyAllLanguages(data.translations)
        .then(results => {
          progressCallback = null;
          sendResponse({ success: true, data: results });
        })
        .catch(err => {
          progressCallback = null;
          sendResponse({ success: false, error: err.message });
        });
      return true;
    }
    
    case 'NAVIGATE_TO_VERSION': {
      navigateToVersion(data.targetType, data.appId);
      sendResponse({ success: true });
      break;
    }
    
    case 'PING': {
      sendResponse({ success: true, data: { alive: true } });
      break;
    }
    
    default:
      sendResponse({ success: false, error: `Unknown action: ${action}` });
  }
  
  return false; // Synchronous response for non-async handlers
});

// =============================================================================
// Initialization
// =============================================================================

// Notify background script that content script is loaded and ready
const pageInfo = detectPageInfo();
if (pageInfo.appId && pageInfo.pageType !== 'unknown') {
  // We're on a relevant App Store Connect page
  chrome.runtime.sendMessage({
    action: 'CONTENT_SCRIPT_READY',
    data: pageInfo
  }).catch(() => {
    // Background might not be listening yet, that's OK
  });
}

console.log('[ASC Filler] Content script loaded on:', pageInfo.pageType, 'page');
