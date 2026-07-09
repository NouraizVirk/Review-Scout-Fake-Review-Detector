// content.js for Review Scout

console.log("[Review Scout] Content script loaded.");

// Global storage of elements for highlighting
let scrapedReviewElements = [];

// Check for common review platforms in script sources and DOM
function detectReviewPlatform() {
  const scripts = Array.from(document.getElementsByTagName("script"));
  const htmlContent = document.documentElement.outerHTML.substring(0, 100000); // Check first 100KB of HTML

  const platforms = [
    { name: "Google Maps", keywords: ["maps.google", "google.com/maps", "data-review-id"] },
    { name: "Google Shopping", keywords: ["shopping.google", "merchant-review"] },
    { name: "Amazon", keywords: ["amazon.com", "a]review-card", "review-views"] },
    { name: "Yelp", keywords: ["yelp.com", "yelp-review"] },
    { name: "TripAdvisor", keywords: ["tripadvisor.com", "reviewSelector"] },
    { name: "Judge.me", keywords: ["judgeme", "jdgm-widget", "jdgm-rev"] },
    { name: "Loox", keywords: ["loox.io", "loox-review", "loox-rating"] },
    { name: "Yotpo", keywords: ["yotpo.com", "yotpo-review", "yotpo-widget"] },
    { name: "Stamped.io", keywords: ["stamped.io", "stamped-review", "stamped-widget"] },
    { name: "Trustpilot", keywords: ["trustpilot.com", "trustpilot-widget", "tp-widget"] },
    { name: "Okendo", keywords: ["okendo.co", "okeReviews-widget", "okendo-widget"] },
    { name: "AliReviews", keywords: ["alireviews", "ar-product-reviews", "alireviews-widget"] },
    { name: "Shopify Reviews", keywords: ["shopify-product-reviews", "spr-review", "spr-form"] }
  ];

  // 1. Check script tags
  for (const script of scripts) {
    const src = script.src ? script.src.toLowerCase() : "";
    for (const p of platforms) {
      if (p.keywords.some(k => src.includes(k))) {
        return p.name;
      }
    }
  }

  // 2. Check DOM structures / class names
  for (const p of platforms) {
    for (const keyword of p.keywords) {
      try {
        if (document.querySelector(`[class*="${keyword}"], [id*="${keyword}"], [${keyword}]`)) {
          return p.name;
        }
      } catch (e) { /* skip invalid selectors */ }
    }
  }

  // 3. Check URL for known platforms
  const url = window.location.href.toLowerCase();
  if (url.includes("google.com/maps") || url.includes("maps.google")) return "Google Maps";
  if (url.includes("amazon.")) return "Amazon";
  if (url.includes("yelp.com")) return "Yelp";
  if (url.includes("tripadvisor.")) return "TripAdvisor";
  if (url.includes("booking.com")) return "Booking.com";

  return null;
}

// Extract JSON-LD Review or AggregateRating schema
function extractStructuredData() {
  const schemas = [];
  const scripts = document.querySelectorAll('script[type="application/ld+json"]');
  scripts.forEach(script => {
    try {
      const data = JSON.parse(script.textContent);
      // JSON-LD can be an array or an object
      const items = Array.isArray(data) ? data : [data];
      items.forEach(item => {
        // Flatten graph if it exists
        const nodes = item['@graph'] ? item['@graph'] : [item];
        nodes.forEach(node => {
          if (node['@type'] === 'Review' || node['@type'] === 'AggregateRating' || node['@type'] === 'Product') {
             if (node.review || node.aggregateRating || node['@type'] === 'Review') {
               schemas.push(node);
             }
          }
        });
      });
    } catch (e) {
      // invalid json
    }
  });
  return schemas;
}

