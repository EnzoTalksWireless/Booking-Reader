// ==========================================
    // 1. STORAGE ARCHITECTURE (ZERO SERVER DB)
    // - Booking data -> sessionStorage (auto-wiped on tab/browser close)
    // - Products, Customers, Policies -> IndexedDB (persists until user clears)
    // ==========================================
    const SESSION_KEY = "omf_session_data_v1";
    const DB_NAME = "omf_browser_master_db";
    const DB_VERSION = 1;

    let state = {
      importedFiles: [],
      bookings: [],
      bookingDetails: [],
      customers: [],
      products: [],
      bonusPolicies: [],
      narcoticsCodes: [],
      manualDiscountProducts: []
    };

    let currentInvoiceIndex = 0;
    let lastInvoiceKey = "";

    // Theme state is initialized once at startup and persisted between visits.
    const THEME_KEY = "omf_minimal_theme_v1";
    const INVOICE_SORT_KEY = "omf_invoice_item_sort";
    const INVOICE_SORT_FIELD_KEY = "omf_invoice_item_sort_field";
    function getInvoiceSortOrder() {
      try { return localStorage.getItem(INVOICE_SORT_KEY) === "desc" ? "desc" : "asc"; }
      catch (error) { return "asc"; }
    }
    function saveInvoiceSortOrder(value) {
      try { localStorage.setItem(INVOICE_SORT_KEY, value === "desc" ? "desc" : "asc"); }
      catch (error) { console.warn("Could not save invoice item sort order:", error); }
    }
    function getInvoiceSortField() {
      try { return ["company","item","quantity","bonus"].includes(localStorage.getItem(INVOICE_SORT_FIELD_KEY)) ? localStorage.getItem(INVOICE_SORT_FIELD_KEY) : "item"; }
      catch (error) { return "item"; }
    }
    function saveInvoiceSortField(value) {
      try { localStorage.setItem(INVOICE_SORT_FIELD_KEY, ["company","item","quantity","bonus"].includes(value) ? value : "item"); }
      catch (error) { console.warn("Could not save invoice sort field:", error); }
    }
    function getSavedTheme() {
      try { return localStorage.getItem(THEME_KEY) || "light"; }
      catch (error) { return "light"; }
    }
    function applyTheme(theme) {
      const isDark = theme === "dark";
      document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
      const toggle = document.getElementById("btn-theme-toggle");
      if (toggle) {
        toggle.checked = isDark;
        toggle.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
        toggle.title = isDark ? "Switch to light mode" : "Switch to dark mode";
      }
      try { localStorage.setItem(THEME_KEY, isDark ? "dark" : "light"); }
      catch (error) { console.warn("Theme preference could not be saved:", error); }
    }

    // Apply the saved preference before the rest of the interface initializes.
    applyTheme(getSavedTheme());
    document.getElementById("btn-theme-toggle")?.addEventListener("change", event => {
      applyTheme(event.currentTarget.checked ? "dark" : "light");
    });

    // Dark-mode pointer spotlight for the Dashboard and Browse Bookings pages.
    (() => {
      if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
      const spotlightPages = [
        document.getElementById("tab-dashboard"),
        document.getElementById("tab-bookings")
      ].filter(Boolean);
      if (!spotlightPages.length) return;

      // One viewport-sized glow layer (never clipped by the page's own height) that follows the mouse.
      const layer = document.getElementById("spotlight-layer");
      const workspace = document.querySelector(".workspace");
      if (!layer || !workspace) return;
      let frame = 0;
      let pointerX = 0;
      let pointerY = 0;

      function clearSpotlight() {
        layer.classList.remove("is-active");
      }
      const pageStates = [{ clearSpotlight }];

      document.addEventListener("pointermove", event => {
        const pageVisible = spotlightPages.some(page => page.offsetParent !== null);
        const left = workspace.getBoundingClientRect().left;
        if (event.pointerType !== "mouse" || document.documentElement.dataset.theme !== "dark"
            || !pageVisible || event.clientX < left) {
          clearSpotlight();
          return;
        }
        pointerX = event.clientX;
        pointerY = event.clientY;
        if (frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          layer.style.setProperty("--spotlight-left", `${workspace.getBoundingClientRect().left}px`);
          layer.style.setProperty("--spotlight-x", `${pointerX}px`);
          layer.style.setProperty("--spotlight-y", `${pointerY}px`);
          layer.classList.add("is-active");
        });
      }, { passive: true });
      document.documentElement.addEventListener("pointerleave", clearSpotlight);
      window.addEventListener("blur", clearSpotlight);

      // Preserve the existing dashboard-only 3D card tilt.
      const dashboard = document.getElementById("tab-dashboard");
      if (dashboard) {
        const dashboardCards = dashboard.querySelectorAll(".surface");
        dashboardCards.forEach(card => {
          card.addEventListener("pointermove", event => {
            if (event.pointerType !== "mouse" || document.documentElement.dataset.theme !== "dark") return;
            const rect = card.getBoundingClientRect();
            const x = (event.clientX - rect.left) / rect.width;
            const y = (event.clientY - rect.top) / rect.height;
            card.style.setProperty("--card-tilt-x", `${((x - 0.5) * 7).toFixed(2)}deg`);
            card.style.setProperty("--card-tilt-y", `${((0.5 - y) * 7).toFixed(2)}deg`);
            card.classList.add("dashboard-tilt-active");
          }, { passive: true });
          card.addEventListener("pointerleave", () => {
            card.classList.remove("dashboard-tilt-active");
            card.style.removeProperty("--card-tilt-x");
            card.style.removeProperty("--card-tilt-y");
          });
        });
      }

      document.getElementById("btn-theme-toggle")?.addEventListener("change", event => {
        if (!event.currentTarget.checked) {
          pageStates.forEach(state => state.clearSpotlight());
          dashboard?.querySelectorAll(".dashboard-tilt-active").forEach(card => {
            card.classList.remove("dashboard-tilt-active");
            card.style.removeProperty("--card-tilt-x");
            card.style.removeProperty("--card-tilt-y");
          });
        }
      });
    })();


    function showToast(msg, isError = false) {
      const el = document.getElementById("toast");
      el.textContent = msg;
      el.className = "toast-box";
      el.style.backgroundColor = isError ? "var(--danger)" : "var(--success)";
      el.style.color = "#ffffff";
      el.style.display = "block";
      el.classList.remove("hidden");
      setTimeout(() => { el.classList.add("hidden"); el.style.display = "none"; }, 3500);
    }

    // In-app dialog: replaces the native browser prompt and confirm boxes.
    function showAppDialog({ title = "", message = "", input = false, defaultValue = "", inputMode = "text",
                             confirmText = "OK", cancelText = "Cancel", danger = false, validate = null, note = "" } = {}) {
      return new Promise(resolve => {
        const root = document.getElementById("app-dialog");
        const form = document.getElementById("app-dialog-form");
        const field = document.getElementById("app-dialog-input");
        const error = document.getElementById("app-dialog-error");
        const okBtn = document.getElementById("app-dialog-ok");
        const cancelBtn = document.getElementById("app-dialog-cancel");
        const previousFocus = document.activeElement;

        document.getElementById("app-dialog-title").textContent = title;
        document.getElementById("app-dialog-message").textContent = message;
        okBtn.textContent = confirmText;
        cancelBtn.textContent = cancelText;
        okBtn.className = danger ? "btn-danger" : "btn-primary";
        field.hidden = !input;
        field.value = input ? String(defaultValue) : "";
        field.inputMode = inputMode;
        error.hidden = true;
        error.textContent = "";
        const noteEl = document.getElementById("app-dialog-note");
        noteEl.textContent = note;
        noteEl.hidden = !note;
        root.hidden = false;
        document.body.classList.add("app-dialog-open");
        (input ? field : okBtn).focus();
        if (input) field.select();

        function close(result) {
          root.hidden = true;
          document.body.classList.remove("app-dialog-open");
          form.removeEventListener("submit", onSubmit);
          root.removeEventListener("click", onClick);
          document.removeEventListener("keydown", onKey, true);
          field.removeEventListener("input", onInput);
          if (previousFocus && previousFocus.focus) previousFocus.focus();
          resolve(result);
        }
        function onSubmit(event) {
          event.preventDefault();
          if (!input) return close(true);
          const value = field.value.trim();
          const problem = validate ? validate(value) : "";
          if (problem) {
            error.textContent = problem;
            error.hidden = false;
            field.focus();
            return;
          }
          close(value);
        }
        function onClick(event) {
          if (event.target.closest("[data-dialog-cancel]")) close(input ? null : false);
        }
        function onKey(event) {
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(input ? null : false); }
          else if (event.key === "Tab") {
            const items = Array.from(form.querySelectorAll("input:not([hidden]), button")).filter(el => !el.disabled);
            const first = items[0], last = items[items.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
          }
        }
        function onInput() { error.hidden = true; }
        form.addEventListener("submit", onSubmit);
        root.addEventListener("click", onClick);
        document.addEventListener("keydown", onKey, true);
        field.addEventListener("input", onInput);
      });
    }

    // IndexedDB Wrapper for Master Data (Products, Customers, Bonus Policies)
    function openMasterDB() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains("master")) {
            db.createObjectStore("master");
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }

    async function saveMasterKey(key, value) {
      const db = await openMasterDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("master", "readwrite");
        tx.objectStore("master").put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }

    async function loadMasterKey(key) {
      const db = await openMasterDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("master", "readonly");
        const req = tx.objectStore("master").get(key);
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    }

    async function clearMasterStore() {
      const db = await openMasterDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("master", "readwrite");
        tx.objectStore("master").clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }

    // Settings-only backup: deliberately excludes products, customers and booking/session data.
    const SETTINGS_BACKUP_VERSION = 1;
    const SETTINGS_LOCAL_KEYS = [
      THEME_KEY, INVOICE_SORT_KEY, INVOICE_SORT_FIELD_KEY,
      "omf_invoice_column_widths_v1", "omf_sidebar_collapsed_v1"
    ];
    let pendingSettingsImport = null;

    function buildSettingsBackup(selection) {
      const preferences = {};
      if (selection.preferences) {
        SETTINGS_LOCAL_KEYS.forEach(key => {
          try {
            const value = localStorage.getItem(key);
            if (value !== null) preferences[key] = value;
          } catch (error) { console.warn("Could not read preference for backup:", key, error); }
        });
      }
      return {
        app: "OMF Booking Reader",
        type: "settings-backup",
        version: SETTINGS_BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        contents: {
          narcoticsCodes: selection.narcotics ? [...(state.narcoticsCodes || [])] : [],
          manualDiscountProducts: selection.manualDiscounts ? [...(state.manualDiscountProducts || [])] : [],
          bonusPolicies: selection.bonusPolicies ? [...(state.bonusPolicies || [])] : [],
          preferences
        }
      };
    }

    function downloadSettingsBackup() {
      const selection = {
        narcotics: document.getElementById("backup-narcotics").checked,
        manualDiscounts: document.getElementById("backup-manual-discounts").checked,
        bonusPolicies: document.getElementById("backup-bonus-policies").checked,
        preferences: document.getElementById("backup-preferences").checked
      };
      if (!Object.values(selection).some(Boolean)) {
        showToast("Select at least one settings category to export.", true);
        return;
      }
      const backup = buildSettingsBackup(selection);
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `OMF_Settings_Backup_${new Date().toISOString().slice(0,10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showToast("Settings backup downloaded.");
    }

    function validateSettingsBackup(data) {
      if (!data || data.app !== "OMF Booking Reader" || data.type !== "settings-backup" ||
          data.version !== SETTINGS_BACKUP_VERSION || !data.contents || typeof data.contents !== "object") {
        throw new Error("This is not a supported OMF Booking Reader settings backup.");
      }
      const c = data.contents;
      for (const key of ["narcoticsCodes", "manualDiscountProducts", "bonusPolicies"]) {
        if (c[key] !== undefined && !Array.isArray(c[key])) throw new Error(`Invalid ${key} data in backup.`);
      }
      if (c.preferences !== undefined && (!c.preferences || typeof c.preferences !== "object" || Array.isArray(c.preferences))) {
        throw new Error("Invalid browser preferences in backup.");
      }
      return {
        narcoticsCodes: c.narcoticsCodes || [],
        manualDiscountProducts: c.manualDiscountProducts || [],
        bonusPolicies: c.bonusPolicies || [],
        preferences: c.preferences || {}
      };
    }

    function uniqueMerge(existing, incoming, keyFn = value => JSON.stringify(value)) {
      const result = [...(existing || [])];
      const seen = new Set(result.map(keyFn));
      let added = 0;
      for (const item of incoming || []) {
        const key = keyFn(item);
        if (!seen.has(key)) { seen.add(key); result.push(item); added++; }
      }
      return { value: result, added, duplicates: (incoming || []).length - added };
    }

    function previewSettingsImport(settings) {
      const narcotics = uniqueMerge(state.narcoticsCodes, settings.narcoticsCodes, String);
      const discounts = uniqueMerge(state.manualDiscountProducts, settings.manualDiscountProducts, String);
      const policies = uniqueMerge(state.bonusPolicies, settings.bonusPolicies);
      const preferenceEntries = Object.entries(settings.preferences);
      const preferencesToAdd = preferenceEntries.filter(([key, value]) => {
        if (!SETTINGS_LOCAL_KEYS.includes(key)) return false;
        const current = localStorage.getItem(key);
        if (current === null) return true;
        // The app initializes these defaults automatically; allow a non-default backup value to replace that generated default.
        if (key === THEME_KEY && current === "light" && String(value) === "dark") return true;
        if (key === "omf_sidebar_collapsed_v1" && current === "0" && String(value) === "1") return true;
        return false;
      });
      const ignoredPreferences = preferenceEntries.length - preferencesToAdd.length;
      return {
        narcotics, discounts, policies, preferencesToAdd,
        incomingPreferences: preferenceEntries.length,
        ignoredPreferences,
        incomingTotal: settings.narcoticsCodes.length + settings.manualDiscountProducts.length + settings.bonusPolicies.length + preferenceEntries.length
      };
    }

    function escapeBackupHtml(value) {
      return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
      }[char]));
    }

    function getBackupImportSelection() {
      return {
        narcotics: !!document.getElementById("import-select-narcotics")?.checked,
        manualDiscounts: !!document.getElementById("import-select-manual-discounts")?.checked,
        bonusPolicies: !!document.getElementById("import-select-bonus-policies")?.checked,
        preferences: !!document.getElementById("import-select-preferences")?.checked
      };
    }

    function renderSettingsImportPreview(preview, settings) {
      const host = document.getElementById("settings-import-preview");
      const button = document.getElementById("btn-import-settings");
      if (!host || !button) return;
      const products = getProductMap();
      const productLabel = code => {
        const normalized = stripLeadingZeros(code);
        const product = products.get(normalized);
        return product ? `${normalized} — ${product.product_name} (${product.company || "Company not set"})` : `${normalized} — Product not in this device's catalog`;
      };
      const category = (id, label, count, detail) => `
        <section class="backup-preview-category">
          <label class="backup-preview-heading"><input id="import-select-${id}" type="checkbox" checked>
            <strong>${label}</strong><span>${count} item(s) in backup</span>
          </label>
          <div class="backup-preview-items">${detail || '<div class="text-muted">No entries in this category.</div>'}</div>
        </section>`;

      const narcoticsRows = settings.narcoticsCodes.map(code =>
        `<div class="backup-preview-item">${escapeBackupHtml(productLabel(code))}</div>`).join("");
      const discountRows = settings.manualDiscountProducts.map(value => {
        let company = "Unknown company", code = String(value);
        try {
          const parsed = JSON.parse(value);
          if (Array.isArray(parsed)) { company = parsed[0] || "Unknown company"; code = parsed[1] || ""; }
        } catch (_) {}
        return `<div class="backup-preview-item"><strong>${escapeBackupHtml(company)}</strong> — ${escapeBackupHtml(productLabel(code))}</div>`;
      }).join("");
      const policyRows = settings.bonusPolicies.map(policy => {
        const sale = productLabel(policy.sale_code);
        const foc = productLabel(policy.foc_code || policy.sale_code);
        const tiers = (policy.tiers || []).map(t =>
          `${escapeBackupHtml(t.min_qty)} + ${escapeBackupHtml(t.bonus_qty)} (${escapeBackupHtml(t.start_date || "No start")} → ${escapeBackupHtml(t.end_date || "No expiry")})`
        ).join("; ");
        return `<div class="backup-preview-item"><strong>Sale:</strong> ${escapeBackupHtml(sale)}<br><strong>FOC:</strong> ${escapeBackupHtml(foc)}<br><strong>Tiers:</strong> ${tiers || "No tiers"}</div>`;
      }).join("");
      const preferenceLabels = {
        [THEME_KEY]:"Theme", [INVOICE_SORT_KEY]:"Invoice sort order",
        [INVOICE_SORT_FIELD_KEY]:"Invoice sort field",
        omf_invoice_column_widths_v1:"Invoice table column widths",
        omf_sidebar_collapsed_v1:"Sidebar collapsed state"
      };
      const preferenceRows = Object.entries(settings.preferences).map(([key, value]) => {
        const supported = SETTINGS_LOCAL_KEYS.includes(key);
        return `<div class="backup-preview-item"><strong>${escapeBackupHtml(preferenceLabels[key] || key)}</strong>: ${escapeBackupHtml(value)} <span class="backup-preview-status">${supported ? "Supported" : "Unsupported — will be skipped"}</span></div>`;
      }).join("");

      host.innerHTML = `
        <div class="backup-preview-top">
          <strong>Backup contents — inspect and select what to import</strong>
          <small>Only checked categories will be imported. Existing data is merged, not replaced.</small>
        </div>
        ${category("narcotics","Narcotics markings",settings.narcoticsCodes.length,narcoticsRows)}
        ${category("manual-discounts","Manual Discount markings",settings.manualDiscountProducts.length,discountRows)}
        ${category("bonus-policies","Bonus policies",settings.bonusPolicies.length,policyRows)}
        ${category("preferences","Browser preferences",Object.keys(settings.preferences).length,preferenceRows)}
        <div class="backup-preview-summary" id="settings-import-summary"></div>
        <small>Products, customers and booking/session data are not included in this backup.</small>`;
      host.querySelectorAll('input[type="checkbox"]').forEach(input => {
        input.addEventListener("change", () => updateSettingsImportSummary(preview));
      });
      updateSettingsImportSummary(preview);
      button.disabled = false;
    }

    function updateSettingsImportSummary(preview) {
      const selection = getBackupImportSelection();
      const summary = document.getElementById("settings-import-summary");
      const button = document.getElementById("btn-import-settings");
      if (!summary || !button) return;
      const selected = [];
      if (selection.narcotics) selected.push(`${preview.narcotics.added} new narcotics markings`);
      if (selection.manualDiscounts) selected.push(`${preview.discounts.added} new manual discount markings`);
      if (selection.bonusPolicies) selected.push(`${preview.policies.added} new bonus policies`);
      if (selection.preferences) selected.push(`${preview.preferencesToAdd.length} browser preferences`);
      summary.textContent = selected.length ? `Selected for import: ${selected.join(", ")}.` : "Nothing selected. Choose at least one category to enable importing.";
      button.disabled = selected.length === 0;
    }

    async function importPendingSettings() {
      if (!pendingSettingsImport) return;
      const settings = pendingSettingsImport;
      const preview = previewSettingsImport(settings);
      const selection = getBackupImportSelection();
      if (!Object.values(selection).some(Boolean)) {
        showToast("Select at least one category to import.", true);
        return;
      }
      try {
        if (selection.narcotics) {
          await saveMasterKey("narcoticsCodes", preview.narcotics.value);
          state.narcoticsCodes = preview.narcotics.value;
        }
        if (selection.manualDiscounts) {
          await saveMasterKey("manualDiscountProducts", preview.discounts.value);
          state.manualDiscountProducts = preview.discounts.value;
        }
        if (selection.bonusPolicies) {
          await saveMasterKey("bonusPolicies", preview.policies.value);
          state.bonusPolicies = preview.policies.value;
        }
        if (selection.preferences) preview.preferencesToAdd.forEach(([key, value]) => {
          if (!SETTINGS_LOCAL_KEYS.includes(key)) return;
          const current = localStorage.getItem(key);
          const isGeneratedDefault = (key === THEME_KEY && current === "light" && String(value) === "dark") ||
            (key === "omf_sidebar_collapsed_v1" && current === "0" && String(value) === "1");
          if (current === null || isGeneratedDefault) localStorage.setItem(key, String(value));
        });
        pendingSettingsImport = null;
        document.getElementById("settings-import-file").value = "";
        document.getElementById("settings-import-preview").textContent = "Import completed. Only the selected categories were merged with existing data.";
        document.getElementById("btn-import-settings").disabled = true;
        refreshAllUI();
        applyTheme(getSavedTheme());
        if (typeof setDesktopSidebarCollapsed === "function") {
          setDesktopSidebarCollapsed(localStorage.getItem("omf_sidebar_collapsed_v1") === "1");
        }
        showToast("Settings imported and merged successfully.");
      } catch (error) {
        console.error("Settings import failed:", error);
        showToast("Import failed. Your existing settings were not intentionally replaced.", true);
      }
    }

    // Session Storage for Booking Data (auto-clears on tab/window close)
    function saveSessionBookings() {
      // Keep raw OMF text and FileSystemFileHandle objects in memory only.
      // Duplicating entire source files in sessionStorage can exceed browser quotas.
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({
        importedFiles: state.importedFiles.map(({ originalText, fileHandle, ...metadata }) => metadata),
        bookings: state.bookings,
        bookingDetails: state.bookingDetails
      }));
    }

    function loadSessionBookings() {
      try {
        const raw = sessionStorage.getItem(SESSION_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          state.importedFiles = parsed.importedFiles || [];
          state.bookings = parsed.bookings || [];
          state.bookingDetails = parsed.bookingDetails || [];
        }
      } catch (e) {
        console.warn("Session restore skipped:", e);
      }
    }

    // ==========================================
    // 2. CSV & OMF PARSERS (CLIENT-SIDE)
    // ==========================================
    function stripLeadingZeros(code) {
      const s = String(code || "").trim().replace(/^0+/, "");
      return s || "0";
    }

    function parseCSV(text) {
      const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
      if (lines.length < 2) return [];
      const headers = parseCSVLine(lines[0]).map(h => h.trim());
      const rows = [];
      for (let i = 1; i < lines.length; i++) {
        const vals = parseCSVLine(lines[i]);
        const obj = {};
        headers.forEach((h, idx) => { obj[h] = (vals[idx] || "").trim(); });
        rows.push(obj);
      }
      return rows;
    }

    function parseCSVLine(line) {
      const result = [];
      let cur = "", inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
          else { inQuotes = !inQuotes; }
        } else if (ch === ',' && !inQuotes) {
          result.push(cur); cur = "";
        } else {
          cur += ch;
        }
      }
      result.push(cur);
      return result;
    }

    async function sha256Text(text) {
      const buf = new TextEncoder().encode(text);
      const hashBuf = await crypto.subtle.digest("SHA-256", buf);
      return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, "0")).join("");
    }

    async function parseOMFContent(filename, text) {
      const fileHash = await sha256Text(text);
      const lines = text.split(/\r?\n/).map((raw, index) => ({ raw, index })).filter(entry => entry.raw.trim());
      let header = {};
      const masterRecords = [];
      const detailRecords = [];
      let currentSection = null;

      for (const entry of lines) {
        const line = entry.raw.trim();
        if (line.startsWith("[START SOMASTER]")) { currentSection = "SOMASTER"; continue; }
        if (line.startsWith("[END SOMASTER]")) { currentSection = null; continue; }
        if (line.startsWith("[START SODETAIL]")) { currentSection = "SODETAIL"; continue; }
        if (line.startsWith("[END SODETAIL]")) { currentSection = null; continue; }

        if (currentSection === null) {
          const parts = line.split(",");
          if (parts.length >= 7) {
            header = {
              document_type: parts[0],
              salesperson: parts[1],
              booking_date: parts[2],
              sequence_id: parts[3],
              unique_id: parts[4],
              transaction_date: parts[5],
              route_code: parts[6]
            };
          }
        } else if (currentSection === "SOMASTER") {
          const f = line.split("~;");
          if (f.length >= 14) {
            masterRecords.push({
              booking_number: f[1],
              file_hash: fileHash,
              filename: filename,
              booking_date: header.booking_date || "",
              booking_timestamp: f[2],
              customer_code: f[3].trim(),
              update_timestamp: f[4],
              booking_total: parseFloat(f[5]) || 0,
              gps_latitude: f[7],
              gps_longitude: f[8],
              salesperson: f[11],
              route_code: f[13],
              sourceLineIndex: entry.index,
              rawFields: f
            });
          }
        } else if (currentSection === "SODETAIL") {
          const f = line.split("~;");
          if (f.length >= 12) {
            const qty = parseInt(f[4], 10) || 0;
            const unitPrice = parseFloat(f[5]) || 0;
            detailRecords.push({
              booking_number: f[1],
              product_code: stripLeadingZeros(f[3]),
              quantity: qty,
              unit_price: unitPrice,
              line_total: qty * unitPrice,
              file_hash: fileHash,
              sourceLineIndex: entry.index,
              rawFields: f
            });
          }
        }
      }
      return { fileHash, filename, header, masterRecords, detailRecords };
    }

    // ==========================================
    // 3. BONUS CALCULATION & UI RENDERING
    // ==========================================
    // Each policy entry in state.bonusPolicies has:
    // { id, sale_code, foc_code, tiers: [{ min_qty, bonus_qty, start_date, end_date }] }
    function normalizePolicies() {
      // Backward compatibility if any older flat policy items exist
      return (state.bonusPolicies || []).map((item, idx) => {
        if (Array.isArray(item.tiers)) return { ...item, id: item.id || `pol_${idx}` };
        return {
          id: item.id || `pol_${idx}`,
          sale_code: stripLeadingZeros(item.product_code || item.sale_code || ""),
          foc_code: stripLeadingZeros(item.foc_code || item.product_code || ""),
          tiers: [{
            min_qty: Number(item.min_quantity) || 1,
            bonus_qty: Number(item.bonus_quantity) || 1,
            start_date: item.start_date || "",
            end_date: item.end_date || ""
          }]
        };
      });
    }

    // Bonus policy validity is based on today's local date, never the invoice date.
    function getLocalDateISO() {
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, "0");
      const day = String(now.getDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    }

    function isDateWithinWindow(_orderDateStr, startStr, endStr) {
      const today = getLocalDateISO();
      // ISO date strings compare chronologically; the end date is inclusive.
      if (startStr && today < startStr) return false;
      if (endStr && today > endStr) return false;
      return true;
    }

    // Returns { selfBonus: number, crossBonuses: [{ foc_code, qty }] }
    function computeLineBonuses(productCode, qty, orderDate = "") {
      const normSale = stripLeadingZeros(productCode);
      const policies = normalizePolicies().filter(p => stripLeadingZeros(p.sale_code) === normSale);

      let selfBonus = 0;
      const crossMap = new Map();

      for (const pol of policies) {
        const normFoc = stripLeadingZeros(pol.foc_code || pol.sale_code);
        const validTiers = (pol.tiers || [])
          .filter(t => isDateWithinWindow("", t.start_date, t.end_date))
          .sort((a, b) => Number(b.min_qty) - Number(a.min_qty));

        let polBonus = 0;
        let rem = Number(qty) || 0;
        for (const tier of validTiers) {
          const minQ = Number(tier.min_qty);
          const bonQ = Number(tier.bonus_qty);
          if (minQ > 0 && rem >= minQ) {
            const mult = Math.floor(rem / minQ);
            polBonus += mult * bonQ;
            rem = rem % minQ;
          }
        }

        if (polBonus > 0) {
          if (normFoc === normSale) {
            selfBonus += polBonus;
          } else {
            crossMap.set(normFoc, (crossMap.get(normFoc) || 0) + polBonus);
          }
        }
      }

      const crossBonuses = Array.from(crossMap.entries()).map(([foc_code, qtyVal]) => ({
        foc_code,
        qty: qtyVal
      }));

      return { selfBonus, crossBonuses };
    }

    function computeBonus(productCode, qty, orderDate = "") {
      const res = computeLineBonuses(productCode, qty, orderDate);
      const crossTotal = res.crossBonuses.reduce((s, c) => s + c.qty, 0);
      return res.selfBonus + crossTotal;
    }

    function getCustomerMap() {
      const m = new Map();
      state.customers.forEach(c => m.set(String(c.customer_code).trim(), c));
      return m;
    }

    const RESTRICTED_STORE_NAME_PATTERN = /medical\s*store|medicose|medical\s*hall/i;

    function isRestrictedStoreCustomer(customer) {
      return RESTRICTED_STORE_NAME_PATTERN.test(String(customer?.customer_name || customer?.name || ""));
    }

    function isNarcoticsProduct(productCode) {
      const code = stripLeadingZeros(productCode);
      return (state.narcoticsCodes || []).includes(code);
    }

    function getManualDiscountKey(productCode, company) {
      const code = stripLeadingZeros(productCode);
      const normalizedCompany = String(company || "").trim().toLocaleLowerCase();
      return JSON.stringify([normalizedCompany, code]);
    }

    function isManualDiscountProduct(productCode, company) {
      return (state.manualDiscountProducts || []).includes(getManualDiscountKey(productCode, company));
    }

    function getProductMap() {
      const m = new Map();
      state.products.forEach(p => m.set(stripLeadingZeros(p.product_code), p));
      return m;
    }

    // Animate dashboard KPIs from their last displayed value to the refreshed total.
    const kpiAnimationStates = new WeakMap();
    function animateKpiNumber(id, value, options = {}) {
      const element = document.getElementById(id);
      if (!element) return;
      const target = Number(value) || 0;
      const prefix = options.prefix || "";
      const fractionDigits = Number.isInteger(options.fractionDigits) ? options.fractionDigits : 0;
      const format = number => prefix + number.toLocaleString(undefined, {
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits
      });
      const active = kpiAnimationStates.get(element);
      if (active?.frame) cancelAnimationFrame(active.frame);
      const storedValue = Number(element.dataset.counterValue);
      const start = active ? active.current : (Number.isFinite(storedValue) ? storedValue : 0);
      const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      if (reducedMotion || start === target) {
        element.textContent = format(target);
        element.dataset.counterValue = String(target);
        kpiAnimationStates.delete(element);
        return;
      }

      const state = { current: start, frame: 0 };
      const duration = 950;
      const startedAt = performance.now();
      kpiAnimationStates.set(element, state);
      const tick = now => {
        const progress = Math.min(1, (now - startedAt) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        state.current = start + (target - start) * eased;
        element.textContent = format(state.current);
        if (progress < 1) {
          state.frame = requestAnimationFrame(tick);
        } else {
          element.textContent = format(target);
          element.dataset.counterValue = String(target);
          kpiAnimationStates.delete(element);
        }
      };
      state.frame = requestAnimationFrame(tick);
    }

    function refreshAllUI() {
      const custMap = getCustomerMap();
      const prodMap = getProductMap();

      // Header badges & KPIs
      document.getElementById("badge-master").textContent = `Master: ${state.customers.length} Cust | ${state.products.length} Prod`;
      document.getElementById("badge-session").textContent = `Session Bookings: ${state.bookings.length}`;
      const exportCount = document.getElementById("export-booking-count");
      if (exportCount) exportCount.textContent = state.bookingDetails.length.toLocaleString();

      const totalBookings = state.bookings.length;
      const totalRev = state.bookings.reduce((acc, b) => acc + (Number(b.booking_total) || 0), 0);
      const totalLines = state.bookingDetails.length;
      const totalUnits = state.bookingDetails.reduce((acc, d) => acc + (Number(d.quantity) || 0), 0);
      const avgVal = totalBookings > 0 ? totalRev / totalBookings : 0;

      animateKpiNumber("kpi-bookings", totalBookings);
      animateKpiNumber("kpi-revenue", totalRev, { prefix: "PKR ", fractionDigits: 2 });
      animateKpiNumber("kpi-lines", totalLines);
      animateKpiNumber("kpi-files", state.importedFiles.length);
      animateKpiNumber("kpi-units", totalUnits);
      animateKpiNumber("kpi-avg", avgVal, { prefix: "PKR ", fractionDigits: 2 });
      animateKpiNumber("kpi-customers", state.customers.length);
      animateKpiNumber("kpi-products", state.products.length);

      // Imported OMF list
      const omfList = document.getElementById("omf-file-list");
      omfList.innerHTML = state.importedFiles.length
        ? state.importedFiles.map(f => `<div class="p-2 rounded bg-[#0d1117] border border-[#30363d] flex justify-between"><span>📄 ${f.filename}</span><span>${f.masterCount} orders | ${f.detailCount} lines</span></div>`).join("")
        : `<div>No OMF booking files loaded in this session yet.</div>`;

      // Filter dropdown in Bookings
      const fileSel = document.getElementById("filter-omf-file");
      const prevFile = fileSel.value;
      fileSel.innerHTML = `<option value="">All Imported Files (${state.importedFiles.length})</option>` +
        state.importedFiles.map(f => `<option value="${f.fileHash}">${f.filename}</option>`).join("");
      fileSel.value = prevFile;
      if (!document.getElementById("order-map-panel")?.classList.contains("hidden")) renderOrderMap();

      renderCompanyFilter();
      renderBookingsTable(custMap, prodMap);
      renderBriefSummary();
      renderCustomersTable();
      renderProductsTable();
      populateBonusCompanyFilters();
      populateBonusProductDropdowns(prodMap);
      renderBonusTable(prodMap);
      renderValidation(custMap, prodMap);
      if (typeof renderCharts === "function") renderCharts();
    }

    function getSelectedCompanies() {
      return Array.from(document.querySelectorAll("#company-filter-list input[type=checkbox]:checked"))
        .map(input => input.value);
    }

    function renderCompanyFilter() {
      const host = document.getElementById("company-filter-list");
      if (!host) return;
      const selected = new Set(getSelectedCompanies());
      const companies = [...new Set(state.products.map(p => (p.company || "").trim()).filter(Boolean))]
        .sort((a,b) => a.localeCompare(b));
      host.innerHTML = companies.length ? `
        <div class="company-filter-bulk-actions">
          <button type="button" class="btn-secondary company-filter-select-all">${selected.size === companies.length ? "Unselect All" : "Select All"}</button>
        </div>
        <div class="company-filter-options">${companies.map(company => {
          const checked = selected.has(company) ? "checked" : "";
          return `<label class="company-filter-option"><input type="checkbox" value="${company.replace(/&/g,"&amp;").replace(/"/g,"&quot;")}" ${checked}><span>${company}</span></label>`;
        }).join("")}</div>` : '<span class="text-muted">No company values found in the product catalog.</span>';
      updateCompanyFilterSummary();
    }

    function updateCompanyFilterSummary() {
      const selected = getSelectedCompanies();
      const label = document.getElementById("company-filter-summary");
      const summary = document.querySelector("#company-filter-details > summary");
      if (label) {
        label.textContent = selected.length ? String(selected.length) : "";
        label.hidden = selected.length === 0;
      }
      if (summary) {
        summary.setAttribute(
          "aria-label",
          selected.length ? `Company filter, ${selected.length} companies selected` : "Company filter, all companies"
        );
      }
    }

    function getInvoiceLineRows(booking, prodMap, options = {}) {
      const lines = state.bookingDetails.filter(d =>
        String(d.booking_number) === String(booking.booking_number) &&
        (!booking.file_hash || d.file_hash === booking.file_hash)
      );
      const selectedCompanies = options.companies || [];
      const bonusOnly = !!options.bonusOnly;
      const orderDate = booking.booking_date || "";
      const rows = [];
      lines.forEach(d => {
        const p = prodMap.get(stripLeadingZeros(d.product_code));
        const company = p?.company || "Unknown company";
        const saleCompanyIncluded = !selectedCompanies.length || selectedCompanies.includes(company);
        const saleQty = Number(d.quantity) || 0;
        const bInfo = computeLineBonuses(d.product_code, saleQty);

        if (saleCompanyIncluded && !bonusOnly) {
          rows.push({
            type:"sale", code:d.product_code, name:p?.product_name || "Unmatched product",
            packing:p?.packing || "-", company, saleQty, bonusQty:bInfo.selfBonus,
            unitPrice:Number(d.unit_price)||0, total:Number(d.line_total)||0,
            fileHash:d.file_hash, sourceLineIndex:d.sourceLineIndex
          });
        } else if (saleCompanyIncluded && bonusOnly && bInfo.selfBonus > 0) {
          rows.push({
            type:"bonus", code:d.product_code, name:p?.product_name || "Unmatched product",
            packing:p?.packing || "-", company, saleQty, bonusQty:bInfo.selfBonus,
            unitPrice:0, total:0
          });
        }

        bInfo.crossBonuses.forEach(cb => {
          const bonusProduct=prodMap.get(stripLeadingZeros(cb.foc_code));
          const bonusCompany=bonusProduct?.company || "Unknown company";
          if (selectedCompanies.length && !selectedCompanies.includes(bonusCompany)) return;
          rows.push({
            type:"bonus", code:cb.foc_code, name:bonusProduct?.product_name || "Unmatched bonus product",
            packing:bonusProduct?.packing || "-", company:bonusCompany,
            saleQty:0, bonusQty:Number(cb.qty)||0, unitPrice:0, total:0
          });
        });
      });
      const sortOrder = getInvoiceSortOrder();
      const sortField = getInvoiceSortField();
      rows.sort((a, b) => {
        let comparison = 0;
        if (sortField === "company") comparison = String(a.company || "").localeCompare(String(b.company || ""), undefined, { sensitivity:"base", numeric:true });
        else if (sortField === "quantity") comparison = (Number(a.saleQty) || 0) - (Number(b.saleQty) || 0);
        else if (sortField === "bonus") comparison = (Number(a.bonusQty) || 0) - (Number(b.bonusQty) || 0);
        else comparison = String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity:"base", numeric:true });
        if (comparison === 0 && sortField !== "item") comparison = String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity:"base", numeric:true });
        return comparison * (sortOrder === "desc" ? -1 : 1);
      });
      return rows;
    }

    function getFilteredInvoiceBookings() {
      const selectedHash = document.getElementById("filter-omf-file").value;
      const selectedCompanies = getSelectedCompanies();
      const bonusOnly = document.getElementById("filter-bonus-only").checked;
      const prodMap = getProductMap();
      // Bill search: every typed word must appear in the customer name, code or booking number.
      const searchTerms = (document.getElementById("invoice-search")?.value || "").toLowerCase().split(/\s+/).filter(Boolean);
      const searchCustomers = searchTerms.length ? getCustomerMap() : null;
      return (selectedHash ? state.bookings.filter(b => b.file_hash === selectedHash) : state.bookings)
        .filter(b => {
          if (!searchTerms.length) return true;
          const haystack = [searchCustomers.get(b.customer_code)?.customer_name, b.customer_code, b.booking_number].map(v => String(v ?? "")).join(" ").toLowerCase();
          return searchTerms.every(term => haystack.includes(term));
        })
        .filter(b => {
          const rows = getInvoiceLineRows(b, prodMap, {companies:selectedCompanies, bonusOnly});
          return (!selectedCompanies.length && !bonusOnly) || rows.length > 0;
        });
    }

    // Invoice column widths are stored locally until the user resets them or clears browser site data.
    const INVOICE_COLUMN_WIDTHS_KEY = "omf_invoice_column_widths_v1";
    const DEFAULT_INVOICE_COLUMN_WIDTHS = [18, 27, 11, 11, 15, 18];

    function getInvoiceColumnWidths() {
      try {
        const saved = JSON.parse(localStorage.getItem(INVOICE_COLUMN_WIDTHS_KEY) || "null");
        if (Array.isArray(saved) && saved.length === 6) {
          return saved.map((value, index) => {
            const width = Number(value);
            return Number.isFinite(width) ? Math.max(7, Math.min(60, width)) : DEFAULT_INVOICE_COLUMN_WIDTHS[index];
          });
        }
      } catch (error) {
        console.warn("Could not read invoice column widths:", error);
      }
      return [...DEFAULT_INVOICE_COLUMN_WIDTHS];
    }

    function saveInvoiceColumnWidths(widths) {
      try { localStorage.setItem(INVOICE_COLUMN_WIDTHS_KEY, JSON.stringify(widths)); }
      catch (error) { console.warn("Could not save invoice column widths:", error); }
    }

    function resetInvoiceColumnWidths() {
      try { localStorage.removeItem(INVOICE_COLUMN_WIDTHS_KEY); }
      catch (error) { console.warn("Could not reset invoice column widths:", error); }
      const table = document.querySelector(".invoice-lines-table");
      if (table) initializeInvoiceColumnResizing(table);
      showToast("Invoice column widths restored to defaults.");
    }

    function initializeInvoiceColumnResizing(table) {
      if (!table) return;
      const headers = Array.from(table.querySelectorAll("thead th"));
      if (headers.length !== 6) return;
      let colgroup = table.querySelector("colgroup");
      if (!colgroup) {
        colgroup = document.createElement("colgroup");
        headers.forEach(() => colgroup.appendChild(document.createElement("col")));
        table.insertBefore(colgroup, table.firstChild);
      }
      const cols = Array.from(colgroup.children);
      const widths = getInvoiceColumnWidths();
      const applyWidths = values => {
        values.forEach((width, index) => {
          cols[index].style.width = width + "%";
          headers[index].style.width = width + "%";
        });
      };
      applyWidths(widths);
      headers.forEach((th, index) => {
        if (th.querySelector(".invoice-column-resizer")) return;
        const handle = document.createElement("span");
        handle.className = "invoice-column-resizer";
        handle.setAttribute("role", "separator");
        handle.setAttribute("aria-orientation", "vertical");
        handle.setAttribute("aria-label", "Resize " + th.textContent.trim() + " column");
        handle.title = "Drag to resize column";
        th.appendChild(handle);
        handle.addEventListener("pointerdown", event => {
          event.preventDefault();
          event.stopPropagation();
          const startX = event.clientX;
          const startWidths = getInvoiceColumnWidths();
          const tableWidth = table.getBoundingClientRect().width;
          const startPixels = startWidths.map(width => tableWidth * width / 100);
          const move = moveEvent => {
            const delta = moveEvent.clientX - startX;
            const nextPixels = [...startPixels];
            const neighbor = index < nextPixels.length - 1 ? index + 1 : index - 1;
            const minWidth = 64;
            const boundedDelta = Math.max(minWidth - startPixels[index], Math.min(startPixels[neighbor] - minWidth, delta));
            nextPixels[index] = startPixels[index] + boundedDelta;
            nextPixels[neighbor] = startPixels[neighbor] - boundedDelta;
            const nextWidths = nextPixels.map(value => value / tableWidth * 100);
            applyWidths(nextWidths);
            saveInvoiceColumnWidths(nextWidths);
          };
          const stop = () => {
            document.removeEventListener("pointermove", move);
            document.removeEventListener("pointerup", stop);
            document.removeEventListener("pointercancel", stop);
            document.body.classList.remove("invoice-column-resizing");
          };
          document.body.classList.add("invoice-column-resizing");
          document.addEventListener("pointermove", move);
          document.addEventListener("pointerup", stop);
          document.addEventListener("pointercancel", stop);
        });
      });
    }

    // ==========================================
    // ORDER LOCATION MAP (SOMASTER GPS)
    // Coordinates are read from SOMASTER fields 7 (latitude) and 8 (longitude).
    // Leaflet + OpenStreetMap run entirely in the browser; no API key required.
    // ==========================================
    let orderMap = null;
    let orderMapMarkers = [];
    let pendingMapFocusBooking = null;
    let orderMapView = "street";
    let orderMapBaseLayer = null;
    let orderMapLabelLayer = null;

    function escapeMapText(value) {
      return String(value ?? "").replace(/[&<>"']/g, ch => ({
        "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
      }[ch]));
    }

    function getBookingCoordinates(booking) {
      if (String(booking?.gps_latitude ?? "").trim() === "" || String(booking?.gps_longitude ?? "").trim() === "") return null;
      const lat = Number(booking.gps_latitude);
      const lng = Number(booking.gps_longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180 || (lat === 0 && lng === 0)) return null;
      return { lat, lng };
    }

    function getMapBookings() {
      const selectedHash = document.getElementById("filter-omf-file")?.value || "";
      const customerQuery = (document.getElementById("map-customer-search")?.value || "").trim().toLowerCase();
      const selectedDate = document.getElementById("map-date-filter")?.value || "";
      const customerMap = getCustomerMap();
      return state.bookings.filter(booking => {
        if (selectedHash && booking.file_hash !== selectedHash) return false;
        if (pendingMapFocusBooking && String(booking.booking_number) !== String(pendingMapFocusBooking)) return false;
        const customer = customerMap.get(booking.customer_code);
        if (customerQuery && ![booking.customer_code, customer?.customer_name, customer?.address, customer?.city].some(v => String(v || "").toLowerCase().includes(customerQuery))) return false;
        if (selectedDate) {
          const raw = String(booking.booking_date || "").trim();
          const parts = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
          const normalized = parts ? `${parts[3]}-${String(parts[2]).padStart(2,"0")}-${String(parts[1]).padStart(2,"0")}` : raw.slice(0,10);
          if (normalized !== selectedDate) return false;
        }
        return true;
      });
    }

    function initializeOrderMap() {
      const host = document.getElementById("order-map");
      if (!host || !window.L) {
        if (host) host.innerHTML = '<div class="map-unavailable">The map library could not be loaded. Check your internet connection and refresh the page.</div>';
        return false;
      }
      if (!orderMap) {
        orderMap = L.map(host, { scrollWheelZoom: true }).setView([30.3753, 69.3451], 6);
        orderMapBaseLayer = {
          street: L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
          }),
          satellite: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
            maxZoom: 19,
            attribution: 'Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
          })
        };
        orderMapLabelLayer = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", {
          maxZoom: 19,
          attribution: 'Labels &copy; Esri'
        });
        setOrderMapView(document.getElementById("map-view-select")?.value || orderMapView);
      }
      return true;
    }

    function setOrderMapView(view) {
      const allowedViews = ["street", "satellite", "hybrid"];
      orderMapView = allowedViews.includes(view) ? view : "street";
      if (!orderMap || !orderMapBaseLayer) return;
      Object.values(orderMapBaseLayer).forEach(layer => {
        if (orderMap.hasLayer(layer)) orderMap.removeLayer(layer);
      });
      if (orderMapLabelLayer && orderMap.hasLayer(orderMapLabelLayer)) orderMap.removeLayer(orderMapLabelLayer);
      const isStreet = orderMapView === "street";
      orderMap.addLayer(orderMapBaseLayer[isStreet ? "street" : "satellite"]);
      if (orderMapView === "hybrid" && orderMapLabelLayer) orderMap.addLayer(orderMapLabelLayer);
      const selector = document.getElementById("map-view-select");
      if (selector && selector.value !== orderMapView) selector.value = orderMapView;
      orderMap.invalidateSize();
    }

    function renderOrderMap(focusBookingNumber = null) {
      if (focusBookingNumber !== null) pendingMapFocusBooking = String(focusBookingNumber);
      if (!initializeOrderMap()) return;
      orderMapMarkers.forEach(marker => orderMap.removeLayer(marker));
      orderMapMarkers = [];
      const allFiltered = getMapBookings();
      const withCoordinates = allFiltered.map(booking => ({ booking, coordinates: getBookingCoordinates(booking) })).filter(item => item.coordinates);
      const missingCount = allFiltered.length - withCoordinates.length;
      const groups = new Map();
      const customerMap = getCustomerMap();
      withCoordinates.forEach(item => {
        const key = `${item.coordinates.lat.toFixed(6)},${item.coordinates.lng.toFixed(6)}`;
        if (!groups.has(key)) groups.set(key, { ...item.coordinates, bookings: [] });
        groups.get(key).bookings.push(item.booking);
      });

      groups.forEach(group => {
        const count = group.bookings.length;
        const icon = L.divIcon({
          className: "order-map-marker-wrap",
          html: `<span class="order-map-marker">${count}</span>`,
          iconSize: [34, 34],
          iconAnchor: [17, 17]
        });
        const marker = L.marker([group.lat, group.lng], { icon }).addTo(orderMap);
        const orderRows = group.bookings.map(booking => {
          const customer = customerMap.get(booking.customer_code);
          const name = customer?.customer_name || "Unknown customer";
          const destination = `https://www.google.com/maps/dir/?api=1&destination=${group.lat},${group.lng}`;
          return `<div class="map-popup-order"><strong>Order #${escapeMapText(booking.booking_number)}</strong> · ${escapeMapText(name)}<br><span>${escapeMapText(booking.customer_code)} · ${escapeMapText(formatBookingTime(booking.booking_timestamp))} · PKR ${(Number(booking.booking_total)||0).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}</span><br><a href="${destination}" target="_blank" rel="noopener noreferrer">Get directions</a> <button type="button" class="map-popup-open-order" data-map-booking="${escapeMapText(booking.booking_number)}">View invoice</button></div>`;
        }).join("");
        marker.bindPopup(`<div class="map-popup"><strong>${count} order${count===1?"":"s"} at this location</strong>${orderRows}</div>`);
        orderMapMarkers.push(marker);
      });

      const countEl = document.getElementById("map-result-count");
      if (countEl) countEl.textContent = `${withCoordinates.length} mapped orders · ${groups.size} locations · ${missingCount} without GPS`;
      const bounds = orderMapMarkers.map(marker => marker.getLatLng());
      if (bounds.length) {
        if (pendingMapFocusBooking) {
          const target = withCoordinates.find(item => String(item.booking.booking_number) === pendingMapFocusBooking);
          if (target) orderMap.setView([target.coordinates.lat, target.coordinates.lng], 16);
          else orderMap.fitBounds(L.latLngBounds(bounds), { padding: [28, 28], maxZoom: 14 });
        } else if (bounds.length === 1) orderMap.setView(bounds[0], 14);
        else orderMap.fitBounds(L.latLngBounds(bounds), { padding: [28, 28], maxZoom: 14 });
      } else {
        orderMap.setView([30.3753, 69.3451], 6);
      }
      orderMap.invalidateSize();
    }

    function openOrderMap(focusBookingNumber = null) {
      pendingMapFocusBooking = focusBookingNumber === null ? null : String(focusBookingNumber);
      if (focusBookingNumber !== null) {
        document.getElementById("map-customer-search").value = "";
        document.getElementById("map-date-filter").value = "";
      }
      const panel = document.getElementById("order-map-panel");
      panel?.classList.remove("hidden");
      const button = document.getElementById("btn-toggle-order-map");
      if (button) button.textContent = "Hide Map";
      renderOrderMap();
      panel?.scrollIntoView({ behavior: "smooth", block: "start" });
      window.setTimeout(() => orderMap?.invalidateSize(), 120);
    }

    function closeOrderMap() {
      document.getElementById("order-map-panel")?.classList.add("hidden");
      const button = document.getElementById("btn-toggle-order-map");
      if (button) button.textContent = "Show All Orders on Map";
      pendingMapFocusBooking = null;
    }

    function formatBookingTime(value) {
      const raw = String(value || "").trim();
      if (!raw) return "-";

      // OMF timestamps are commonly stored as 24-hour time strings.
      const ampm = raw.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)/i);
      if (ampm) {
        let hour = Number(ampm[1]) % 12;
        if (ampm[3].toUpperCase() === "PM") hour += 12;
        return `${hour % 12 || 12}:${ampm[2]} ${hour >= 12 ? "PM" : "AM"}`;
      }

      const time = raw.match(/(?:^|[T\s])(\d{1,2}):(\d{2})(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/i);
      if (time) {
        const hour24 = Number(time[1]);
        const minute = Number(time[2]);
        if (hour24 <= 23 && minute <= 59) {
          return `${hour24 % 12 || 12}:${String(minute).padStart(2, "0")} ${hour24 >= 12 ? "PM" : "AM"}`;
        }
      }

      const parsed = new Date(raw);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
      }
      return raw;
    }

    function revealRowsOnScroll(host, selector) {
      const rows = host.querySelectorAll(selector);
      if (!rows.length) return;

      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
          !("IntersectionObserver" in window)) {
        rows.forEach(row => row.classList.add("is-visible"));
        return;
      }

      const observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      }, {
        root: null,
        rootMargin: "0px 0px -36px 0px",
        threshold: 0.06
      });

      rows.forEach((row, index) => {
        row.style.setProperty("--reveal-delay", `${Math.min(index, 7) * 45}ms`);
        observer.observe(row);
      });
    }

    function captureInvoiceRowPositions(host) {
      const positions = new Map();
      host?.querySelectorAll(".invoice-lines-table tbody tr[data-flip-key]").forEach(row => {
        positions.set(row.dataset.flipKey, row.getBoundingClientRect().top);
      });
      return positions;
    }

    function animateInvoiceRowReorder(host, previousPositions) {
      if (!previousPositions?.size ||
          window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
      const rows = Array.from(host.querySelectorAll(".invoice-lines-table tbody tr[data-flip-key]"));
      const movingRows = [];
      rows.forEach(row => {
        const previousTop = previousPositions.get(row.dataset.flipKey);
        if (previousTop === undefined) return;
        const deltaY = previousTop - row.getBoundingClientRect().top;
        if (Math.abs(deltaY) < 1) return;
        row.style.transition = "none";
        row.style.transform = `translateY(${deltaY}px)`;
        row.getBoundingClientRect();
        movingRows.push(row);
      });
      if (!movingRows.length) return;
      requestAnimationFrame(() => {
        movingRows.forEach(row => {
          row.style.transition = "transform 420ms cubic-bezier(.2,.7,.25,1)";
          row.style.transform = "translateY(0)";
        });
        window.setTimeout(() => movingRows.forEach(row => {
          row.style.removeProperty("transition");
          row.style.removeProperty("transform");
        }), 470);
      });
    }

    function renderBookingsTable(custMap, prodMap, direction = 0, animateSort = false) {
      const host = document.getElementById("invoice-list");
      const previousRowPositions = animateSort ? captureInvoiceRowPositions(host) : null;
      const filtered = getFilteredInvoiceBookings();
      const oldKey = lastInvoiceKey;
      // Preserve the currently viewed invoice when filters or data are re-rendered,
      // but never restore the previous invoice during an explicit Next/Previous action.
      if (oldKey && direction === 0) {
        const oldIndex = filtered.findIndex(b => String(b.booking_number) === oldKey);
        if (oldIndex >= 0) currentInvoiceIndex = oldIndex;
      }
      currentInvoiceIndex = Math.max(0, Math.min(currentInvoiceIndex, filtered.length - 1));
      const booking = filtered[currentInvoiceIndex];
      const nav = document.getElementById("invoice-navigation");
      const position = document.getElementById("invoice-position");
      const prevBtn = document.getElementById("invoice-prev");
      const nextBtn = document.getElementById("invoice-next");
      document.getElementById("invoice-result-count").textContent = `${filtered.length} invoice${filtered.length===1?"":"s"}`;
      position.textContent = filtered.length ? `${currentInvoiceIndex + 1} / ${filtered.length}` : "0 / 0";
      prevBtn.disabled = currentInvoiceIndex <= 0 || !filtered.length;
      nextBtn.disabled = currentInvoiceIndex >= filtered.length - 1 || !filtered.length;
      nav.style.display = filtered.length ? "flex" : "none";

      if (!booking) {
        host.innerHTML = '<div class="surface empty-invoices"><strong>No invoices match these filters.</strong><span>Try a different name, or clear the search, a company selection or “Bonus items only”.</span></div>';
        lastInvoiceKey = "";
      } else {
        const customer = custMap.get(booking.customer_code);
        const restrictedStore = isRestrictedStoreCustomer(customer);
        const selectedCompanies = getSelectedCompanies();
        const bonusOnly = document.getElementById("filter-bonus-only").checked;
        const hideCompanyColumn = selectedCompanies.length > 0;
        const rows = getInvoiceLineRows(booking, prodMap, {companies:selectedCompanies, bonusOnly});
        const restrictedNarcoticsRows = restrictedStore ? rows.filter(row => isNarcoticsProduct(row.code)) : [];
        const lineRows = rows.length ? rows.map(row => {
          const narcoticsRestricted = restrictedStore && isNarcoticsProduct(row.code);
          const manualDiscountMarked = isManualDiscountProduct(row.code, row.company);
          const flipKey = encodeURIComponent([row.type, row.code, row.company, row.saleQty, row.bonusQty].join("|"));
          return `
          <tr data-flip-key="${flipKey}" class="order-reveal-item ${row.type === "bonus" ? "invoice-bonus-row" : ""}${narcoticsRestricted ? " invoice-narcotics-row" : ""}${manualDiscountMarked ? " invoice-manual-discount-row" : ""}">
            <td class="invoice-company-cell" style="${hideCompanyColumn ? "display:none" : ""}">${row.company}</td>
            <td class="invoice-product-cell"><span class="invoice-item-name">${row.name}${narcoticsRestricted ? ' <span class="narcotics-pill">NARCOTICS · DO NOT ISSUE</span>' : ""}</span><small class="invoice-item-code">${row.code} · ${row.packing}</small></td>
            <td class="numeric-cell invoice-quantity-start">${(row.saleQty || 0).toLocaleString()}${row.type === "sale" ? ` <span class="invoice-item-actions"><button type="button" class="btn-secondary edit-sale-qty" data-file-hash="${escapeMapText(row.fileHash || booking.file_hash || "")}" data-source-line="${Number(row.sourceLineIndex)}" data-booking-number="${escapeMapText(booking.booking_number)}" data-current-qty="${Number(row.saleQty)||0}" aria-label="Edit sales quantity for ${escapeMapText(row.name)}" title="Edit sales quantity"><svg class="edit-qty-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/></svg></button><button type="button" class="btn-secondary delete-sale-item" data-file-hash="${escapeMapText(row.fileHash || booking.file_hash || "")}" data-source-line="${Number(row.sourceLineIndex)}" data-booking-number="${escapeMapText(booking.booking_number)}" data-item-name="${escapeMapText(row.name)}" aria-label="Delete ${escapeMapText(row.name)} from booking" title="Delete item"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg></button></span>` : ""}</td>
            <td class="numeric-cell">${(row.bonusQty || 0).toLocaleString()}</td>
            <td class="numeric-cell">${row.type === "bonus" ? '<span class="bonus-pill">FREE</span>' : Number(row.unitPrice).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
            <td class="numeric-cell">${row.type === "bonus" ? '<span class="bonus-amount">PKR 0.00</span>' : Number(row.total).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
          </tr>`;
        }).join("") : '<tr><td colspan="${hideCompanyColumn ? 5 : 6}" class="invoice-empty-lines">No line items match the selected filters.</td></tr>';
        const filteredTotal = rows.filter(r=>r.type==="sale").reduce((sum,r)=>sum+r.total,0);
        const bonusCount = rows.reduce((sum,r)=>sum+(Number(r.bonusQty)||0),0);
        host.innerHTML = `
          <article class="invoice-card invoice-enter-${direction < 0 ? "prev" : direction > 0 ? "next" : "none"}">
            <div class="invoice-topline"><div><span class="invoice-kicker">SALES INVOICE</span><h3>Order #${booking.booking_number}</h3></div><div class="invoice-topline-actions"><details class="invoice-source-compact"><summary><span>Source file</span><span class="invoice-source-count">${rows.length} items</span></summary><div class="invoice-source-filename">${escapeMapText(booking.filename || "Imported booking")}</div></details><span class="invoice-date">${booking.booking_date || "Date unavailable"}</span>${getBookingCoordinates(booking) ? `<button type="button" class="btn-secondary invoice-map-button" data-map-booking="${escapeMapText(booking.booking_number)}" aria-label="Show location for order ${escapeMapText(booking.booking_number)}">⌖ View Location</button>` : `<span class="map-no-gps" title="No valid GPS coordinates in SOMASTER">GPS unavailable</span>`}</div></div>
            <div class="invoice-meta-grid">
              <div><small>BILL TO</small><strong>${customer?.customer_name || "Unknown customer"}</strong><span>${booking.customer_code}</span></div>
              <div><small>CUSTOMER AREA</small><strong>${customer?.area || customer?.customer_area || customer?.town || customer?.city || "-"}</strong></div>
              <div><small>CUSTOMER REGION</small><strong>${customer?.region || customer?.customer_region || customer?.sales_region || customer?.Region || customer?.Customer_Region || customer?.["Customer Region"] || "-"}</strong></div>
              <div><small>CUSTOMER ADDRESS</small><strong>${customer?.address || "-"}</strong></div>
              <div><small>BOOKING TIME</small><strong>${formatBookingTime(booking.booking_timestamp)}</strong></div>
              <div><small>SALESPERSON</small><strong>${booking.salesperson || "-"}</strong><span>Route: ${booking.route_code || "-"}</span></div>
            </div>
            ${restrictedNarcoticsRows.length ? `<div class="narcotics-order-warning" role="alert"><strong>RESTRICTED ORDER — DO NOT ISSUE</strong><span>${restrictedNarcoticsRows.length} narcotics product line(s) found for this medical store / medicose / medical hall. Review the highlighted items before dispatch.</span></div>` : ""}
            <div class="table-wrap invoice-lines-wrap"><table class="invoice-lines-table${hideCompanyColumn ? " hide-company-column" : ""}">
              <thead><tr><th class="invoice-company-heading" style="${hideCompanyColumn ? "display:none" : ""}">Company</th><th>Item description</th><th class="numeric-cell invoice-quantity-start">Sales Qty</th><th class="numeric-cell">Bonus Qty</th><th class="numeric-cell">Unit price</th><th class="numeric-cell">Amount</th></tr></thead>
              <tbody>${lineRows}</tbody>
            </table></div>
            <div class="invoice-footer"><div class="invoice-bonus-summary">${bonusCount ? `<span class="bonus-pill">${bonusCount} bonus units</span>` : '<span class="text-muted">No bonus items in this order</span>'}</div><div class="invoice-total"><small>${bonusOnly ? "BONUS ITEMS VIEW" : "INVOICE TOTAL"}</small><strong>${bonusOnly ? `${bonusCount} free units` : `PKR ${Number(booking.booking_total ?? filteredTotal).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`}</strong></div></div>
          </article>`;
        if (animateSort) {
          host.querySelectorAll(".invoice-lines-table tbody tr.order-reveal-item").forEach(row => {
            if (previousRowPositions?.has(row.dataset.flipKey)) row.classList.add("is-visible");
          });
          revealRowsOnScroll(host, ".invoice-lines-table tbody tr.order-reveal-item");
          requestAnimationFrame(() => animateInvoiceRowReorder(host, previousRowPositions));
        } else {
          revealRowsOnScroll(host, ".invoice-lines-table tbody tr.order-reveal-item");
        }
        initializeInvoiceColumnResizing(host.querySelector(".invoice-lines-table"));
        lastInvoiceKey = String(booking.booking_number);
        if (typeof applyInvoiceColumnWidths === "function") applyInvoiceColumnWidths();
        document.querySelector(".invoice-reset-columns")?.addEventListener("click", resetInvoiceColumnWidths);
      }


    }


    async function saveEditedSalesQuantity(fileHash, sourceLineIndex, bookingNumber, nextQuantity) {
      const sourceFile = state.importedFiles.find(file => file.fileHash === fileHash);
      const detail = state.bookingDetails.find(item =>
        item.file_hash === fileHash &&
        Number(item.sourceLineIndex) === Number(sourceLineIndex) &&
        String(item.booking_number) === String(bookingNumber)
      );
      if (!sourceFile || typeof sourceFile.originalText !== "string" || !detail || !Array.isArray(detail.rawFields)) {
        showToast("The original file is not attached for editing. Re-open it using 'Open OMF files for direct editing' before changing quantities.", true);
        return;
      }
      if (!Number.isSafeInteger(nextQuantity) || nextQuantity < 0) {
        showToast("Sales quantity must be a whole number greater than or equal to zero.", true);
        return;
      }

      const lines = sourceFile.originalText.split(/\r?\n/);
      if (!Number.isInteger(Number(sourceLineIndex)) || Number(sourceLineIndex) < 0 || Number(sourceLineIndex) >= lines.length) {
        showToast("Could not locate the original product line in its source file.", true);
        return;
      }
      const updatedFields = [...detail.rawFields];
      updatedFields[4] = String(nextQuantity);
      lines[Number(sourceLineIndex)] = updatedFields.join("~;");
      const newline = sourceFile.originalText.includes("\r\n") ? "\r\n" : "\n";

      const orderDetails = state.bookingDetails.filter(item =>
        item.file_hash === fileHash && String(item.booking_number) === String(bookingNumber)
      );
      const newOrderTotal = orderDetails.reduce((sum, item) =>
        sum + (item === detail ? nextQuantity * (Number(item.unit_price) || 0) : Number(item.line_total) || 0), 0
      );
      const master = state.bookings.find(item =>
        item.file_hash === fileHash && String(item.booking_number) === String(bookingNumber)
      );
      if (!master || !Array.isArray(master.rawFields) || !Number.isInteger(Number(master.sourceLineIndex))) {
        showToast("Could not locate the order header in its original source file.", true);
        return;
      }
      const masterFields = [...master.rawFields];
      masterFields[5] = String(newOrderTotal);
      lines[Number(master.sourceLineIndex)] = masterFields.join("~;");
      const updatedText = lines.join(newline);

      try {
        let targetHandle = sourceFile.fileHandle || null;
        if (targetHandle) {
          let permission = await targetHandle.queryPermission({ mode: "readwrite" });
          if (permission !== "granted") permission = await targetHandle.requestPermission({ mode: "readwrite" });
          if (permission !== "granted") throw new Error("Write permission was not granted for the original OMF file.");
        } else if (typeof window.showSaveFilePicker === "function") {
          targetHandle = await window.showSaveFilePicker({
            suggestedName: sourceFile.filename || "edited-booking.omf",
            types: [{ description: "OMF booking file", accept: { "text/plain": [".omf", ".txt"] } }]
          });
        }
        if (targetHandle) {
          const writable = await targetHandle.createWritable();
          await writable.write(updatedText);
          await writable.close();
          sourceFile.fileHandle = targetHandle;
        } else {
          const blob = new Blob([updatedText], { type: "text/plain;charset=utf-8" });
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = sourceFile.filename || "edited-booking.omf";
          document.body.appendChild(link);
          link.click();
          link.remove();
          URL.revokeObjectURL(url);
        }

        detail.quantity = nextQuantity;
        detail.line_total = nextQuantity * (Number(detail.unit_price) || 0);
        detail.rawFields = updatedFields;
        master.booking_total = newOrderTotal;
        master.rawFields = masterFields;
        sourceFile.originalText = updatedText;
        saveSessionBookings();
        refreshAllUI();
        showToast("Sales quantity updated and edited OMF file saved.");
      } catch (error) {
        if (error?.name === "AbortError") return;
        console.error("Could not save edited OMF file:", error);
        showToast("Could not save the edited OMF file. Your in-session booking data was not changed.", true);
      }
    }

    async function deleteBookingItem(fileHash, sourceLineIndex, bookingNumber, itemName) {
      const sourceFile = state.importedFiles.find(file => file.fileHash === fileHash);
      const detail = state.bookingDetails.find(item => item.file_hash === fileHash &&
        Number(item.sourceLineIndex) === Number(sourceLineIndex) && String(item.booking_number) === String(bookingNumber));
      if (!sourceFile || typeof sourceFile.originalText !== "string" || !detail) {
        showToast("The original file is not attached for editing. Re-open it using 'Open OMF files for direct editing' before deleting items.", true);
        return;
      }
      const master = state.bookings.find(item => item.file_hash === fileHash && String(item.booking_number) === String(bookingNumber));
      if (!master || !Array.isArray(master.rawFields) || !Number.isInteger(Number(master.sourceLineIndex))) {
        showToast("Could not locate the order header in its original source file.", true);
        return;
      }
      const lines = sourceFile.originalText.split(/\r?\n/);
      const lineIndex = Number(sourceLineIndex);
      if (!Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= lines.length) {
        showToast("Could not locate the original product line in its source file.", true);
        return;
      }
      const newOrderTotal = state.bookingDetails.filter(item =>
        item.file_hash === fileHash && String(item.booking_number) === String(bookingNumber) && item !== detail
      ).reduce((sum, item) => sum + (Number(item.line_total) || 0), 0);
      const masterFields = [...master.rawFields];
      masterFields[5] = String(newOrderTotal);
      const masterLineIndex = Number(master.sourceLineIndex);
      lines.splice(lineIndex, 1);
      const adjustedMasterIndex = masterLineIndex > lineIndex ? masterLineIndex - 1 : masterLineIndex;
      lines[adjustedMasterIndex] = masterFields.join("~;");
      const updatedText = lines.join(sourceFile.originalText.includes("\r\n") ? "\r\n" : "\n");
      try {
        let targetHandle = sourceFile.fileHandle || null;
        if (targetHandle) {
          let permission = await targetHandle.queryPermission({ mode: "readwrite" });
          if (permission !== "granted") permission = await targetHandle.requestPermission({ mode: "readwrite" });
          if (permission !== "granted") throw new Error("Write permission was not granted for the original OMF file.");
        } else if (typeof window.showSaveFilePicker === "function") {
          targetHandle = await window.showSaveFilePicker({
            suggestedName: sourceFile.filename || "edited-booking.omf",
            types: [{ description: "OMF booking file", accept: { "text/plain": [".omf", ".txt"] } }]
          });
        }
        if (targetHandle) {
          const writable = await targetHandle.createWritable();
          await writable.write(updatedText);
          await writable.close();
          sourceFile.fileHandle = targetHandle;
        } else {
          const blob = new Blob([updatedText], { type: "text/plain;charset=utf-8" });
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url; link.download = sourceFile.filename || "edited-booking.omf";
          document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
        }
        state.bookingDetails = state.bookingDetails.filter(item => item !== detail);
        state.bookingDetails.forEach(item => {
          if (item.file_hash === fileHash && Number(item.sourceLineIndex) > lineIndex) item.sourceLineIndex -= 1;
        });
        state.bookings.forEach(item => {
          if (item.file_hash === fileHash && Number(item.sourceLineIndex) > lineIndex) item.sourceLineIndex -= 1;
        });
        master.booking_total = newOrderTotal;
        master.rawFields = masterFields;
        master.sourceLineIndex = adjustedMasterIndex;
        sourceFile.originalText = updatedText;
        saveSessionBookings();
        refreshAllUI();
        showToast('"' + itemName + '" deleted from booking and OMF file saved.');
      } catch (error) {
        if (error?.name === "AbortError") return;
        console.error("Could not delete booking item:", error);
        showToast("Could not save the deleted item to the OMF file. Your in-session booking data was not changed.", true);
      }
    }

    document.getElementById("invoice-list").addEventListener("click", async event => {
      const deleteButton = event.target.closest(".delete-sale-item");
      if (deleteButton) {
        const confirmed = await showAppDialog({
          title: "Delete booking item",
          message: 'Delete "' + deleteButton.dataset.itemName + '" from this booking? The OMF file and order total will be updated.',
          confirmText: "Delete",
          danger: true
        });
        if (confirmed !== null) {
          await deleteBookingItem(deleteButton.dataset.fileHash, Number(deleteButton.dataset.sourceLine),
            deleteButton.dataset.bookingNumber, deleteButton.dataset.itemName);
        }
        return;
      }
      const button = event.target.closest(".edit-sale-qty");
      if (!button) return;
      const current = Number(button.dataset.currentQty) || 0;
      // If the browser will need to ask for permission to edit the file, say so in-app first.
      let permissionNote = "";
      const targetFile = state.importedFiles.find(file => file.fileHash === button.dataset.fileHash);
      try {
        if (targetFile?.fileHandle?.queryPermission &&
            await targetFile.fileHandle.queryPermission({ mode: "readwrite" }) !== "granted") {
          permissionNote = `Your browser will ask to let this site edit "${targetFile.filename}". Choose "Save changes" to allow it. You are asked once per file while this tab stays open.`;
        }
      } catch (error) { /* permission state unknown: just skip the note */ }
      const trimmed = await showAppDialog({
        note: permissionNote,
        title: "Edit sales quantity",
        message: "Enter the new sales quantity:",
        input: true,
        defaultValue: current,
        inputMode: "numeric",
        confirmText: "Save",
        validate: value => (/^\d+$/.test(value) && Number.isSafeInteger(Number(value)))
          ? "" : "Enter a valid whole-number sales quantity."
      });
      if (trimmed === null) return;
      await saveEditedSalesQuantity(
        button.dataset.fileHash,
        Number(button.dataset.sourceLine),
        button.dataset.bookingNumber,
        Number(trimmed)
      );
    });

    function stepInvoice(direction) {
      const total = getFilteredInvoiceBookings().length;
      if (!total) return;
      const next = Math.max(0, Math.min(currentInvoiceIndex + direction, total - 1));
      if (next === currentInvoiceIndex) return;
      // Collapse the order map when moving between invoices so the next order is immediately visible.
      closeOrderMap();
      currentInvoiceIndex = next;
      renderBookingsTable(getCustomerMap(), getProductMap(), direction);
      document.getElementById("invoice-list").scrollIntoView({behavior:"smooth",block:"start"});
    }


    function renderBriefSummary() {
      const host = document.getElementById("tbody-brief-summary");
      if (!host) return;
      const query = (document.getElementById("brief-summary-search")?.value || "").trim().toLocaleLowerCase();
      const customerMap = getCustomerMap();
      const rows = [...state.bookings].sort((a, b) =>
        String(a.booking_number || "").localeCompare(String(b.booking_number || ""), undefined, { numeric: true })
      ).map(booking => {
        const customer = customerMap.get(String(booking.customer_code).trim()) || {};
        const region = customer.region || customer.customer_region || customer.sales_region || customer.Region || customer.Customer_Region || customer["Customer Region"] || "";
        const city = customer.city || customer.customer_city || customer.City || "";
        return { booking, customer, region, city };
      }).filter(({booking, customer, region, city}) => {
        if (!query) return true;
        return [booking.booking_number, customer.customer_name, region, city, booking.customer_code]
          .some(value => String(value ?? "").toLocaleLowerCase().includes(query));
      });
      const total = rows.reduce((sum, row) => sum + (Number(row.booking.booking_total) || 0), 0);
      const money = value => "PKR " + Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      document.getElementById("brief-summary-count").textContent = rows.length.toLocaleString();
      document.getElementById("brief-summary-total").textContent = money(total);
      document.getElementById("brief-summary-footer-total").textContent = money(total);
      const footerLabel = document.getElementById("brief-summary-footer-label");
      if (footerLabel) footerLabel.textContent = `Totals · ${rows.length.toLocaleString()} orders`;
      host.innerHTML = rows.length ? rows.map(({booking, customer, region, city}) => `
        <tr>
          <td class="font-mono">${escapeMapText(booking.booking_number || "-")}</td>
          <td>${escapeMapText(customer.customer_name || "Unknown customer")}</td>
          <td>${escapeMapText(region || "-")}</td>
          <td>${escapeMapText(city || "-")}</td>
          <td class="font-mono">${escapeMapText(booking.customer_code || "-")}</td>
          <td class="numeric-cell">${money(booking.booking_total)}</td>
        </tr>`).join("") : '<tr><td colspan="6" class="text-center text-muted py-6">No orders match this search. Import an OMF booking file to get started.</td></tr>';
    }

    function renderCustomersTable() {
      const q = document.getElementById("search-customers").value.toLowerCase();
      const rows = state.customers.filter(c =>
        (c.customer_name || "").toLowerCase().includes(q) ||
        (c.customer_code || "").toLowerCase().includes(q)
      ).slice(0, 300);

      document.getElementById("tbody-customers").innerHTML = rows.length
        ? rows.map(c => `<tr class="scroll-reveal-item">
            <td class="font-mono">${c.customer_code || ""}</td>
            <td>${c.customer_name || ""}</td>
            <td>${c.city || ""}</td>
            <td>${c.phone || ""}</td>
            <td class="text-xs text-[#8b949e]">${c.address || ""}</td>
          </tr>`).join("")
        : `<tr><td colspan="5" class="text-center text-[#8b949e] py-6">No customers loaded. Upload customers.csv in Import Files.</td></tr>`;
      revealRowsOnScroll(document.getElementById("tbody-customers"), "tr.scroll-reveal-item");
    }

    function renderProductsTable() {
      const q = document.getElementById("search-products").value.toLowerCase();
      const rows = state.products.filter(p =>
        (p.product_name || "").toLowerCase().includes(q) ||
        (p.product_code || "").toLowerCase().includes(q)
      ).slice(0, 300);

      document.getElementById("tbody-products").innerHTML = rows.length
        ? rows.map(p => {
            const code = stripLeadingZeros(p.product_code);
            const checked = isNarcoticsProduct(code) ? "checked" : "";
            const discountChecked = isManualDiscountProduct(code, p.company) ? "checked" : "";
            return `<tr class="${checked ? "product-narcotics-row " : ""}scroll-reveal-item">
              <td class="font-mono">${code}</td>
              <td>${p.product_name || ""}</td>
              <td>${p.packing || ""}</td>
              <td>${p.company || ""}</td>
              <td>${p.category || ""}</td>
              <td>${p.trade_price || ""}</td>
              <td><label class="narcotics-toggle"><input type="checkbox" class="narcotics-product-toggle" data-product-code="${code}" ${checked}> Narcotics</label></td>
              <td><label class="manual-discount-toggle"><input type="checkbox" class="manual-discount-product-toggle" data-product-code="${code}" data-company="${String(p.company || "").replace(/&/g,"&amp;").replace(/"/g,"&quot;")}" ${discountChecked}> Manual Discount</label></td>
            </tr>`;
          }).join("")
        : `<tr><td colspan="8" class="text-center text-[#8b949e] py-6">No products loaded. Upload products.csv in Import Files.</td></tr>`;
      revealRowsOnScroll(document.getElementById("tbody-products"), "tr.scroll-reveal-item");
    }

    function populateBonusCompanyFilters() {
      const companies = [...new Set(state.products.map(p => (p.company || "").trim()).filter(Boolean))]
        .sort((a,b) => a.localeCompare(b));
      ["bonus-sale-company-filter","bonus-foc-company-filter"].forEach(id => {
        const select = document.getElementById(id);
        if (!select) return;
        const previous = select.value;
        select.innerHTML = '<option value="">All Companies</option>' +
          companies.map(company => `<option value="${company.replace(/&/g,"&amp;").replace(/"/g,"&quot;")}">${company}</option>`).join("");
        select.value = companies.includes(previous) ? previous : "";
      });
    }

    function populateBonusProductDropdowns(prodMap) {
      const saleSel = document.getElementById("bonus-sale-select");
      const focSel = document.getElementById("bonus-foc-select");
      if (!saleSel || !focSel) return;

      const prevSale = saleSel.value;
      const prevFoc = focSel.value;
      const saleCompany = document.getElementById("bonus-sale-company-filter")?.value || "";
      const focCompany = document.getElementById("bonus-foc-company-filter")?.value || "";
      const products = [...state.products].sort((a,b) => (a.product_name || "").localeCompare(b.product_name || ""));
      const saleProducts = products.filter(p => !saleCompany || (p.company || "").trim() === saleCompany);
      const focProducts = products.filter(p => !focCompany || (p.company || "").trim() === focCompany);

      const makeOptions = list => list.map(p => {
        const code = stripLeadingZeros(p.product_code);
        return `<option value="${code}">${code} - ${p.product_name || ""}</option>`;
      }).join("");

      saleSel.innerHTML = '<option value="">-- Select Sale Product from Catalog --</option>' + makeOptions(saleProducts);
      focSel.innerHTML = '<option value="">-- Same as Sale Product (Default) --</option>' + makeOptions(focProducts);
      saleSel.value = saleProducts.some(p => stripLeadingZeros(p.product_code) === prevSale) ? prevSale : "";
      focSel.value = focProducts.some(p => stripLeadingZeros(p.product_code) === prevFoc) ? prevFoc : "";
      const saleCount = document.getElementById("bonus-sale-product-count");
      const focCount = document.getElementById("bonus-foc-product-count");
      if (saleCount) saleCount.textContent = `${saleProducts.length} product(s) available`;
      if (focCount) focCount.textContent = `${focProducts.length} product(s) available`;
    }

    function addDraftTierRow(minVal = "", bonusVal = "", startVal = "", endVal = "", focusMin = false) {
      const tbody = document.getElementById("tbody-bonus-draft-rows");
      if (!tbody) return;
      const tr = document.createElement("tr");
      tr.className = "bonus-draft-row";
      tr.innerHTML = `
        <td><input type="number" min="1" placeholder="e.g. 12" value="${minVal}" class="draft-min w-28 text-sm" /></td>
        <td><input type="number" min="1" placeholder="e.g. 1" value="${bonusVal}" class="draft-bonus w-28 text-sm" /></td>
        <td><input type="date" value="${startVal}" class="draft-start text-sm" /></td>
        <td><input type="date" value="${endVal}" class="draft-end text-sm" /></td>
        <td><button type="button" class="btn-remove-draft-row text-xs px-2.5 py-1 rounded bg-[#21262d] hover:bg-[#da3633] text-white border border-[#30363d]">✕</button></td>
      `;

      tr.querySelector(".btn-remove-draft-row").addEventListener("click", () => {
        if (tbody.querySelectorAll("tr").length > 1) {
          tr.remove();
        } else {
          tr.querySelectorAll("input").forEach(inp => inp.value = "");
        }
      });

      // Pressing Enter on any input in a draft row creates a new row right below
      tr.querySelectorAll("input").forEach(inp => {
        inp.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            addDraftTierRow("", "", tr.querySelector(".draft-start").value, tr.querySelector(".draft-end").value, true);
          }
        });
      });

      tbody.appendChild(tr);
      if (focusMin) {
        tr.querySelector(".draft-min").focus();
      }
    }

    let editingBonusPolicyId = null;

    function resetBonusPolicyForm() {
      editingBonusPolicyId = null;
      document.getElementById("bonus-sale-code").value = "";
      document.getElementById("bonus-foc-code").value = "";
      document.getElementById("bonus-sale-select").value = "";
      document.getElementById("bonus-foc-select").value = "";
      resetBonusDraftBuilder();
      const saveButton = document.getElementById("btn-save-bonus-policy");
      saveButton.textContent = "Save Policy";
      const cancelButton = document.getElementById("btn-cancel-bonus-edit");
      if (cancelButton) cancelButton.style.display = "none";
    }

    function beginEditBonusPolicy(idx) {
      state.bonusPolicies = normalizePolicies();
      const policy = state.bonusPolicies[idx];
      if (!policy) return;
      editingBonusPolicyId = policy.id;
      document.getElementById("bonus-sale-select").value = "";
      document.getElementById("bonus-foc-select").value = "";
      document.getElementById("bonus-sale-code").value = stripLeadingZeros(policy.sale_code);
      document.getElementById("bonus-foc-code").value =
        stripLeadingZeros(policy.foc_code || policy.sale_code) === stripLeadingZeros(policy.sale_code)
          ? "" : stripLeadingZeros(policy.foc_code);
      const tbody = document.getElementById("tbody-bonus-draft-rows");
      tbody.innerHTML = "";
      (policy.tiers || []).forEach(tier => {
        addDraftTierRow(tier.min_qty, tier.bonus_qty, tier.start_date || "", tier.end_date || "");
      });
      if (!policy.tiers?.length) addDraftTierRow();
      document.getElementById("btn-save-bonus-policy").textContent = "Update Policy";
      document.getElementById("btn-cancel-bonus-edit").style.display = "inline-flex";
      document.getElementById("bonus-sale-code").focus();
      document.getElementById("tab-bonus").scrollIntoView({ behavior: "smooth", block: "start" });
      showToast("Policy loaded. Edit its details and save to update the existing policy.");
    }

    window.editBonus = beginEditBonusPolicy;

    function resetBonusDraftBuilder() {
      const tbody = document.getElementById("tbody-bonus-draft-rows");
      if (!tbody) return;
      tbody.innerHTML = "";
      addDraftTierRow("", "", "", "", false);
    }

    function openBonusTierModal(policyIndex) {
      const policy = state.bonusPolicies[policyIndex];
      if (!policy) return;
      let overlay = document.getElementById("bonus-tier-modal");
      if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = "bonus-tier-modal";
        overlay.className = "bonus-modal-backdrop";
        overlay.innerHTML = `<section class="bonus-modal" role="dialog" aria-modal="true" aria-labelledby="bonus-modal-title">
          <header class="bonus-modal-header">
            <div><p class="bonus-modal-eyebrow">BONUS POLICY</p><h2 id="bonus-modal-title">Tier breakdown</h2><p class="bonus-modal-subtitle"></p></div>
            <button type="button" class="bonus-modal-close" aria-label="Close tier breakdown" title="Close"><i data-lucide="x" aria-hidden="true"></i></button>
          </header>
          <div class="bonus-modal-body"><div class="bonus-tier-table-wrap"><table class="bonus-tier-table"><thead><tr><th>Tier</th><th>Minimum quantity</th><th>Bonus quantity</th><th>Start date</th><th>End date</th></tr></thead><tbody></tbody></table></div></div>
          <footer class="bonus-modal-footer"><span class="bonus-modal-count"></span><button type="button" class="bonus-modal-done">Done</button></footer>
        </section>`;
        document.body.appendChild(overlay);
        const close = () => { overlay.classList.remove("is-open"); document.body.classList.remove("bonus-modal-open"); };
        overlay.addEventListener("click", e => { if (e.target === overlay || e.target.closest(".bonus-modal-close, .bonus-modal-done")) close(); });
        document.addEventListener("keydown", e => { if (e.key === "Escape" && overlay.classList.contains("is-open")) close(); });
      }
      const escape = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
      const sale = stripLeadingZeros(policy.sale_code);
      const product = getProductMap().get(sale);
      overlay.querySelector(".bonus-modal-subtitle").textContent = `${sale} — ${product?.product_name || "Unlisted product"}`;
      const tiers = policy.tiers || [];
      overlay.querySelector(".bonus-tier-table tbody").innerHTML = tiers.length ? tiers.map((tier, index) => `<tr>
        <td><span class="bonus-tier-number">${index + 1}</span></td>
        <td><strong>${escape(tier.min_qty)}</strong></td><td><strong class="bonus-tier-bonus">${escape(tier.bonus_qty)}</strong></td>
        <td>${escape(tier.start_date || "Any date")}</td><td>${escape(tier.end_date || "Any date")}</td>
      </tr>`).join("") : '<tr><td colspan="5" class="bonus-tier-empty">No tiers configured.</td></tr>';
      overlay.querySelector(".bonus-modal-count").textContent = `${tiers.length} ${tiers.length === 1 ? "tier" : "tiers"} configured`;
      overlay.classList.add("is-open");
      document.body.classList.add("bonus-modal-open");
      if (window.lucide?.createIcons) window.lucide.createIcons();
      overlay.querySelector(".bonus-modal-close").focus();
    }

    function renderBonusTable(prodMap) {
      state.bonusPolicies = normalizePolicies();
      const tbody = document.getElementById("tbody-bonus");
      if (!tbody) return;

      const searchInput = document.getElementById("bonus-policy-company-search");
      const query = (searchInput?.value || "").trim().toLocaleLowerCase();
      const filteredPolicies = state.bonusPolicies
        .map((pol, idx) => ({ pol, idx }))
        .filter(({ pol }) => {
          if (!query) return true;
          const saleCode = stripLeadingZeros(pol.sale_code);
          const focCode = stripLeadingZeros(pol.foc_code || pol.sale_code);
          const saleCompany = String(prodMap.get(saleCode)?.company || "");
          const focCompany = String(prodMap.get(focCode)?.company || "");
          return saleCompany.toLocaleLowerCase().includes(query) ||
            focCompany.toLocaleLowerCase().includes(query);
        });

      tbody.innerHTML = filteredPolicies.length
        ? filteredPolicies.map(({ pol, idx }) => {
            const saleCode = stripLeadingZeros(pol.sale_code);
            const focCode = stripLeadingZeros(pol.foc_code || pol.sale_code);
            const saleProd = prodMap.get(saleCode);
            const focProd = prodMap.get(focCode);
            const saleCompany = String(saleProd?.company || "").trim();
            const focCompany = String(focProd?.company || "").trim();
            const companyLabel = [...new Set([saleCompany, focCompany].filter(Boolean))].join(" / ") || "—";

            const saleLabel = `<div><span class="font-mono">${saleCode}</span> — ${saleProd ? saleProd.product_name : "Unlisted"}</div>`;
            const focLabel = focCode === saleCode
              ? `<span class="text-xs px-2 py-0.5 rounded bg-[#21262d] text-[#c9d1d9]">Same as Sale (${focCode})</span>`
              : `<div><span class="font-mono text-[#3fb950]">${focCode}</span> — ${focProd ? focProd.product_name : "Unlisted"}</div>`;

            const tierCount = (pol.tiers || []).length;
            const tiersHtml = `<button type="button" class="bonus-tier-preview" data-bonus-open="${idx}" aria-label="View ${tierCount} bonus tiers">
              <span class="bonus-tier-count">${tierCount}</span>
              <span class="bonus-tier-preview-copy">${tierCount === 1 ? "1 tier" : `${tierCount} tiers`}</span>
              <i data-lucide="chevron-right" aria-hidden="true"></i>
            </button>`;

            return `<tr class="scroll-reveal-item">
              <td>${saleLabel}</td>
              <td>${focLabel}</td>
              <td>${companyLabel}</td>
              <td>${tiersHtml}</td>
              <td><div class="bonus-policy-actions"><button type="button" onclick="event.stopPropagation(); editBonus(${idx})" class="bonus-action-btn bonus-action-edit" aria-label="Edit bonus policy" title="Edit policy"><i data-lucide="pencil" aria-hidden="true"></i></button><button type="button" onclick="event.stopPropagation(); deleteBonus(${idx})" class="bonus-action-btn bonus-action-delete" aria-label="Delete bonus policy" title="Delete policy"><i data-lucide="trash-2" aria-hidden="true"></i></button></div></td>
            </tr>`;
          }).join("")
        : `<tr><td colspan="5" class="text-center text-[#8b949e] py-4">${query ? "No saved bonus policies match this company." : "No bonus policies configured yet."}</td></tr>`;
      if (!tbody.dataset.bonusModalBound) {
        tbody.dataset.bonusModalBound = "1";
        tbody.addEventListener("click", event => {
          const trigger = event.target.closest("[data-bonus-open]");
          if (!trigger) return;
          event.stopPropagation();
          openBonusTierModal(Number(trigger.dataset.bonusOpen));
        });
        tbody.addEventListener("click", event => {
          if (event.target.closest("button")) return;
          const row = event.target.closest("tr.scroll-reveal-item");
          if (!row) return;
          const index = Array.from(tbody.querySelectorAll("tr.scroll-reveal-item")).indexOf(row);
          const visible = tbody.querySelectorAll("tr.scroll-reveal-item");
          const policyIndex = Number(visible[index]?.querySelector("[data-bonus-open]")?.dataset.bonusOpen);
          if (Number.isInteger(policyIndex)) openBonusTierModal(policyIndex);
        });
      }
      if (window.lucide?.createIcons) window.lucide.createIcons();
      revealRowsOnScroll(tbody, "tr.scroll-reveal-item");
    }

    window.deleteBonus = async function(idx) {
      state.bonusPolicies.splice(idx, 1);
      await saveMasterKey("bonusPolicies", state.bonusPolicies);
      refreshAllUI();
      showToast("Bonus policy removed.");
    };

    function renderValidation(custMap, prodMap) {
      const unknownCust = state.bookings.filter(b => !custMap.has(b.customer_code));
      const unknownProdSet = new Set();
      state.bookingDetails.forEach(d => {
        const norm = stripLeadingZeros(d.product_code);
        if (!prodMap.has(norm)) unknownProdSet.add(norm);
      });
      const unknownProds = Array.from(unknownProdSet);

      document.getElementById("val-cust-count").textContent = unknownCust.length;
      document.getElementById("tbody-val-cust").innerHTML = unknownCust.length
        ? unknownCust.map(b => `<tr><td>${b.booking_number}</td><td class="text-[#f85149] font-mono">${b.customer_code}</td></tr>`).join("")
        : `<tr><td colspan="2" class="text-[#3fb950]">All booking customer codes match master records.</td></tr>`;

      document.getElementById("val-prod-count").textContent = unknownProds.length;
      document.getElementById("tbody-val-prod").innerHTML = unknownProds.length
        ? unknownProds.map(code => `<tr><td class="text-[#f85149] font-mono">${code}</td></tr>`).join("")
        : `<tr><td class="text-[#3fb950]">All product codes match catalog.</td></tr>`;
    }

    // ==========================================
    // 4. EVENT LISTENERS
    // ==========================================
    // Coverage comparison is intentionally independent of the active booking session.
    let coverageComparison = null;

    function clearCoverageComparison() {
      coverageComparison = null;
      const fileInput = document.getElementById("coverage-omf-files");
      const citySelect = document.getElementById("coverage-city-filter");
      const host = document.getElementById("coverage-results");
      const status = document.getElementById("coverage-file-status");
      if (fileInput) fileInput.value = "";
      if (citySelect) citySelect.innerHTML = '<option value="">All cities</option>';
      if (host) host.hidden = true;
      if (status) status.textContent = "No comparison files selected.";
      showToast("Comparison files cleared.");
    }

    function coverageCustomerKey(code) {
      const value = String(code ?? "").trim();
      return value ? stripLeadingZeros(value) : "";
    }

    function coverageCustomerCity(customer) {
      return String(customer?.city || customer?.customer_city || customer?.City || "").trim() || "Unassigned";
    }

    function renderCoverageComparison() {
      const host = document.getElementById("coverage-results");
      const citySelect = document.getElementById("coverage-city-filter");
      if (!host || !citySelect || !coverageComparison) return;
      const customersByCode = new Map();
      (state.customers || []).forEach(customer => {
        const code = coverageCustomerKey(customer.customer_code);
        if (code && !customersByCode.has(code)) customersByCode.set(code, customer);
      });
      const cities = [...new Set([...customersByCode.values()].map(coverageCustomerCity))]
        .sort((a,b) => a.localeCompare(b, undefined, { sensitivity:"base" }));
      const selectedCity = citySelect.value;
      citySelect.innerHTML = '<option value="">All cities</option>' + cities.map(city =>
        `<option value="${escapeMapText(city)}">${escapeMapText(city)}</option>`).join("");
      citySelect.value = cities.includes(selectedCity) ? selectedCity : "";

      const bookingSources = new Map();
      const unmatched = new Map();
      coverageComparison.records.forEach(record => {
        const code = coverageCustomerKey(record.customer_code);
        if (!code) return;
        if (customersByCode.has(code)) {
          if (!bookingSources.has(code)) bookingSources.set(code, new Set());
          bookingSources.get(code).add(record.filename);
        } else {
          if (!unmatched.has(code)) unmatched.set(code, new Set());
          unmatched.get(code).add(record.filename);
        }
      });

      const allCustomers = [...customersByCode.entries()].map(([code, customer]) => ({
        code, customer, city:coverageCustomerCity(customer), files:bookingSources.get(code) || new Set()
      }));
      const visible = citySelect.value ? allCustomers.filter(row => row.city === citySelect.value) : allCustomers;
      const covered = visible.filter(row => row.files.size);
      const untouched = visible.filter(row => !row.files.size);
      const rate = visible.length ? covered.length / visible.length * 100 : 0;
      const cityLabel = citySelect.value || "All cities";
      document.getElementById("coverage-total").textContent = visible.length.toLocaleString();
      document.getElementById("coverage-covered").textContent = covered.length.toLocaleString();
      document.getElementById("coverage-untouched").textContent = untouched.length.toLocaleString();
      document.getElementById("coverage-rate").textContent = rate.toFixed(1) + "%";
      document.getElementById("coverage-progress-text").textContent = `${covered.length.toLocaleString()} of ${visible.length.toLocaleString()} customers covered · ${cityLabel}`;
      document.getElementById("coverage-progress-bar").style.width = rate + "%";
      document.getElementById("coverage-covered-count").textContent = covered.length.toLocaleString();
      document.getElementById("coverage-untouched-count").textContent = untouched.length.toLocaleString();
      document.getElementById("coverage-unmatched-count").textContent = unmatched.size.toLocaleString();

      document.getElementById("coverage-covered-body").innerHTML = covered.length ? covered
        .sort((a,b) => String(a.customer.customer_name || "").localeCompare(String(b.customer.customer_name || "")))
        .map(row => `<tr><td class="font-mono">${escapeMapText(row.customer.customer_code || row.code)}</td><td>${escapeMapText(row.customer.customer_name || "Unknown customer")}</td><td>${escapeMapText(row.city)}</td><td>${escapeMapText([...row.files].sort().join(", "))}</td></tr>`).join("")
        : '<tr><td colspan="4" class="text-muted">No covered customers in this selection.</td></tr>';
      document.getElementById("coverage-untouched-body").innerHTML = untouched.length ? untouched
        .sort((a,b) => String(a.customer.customer_name || "").localeCompare(String(b.customer.customer_name || "")))
        .map(row => `<tr><td class="font-mono">${escapeMapText(row.customer.customer_code || row.code)}</td><td>${escapeMapText(row.customer.customer_name || "Unknown customer")}</td><td>${escapeMapText(row.city)}</td></tr>`).join("")
        : '<tr><td colspan="3" class="text-muted">No untouched customers in this selection.</td></tr>';
      document.getElementById("coverage-unmatched-body").innerHTML = unmatched.size ? [...unmatched.entries()]
        .sort((a,b) => a[0].localeCompare(b[0], undefined, {numeric:true}))
        .map(([code, files]) => `<tr><td class="font-mono">${escapeMapText(code)}</td><td>${escapeMapText([...files].sort().join(", "))}</td></tr>`).join("")
        : '<tr><td colspan="2" class="text-muted">All booking customer codes match the saved customer catalog.</td></tr>';
      host.hidden = false;
    }

    async function runCoverageComparison(files) {
      const status = document.getElementById("coverage-file-status");
      const host = document.getElementById("coverage-results");
      if (!files.length) {
        coverageComparison = null;
        host.hidden = true;
        status.textContent = "No comparison files selected.";
        return;
      }
      if (!state.customers.length) {
        host.hidden = true;
        status.textContent = "No customer catalog is saved in this browser. Import the customer CSV first.";
        showToast("Import your customer catalog before comparing coverage.", true);
        return;
      }
      status.textContent = `Reading ${files.length} booking file(s)…`;
      try {
        const parsedFiles = [];
        const records = [];
        for (const file of files) {
          const parsed = await parseOMFContent(file.name, await file.text());
          if (!parsed.masterRecords.length) {
            throw new Error(`No SOMASTER customer records were found in "${file.name}".`);
          }
          parsedFiles.push({ filename:file.name, fileHash:parsed.fileHash, count:parsed.masterRecords.length });
          parsed.masterRecords.forEach(record => records.push({ customer_code:record.customer_code, filename:file.name }));
        }
        coverageComparison = { files:parsedFiles, records };
        status.textContent = parsedFiles.map(file => `${file.filename} · ${file.count.toLocaleString()} orders`).join("  |  ");
        renderCoverageComparison();
      } catch (error) {
        coverageComparison = null;
        host.hidden = true;
        status.textContent = error.message || "Could not read the selected booking files.";
        showToast("Coverage comparison could not be completed.", true);
        console.error("Coverage comparison failed:", error);
      }
    }

    function activateTab(tab) {
      document.querySelectorAll(".tab-panel").forEach(p => { p.classList.add("hidden"); p.style.display = "none"; });
      const activePanel = document.getElementById(`tab-${tab}`);
      if (!activePanel) return;
      activePanel.classList.remove("hidden");
      activePanel.style.display = "block";

      // Re-render catalog rows after the panel becomes visible. The scroll-reveal
      // observer cannot calculate intersections while its table is inside a hidden tab.
      if (tab === "customers") renderCustomersTable();
      if (tab === "products") renderProductsTable();
      if (tab === "brief-summary") renderBriefSummary();

      document.querySelectorAll(".nav-btn[data-tab]").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
      document.querySelectorAll(".quick-action[data-tab]").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
      document.querySelector(".sidebar")?.classList.remove("mobile-nav-open");
      document.getElementById("mobile-nav-toggle")?.setAttribute("aria-expanded","false");
    }

    document.querySelectorAll(".nav-btn[data-tab], .quick-action[data-tab]").forEach(btn => {
      btn.addEventListener("click", () => activateTab(btn.dataset.tab));
    });

    async function importOmfFiles(entries) {
      let addedFiles = 0;
      for (const entry of entries) {
        const file = entry.file;
        const text = await file.text();
        const parsed = await parseOMFContent(file.name, text);
        if (state.importedFiles.some(f => f.fileHash === parsed.fileHash)) {
          showToast(`'${file.name}' is already loaded in this session.`, true);
          continue;
        }
        state.importedFiles.push({
          filename: parsed.filename,
          fileHash: parsed.fileHash,
          originalText: text,
          fileHandle: entry.handle || null,
          masterCount: parsed.masterRecords.length,
          detailCount: parsed.detailRecords.length
        });
        // A booking is identified by both its source file and its order number.
        const existingMap = new Map(state.bookings.map(b => [`${b.file_hash}:${b.booking_number}`, b]));
        parsed.masterRecords.forEach(m => existingMap.set(`${m.file_hash}:${m.booking_number}`, m));
        state.bookings = Array.from(existingMap.values());
        state.bookingDetails.push(...parsed.detailRecords);
        addedFiles++;
      }
      if (addedFiles > 0) {
        saveSessionBookings();
        refreshAllUI();
        showToast(`Loaded ${addedFiles} OMF file(s) into temporary browser session.`);
      }
    }

    document.getElementById("input-omf").addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      await importOmfFiles(files.map(file => ({ file, handle: null })));
      e.target.value = "";
    });

    document.getElementById("btn-open-editable-omf")?.addEventListener("click", async () => {
      if (typeof window.showOpenFilePicker !== "function") {
        showToast("Direct-edit file opening is not supported in this browser. Use the standard upload and save the edited OMF as a file.", true);
        return;
      }
      try {
        const handles = await window.showOpenFilePicker({
          multiple: true,
          types: [{ description: "OMF booking files", accept: { "text/plain": [".omf", ".txt"] } }]
        });
        const entries = [];
        for (const handle of handles) entries.push({ file: await handle.getFile(), handle });
        await importOmfFiles(entries);
      } catch (error) {
        if (error?.name !== "AbortError") {
          console.error("Could not open editable OMF files:", error);
          showToast("Could not open the selected OMF files.", true);
        }
      }
    });

    document.getElementById("brief-summary-search")?.addEventListener("input", renderBriefSummary);
    document.getElementById("coverage-omf-files")?.addEventListener("change", event => {
      runCoverageComparison(Array.from(event.target.files || []));
    });
    document.getElementById("btn-clear-coverage-files")?.addEventListener("click", clearCoverageComparison);
    document.getElementById("coverage-city-filter")?.addEventListener("change", renderCoverageComparison);

    document.getElementById("input-products").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const rows = parseCSV(await file.text()).map(r => ({
        ...r,
        product_code: stripLeadingZeros(r.product_code)
      }));
      state.products = rows;
      await saveMasterKey("products", rows);
      refreshAllUI();
      showToast(`Saved ${rows.length} products in browser storage.`);
      e.target.value = "";
    });

    document.getElementById("input-customers").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const rows = parseCSV(await file.text());
      state.customers = rows;
      await saveMasterKey("customers", rows);
      refreshAllUI();
      showToast(`Saved ${rows.length} customers in browser storage.`);
      e.target.value = "";
    });

    document.getElementById("bonus-sale-select").addEventListener("change", (e) => {
      if (e.target.value) {
        document.getElementById("bonus-sale-code").value = e.target.value;
      }
    });

    document.getElementById("bonus-foc-select").addEventListener("change", (e) => {
      if (e.target.value) {
        document.getElementById("bonus-foc-code").value = e.target.value;
      }
    });

    document.getElementById("btn-add-tier-row").addEventListener("click", () => {
      addDraftTierRow("", "", "", "", true);
    });

    document.getElementById("btn-toggle-bonus-tutorial").addEventListener("click", () => {
      const tut = document.getElementById("bonus-csv-tutorial"); const isHidden = tut.classList.toggle("hidden"); tut.style.display = isHidden ? "none" : "block";
    });

    document.getElementById("btn-download-bonus-template").addEventListener("click", () => {
      const templateCsv = [
        "# BONUS POLICY CSV TEMPLATE",
        "# Only rows with Policy Type = Bonus are imported. Discount rows are ignored.",
        "# Start Date and End Date accept DD-MM-YYYY (e.g. 02-11-2026) or YYYY-MM-DD.",
        "# Item Name must match a product in the imported Products catalog.",
        "# Target is the sale quantity threshold; Bonus is the free quantity.",
        "# Scheme Type should be Item Policy.",
        "Start Date,End Date,Item Name,Target,Bonus,Policy Type,Scheme Type",
        "02-11-2026,30-11-2026,LEDERPLEX 150ML,13,1,Bonus,Item Policy",
        "02-11-2026,30-11-2026,LEDERPLEX 150ML,50,4,Bonus,Item Policy",
        "02-11-2026,30-11-2026,LEDERPLEX 150ML,100,9,Bonus,Item Policy"
      ].join("\r\n");

      const blob = new Blob([templateCsv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "Bonus_Policies_Name_Based_Template.csv";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("Downloaded Bonus_Policies_Name_Based_Template.csv");
    });

    // CSV import is staged in memory first. Nothing is persisted until Apply is clicked.
    let pendingBonusCsvImport = null;

    function normalizeProductName(value) {
      return String(value || "").trim().toLocaleLowerCase()
        .replace(/\s+/g, " ")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .replace(/\s+/g, " ")
        .trim();
    }

    function escapeBonusPreview(value) {
      return String(value ?? "").replace(/[&<>"']/g, ch => ({
        "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
      }[ch]));
    }

    function parsePolicyDate(value) {
      const raw = String(value || "").trim();
      if (!raw) return { value: "", error: "" };
      let match = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
      if (match) {
        const day = Number(match[1]), month = Number(match[2]), year = Number(match[3]);
        const date = new Date(Date.UTC(year, month - 1, day));
        if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
          return { value: "", error: "Invalid date" };
        }
        return { value: year + "-" + String(month).padStart(2,"0") + "-" + String(day).padStart(2,"0"), error: "" };
      }
      match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
      if (match) {
        const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
        const date = new Date(Date.UTC(year, month - 1, day));
        if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
          return { value: "", error: "Invalid date" };
        }
        return { value: year + "-" + String(month).padStart(2,"0") + "-" + String(day).padStart(2,"0"), error: "" };
      }
      return { value: "", error: "Use DD-MM-YYYY or YYYY-MM-DD" };
    }

    function resolveBonusImportProduct(itemName) {
      const wanted = normalizeProductName(itemName);
      if (!wanted) return { status: "Missing item name", matches: [] };
      const products = state.products.filter(p => String(p.product_name || "").trim());
      const exact = products.filter(p =>
        String(p.product_name).trim().toLocaleLowerCase().replace(/\s+/g," ") ===
        String(itemName).trim().toLocaleLowerCase().replace(/\s+/g," ")
      );
      const matches = exact.length ? exact : products.filter(p => normalizeProductName(p.product_name) === wanted);
      if (!matches.length) return { status: "Product not found", matches: [] };
      if (matches.length > 1) return { status: "Ambiguous product name", matches };
      return { status: exact.length ? "Matched" : "Matched (normalized name)", matches };
    }

    function renderBonusCsvPreview() {
      const panel = document.getElementById("bonus-csv-preview");
      const body = document.getElementById("tbody-bonus-csv-preview");
      const summary = document.getElementById("bonus-csv-preview-summary");
      const applyBtn = document.getElementById("btn-apply-bonus-csv");
      if (!pendingBonusCsvImport) {
        panel.style.display = "none";
        body.innerHTML = "";
        applyBtn.disabled = true;
        summary.textContent = "";
        return;
      }
      const rows = pendingBonusCsvImport.rows;
      const validCount = rows.filter(r => r.valid).length;
      const ignoredCount = pendingBonusCsvImport.ignoredNonBonus;
      const issueCount = rows.length - validCount;
      summary.textContent = validCount + " bonus row(s) ready to import · " + issueCount +
        " row(s) need attention · " + ignoredCount + " non-Bonus row(s) ignored";
      body.innerHTML = rows.map(r => {
        const productLabel = r.product
          ? r.product.product_name + " (" + stripLeadingZeros(r.product.product_code) + ")"
          : (r.matches.length ? r.matches.map(p => p.product_name + " (" + stripLeadingZeros(p.product_code) + ")").join("; ") : "—");
        return "<tr><td>" + r.rowNumber + "</td><td>" + escapeBonusPreview(r.itemName || "—") +
          "</td><td>" + escapeBonusPreview(productLabel) + "</td><td>" + escapeBonusPreview(r.startDate || "—") +
          "</td><td>" + escapeBonusPreview(r.endDate || "—") + "</td><td>" + escapeBonusPreview(r.target || "—") +
          "</td><td>" + escapeBonusPreview(r.bonus || "—") + "</td><td>" + escapeBonusPreview(r.status) + "</td></tr>";
      }).join("");
      applyBtn.disabled = validCount === 0;
      applyBtn.textContent = "Apply " + validCount + " Bonus Policy Row(s)";
      panel.style.display = "block";
      panel.classList.remove("hidden");
    }

    document.getElementById("input-bonus-csv").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const rawText = await file.text();
        const cleanLines = rawText.split(/\r?\n/)
          .filter(line => line.trim().length && !line.trim().startsWith("#")).join("\n");
        const rows = parseCSV(cleanLines);
        if (!rows.length) throw new Error("No policy rows found in CSV file.");
        const headerMap = Object.keys(rows[0]).reduce((map, key) => {
          map[key.replace(/^\uFEFF/, "").trim().toLocaleLowerCase().replace(/[_\s]+/g, " ")] = key;
          return map;
        }, {});
        const get = (row, name) => row[headerMap[name]] ?? "";
        const required = ["start date","end date","item name","target","bonus","policy type","scheme type"];
        const missing = required.filter(key => !(key in headerMap));
        if (missing.length) throw new Error("Missing CSV column(s): " + missing.join(", ") + ".");

        let ignoredNonBonus = 0;
        const previewRows = [];
        rows.forEach((r, index) => {
          const policyType = String(get(r,"policy type")).trim().toLocaleLowerCase();
          if (policyType !== "bonus") { ignoredNonBonus++; return; }
          const itemName = String(get(r,"item name")).trim();
          const targetRaw = String(get(r,"target")).trim();
          const bonusRaw = String(get(r,"bonus")).trim();
          const target = Number(targetRaw), bonus = Number(bonusRaw);
          const startDate = parsePolicyDate(get(r,"start date"));
          const endDate = parsePolicyDate(get(r,"end date"));
          const resolution = resolveBonusImportProduct(itemName);
          let status = resolution.status;
          let valid = resolution.matches.length === 1;
          if (valid && String(get(r,"scheme type")).trim().toLocaleLowerCase() !== "item policy") {
            valid = false; status = "Unsupported scheme type (expected Item Policy)";
          }
          if (valid && (!Number.isInteger(target) || target <= 0 || !Number.isInteger(bonus) || bonus <= 0)) {
            valid = false; status = "Target and Bonus must be positive whole numbers";
          }
          if (valid && (startDate.error || endDate.error)) {
            valid = false; status = startDate.error || endDate.error;
          }
          if (valid && startDate.value && endDate.value && startDate.value > endDate.value) {
            valid = false; status = "Start Date is after End Date";
          }
          previewRows.push({
            rowNumber:index + 2, itemName, target:targetRaw, bonus:bonusRaw,
            startDate:startDate.value, endDate:endDate.value,
            product:resolution.matches.length === 1 ? resolution.matches[0] : null,
            matches:resolution.matches, status, valid
          });
        });
        if (!previewRows.length) throw new Error("No Bonus policy rows found. Non-Bonus rows are ignored.");
        pendingBonusCsvImport = { rows:previewRows, ignoredNonBonus };
        renderBonusCsvPreview();
        showToast("CSV preview ready. Review the rows, then apply to save.", false);
      } catch (error) {
        pendingBonusCsvImport = null;
        renderBonusCsvPreview();
        showToast(error.message || "Could not read the Bonus CSV.", true);
      }
    });

    document.getElementById("btn-apply-bonus-csv").addEventListener("click", async () => {
      if (!pendingBonusCsvImport) return;
      const validRows = pendingBonusCsvImport.rows.filter(r => r.valid && r.product);
      if (!validRows.length) {
        showToast("There are no valid Bonus rows to apply.", true);
        return;
      }
      const groupedMap = new Map();
      validRows.forEach((r, index) => {
        const saleCode = stripLeadingZeros(r.product.product_code);
        const key = saleCode + "__" + saleCode;
        if (!groupedMap.has(key)) groupedMap.set(key, {
          id: "pol_csv_" + Date.now() + "_" + index,
          sale_code:saleCode, foc_code:saleCode, tiers:[]
        });
        groupedMap.get(key).tiers.push({
          min_qty:Number(r.target), bonus_qty:Number(r.bonus),
          start_date:r.startDate, end_date:r.endDate
        });
      });

      const mergedPolicies = normalizePolicies();
      groupedMap.forEach(newPolicy => {
        const existing = mergedPolicies.find(p =>
          stripLeadingZeros(p.sale_code) === newPolicy.sale_code &&
          stripLeadingZeros(p.foc_code || p.sale_code) === newPolicy.foc_code
        );
        if (existing) existing.tiers = [...(existing.tiers || []), ...newPolicy.tiers];
        else mergedPolicies.push(newPolicy);
      });
      state.bonusPolicies = mergedPolicies;
      await saveMasterKey("bonusPolicies", state.bonusPolicies);
      const importedCount = validRows.length;
      const ignoredCount = pendingBonusCsvImport.ignoredNonBonus;
      pendingBonusCsvImport = null;
      document.getElementById("input-bonus-csv").value = "";
      renderBonusCsvPreview();
      refreshAllUI();
      showToast("Applied " + importedCount + " Bonus row(s). Existing policies were preserved; " +
        ignoredCount + " non-Bonus row(s) ignored.");
    });

    document.getElementById("btn-cancel-bonus-csv").addEventListener("click", () => {
      pendingBonusCsvImport = null;
      document.getElementById("input-bonus-csv").value = "";
      renderBonusCsvPreview();
      showToast("CSV preview discarded. No policies were changed.");
    });

    document.getElementById("bonus-policy-company-search").addEventListener("input", () => renderBonusTable(getProductMap()));
    document.getElementById("bonus-sale-company-filter").addEventListener("change", () => populateBonusProductDropdowns(getProductMap()));
    document.getElementById("bonus-foc-company-filter").addEventListener("change", () => populateBonusProductDropdowns(getProductMap()));

    document.getElementById("btn-cancel-bonus-edit").addEventListener("click", () => {
      resetBonusPolicyForm();
      showToast("Policy edit cancelled.");
    });

    document.getElementById("btn-save-bonus-policy").addEventListener("click", async () => {
      const rawSale = document.getElementById("bonus-sale-code").value.trim() || document.getElementById("bonus-sale-select").value.trim();
      if (!rawSale) {
        showToast("Please select or enter a Sale Product first.", true);
        return;
      }
      const saleCode = stripLeadingZeros(rawSale);
      const rawFoc = document.getElementById("bonus-foc-code").value.trim() || document.getElementById("bonus-foc-select").value.trim();
      const focCode = rawFoc ? stripLeadingZeros(rawFoc) : saleCode;

      const tiers = [];
      document.querySelectorAll("#tbody-bonus-draft-rows tr.bonus-draft-row").forEach(tr => {
        const minQ = parseInt(tr.querySelector(".draft-min").value, 10);
        const bonQ = parseInt(tr.querySelector(".draft-bonus").value, 10);
        const startD = tr.querySelector(".draft-start").value || "";
        const endD = tr.querySelector(".draft-end").value || "";
        if (minQ > 0 && bonQ > 0) {
          tiers.push({ min_qty: minQ, bonus_qty: bonQ, start_date: startD, end_date: endD });
        }
      });

      if (!tiers.length) {
        showToast("Please enter at least one valid tier row (Min Qty and Bonus Free Qty).", true);
        return;
      }

      state.bonusPolicies = normalizePolicies();
      if (editingBonusPolicyId) {
        const policyIndex = state.bonusPolicies.findIndex(policy => policy.id === editingBonusPolicyId);
        if (policyIndex < 0) {
          showToast("The policy being edited could not be found. Please reopen it and try again.", true);
          resetBonusPolicyForm();
          return;
        }
        state.bonusPolicies[policyIndex] = {
          ...state.bonusPolicies[policyIndex],
          sale_code: saleCode,
          foc_code: focCode,
          tiers
        };
      } else {
        state.bonusPolicies.push({
          id: "pol_" + Date.now(),
          sale_code: saleCode,
          foc_code: focCode,
          tiers
        });
      }

      await saveMasterKey("bonusPolicies", state.bonusPolicies);
      const wasEditing = !!editingBonusPolicyId;
      resetBonusPolicyForm();
      refreshAllUI();
      showToast(`${wasEditing ? "Updated" : "Saved"} policy with ${tiers.length} tier(s) in browser storage.`);
    });

    document.getElementById("filter-omf-file").addEventListener("change", () => { currentInvoiceIndex = 0; lastInvoiceKey = ""; renderBookingsTable(getCustomerMap(), getProductMap()); if (!document.getElementById("order-map-panel")?.classList.contains("hidden")) { pendingMapFocusBooking = null; renderOrderMap(); } });
    document.getElementById("btn-toggle-order-map").addEventListener("click", () => {
      const panel = document.getElementById("order-map-panel");
      if (panel.classList.contains("hidden")) openOrderMap();
      else closeOrderMap();
    });
    document.getElementById("btn-close-order-map").addEventListener("click", closeOrderMap);
    document.getElementById("map-view-select").addEventListener("change", event => setOrderMapView(event.target.value));
    document.getElementById("map-customer-search").addEventListener("input", () => { pendingMapFocusBooking = null; renderOrderMap(); });
    document.getElementById("map-date-filter").addEventListener("change", () => { pendingMapFocusBooking = null; renderOrderMap(); });
    document.getElementById("btn-clear-map-filters").addEventListener("click", () => {
      document.getElementById("map-customer-search").value = "";
      document.getElementById("map-date-filter").value = "";
      pendingMapFocusBooking = null;
      renderOrderMap();
    });
    document.getElementById("invoice-list").addEventListener("click", event => {
      const button = event.target.closest("[data-map-booking]");
      if (button) openOrderMap(button.dataset.mapBooking);
    });
    document.getElementById("order-map").addEventListener("click", event => {
      const button = event.target.closest("[data-map-booking]");
      if (!button) return;
      const bookingNumber = button.dataset.mapBooking;
      closeOrderMap();
      const filtered = getFilteredInvoiceBookings();
      const index = filtered.findIndex(booking => String(booking.booking_number) === String(bookingNumber));
      if (index >= 0) {
        currentInvoiceIndex = index;
        lastInvoiceKey = "";
        renderBookingsTable(getCustomerMap(), getProductMap());
        document.getElementById("invoice-list").scrollIntoView({behavior:"smooth",block:"start"});
      }
    });
    // Subtle magnetic attraction for the Browse Booking invoice navigation buttons.
    function initializeInvoiceMagneticButtons() {
      const finePointer = window.matchMedia?.("(hover: hover) and (pointer: fine)");
      const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      if (!finePointer?.matches || reducedMotion?.matches) return;

      ["invoice-prev", "invoice-next"].forEach(id => {
        const button = document.getElementById(id);
        if (!button) return;

        button.addEventListener("pointermove", event => {
          if (event.pointerType !== "mouse") return;
          if (button.disabled) return;
          const rect = button.getBoundingClientRect();
          const offsetX = (event.clientX - rect.left) / rect.width - 0.5;
          const offsetY = (event.clientY - rect.top) / rect.height - 0.5;
          const strength = 9;
          button.style.setProperty("--magnetic-x", `${offsetX * strength}px`);
          button.style.setProperty("--magnetic-y", `${offsetY * strength}px`);
          button.classList.add("invoice-nav-magnetic-active");
        });

        button.addEventListener("pointerleave", () => {
          button.classList.remove("invoice-nav-magnetic-active");
          button.style.setProperty("--magnetic-x", "0px");
          button.style.setProperty("--magnetic-y", "0px");
        });
        button.addEventListener("blur", () => {
          button.classList.remove("invoice-nav-magnetic-active");
          button.style.setProperty("--magnetic-x", "0px");
          button.style.setProperty("--magnetic-y", "0px");
        });
      });
    }

    initializeInvoiceMagneticButtons();

    document.getElementById("invoice-prev").addEventListener("click", () => stepInvoice(-1));
    document.getElementById("invoice-next").addEventListener("click", () => stepInvoice(1));
    document.getElementById("invoice-reset-columns").addEventListener("click", resetInvoiceColumnWidths);
    document.getElementById("company-filter-list").addEventListener("click", event => {
      const toggleButton = event.target.closest(".company-filter-select-all");
      if (!toggleButton) return;
      const checkboxes = Array.from(document.querySelectorAll("#company-filter-list input[type=checkbox]"));
      const shouldSelectAll = checkboxes.some(checkbox => !checkbox.checked);
      checkboxes.forEach(checkbox => { checkbox.checked = shouldSelectAll; });
      toggleButton.textContent = shouldSelectAll ? "Unselect All" : "Select All";
      updateCompanyFilterSummary();
      currentInvoiceIndex = 0; lastInvoiceKey = "";
      renderBookingsTable(getCustomerMap(), getProductMap());
    });
    document.getElementById("company-filter-list").addEventListener("change", () => {
      const checkboxes = Array.from(document.querySelectorAll("#company-filter-list input[type=checkbox]"));
      const toggleButton = document.querySelector("#company-filter-list .company-filter-select-all");
      if (toggleButton) toggleButton.textContent = checkboxes.length && checkboxes.every(checkbox => checkbox.checked) ? "Unselect All" : "Select All";
      updateCompanyFilterSummary();
      currentInvoiceIndex = 0; lastInvoiceKey = "";
      renderBookingsTable(getCustomerMap(), getProductMap());
    });
    document.getElementById("invoice-search")?.addEventListener("input", () => { currentInvoiceIndex = 0; lastInvoiceKey = ""; renderBookingsTable(getCustomerMap(), getProductMap()); });
    document.getElementById("filter-bonus-only").addEventListener("change", () => { currentInvoiceIndex = 0; lastInvoiceKey = ""; renderBookingsTable(getCustomerMap(), getProductMap()); });
    const invoiceSortFieldSelect = document.getElementById("invoice-sort-field");
    const invoiceSortOrderSelect = document.getElementById("invoice-sort-order");
    invoiceSortFieldSelect.value = getInvoiceSortField();
    invoiceSortOrderSelect.value = getInvoiceSortOrder();
    function updateInvoiceSortOrderLabel() {
      const numeric = ["quantity","bonus"].includes(invoiceSortFieldSelect.value);
      invoiceSortOrderSelect.options[0].textContent = numeric ? "Low to High" : "A–Z";
      invoiceSortOrderSelect.options[1].textContent = numeric ? "High to Low" : "Z–A";
    }
    updateInvoiceSortOrderLabel();
    invoiceSortFieldSelect.addEventListener("change", () => {
      saveInvoiceSortField(invoiceSortFieldSelect.value);
      updateInvoiceSortOrderLabel();
      renderBookingsTable(getCustomerMap(), getProductMap(), 0, true);
    });
    invoiceSortOrderSelect.addEventListener("change", () => {
      saveInvoiceSortOrder(invoiceSortOrderSelect.value);
      renderBookingsTable(getCustomerMap(), getProductMap(), 0, true);
    });
    const sidebar = document.querySelector(".sidebar");
    const desktopSidebarToggle = document.getElementById("desktop-sidebar-toggle");
    const SIDEBAR_COLLAPSED_KEY = "omf_sidebar_collapsed_v1";
    function setDesktopSidebarCollapsed(collapsed) {
      sidebar.classList.toggle("desktop-collapsed", collapsed);
      desktopSidebarToggle.setAttribute("aria-expanded", String(!collapsed));
      desktopSidebarToggle.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
      desktopSidebarToggle.title = collapsed ? "Expand sidebar" : "Collapse sidebar";
      // Renders every <i data-lucide> icon on the page (nav, buttons, etc.).
      if (window.lucide?.createIcons) window.lucide.createIcons();
      try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0"); }
      catch (error) { console.warn("Sidebar preference could not be saved:", error); }
    }
    let savedSidebarState = false;
    try { savedSidebarState = localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1"; } catch (error) {}
    setDesktopSidebarCollapsed(savedSidebarState);
    desktopSidebarToggle.addEventListener("click", () => {
      setDesktopSidebarCollapsed(!sidebar.classList.contains("desktop-collapsed"));
    });
    document.getElementById("mobile-nav-toggle").addEventListener("click", () => {
      const sidebar = document.querySelector(".sidebar");
      const isOpen = sidebar.classList.toggle("mobile-nav-open");
      document.getElementById("mobile-nav-toggle").setAttribute("aria-expanded", String(isOpen));
    });
    document.getElementById("search-customers").addEventListener("input", renderCustomersTable);
    document.getElementById("search-products").addEventListener("input", renderProductsTable);
    document.getElementById("tbody-products").addEventListener("change", async event => {
      const narcoticsToggle = event.target.closest(".narcotics-product-toggle");
      const discountToggle = event.target.closest(".manual-discount-product-toggle");
      if (!narcoticsToggle && !discountToggle) return;

      if (narcoticsToggle) {
        const code = stripLeadingZeros(narcoticsToggle.dataset.productCode);
        const marked = new Set(state.narcoticsCodes || []);
        if (narcoticsToggle.checked) marked.add(code); else marked.delete(code);
        const previous = state.narcoticsCodes || [];
        state.narcoticsCodes = [...marked];
        try {
          await saveMasterKey("narcoticsCodes", state.narcoticsCodes);
        } catch (error) {
          state.narcoticsCodes = previous;
          narcoticsToggle.checked = !narcoticsToggle.checked;
          console.error("Narcotics marking storage failed:", error);
          showToast("Could not save Narcotics marking in browser storage.", true);
          return;
        }
        renderProductsTable();
        renderBookingsTable(getCustomerMap(), getProductMap());
        showToast(narcoticsToggle.checked ? "Product marked as Narcotics." : "Narcotics marking removed.");
        return;
      }

      const code = stripLeadingZeros(discountToggle.dataset.productCode);
      const company = discountToggle.dataset.company || "";
      const key = getManualDiscountKey(code, company);
      const marked = new Set(state.manualDiscountProducts || []);
      if (discountToggle.checked) marked.add(key); else marked.delete(key);
      const previous = state.manualDiscountProducts || [];
      state.manualDiscountProducts = [...marked];
      try {
        await saveMasterKey("manualDiscountProducts", state.manualDiscountProducts);
      } catch (error) {
        state.manualDiscountProducts = previous;
        discountToggle.checked = !discountToggle.checked;
        console.error("Manual discount marking storage failed:", error);
        showToast("Could not save Manual Discount marking in browser storage.", true);
        return;
      }
      renderProductsTable();
      renderBookingsTable(getCustomerMap(), getProductMap());
      showToast(discountToggle.checked ? "Manual Discount marking saved." : "Manual Discount marking removed.");
    });

    document.getElementById("btn-export-settings").addEventListener("click", downloadSettingsBackup);
    document.getElementById("settings-import-file").addEventListener("change", async event => {
      pendingSettingsImport = null;
      const button = document.getElementById("btn-import-settings");
      const host = document.getElementById("settings-import-preview");
      button.disabled = true;
      const file = event.target.files?.[0];
      if (!file) { host.textContent = "Select a settings backup to preview its contents before importing."; return; }
      try {
        const parsed = JSON.parse(await file.text());
        const settings = validateSettingsBackup(parsed);
        const preview = previewSettingsImport(settings);
        pendingSettingsImport = settings;
        renderSettingsImportPreview(preview, settings);
      } catch (error) {
        host.textContent = error.message || "Could not read this backup file.";
        showToast("Invalid settings backup file.", true);
      }
    });
    document.getElementById("btn-import-settings").addEventListener("click", importPendingSettings);

    function buildBookingExportRows(bonusOnly = false) {
      const customerMap = getCustomerMap();
      const productMap = getProductMap();
      const bookingMap = new Map(state.bookings.map(b => [String(b.booking_number), b]));
      const rows = [];

      state.bookingDetails.forEach(detail => {
        const booking = bookingMap.get(String(detail.booking_number));
        if (!booking) return;

        const customer = customerMap.get(String(booking.customer_code || "").trim());
        const product = productMap.get(stripLeadingZeros(detail.product_code));
        const customerName = customer?.customer_name || customer?.name || "Unmatched customer";
        const customerCode = String(booking.customer_code || "");
        const customerArea = customer?.area || customer?.customer_area || customer?.town || customer?.city || "";
        const customerRegion = customer?.region || customer?.customer_region || customer?.sales_region || customer?.Region || customer?.Customer_Region || customer?.["Customer Region"] || "";
        const productCode = String(detail.product_code || "");
        const productName = product?.product_name || product?.name || "Unmatched product";
        const quantities = computeLineBonuses(detail.product_code, detail.quantity);

        if (!bonusOnly || Number(quantities.selfBonus) > 0) {
          rows.push({
            "Customer Name": customerName,
            "Customer Code": customerCode,
            "Customer Area": customerArea,
            "Customer Region": customerRegion,
            "Product Name": productName,
            "Product Code": productCode,
            "Sales Quantity": Number(detail.quantity) || 0,
            "Bonus Quantity": Number(quantities.selfBonus) || 0
          });
        }

        quantities.crossBonuses.forEach(bonus => {
          if (Number(bonus.qty) <= 0) return;
          const bonusCode = String(bonus.foc_code || "");
          const bonusProduct = productMap.get(stripLeadingZeros(bonusCode));
          rows.push({
            "Customer Name": customerName,
            "Customer Code": customerCode,
            "Customer Area": customerArea,
            "Customer Region": customerRegion,
            "Product Name": bonusProduct?.product_name || bonusProduct?.name || "Unmatched bonus product",
            "Product Code": bonusCode,
            "Sales Quantity": 0,
            "Bonus Quantity": Number(bonus.qty) || 0
          });
        });
      });

      return bonusOnly ? rows.filter(row => Number(row["Bonus Quantity"]) > 0) : rows;
    }

    function makeBookingExportSheet(rows) {
      const headers = ["Customer Name", "Customer Code", "Customer Area", "Customer Region", "Product Name", "Product Code", "Sales Quantity", "Bonus Quantity"];
      const worksheet = XLSX.utils.json_to_sheet(rows, { header: headers });
      worksheet["!cols"] = [
        { wch: 30 }, { wch: 16 }, { wch: 22 }, { wch: 22 }, { wch: 36 }, { wch: 16 }, { wch: 16 }, { wch: 16 }
      ];
      if (worksheet["!ref"]) {
        worksheet["!autofilter"] = { ref: worksheet["!ref"] };
        worksheet["!freeze"] = { xSplit: 0, ySplit: 1, topLeftCell: "A2", activePane: "bottomLeft", state: "frozen" };
      }
      return worksheet;
    }

    function ensureBookingDataAvailable() {
      if (!state.bookings.length || !state.bookingDetails.length) {
        showToast("Import at least one OMF booking before exporting.", true);
        return false;
      }
      return true;
    }

    document.getElementById("btn-export-excel").addEventListener("click", () => {
      if (!ensureBookingDataAvailable()) return;
      const exportRows = buildBookingExportRows(false);
      if (!exportRows.length) {
        showToast("No matching booking details were found to export.", true);
        return;
      }

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, makeBookingExportSheet(exportRows), "All Bookings");

      // Preserve the original imported booking records in hidden sheets so this
      // complete export can be imported back without losing order boundaries or fields.
      const headersSheet = XLSX.utils.json_to_sheet(state.bookings);
      const linesSheet = XLSX.utils.json_to_sheet(state.bookingDetails);
      XLSX.utils.book_append_sheet(workbook, headersSheet, "Booking Headers");
      XLSX.utils.book_append_sheet(workbook, linesSheet, "Booking Lines");
      if (workbook.Workbook && Array.isArray(workbook.Workbook.Sheets)) {
        workbook.Workbook.Sheets[1].Hidden = 1;
        workbook.Workbook.Sheets[2].Hidden = 1;
      }

      XLSX.writeFile(workbook, "OMF_Complete_Booking.xlsx");
      showToast(`Exported ${exportRows.length.toLocaleString()} booking line(s) to Excel.`);
    });

    document.getElementById("btn-export-bonus-items").addEventListener("click", () => {
      if (!ensureBookingDataAvailable()) return;
      const bonusRows = buildBookingExportRows(true);
      if (!bonusRows.length) {
        showToast("No bonus-bearing items were found in the current booking session.", true);
        return;
      }

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, makeBookingExportSheet(bonusRows), "Bonus Items");
      XLSX.writeFile(workbook, "OMF_Bonus_Items.xlsx");
      showToast(`Exported ${bonusRows.length.toLocaleString()} bonus item(s) to Excel.`);
    });

    document.getElementById("btn-clear-session").addEventListener("click", () => {
      state.importedFiles = [];
      state.bookings = [];
      state.bookingDetails = [];
      sessionStorage.removeItem(SESSION_KEY);
      refreshAllUI();
      showToast("Current booking session cleared.");
    });

    document.getElementById("btn-clear-selected").addEventListener("click", async () => {
      const selected = Array.from(document.querySelectorAll("[data-clear-key]:checked")).map(input => input.dataset.clearKey);
      if (!selected.length) {
        showToast("Select at least one data category to clear.", true);
        return;
      }
      const labels = selected.map(key => ({
        customers:"Customer catalog", products:"Product catalog", bonusPolicies:"Bonus policies",
        narcoticsCodes:"Narcotics markings", manualDiscountProducts:"Manual Discount markings",
        preferences:"Browser display preferences"
      }[key] || key));
      const confirmed = await showAppDialog({
        title: "Permanently clear the selected data?",
        message: labels.join("\n") + "\n\nThis cannot be undone.",
        confirmText: "Clear data",
        danger: true
      });
      if (!confirmed) return;

      try {
        for (const key of selected) {
          if (key === "preferences") {
            SETTINGS_LOCAL_KEYS.forEach(localKey => localStorage.removeItem(localKey));
            applyTheme("light");
            const sortField = document.getElementById("invoice-sort-field");
            const sortOrder = document.getElementById("invoice-sort-order");
            if (sortField) sortField.value = "item";
            if (sortOrder) sortOrder.value = "asc";
            const sidebar = document.querySelector(".sidebar");
            if (sidebar && typeof setDesktopSidebarCollapsed === "function") setDesktopSidebarCollapsed(false);
            continue;
          }
          await saveMasterKey(key, []);
          state[key] = [];
        }
        refreshAllUI();
        showToast("Selected data cleared successfully.");
      } catch (error) {
        console.error("Selective data clear failed:", error);
        showToast("Could not clear all selected data. Please try again.", true);
      }
    });

// Boot Application (with safe fallback if IndexedDB is restricted)
    (async function init() {
      try {
        loadSessionBookings();
      } catch (e) {
        console.warn("Session storage unavailable:", e);
      }
      try {
        state.customers = await loadMasterKey("customers");
        state.products = await loadMasterKey("products");
        state.bonusPolicies = await loadMasterKey("bonusPolicies");
        state.narcoticsCodes = await loadMasterKey("narcoticsCodes");
        state.manualDiscountProducts = await loadMasterKey("manualDiscountProducts");
      } catch (e) {
        console.warn("IndexedDB unavailable, using memory fallback:", e);
        state.customers = state.customers || [];
        state.products = state.products || [];
        state.bonusPolicies = state.bonusPolicies || [];
        state.narcoticsCodes = state.narcoticsCodes || [];
        state.manualDiscountProducts = state.manualDiscountProducts || [];
      }
      resetBonusDraftBuilder();
      refreshAllUI();
    })();
