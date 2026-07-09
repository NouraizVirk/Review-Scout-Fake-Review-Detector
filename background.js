// background.js for Review Scout

// --- CACHING & PERSISTENCE ---
// Since MV3 service workers are ephemeral, we use chrome.storage.local for caching.
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

async function getCachedAnalysis(url) {
  const data = await chrome.storage.local.get(url);
  if (data[url]) {
    if (Date.now() - data[url].timestamp < CACHE_TTL_MS) {
      return data[url].analysis;
    }
    // Expired
    await chrome.storage.local.remove(url);
  }
  return null;
}

async function setCachedAnalysis(url, analysis) {
  await chrome.storage.local.set({
    [url]: {
      timestamp: Date.now(),
      analysis
    }
  });
}

// --- RDAP DOMAIN AGE ---
async function fetchDomainAge(domain) {
  let cleanDomain = domain.toLowerCase().trim();
  if (cleanDomain.startsWith("www.")) cleanDomain = cleanDomain.substring(4);
  if (cleanDomain === "localhost" || cleanDomain.endsWith(".local") || !cleanDomain.includes(".")) {
    return { success: true, isLocal: true, ageDays: 9999, ageMonths: 328, rawDate: "Local/Test Domain" };
  }
  try {
    const url = `https://rdap.org/domain/${cleanDomain}`;
    const response = await fetch(url);
    
    if (response.status === 429) {
      return { success: false, error: "Rate limited by domain registry. Try again later." };
    }
    if (response.status === 404) {
      return { success: false, error: "Domain extension not supported by registry check." };
    }
    if (!response.ok) {
      throw new Error(`RDAP server responded with status: ${response.status}`);
    }
    
    const data = await response.json();
    
    // Find reg date
    let regDateStr = null;
    if (data.events) {
      const regEvent = data.events.find(e => e.eventAction === "registration" || e.eventAction === "creation") ||
                       data.events.find(e => e.eventAction && (e.eventAction.includes("register") || e.eventAction.includes("create")));
      if (regEvent) regDateStr = regEvent.eventDate;
    }
    if (!regDateStr) throw new Error("Registration date not found");

    const regDate = new Date(regDateStr);
    const ageDays = Math.floor((Date.now() - regDate.getTime()) / (1000 * 60 * 60 * 24));
    return { success: true, registrationDate: regDateStr, ageDays, ageMonths: Math.floor(ageDays / 30.437), rawDate: regDate.toLocaleDateString() };
  } catch (error) {
    console.warn(`RDAP check skipped for ${cleanDomain}:`, error.message);
    return { success: false, error: "Could not fetch domain age." };
  }
}

// --- ANALYSIS ENGINE ---