// Scrape reviews from the page
function scrapeReviews() {
  scrapedReviewElements = [];
  const reviews = [];
  
  // Specific selectors for platforms to guarantee high quality extracts
  const selectors = [
    // Google Maps
    { card: "div[data-review-id]", text: ".wiI7pd, .MyEned", rating: "[aria-label*='stars']", author: ".d4r55", date: ".rsqaWe", profileLink: "button.al6Kxe", verified: "" },
    // Judge.me
    { card: ".jdgm-rev", text: ".jdgm-rev__body", rating: ".jdgm-rev__rating", author: ".jdgm-rev__author", date: ".jdgm-rev__timestamp", profileLink: "", verified: ".jdgm-rev__buyer-badge" },
    // Loox
    { card: ".loox-review", text: ".loox-review-body", rating: ".loox-icon-star", author: ".review-author", date: ".review-date", profileLink: "", verified: ".loox-review-verified" },
    // Yotpo
    { card: ".yotpo-review", text: ".yotpo-review-content, .yotpo-main", rating: ".yotpo-review-stars, .yotpo-stars", author: ".yotpo-user-name", date: ".yotpo-date", profileLink: "", verified: ".yotpo-icon-verified-buyer" },
    // Stamped.io
    { card: ".stamped-review", text: ".stamped-review-body, .stamped-review-text", rating: ".stamped-review-rating", author: ".stamped-review-author", date: ".stamped-review-date", profileLink: "", verified: ".stamped-review-verified-badge" },
    // Trustpilot
    { card: "article[class*='reviewCard']", text: "p[class*='reviewText']", rating: "div[class*='starRating'] img", author: "span[class*='consumerName']", date: "span[class*='reviewDate']", profileLink: "a[class*='consumerName']", verified: "div[class*='verification']" },
    // Shopify Product Reviews
    { card: ".spr-review", text: ".spr-review-content-body", rating: ".spr-starratings, .spr-starrating", author: ".spr-review-header-byline strong", date: ".spr-review-header-date", profileLink: "", verified: "" }
  ];

  let detectedPlatform = null;
  let cardElements = [];
  let currentSelectorSet = null;

  // Attempt to find reviews using standard platform selectors
  for (const sel of selectors) {
    const cards = document.querySelectorAll(sel.card);
    if (cards.length > 0) {
      cardElements = Array.from(cards);
      currentSelectorSet = sel;
      // Find matching platform name
      detectedPlatform = detectReviewPlatform();
      break;
    }
  }

  // Fallback: Generic/heuristic scanning if no standard widget card matches
  if (cardElements.length === 0) {
    // Look for classes or elements that look like reviews or comments
    const genericSelectors = [
      '[class*="review-card" i]', '[class*="review-item" i]', '[class*="review_item" i]', 
      '[class*="user-review" i]', '.testimonial-card', '.testimonial-item',
      '[class*="comment-card" i]', '[class*="comment-item" i]',
      'article[class*="review" i]', 'div[class*="review" i]'
    ];

    for (const selector of genericSelectors) {
      try {
        const cards = document.querySelectorAll(selector);
        // Ensure they have siblings (repeating structure) and aren't singular elements
        if (cards.length >= 2) {
          cardElements = Array.from(cards);
          break;
        }
      } catch (e) {
        console.error(e);
      }
    }
  }

  // Fallback 2: Look for elements containing stars and text if cardElements is still empty
  if (cardElements.length === 0) {
    const allDivs = Array.from(document.querySelectorAll("div, article, section"));
    const reviewLikeDivs = allDivs.filter(div => {
      // Must not have too many children (we want leaf-ish containers)
      if (div.children.length > 15 || div.children.length < 2) return false;
      const text = div.textContent || "";
      // Must contain star symbols or ratings and words like review/testimonial
      const hasStars = text.includes("★") || text.includes("⭐") || text.includes("out of 5") || text.includes("/5");
      const hasKeywords = /review|rating|testimonial|comment/i.test(div.className) || /review|rating|testimonial|comment/i.test(div.id);
      return hasStars && hasKeywords;
    });
    
    if (reviewLikeDivs.length >= 2) {
      cardElements = reviewLikeDivs;
    }
  }

  // Fallback 3: Container matching (for utility class sites)
  if (cardElements.length === 0) {
    const containers = document.querySelectorAll('[class*="testimonial" i], [id*="testimonial" i], [class*="review" i], [id*="review" i]');
    for (const container of containers) {
      const children = Array.from(container.children);
      const potentialCards = children.filter(c => c.tagName === "DIV" || c.tagName === "ARTICLE" || c.tagName === "LI");
      if (potentialCards.length >= 2 && potentialCards.length <= 20) {
        const validCards = potentialCards.filter(c => c.textContent.trim().length > 30);
        if (validCards.length >= 2) {
          cardElements = validCards;
          break;
        }
      }
    }
  }

  // Fallback 4: Heading text matching (e.g., "In their words", "What they say")
  if (cardElements.length === 0) {
    const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6, .heading, .title'));
    const reviewHeadings = headings.filter(h => {
      const txt = h.textContent.toLowerCase();
      return txt.includes("testimonial") || 
             txt.includes("review") || 
             txt.includes("in their words") || 
             txt.includes("what people say") || 
             txt.includes("what our clients say") ||
             txt.includes("client feedback");
    });

    for (const h of reviewHeadings) {
      // The cards might be direct siblings or in a sibling container
      let container = h.nextElementSibling;
      if (!container && h.parentElement) {
        container = h.parentElement.nextElementSibling;
      }
      
      if (container) {
        // Find nested grid/flex children if the container itself has only 1 wrapper child
        let children = Array.from(container.children);
        if (children.length === 1 && children[0].children.length >= 2) {
            children = Array.from(children[0].children);
        }
        
        const validCards = children.filter(c => c.textContent.trim().length > 30);
        if (validCards.length >= 2) {
          cardElements = validCards;
          break;
        }
      }
    }
  }

  const seenKeys = new Set();

  // Extract info from selected review cards
  cardElements.forEach((card, index) => {
    // Add unique data attribute to DOM node so we can highlight it later
    card.setAttribute("data-reviewscout-id", index);
    scrapedReviewElements.push(card);

    let text = "";
    let rating = 5; // Default guess
    let author = "Anonymous";
    let date = "";
    let profileLink = null;
    let verified = false;

    if (currentSelectorSet) {
      // Platform-specific extraction
      const txtEl = card.querySelector(currentSelectorSet.text);
      if (txtEl) text = txtEl.textContent.trim();

      const ratingEl = card.querySelector(currentSelectorSet.rating);
      if (ratingEl) {
        // First check aria-label (Google Maps uses "X stars" or "Rated X.X out of 5")
        const ariaLabel = ratingEl.getAttribute("aria-label") || "";
        const ariaMatch = ariaLabel.match(/(\d+\.?\d*)\s*(?:star|out of)/i);
        if (ariaMatch) {
          rating = Math.round(parseFloat(ariaMatch[1]));
        } else {
          // Check data attributes
          const attrRating = ratingEl.getAttribute("data-score") ||
                             ratingEl.getAttribute("data-rating") ||
                             ratingEl.getAttribute("alt") || "";
          const attrMatch = attrRating.match(/(\d+\.?\d*)/);
          if (attrMatch) {
            rating = Math.round(parseFloat(attrMatch[1]));
          } else {
            // Fallback to counting star characters
            const starText = ratingEl.textContent || "";
            const filledStars = (starText.match(/★/g) || []).length;
            if (filledStars > 0) rating = filledStars;
          }
        }
      }

      const authEl = card.querySelector(currentSelectorSet.author);
      if (authEl) author = authEl.textContent.trim();

      const dateEl = card.querySelector(currentSelectorSet.date);
      if (dateEl) date = dateEl.textContent.trim();
      
      if (currentSelectorSet.profileLink) {
        const linkEl = card.querySelector(currentSelectorSet.profileLink);
        if (linkEl && (linkEl.href || linkEl.tagName === 'BUTTON')) profileLink = linkEl.href || true;
      }
      if (currentSelectorSet.verified) {
        const verEl = card.querySelector(currentSelectorSet.verified);
        if (verEl) verified = true;
      }
    } else {
      // Heuristic extraction
      // 1. Text: Find largest text container block inside card
      const paragraphs = Array.from(card.querySelectorAll("p, span, div"));
      let longestText = "";
      paragraphs.forEach(p => {
        const t = p.textContent.trim();
        // Ignore stars and very short snippets
        if (t.length > longestText.length && !t.includes("★") && !t.includes("⭐")) {
          longestText = t;
        }
      });
      text = longestText;

      // 2. Rating: Count stars or look for rating indicators
      const starText = card.textContent || "";
      const filledCount = (starText.match(/★/g) || []).length;
      const emojiCount = (starText.match(/⭐/g) || []).length;
      if (filledCount > 0) {
        rating = filledCount;
      } else if (emojiCount > 0) {
        rating = emojiCount;
      } else {
        // Try regex match
        const ratingMatch = starText.match(/([1-5])\s*(?:out of|\/)\s*5/i);
        if (ratingMatch) {
          rating = parseFloat(ratingMatch[1]);
        } else {
          // Try classes
          const ratingClasses = card.querySelector('[class*="rating" i], [class*="star" i]');
          if (ratingClasses) {
            const classMatch = ratingClasses.className.match(/score-([1-5])|stars-([1-5])|rating-([1-5])/);
            if (classMatch) rating = parseInt(classMatch[1] || classMatch[2] || classMatch[3]);
          }
        }
      }

      // 3. Author
      const authorEl = card.querySelector('[class*="author" i], [class*="name" i], [class*="user" i]');
      if (authorEl) {
        author = authorEl.textContent.trim();
        if (authorEl.tagName === 'A' && authorEl.href) profileLink = authorEl.href;
      } else {
        // Guess author: usually a small text at the top or bottom
        const spans = Array.from(card.querySelectorAll("span, strong, h4, a"));
        const potentialAuthors = spans.filter(s => {
          const t = s.textContent.trim();
          return t.length > 2 && t.length < 25 && !t.includes("★") && !t.includes("⭐") && !t.match(/\d/);
        });
        if (potentialAuthors.length > 0) {
          author = potentialAuthors[0].textContent.trim();
          if (potentialAuthors[0].tagName === 'A') profileLink = potentialAuthors[0].href;
        }
      }

      // 4. Date
      const dateEl = card.querySelector('[class*="date" i], [class*="time" i]');
      if (dateEl) {
        date = dateEl.textContent.trim();
      } else {
        // Match simple date pattern
        const dateMatch = starText.match(/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2},? \d{4}\b/i);
        if (dateMatch) {
          date = dateMatch[0];
        }
      }
      
      // Verified badge heuristics
      const lowerHTML = card.innerHTML.toLowerCase();
      if (lowerHTML.includes("verified buyer") || lowerHTML.includes("verified purchase") || card.querySelector('.verified, [class*="verified"]')) {
        verified = true;
      }
    }

    // Clean up strings
    author = author.replace(/[\n\r\t]+/g, " ").replace(/\s+/g, " ").trim();
    text = text.replace(/[\n\r\t]+/g, " ").replace(/\s+/g, " ").trim();
    date = date.replace(/[\n\r\t]+/g, " ").replace(/\s+/g, " ").trim();

    // Deduplicate DOM elements that repeat the same review (e.g., mobile vs desktop hidden containers)
    const dedupKey = text.length > 10 ? text + "|" + author : "id-" + index;

    // Only include if there is some review text or rating
    if ((text.length > 0 || rating > 0) && !seenKeys.has(dedupKey)) {
      seenKeys.add(dedupKey);
      reviews.push({
        id: index,
        text,
        rating,
        author: author || "Verified Buyer",
        date: date || "No Date",
        hasProfileLink: !!profileLink,
        isVerified: verified
      });
    }
  });

  const structuredData = extractStructuredData();
  const hasPagination = !!document.querySelector('nav[class*="pagination"], a[class*="next"], button[class*="next"], [class*="paginate"]');

  // SSR Detection: Next.js, Nuxt, React, Svelte, Shopify JSON dumps
  const hasSSRData = !!document.querySelector('script[id="__NEXT_DATA__"], script[id="__NUXT__"], script[data-reactroot], script[id="svelte-announcer"], script[type="application/json"][data-drupal-selector], script[id="shopify-features"]');

  return {
    platform: detectedPlatform || detectReviewPlatform() || "Self-Hosted / Custom",
    reviews,
    hasStructuredData: structuredData.length > 0,
    hasPagination,
    hasSSRData,
    url: window.location.href,
    domain: window.location.hostname
  };
}


