<div align="center">
  <img src="icons/icon128.png" alt="Review Scout Logo" width="128" height="128" />
  
  # 🕵️ Review Scout
  
  **Uncover the truth behind online reviews.**

  [![Chrome Extension](https://img.shields.io/badge/Platform-Chrome_Extension-blue.svg?logo=googlechrome)](#)
  [![Open Source](https://img.shields.io/badge/Open_Source-%E2%9D%A4-red.svg)](#)
  [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

  <p align="center">
    Review Scout is a powerful, privacy-first Chrome Extension that analyzes e-commerce and local business reviews in real-time to detect fake reviews, click farm manipulation, and coordinated review bombing.
  </p>
</div>

---

## ✨ Features

Review Scout uses an advanced 3-Module Trust Dashboard to evaluate reviews from multiple angles without relying on a single metric.

### 🔍 Module A: Authenticity (Hardcoded Scam Detection)
Detects if reviews are authentically sourced or just hardcoded HTML meant to trick buyers.
* **Smart SSR Detection:** Understands modern Server-Side Rendering (Next.js, Nuxt, Shopify). It won't falsely flag a legitimate site just because it lacks a client-side API.
* **Placeholder & Timestamp Checks:** Scans for lazy scam developer mistakes like "Lorem Ipsum" or relative timestamps ("2 days ago") embedded directly into static code.

### 🤖 Module B: Manipulation Risk (Fake/Bought Reviews)
Hunts down click farm activity designed to artificially inflate product ratings.
* **Textual De-duplication:** Automatically finds and clusters exact word-for-word copy-pasted templates.
* **Velocity Anomalies:** Flags unnatural posting spikes (e.g., 80% of 5-star reviews posted on the exact same day).
* **Rating Skews:** Identifies unnaturally perfect rating distributions.

### 🛡️ Module C: Bombing Risk (Negative Campaigns)
Protects legitimate businesses by recognizing when a site is the *victim* of a malicious attack.
* **Victim Recognition:** Differentiates between a deceptive site (scam) and a legitimate site under attack. If the site is being bombed, the dashboard shifts to a purple "Under Attack" verdict rather than red.
* **Coordinated Attack Detection:** Flags sudden bursts of identical negative text.

### 🌐 Domain Intelligence & Highlighting
* **RDAP Domain Age:** Checks the registration age of the domain. "Fly-by-night" stores registered 3 days ago are flagged instantly.
* **In-Page Highlighting:** Visually outlines flagged, suspicious reviews directly on the webpage with warning badges.

---

## 📊 How We Score

Review Scout employs a deterministic algorithm. Each module calculates a score from **0 to 100**, where a higher score indicates higher risk.

### Module A (Authenticity)
Scores points if the reviews appear to be hardcoded HTML rather than pulled from a genuine database:
* **+50 pts:** Placeholder text like "Lorem Ipsum" is found in the reviews.
* **+25 pts:** Missing structured `schema.org/Review` JSON-LD data (on non-SSR sites).
* **+20 pts:** Uses a custom, unrecognized review UI platform instead of a known widget (on non-SSR sites).
* **+20 pts:** Suspicious use of static relative timestamps (e.g., "2 days ago") that never update.
* **+15 pts:** No sorting, filtering, or pagination controls exist.
* **+15 pts:** No clickable reviewer profiles or verified badges.

*(Note: Review Scout automatically detects Server-Side Rendered (SSR) frameworks like Next.js and adjusts these penalties to prevent false positives!)*

### Module B (Manipulation)
Scores points for unnatural patterns that suggest click-farms or bought positive reviews:
* **+30 pts:** Over 10% of the reviews are exact word-for-word copies of each other.
* **+25 pts:** Velocity Spike: Over 50% of the reviews were posted on the exact same date (requires a minimum of 4 dated reviews).
* **+15 pts:** Highly skewed rating distribution: Over 90% are 5-star with less than 5% negative reviews (requires a minimum of 5 total reviews).

### Module C (Bombing)
Scores points for coordinated negative attacks:
* **+35 pts:** Negative Velocity Spike: Over 50% of the *negative* reviews were posted on the exact same date.
* **+25 pts:** Coordinated Messaging: Over 30% of the *negative* reviews share exact-duplicate text templates.

**Overall Verdict:** The highest score among the modules dictates the final verdict. However, if Module C is the highest threat (score ≥ 50), the extension recognizes the site as a **Victim** of an attack and shifts to a purple "Under Attack" warning rather than penalizing the site's overall trustworthiness.

---

## 🚀 Installation (Developer Mode)

Since this project is open-source, you can install it directly from the source code.

1. **Clone the repository:**
   ```bash
   git clone https://github.com/NouraizVirk/Review-Scout-Fake-Review-Detector.git
   cd Review-Scout-Fake-Review-Detector
   ```
2. Open Google Chrome and navigate to `chrome://extensions/`.
3. Toggle on **Developer mode** in the top right corner.
4. Click **Load unpacked** in the top left.
5. Select the `Extension` folder where you cloned the repository.
6. 🎉 The Review Scout icon will appear in your Chrome toolbar!

---

## 💻 How It Works Under the Hood

Review Scout operates **100% locally** in your browser to respect your privacy. 

1. **`content.js` (The Scraper):** Dynamically parses the DOM looking for review containers using both standard platform selectors (Google Maps, Amazon, etc.) and heuristic CSS class matching. It intelligently deduplicates DOM elements to prevent false positives on sites that render mobile/desktop views simultaneously.
2. **`background.js` (The Brain):** Orchestrates the analysis. It caches data, performs the math for the 3-module trust dashboard, calculates velocity spikes, and pings the `RDAP.org` API for domain age.
3. **`popup.js` (The UI):** Renders the beautiful, glassmorphic Trust Dashboard and communicates with the content script to trigger visual highlights.

---

## 🤝 Contributing

We welcome contributions from the community! Whether it's adding new heuristic selectors, improving the text-matching algorithms, or fixing bugs, your help is appreciated.

1. Fork the Project
2. Create your Feature Branch (`git checkout -b feature/AmazingFeature`)
3. Commit your Changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the Branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

---

## 📝 License

Distributed under the MIT License. See `LICENSE` for more information.

<div align="center">
  <p>Built with ❤️ for a more transparent web.</p>
</div>