function normalizeText(text) {
  if (!text) return "";
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isExactDuplicate(str1, str2) {
  const norm1 = normalizeText(str1);
  const norm2 = normalizeText(str2);
  if (norm1.length < 10 || norm2.length < 10) return false;
  return norm1 === norm2;
}

function getSpike(reviewList) {
  const dateCounts = {};
  let maxCount = 0;
  let datedCount = 0;
  reviewList.forEach(rev => {
    if (rev.date && rev.date !== "No Date" && rev.date.length > 3) {
      datedCount++;
      dateCounts[rev.date] = (dateCounts[rev.date] || 0) + 1;
      if (dateCounts[rev.date] > maxCount) maxCount = dateCounts[rev.date];
    }
  });
  return { rate: datedCount > 1 ? (maxCount / datedCount) : 0, datedCount };
}

function analyzeReviews(scrapedData) {
  const { platform, reviews, hasStructuredData, hasPagination, hasSSRData, domain } = scrapedData;

  const results = {
    reviewsCount: reviews.length,
    platform,
    domain,
    moduleA: { score: 0, flags: [] }, // Hardcoded / Fake-Static
    moduleB: { score: 0, flags: [] }, // Fake / Bought (Click Farm)
    moduleC: { score: 0, flags: [] }, // Negative Marketing / Bombing
    suspiciousReviews: [] // Indices of reviews to highlight + reasons
  };

  if (reviews.length === 0) return results;

  // Track suspicious reviews by ID
  const suspiciousMap = new Map();
  function addSuspiciousReason(id, reason) {
    if (!suspiciousMap.has(id)) suspiciousMap.set(id, new Set());
    suspiciousMap.get(id).add(reason);
  }

  // Whitelisted platforms get 0 for Module A
  const whitelistedPlatforms = ["Amazon", "Google Maps", "Google Shopping", "Yelp", "TripAdvisor", "Trustpilot"];
  const isWhitelisted = whitelistedPlatforms.includes(platform);

  // === MODULE A: Hardcoded / Fake-Static Review Detection ===
  if (!isWhitelisted) {
    let hasProfilesOrVerified = reviews.some(r => r.hasProfileLink || r.isVerified);
    
    // Check for relative dates
    const relativeDateRegex = /\b(ago|just now|yesterday|days?|hours?|mins?|months?|years?)\b/i;
    const relativeDatesCount = reviews.filter(r => r.date && relativeDateRegex.test(r.date)).length;
    const hasRelativeDates = relativeDatesCount > (reviews.length * 0.5);
    
    // Check for placeholder text
    const placeholderRegex = /\b(lorem ipsum|consectetur|adipiscing|placeholder|test review|sample text)\b/i;
    const placeholderCount = reviews.filter(r => r.text && placeholderRegex.test(r.text)).length;
    const hasPlaceholderText = placeholderCount > 0;

    if (hasSSRData) {
      // It's a server-side rendered framework. It's normal to lack standard JSON-LD or API calls.
      // We look for stronger scam signals instead.
      if (hasRelativeDates) {
        results.moduleA.score += 20;
        results.moduleA.flags.push("Suspicious relative timestamps ('2 days ago') used in static HTML.");
      }
      if (hasPlaceholderText) {
        results.moduleA.score += 50;
        results.moduleA.flags.push("Placeholder text (Lorem Ipsum) detected in reviews.");
        reviews.forEach(r => {
          if (placeholderRegex.test(r.text)) addSuspiciousReason(r.id, "Placeholder text detected");
        });
      }
      if (!hasProfilesOrVerified) {
        results.moduleA.score += 15;
        results.moduleA.flags.push("Reviewers don't have clickable profiles or 'verified' badges.");
      }
    } else {
      // Traditional non-SSR logic
      if (!hasStructuredData) {
        results.moduleA.score += 25;
        results.moduleA.flags.push("Missing official review code data that standard platforms use.");
      }
      if (platform === "Self-Hosted / Custom") {
        results.moduleA.score += 20;
        results.moduleA.flags.push("Using a custom or unknown review system instead of a verified service.");
      }
      if (!hasPagination) {
        results.moduleA.score += 15;
        results.moduleA.flags.push("No way to sort or view multiple pages of reviews.");
      }
      if (!hasProfilesOrVerified) {
        results.moduleA.score += 15;
        results.moduleA.flags.push("Reviewers don't have clickable profiles or 'verified' badges.");
      }
      
      if (hasRelativeDates) {
        results.moduleA.score += 10;
        results.moduleA.flags.push("Suspicious relative timestamps ('2 days ago') used in static HTML.");
      }
      if (hasPlaceholderText) {
        results.moduleA.score += 50;
        results.moduleA.flags.push("Placeholder text (Lorem Ipsum) detected in reviews.");
        reviews.forEach(r => {
          if (placeholderRegex.test(r.text)) addSuspiciousReason(r.id, "Placeholder text detected");
        });
      }
    }
  }

  // Cap Module A
  results.moduleA.score = Math.min(100, results.moduleA.score);

  if (results.moduleA.score >= 75) {
    results.moduleA.flags.unshift("🚨 HIGH CERTAINTY: These reviews appear to be HARDCODED directly into the website's code.");
  }

  // === MODULE B: Fake / Bought Review Detection ===
  const positiveReviews = reviews.filter(r => r.rating >= 4);
  const negativeReviews = reviews.filter(r => r.rating <= 2);
  const fiveStarRate = positiveReviews.filter(r => r.rating === 5).length / reviews.length;
  
  // 1. Text similarity clustering (Exact duplicates for MVP)
  const allDups = new Set();
  for (let i = 0; i < reviews.length; i++) {
    for (let j = i + 1; j < reviews.length; j++) {
      if (isExactDuplicate(reviews[i].text, reviews[j].text)) {
        allDups.add(reviews[i].id);
        allDups.add(reviews[j].id);
      }
    }
  }
  const dupRate = allDups.size / reviews.length;
  if (dupRate >= 0.1) {
    results.moduleB.score += 30;
    results.moduleB.flags.push(`${Math.round(dupRate * 100)}% of reviews are exact word-for-word copies of each other.`);
    allDups.forEach(id => addSuspiciousReason(id, "Duplicate text template"));
  }

  // 2. Velocity Anomaly
  const allSpike = getSpike(reviews);
  if (allSpike.datedCount >= 4 && allSpike.rate >= 0.5) {
    results.moduleB.score += 25;
    results.moduleB.flags.push(`Suspicious timing: ${Math.round(allSpike.rate * 100)}% of reviews were posted on the exact same day.`);
  }

  // 3. Rating Distribution Shape
  const negativeRate = negativeReviews.length / reviews.length;
  if (reviews.length >= 5 && fiveStarRate > 0.9 && negativeRate < 0.05) {
    results.moduleB.score += 15;
    results.moduleB.flags.push("Unnaturally perfect ratings: over 90% are 5-star with almost no negative reviews.");
  }

  // Cap Module B
  results.moduleB.score = Math.min(100, results.moduleB.score);

  // === MODULE C: Review Bombing Detection ===
  if (negativeReviews.length >= 4) {
    const negSpike = getSpike(negativeReviews);
    if (negSpike.rate >= 0.5 && negSpike.datedCount >= 3) {
      results.moduleC.score += 35;
      results.moduleC.flags.push(`Suspicious timing: ${Math.round(negSpike.rate * 100)}% of negative reviews were posted on the exact same day.`);
    }

    const negDups = new Set();
    for (let i = 0; i < negativeReviews.length; i++) {
      for (let j = i + 1; j < negativeReviews.length; j++) {
        if (isExactDuplicate(negativeReviews[i].text, negativeReviews[j].text)) {
          negDups.add(negativeReviews[i].id);
          negDups.add(negativeReviews[j].id);
        }
      }
    }
    const negDupRate = negDups.size / negativeReviews.length;
    if (negDupRate >= 0.3) {
      results.moduleC.score += 25;
      results.moduleC.flags.push(`Coordinated attack: ${Math.round(negDupRate * 100)}% of negative reviews use the exact same copied text.`);
      negDups.forEach(id => addSuspiciousReason(id, "Negative campaign text duplicate"));
    }
    
    // Cap Module C
    results.moduleC.score = Math.min(100, results.moduleC.score);
  }

  // Finalize suspicious mapping
  suspiciousMap.forEach((reasons, id) => {
    results.suspiciousReviews.push({
      id,
      suspicionReasons: Array.from(reasons)
    });
  });

  return results;
}

// Update Extension Badge
function updateBadge(tabId, analysisData) {
  if (!analysisData) {
    chrome.action.setBadgeText({ tabId, text: "" });
    return;
  }
  
  // The badge shows color of the worst module, text of the worst module's score
  const siteMaliceScore = Math.max(analysisData.moduleA.score, analysisData.moduleB.score);
  const bombingScore = analysisData.moduleC.score;
  const worstScore = Math.max(siteMaliceScore, bombingScore);
  
  let badgeColor = "#10b981"; // Green
  if (bombingScore >= 50 && bombingScore > siteMaliceScore) {
    badgeColor = "#8b5cf6"; // Purple (Victim of bombing)
  } else if (siteMaliceScore > 60) {
    badgeColor = "#ef4444"; // Red (Scam/Fake)
  } else if (siteMaliceScore > 30) {
    badgeColor = "#f59e0b"; // Yellow (Caution)
  }

  chrome.action.setBadgeText({ tabId, text: worstScore.toString() });
  chrome.action.setBadgeBackgroundColor({ tabId, color: badgeColor });
}

// Listen for messages
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "getDomainAge") {
    fetchDomainAge(message.domain).then(sendResponse);
    return true;
  }

  if (message.action === "getAnalysis") {
    // 1. Try cache
    getCachedAnalysis(message.url).then(async cached => {
      if (cached && !message.forceRescan) {
        if (message.tabId) updateBadge(message.tabId, cached);
        return sendResponse({ success: true, data: cached, fromCache: true });
      }

      // 2. Fetch from content script
      const tabId = message.tabId || (sender.tab ? sender.tab.id : null);
      if (!tabId) return sendResponse({ success: false, error: "No active tab" });

      chrome.tabs.sendMessage(tabId, { action: "scrapeReviews" }, async (response) => {
        if (chrome.runtime.lastError || !response || !response.success) {
          return sendResponse({ success: false, error: chrome.runtime.lastError ? chrome.runtime.lastError.message : (response?.error || "Unknown error") });
        }

        const analysis = analyzeReviews(response.data);
        await setCachedAnalysis(message.url, analysis);
        updateBadge(tabId, analysis);
        sendResponse({ success: true, data: analysis, fromCache: false });
      });
    });
    return true; // Keep channel open
  }

  if (message.action === "updateTabBadge") {
    // Handle older updates if any
    const tabId = sender.tab ? sender.tab.id : message.tabId;
    if (tabId && message.score !== undefined) {
      let badgeColor = "#10b981";
      if (message.score > 60) badgeColor = "#ef4444";
      else if (message.score > 30) badgeColor = "#f59e0b";
      chrome.action.setBadgeText({ tabId, text: message.score.toString() });
      chrome.action.setBadgeBackgroundColor({ tabId, color: badgeColor });
    }
    sendResponse({ success: true });
    return false;
  }
});