// Inject CSS styles for highlighting suspicious reviews
function injectHighlighterStyles() {
  let styleEl = document.getElementById("reviewscout-highlighter-styles");
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "reviewscout-highlighter-styles";
    styleEl.textContent = `
      .reviewscout-highlighted {
        position: relative !important;
        outline: 2px dashed #ef4444 !important;
        outline-offset: 4px !important;
        background-color: rgba(239, 68, 68, 0.05) !important;
        transition: all 0.3s ease !important;
      }
      .reviewscout-badge {
        position: absolute !important;
        top: -12px !important;
        right: 10px !important;
        background: #ef4444 !important;
        color: white !important;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
        font-size: 11px !important;
        font-weight: bold !important;
        padding: 3px 8px !important;
        border-radius: 12px !important;
        box-shadow: 0 2px 5px rgba(0,0,0,0.2) !important;
        z-index: 100000 !important;
        pointer-events: none !important;
        display: flex !important;
        align-items: center !important;
        gap: 4px !important;
      }
      .reviewscout-badge::before {
        content: "⚠️";
      }
    `;
    document.head.appendChild(styleEl);
  }
}

// Highlight reviews marked as suspicious
function highlightSuspiciousReviews(suspiciousList) {
  removeHighlights();
  injectHighlighterStyles();

  scrapedReviewElements.forEach((el, index) => {
    const isSuspicious = suspiciousList.some(item => item.id === index);
    if (isSuspicious) {
      el.classList.add("reviewscout-highlighted");
      
      // Find matching item reason
      const item = suspiciousList.find(i => i.id === index);
      const reason = item.suspicionReasons ? item.suspicionReasons.join(", ") : "Suspicious Review";
      
      const badge = document.createElement("div");
      badge.className = "reviewscout-badge";
      badge.textContent = `Review Scout Flagged: ${reason}`;
      el.appendChild(badge);
    }
  });
}

// Remove highlights from DOM
function removeHighlights() {
  document.querySelectorAll(".reviewscout-highlighted").forEach(el => {
    el.classList.remove("reviewscout-highlighted");
  });
  document.querySelectorAll(".reviewscout-badge").forEach(el => {
    el.remove();
  });
}

// Listen for requests from popup/background
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "scrapeReviews") {
    try {
      const scraped = scrapeReviews();
      sendResponse({ success: true, data: scraped });
    } catch (error) {
      console.error("[Review Scout] Scrape error:", error);
      sendResponse({ success: false, error: error.message });
    }
    return false; // Sync response
  }
  
  if (request.action === "highlightReviews") {
    highlightSuspiciousReviews(request.suspiciousList);
    sendResponse({ success: true });
    return false;
  }
  
  if (request.action === "removeHighlights") {
    removeHighlights();
    sendResponse({ success: true });
    return false;
  }
});
