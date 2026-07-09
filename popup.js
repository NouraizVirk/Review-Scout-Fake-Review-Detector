document.addEventListener("DOMContentLoaded", () => {
  const stateLoading = document.getElementById("loading-state");
  const stateError = document.getElementById("error-state");
  const stateNoReviews = document.getElementById("no-reviews-state");
  const stateResults = document.getElementById("results-state");
  const errorMessage = document.getElementById("error-message");
  
  const domainNameEl = document.getElementById("domain-name");
  const reviewCountBadge = document.getElementById("review-count-badge");
  const domainAgeText = document.getElementById("domain-age-text");
  
  const btnRetry = document.getElementById("btn-retry");
  const btnRescan = document.getElementById("btn-rescan");
  const btnHighlight = document.getElementById("btn-highlight");

  let currentAnalysis = null;
  let highlightsActive = false;
  let currentTabId = null;

  // Make cards expandable
  document.querySelectorAll(".module-card").forEach(card => {
    card.addEventListener("click", () => {
      card.classList.toggle("expanded");
    });
  });

  function showState(stateId) {
    [stateLoading, stateError, stateNoReviews, stateResults].forEach(el => el.classList.add("hidden"));
    document.getElementById(stateId).classList.remove("hidden");
  }

  function getScoreColorClass(score) {
    if (score <= 30) return "score-green";
    if (score <= 60) return "score-yellow";
    return "score-red";
  }

  function getRiskBadge(score) {
    if (score <= 30) return { text: "Low Risk", cls: "bg-green" };
    if (score <= 60) return { text: "Medium Risk", cls: "bg-yellow" };
    return { text: "High Risk", cls: "bg-red" };
  }

  function renderModule(moduleId, moduleData) {
    const circle = document.getElementById(`circle-${moduleId}`);
    const scoreText = document.getElementById(`score-${moduleId}`);
    const badge = document.getElementById(`badge-${moduleId}`);
    const details = document.getElementById(`details-${moduleId}`);

    // Set score (0-100 gauge)
    const score = moduleData.score;
    circle.setAttribute("stroke-dasharray", `${score}, 100`);
    circle.className.baseVal = `circle ${getScoreColorClass(score)}`;
    scoreText.textContent = score;

    // Set badge
    const risk = getRiskBadge(score);
    badge.textContent = risk.text;
    badge.className = `risk-badge ${risk.cls}`;

    // Set details/flags
    details.innerHTML = "";
    if (moduleData.flags.length === 0) {
      details.innerHTML = `<div class="flag-item"><span class="flag-icon">✅</span> No suspicious signals detected.</div>`;
    } else {
      moduleData.flags.forEach(flag => {
        details.innerHTML += `<div class="flag-item"><span class="flag-icon">⚠️</span> ${flag}</div>`;
      });
    }
  }

  function renderResults(data) {
    currentAnalysis = data;
    const isLocalFile = data.url && data.url.startsWith("file://");
    domainNameEl.textContent = data.domain || (isLocalFile ? "Local File" : "Unknown Domain");
    
    if (data.reviewsCount === 0) {
      showState("no-reviews-state");
      return;
    }

    showState("results-state");
    reviewCountBadge.textContent = `${data.reviewsCount} reviews analyzed`;

    renderModule("moduleA", data.moduleA);
    renderModule("moduleB", data.moduleB);
    renderModule("moduleC", data.moduleC);

    // Calculate overall verdict
    const siteMaliceScore = Math.max(data.moduleA.score, data.moduleB.score);
    const bombingScore = data.moduleC.score;
    
    const verdictCard = document.getElementById("overall-verdict");
    const verdictIcon = document.getElementById("verdict-icon");
    const verdictTitle = document.getElementById("verdict-title");
    const verdictDesc = document.getElementById("verdict-desc");

    verdictCard.className = "verdict-card"; // reset classes
    if (bombingScore >= 50 && bombingScore > siteMaliceScore) {
      verdictCard.classList.add("bg-purple");
      verdictIcon.textContent = "🛡️";
      verdictTitle.textContent = "Review Bombing Detected";
      verdictDesc.textContent = "This site appears to be the victim of a coordinated negative campaign. Its low ratings may be artificial.";
    } else if (siteMaliceScore <= 30) {
      verdictCard.classList.add("bg-green");
      verdictIcon.textContent = "✅";
      verdictTitle.textContent = "Safe to Trust";
      verdictDesc.textContent = "Reviews appear authentic.";
    } else if (siteMaliceScore <= 60) {
      verdictCard.classList.add("bg-yellow");
      verdictIcon.textContent = "⚠️";
      verdictTitle.textContent = "Use Caution";
      verdictDesc.textContent = "Some suspicious patterns detected.";
    } else {
      verdictCard.classList.add("bg-red");
      verdictIcon.textContent = "🚨";
      verdictTitle.textContent = "Not Safe to Trust";
      verdictDesc.textContent = "High likelihood of fake reviews or manipulation.";
    }

    if (data.suspiciousReviews && data.suspiciousReviews.length > 0) {
      btnHighlight.style.display = "flex";
      btnHighlight.innerHTML = `<span class="icon">👁️</span> Highlight ${data.suspiciousReviews.length} Flagged`;
    } else {
      btnHighlight.style.display = "none";
    }

    // Trigger background domain check if we have a domain
    const isLocalFileCheck = data.url && data.url.startsWith("file://");
    if (data.domain || isLocalFileCheck) {
      chrome.runtime.sendMessage({ action: "getDomainAge", domain: data.domain || "localhost" }, response => {
        if (response && response.success) {
          if (response.isLocal) {
            domainAgeText.innerHTML = `Local/Test Domain`;
          } else {
            const isYoung = response.ageDays < 180;
            const color = isYoung ? "var(--color-red)" : "var(--color-green)";
            const icon = isYoung ? "⚠️" : "✅";
            domainAgeText.innerHTML = `<span style="color: ${color}">${icon} Registered ${response.ageDays} days ago (${response.rawDate})</span>`;
          }
        } else {
          domainAgeText.textContent = "Could not verify domain age.";
        }
      });
    }
  }

  function analyzeCurrentPage(forceRescan = false) {
    showState("loading-state");
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs || tabs.length === 0) {
        errorMessage.textContent = "Cannot access current tab.";
        showState("error-state");
        return;
      }
      
      const tab = tabs[0];
      currentTabId = tab.id;

      if (!tab.url || tab.url.startsWith("chrome://") || tab.url.startsWith("edge://") || tab.url.startsWith("about:")) {
        errorMessage.textContent = "Review Scout cannot run on browser system pages.";
        showState("error-state");
        return;
      }

      domainNameEl.textContent = new URL(tab.url).hostname;

      // Ask background to get analysis (from cache or new scrape)
      chrome.runtime.sendMessage({ 
        action: "getAnalysis", 
        url: tab.url, 
        tabId: currentTabId,
        forceRescan 
      }, (response) => {
        if (chrome.runtime.lastError) {
          errorMessage.textContent = "Error communicating with extension. Try reloading the page.";
          showState("error-state");
          return;
        }

        if (response && response.success) {
          renderResults(response.data);
        } else {
          errorMessage.textContent = response?.error || "Failed to analyze page.";
          showState("error-state");
        }
      });
    });
  }

  // Highlight button logic
  btnHighlight.addEventListener("click", () => {
    if (!currentTabId || !currentAnalysis || !currentAnalysis.suspiciousReviews) return;
    
    highlightsActive = !highlightsActive;
    if (highlightsActive) {
      btnHighlight.classList.add("active-toggle");
      btnHighlight.innerHTML = `<span class="icon">🚫</span> Clear Highlights`;
      chrome.tabs.sendMessage(currentTabId, { 
        action: "highlightReviews", 
        suspiciousList: currentAnalysis.suspiciousReviews 
      });
    } else {
      btnHighlight.classList.remove("active-toggle");
      btnHighlight.innerHTML = `<span class="icon">👁️</span> Highlight ${currentAnalysis.suspiciousReviews.length} Flagged`;
      chrome.tabs.sendMessage(currentTabId, { action: "removeHighlights" });
    }
  });

  btnRetry.addEventListener("click", () => analyzeCurrentPage(true));
  btnRescan.addEventListener("click", () => analyzeCurrentPage(true));

  // Auto-start on load
  analyzeCurrentPage(false);
});
