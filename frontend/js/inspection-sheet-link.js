/**
 * PSP MES – Google Sheet Delink / Link Controller & Super Admin KP Card Removal Tool.
 *
 * 1) Complete Two-Way Google Sheet Delink / Link (Super Admin only):
 *    - Defaults to DELINKED until Super Admin explicitly links the Google Sheet.
 *    - When DELINKED:
 *      • Blocks ALL reads from the Q2P Google Sheet (Inspection intake, auto-sync, GViz, planned dates, backlog dates).
 *      • Blocks ALL writes to the Q2P Google Sheet (MES Stage Sync, PIR, FIR, Dispatch, Clearance, Backfill).
 *      • Clears queued stage/clearance sync events so changes made while delinked never leak to the sheet later.
 *    - When RE-LINKED:
 *      • Resumes two-way sync and immediately fetches incoming entries for the Inspection stage.
 *    - Always asks for confirmation before committing link/delink changes.
 *    - Synchronized across devices via Firestore (`system_monitoring/inspection_sync_status`) + `localStorage`.
 *
 * 2) Remove Job Card(s) by KP No. / KP Range (Super Admin only):
 *    - Allows Super Admin to remove a particular KP No. (or comma-separated list) or a KP range (e.g. KP-1500 to KP-1600).
 *    - Previews matching cards and asks confirmation before updating Firestore & all dashboards automatically.
 *    - Performs a one-time automatic cleanup of KP-1500 to KP-1600 from dashboards and Firestore database.
 */

(function () {
  const STORAGE_KEY = "psp_inspection_sheet_delinked_v2";
  const SYNC_VERSION = 2;
  const KP_CLEANUP_LOCAL_KEY = "psp_kp_1500_1600_cleanup_v1";

  function isInspectionSheetDelinked() {
    try {
      // Default to DELINKED unless explicitly set to "false"
      return localStorage.getItem(STORAGE_KEY) !== "false";
    } catch (e) {
      return true;
    }
  }
  window.isInspectionSheetDelinked = isInspectionSheetDelinked;

  function getUser() {
    try {
      if (typeof currentUser !== "undefined" && currentUser) return currentUser;
    } catch (e) {}
    try {
      return JSON.parse(localStorage.getItem("psp_logged_in_user") || "null");
    } catch (e) {
      return null;
    }
  }

  function isSuperAdmin() {
    const u = getUser();
    return !!(u && u.role === "super_admin");
  }
  window.isSuperAdmin = isSuperAdmin;

  function clearSheetSyncQueuesAndRecords() {
    try {
      localStorage.removeItem("psp_mes_stage_queue");
      localStorage.removeItem("psp_clearance_queue");
    } catch (e) {}
    try {
      if (typeof inspectionMasterRecords !== "undefined" && Array.isArray(inspectionMasterRecords)) {
        inspectionMasterRecords.length = 0;
      }
      if (typeof lastInspectionFetchTime !== "undefined") {
        lastInspectionFetchTime = 0;
      }
    } catch (e) {}
  }

  function updateSheetLinkUI() {
    const isSuper = isSuperAdmin();
    const isDelinked = isInspectionSheetDelinked();

    // 1. Inspection stage button (in #tab-inspection header)
    const btnInsp = document.getElementById("btn-sheet-toggle-inspection");
    const btnInspText = document.getElementById("btn-sheet-toggle-inspection-text");
    const btnInspIcon = document.getElementById("btn-sheet-toggle-inspection-icon");
    const badgeInsp = document.getElementById("inspection-sheet-status-badge");
    const bannerInsp = document.getElementById("inspection-sheet-delinked-banner");

    if (btnInsp) {
      btnInsp.style.display = isSuper ? "inline-flex" : "none";
      if (isDelinked) {
        btnInsp.className = "btn btn-success btn-xs";
        btnInsp.style.display = isSuper ? "inline-flex" : "none";
        btnInsp.style.alignItems = "center";
        btnInsp.style.gap = "5px";
        btnInsp.style.cursor = "pointer";
        btnInsp.style.height = "24px";
        btnInsp.style.padding = "2px 10px";
        btnInsp.style.fontWeight = "700";
        if (btnInspText) btnInspText.textContent = "RE-LINK SHEET";
        if (btnInspIcon) btnInspIcon.textContent = "⚡";
        btnInsp.title = "Google Sheet is completely delinked. Click to re-link two-way sync (Super Admin only).";
      } else {
        btnInsp.className = "btn btn-warning btn-xs";
        btnInsp.style.display = isSuper ? "inline-flex" : "none";
        btnInsp.style.alignItems = "center";
        btnInsp.style.gap = "5px";
        btnInsp.style.cursor = "pointer";
        btnInsp.style.height = "24px";
        btnInsp.style.padding = "2px 10px";
        btnInsp.style.fontWeight = "700";
        if (btnInspText) btnInspText.textContent = "DELINK SHEET";
        if (btnInspIcon) btnInspIcon.textContent = "🔗";
        btnInsp.title = "Google Sheet is linked. Click to completely delink Q2P sheet sync (Super Admin only).";
      }
    }

    if (badgeInsp) {
      badgeInsp.style.display = "inline-block";
      if (isDelinked) {
        badgeInsp.textContent = "SHEET: DELINKED";
        badgeInsp.style.background = "rgba(239, 68, 68, 0.15)";
        badgeInsp.style.color = "#ef4444";
        badgeInsp.style.border = "1px solid #ef4444";
      } else {
        badgeInsp.textContent = "SHEET: LIVE";
        badgeInsp.style.background = "rgba(16, 185, 129, 0.15)";
        badgeInsp.style.color = "#10b981";
        badgeInsp.style.border = "1px solid #10b981";
      }
    }

    if (bannerInsp) {
      bannerInsp.style.display = isDelinked ? "flex" : "none";
    }

    // 2. Super Admin User Management Tab integration & KP removal panels
    const adminPanel = document.getElementById("super-admin-sheet-integration-panel");
    const adminBtn = document.getElementById("btn-sheet-toggle-admin");
    const adminBtnText = document.getElementById("btn-sheet-toggle-admin-text");
    const adminBtnIcon = document.getElementById("btn-sheet-toggle-admin-icon");
    const adminStatusPill = document.getElementById("super-admin-sheet-status-pill");
    const kpRemovalPanel = document.getElementById("super-admin-kp-removal-panel");

    if (adminPanel) {
      adminPanel.style.display = isSuper ? "block" : "none";
    }
    if (kpRemovalPanel) {
      kpRemovalPanel.style.display = isSuper ? "block" : "none";
    }

    if (adminBtn) {
      if (isDelinked) {
        adminBtn.className = "btn btn-success btn-sm";
        if (adminBtnText) adminBtnText.textContent = "Re-link Google Sheet";
        if (adminBtnIcon) adminBtnIcon.textContent = "⚡";
      } else {
        adminBtn.className = "btn btn-warning btn-sm";
        if (adminBtnText) adminBtnText.textContent = "Delink Google Sheet";
        if (adminBtnIcon) adminBtnIcon.textContent = "🔗";
      }
    }

    if (adminStatusPill) {
      if (isDelinked) {
        adminStatusPill.textContent = "DELINKED (PAUSED)";
        adminStatusPill.style.background = "rgba(239, 68, 68, 0.15)";
        adminStatusPill.style.color = "#ef4444";
        adminStatusPill.style.border = "1px solid #ef4444";
      } else {
        adminStatusPill.textContent = "LINKED (LIVE)";
        adminStatusPill.style.background = "rgba(16, 185, 129, 0.15)";
        adminStatusPill.style.color = "#10b981";
        adminStatusPill.style.border = "1px solid #10b981";
      }
    }
  }
  window.updateSheetLinkUI = updateSheetLinkUI;

  async function setInspectionSheetDelinked(delinked) {
    try {
      localStorage.setItem(STORAGE_KEY, delinked ? "true" : "false");
    } catch (e) {}

    if (delinked) {
      clearSheetSyncQueuesAndRecords();
    }

    // Persist to Firestore if available
    const isMock = typeof isMockMode === "function" ? isMockMode() : false;
    if (!isMock && typeof firebase !== "undefined" && firebase.apps && firebase.apps.length) {
      try {
        const u = getUser();
        const db = firebase.firestore();
        await db.collection("system_monitoring").doc("inspection_sync_status").set({
          isDelinked: !!delinked,
          syncVersion: SYNC_VERSION,
          updatedBy: (u && u.email) || "Super Admin",
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });
      } catch (err) {
        console.warn("[Sheet Link] Failed to persist status in Firestore:", err);
      }
    }

    updateSheetLinkUI();
  }
  window.setInspectionSheetDelinked = setInspectionSheetDelinked;

  async function toggleGoogleSheetLink() {
    const u = getUser();
    if (!u || u.role !== "super_admin") {
      alert("Unauthorized: Only Super Admin can link or delink the Google Sheet.");
      return;
    }

    const currentlyDelinked = isInspectionSheetDelinked();

    if (currentlyDelinked) {
      const proceed = window.confirm(
        "🔗 Confirm Re-linking Google Sheet\n\n" +
        "Are you sure you want to RE-LINK the Q2P Google Sheet?\n\n" +
        "• Incoming entries from the Google Sheet will flow into the Inspection stage again.\n" +
        "• Outgoing dashboard stage & report updates will sync to the Q2P sheet again.\n\n" +
        "Do you want to proceed?"
      );

      if (!proceed) return;

      await setInspectionSheetDelinked(false);

      if (typeof showToast === "function") {
        showToast("Google Sheet Linked", "Google Sheet successfully re-linked! Fetching incoming entries...", "success");
      } else {
        alert("Google Sheet re-linked successfully! Incoming entries will now sync.");
      }

      try {
        if (typeof createAuditLog === "function") {
          createAuditLog(u.email || "Super Admin", "N/A", "Google Sheet LINKED (two-way sync enabled) by Super Admin");
        }
      } catch (e) {}

      if (typeof loadInspectionKPs === "function") {
        try {
          await loadInspectionKPs(true);
        } catch (err) {
          console.error("[Sheet Link] Error loading inspection KPs on link:", err);
        }
      }

      if (typeof renderAll === "function") {
        renderAll();
      }
    } else {
      const proceed = window.confirm(
        "⚠️ Confirm Delinking Google Sheet\n\n" +
        "Are you sure you want to completely DELINK the Q2P Google Sheet?\n\n" +
        "• Incoming entries from the Q2P Google Sheet will NOT enter the Inspection stage.\n" +
        "• Changes made in the MES dashboard will NOT reflect in the Q2P Google Sheet.\n" +
        "• You can re-link the Google Sheet at any time.\n\n" +
        "Do you want to proceed?"
      );

      if (!proceed) return;

      await setInspectionSheetDelinked(true);

      if (typeof showToast === "function") {
        showToast("Google Sheet Delinked", "Q2P Google Sheet completely delinked. Both incoming and outgoing sync are paused.", "warning");
      } else {
        alert("Google Sheet completely delinked. Both incoming and outgoing sync are paused.");
      }

      try {
        if (typeof createAuditLog === "function") {
          createAuditLog(u.email || "Super Admin", "N/A", "Google Sheet DELINKED (two-way sync stopped) by Super Admin");
        }
      } catch (e) {}

      if (typeof updateInspectionDropdowns === "function") {
        updateInspectionDropdowns();
      }
      if (typeof renderAdminInspectionTracking === "function") {
        renderAdminInspectionTracking();
      }
      if (typeof renderAll === "function") {
        renderAll();
      }
    }
  }
  window.toggleGoogleSheetLink = toggleGoogleSheetLink;

  // =========================================================================
  // FIRESTORE SYNC STATUS LISTENER (called once Firebase Auth is ready)
  // =========================================================================
  let sheetStatusListenerStarted = false;

  function initSheetLinkFirestoreListener() {
    if (sheetStatusListenerStarted) return;
    const isMock = typeof isMockMode === "function" ? isMockMode() : false;
    if (isMock || typeof firebase === "undefined" || !firebase.apps || !firebase.apps.length) return;
    let au = null;
    try { au = firebase.auth().currentUser; } catch (e) { return; }
    if (!au || au.isAnonymous) return;

    sheetStatusListenerStarted = true;
    try {
      const db = firebase.firestore();
      db.collection("system_monitoring").doc("inspection_sync_status").onSnapshot(async doc => {
        const data = (doc && doc.exists) ? doc.data() : null;
        if (!data || data.syncVersion !== SYNC_VERSION) {
          // Enforce complete delink as baseline for v2 until Super Admin explicitly links
          const prev = isInspectionSheetDelinked();
          try { localStorage.setItem(STORAGE_KEY, "true"); } catch (e) {}
          clearSheetSyncQueuesAndRecords();
          updateSheetLinkUI();
          if (!prev) {
            if (typeof updateInspectionDropdowns === "function") updateInspectionDropdowns();
            if (typeof renderAdminInspectionTracking === "function") renderAdminInspectionTracking();
          }
          if (isSuperAdmin()) {
            try {
              const u = getUser();
              await db.collection("system_monitoring").doc("inspection_sync_status").set({
                isDelinked: true,
                syncVersion: SYNC_VERSION,
                updatedBy: (u && u.email) || "Super Admin",
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
              }, { merge: true });
            } catch (err) {}
          }
          return;
        }

        if (typeof data.isDelinked !== "undefined") {
          const current = isInspectionSheetDelinked();
          const remote = !!data.isDelinked;
          try { localStorage.setItem(STORAGE_KEY, remote ? "true" : "false"); } catch (e) {}
          if (remote) {
            clearSheetSyncQueuesAndRecords();
          }
          updateSheetLinkUI();
          if (current !== remote) {
            if (!remote) {
              if (typeof loadInspectionKPs === "function") {
                loadInspectionKPs(true).catch(e => console.error(e));
              }
            } else {
              if (typeof updateInspectionDropdowns === "function") updateInspectionDropdowns();
              if (typeof renderAdminInspectionTracking === "function") renderAdminInspectionTracking();
              if (typeof renderAll === "function") renderAll();
            }
          }
        }
      }, err => {
        console.warn("[Sheet Link] Listener notice:", err.message);
      });
    } catch (e) {
      sheetStatusListenerStarted = false;
    }
  }
  window.initSheetLinkFirestoreListener = initSheetLinkFirestoreListener;

  // =========================================================================
  // SUPER ADMIN: REMOVE JOB CARDS BY PARTICULAR KP NO. OR KP RANGE
  // =========================================================================
  function extractKpNumeric(kpStr) {
    const m = String(kpStr || "").trim().match(/^kp-(\d+)(?:$|-)/i);
    return m ? parseInt(m[1], 10) : null;
  }

  function normalizeKpToken(raw) {
    const s = String(raw || "").trim().toUpperCase();
    if (!s) return "";
    if (/^\d+$/.test(s)) return "KP-" + s;
    if (/^KP\d+/.test(s)) return "KP-" + s.slice(2);
    return s;
  }

  function matchesParticularKp(kpStr, tokens) {
    const kpUpper = String(kpStr || "").trim().toUpperCase();
    if (!kpUpper || !tokens.length) return false;
    return tokens.some(tok => kpUpper === tok || kpUpper.startsWith(tok + "-"));
  }

  function matchesKpRange(kpStr, minNum, maxNum) {
    const num = extractKpNumeric(kpStr);
    return num !== null && num >= minNum && num <= maxNum;
  }

  function parseRangeNumber(val) {
    const s = String(val || "").trim();
    if (!s) return null;
    const m = s.match(/^(?:kp-?)?(\d+)$/i);
    return m ? parseInt(m[1], 10) : null;
  }

  function jobMatchesCriteria(kpStr, stageStr, criteria) {
    if (!kpStr) return false;
    if (criteria.stageFilter && criteria.stageFilter !== "ALL") {
      if (String(stageStr || "Inspection") !== criteria.stageFilter) return false;
    }
    if (criteria.mode === "range") {
      return matchesKpRange(kpStr, criteria.minNum, criteria.maxNum);
    }
    return matchesParticularKp(kpStr, criteria.tokens);
  }

  async function findMatchingJobsForRemoval(criteria) {
    const isMock = typeof isMockMode === "function" ? isMockMode() : false;
    const foundMap = new Map(); // key = docId || kpUpper

    if (!isMock && typeof firebase !== "undefined" && firebase.apps && firebase.apps.length) {
      const db = firebase.firestore();
      let snap;
      try {
        snap = await db.collection("jobs").get({ source: "server" });
      } catch (e) {
        snap = await db.collection("jobs").get();
      }
      snap.forEach(doc => {
        const d = doc.data() || {};
        if (d.isDeleted === true || d.status === "Deleted" || d.currentStatus === "Deleted") return;
        const kp = String(d.kpNumber || "").trim();
        const stage = d.currentStage || "Inspection";
        if (jobMatchesCriteria(kp, stage, criteria)) {
          foundMap.set(doc.id, {
            docId: doc.id,
            kpNumber: kp,
            partName: d.partName || "",
            customer: d.customer || "",
            currentDepartment: stage
          });
        }
      });
    }

    // Also inspect local memory jobs array (in case of mock mode or unsynced local entries)
    const localList = (typeof jobs !== "undefined" && Array.isArray(jobs)) ? jobs : [];
    localList.forEach(j => {
      if (!j || !j.kpNumber) return;
      const kp = String(j.kpNumber).trim();
      const stage = j.currentDepartment || "Inspection";
      if (!jobMatchesCriteria(kp, stage, criteria)) return;
      const key = j.id || ("local_" + kp.toUpperCase());
      if (!foundMap.has(key)) {
        // Avoid duplicating if already matched via docId
        let alreadyByKp = false;
        foundMap.forEach(v => {
          if (v.kpNumber.toUpperCase() === kp.toUpperCase() && !j.id) alreadyByKp = true;
        });
        if (!alreadyByKp) {
          foundMap.set(key, {
            docId: j.id || null,
            kpNumber: kp,
            partName: j.partName || "",
            customer: j.customer || "",
            currentDepartment: stage
          });
        }
      }
    });

    return Array.from(foundMap.values()).sort((a, b) => a.kpNumber.localeCompare(b.kpNumber));
  }

  async function commitRemoveMatchingJobs(matches, auditLabel) {
    const u = getUser();
    if (!u || u.role !== "super_admin") {
      throw new Error("Unauthorized: Only Super Admin can remove job cards.");
    }
    if (!matches || matches.length === 0) return 0;

    const isMock = typeof isMockMode === "function" ? isMockMode() : false;
    const dbDocs = matches.filter(m => m.docId);

    if (!isMock && dbDocs.length > 0 && typeof firebase !== "undefined" && firebase.apps && firebase.apps.length) {
      const db = firebase.firestore();
      const ts = firebase.firestore.FieldValue.serverTimestamp();
      for (let i = 0; i < dbDocs.length; i += 400) {
        const chunk = dbDocs.slice(i, i + 400);
        const batch = db.batch();
        chunk.forEach(item => {
          const ref = db.collection("jobs").doc(item.docId);
          batch.update(ref, {
            isDeleted: true,
            status: "Deleted",
            currentStatus: "Deleted",
            currentStage: "Deleted",
            deletedAt: ts,
            deletedBy: u.email || "Super Admin",
            cleanupNote: auditLabel || "Removed by Super Admin",
            lastUpdated: ts
          });
        });
        await batch.commit();
      }
    }

    // Update local jobs list, deletedJobs set, and localStorage caches immediately
    const removedDocIds = new Set(matches.map(m => m.docId).filter(Boolean));
    const removedKpsLower = new Set(matches.map(m => m.kpNumber.toLowerCase()));
    window.deletedJobs = window.deletedJobs || new Set();
    removedKpsLower.forEach(k => window.deletedJobs.add(k));

    if (typeof jobs !== "undefined" && Array.isArray(jobs)) {
      const filtered = jobs.filter(j => {
        if (!j) return false;
        if (j.id && removedDocIds.has(j.id)) return false;
        if (j.kpNumber && removedKpsLower.has(j.kpNumber.toLowerCase())) return false;
        return true;
      });
      if (typeof window !== "undefined") {
        window.jobs = filtered;
      }
    }

    try {
      localStorage.setItem("psp_deleted_jobs", JSON.stringify(Array.from(window.deletedJobs)));
      localStorage.setItem("psp_cached_jobs", JSON.stringify(typeof jobs !== "undefined" ? jobs : []));
      if (isMock && typeof saveState === "function") {
        saveState();
      }
    } catch (e) {}

    try {
      if (typeof createAuditLog === "function") {
        const sample = matches.slice(0, 10).map(m => m.kpNumber).join(", ") + (matches.length > 10 ? ` ... (+${matches.length - 10} more)` : "");
        createAuditLog(u.email || "Super Admin", "N/A", `${auditLabel}: removed ${matches.length} job card(s) [${sample}]`);
      }
    } catch (e) {}

    if (typeof renderAll === "function") {
      renderAll();
    }

    return matches.length;
  }

  function readKpRemovalCriteriaFromUI() {
    const modeEl = document.querySelector('input[name="sa-kp-remove-mode"]:checked');
    const mode = modeEl ? modeEl.value : "particular";
    const stageFilter = document.getElementById("sa-kp-remove-stage")?.value || "ALL";

    if (mode === "range") {
      const rawFrom = document.getElementById("sa-kp-remove-from")?.value || "";
      const rawTo = document.getElementById("sa-kp-remove-to")?.value || "";
      const n1 = parseRangeNumber(rawFrom);
      const n2 = parseRangeNumber(rawTo);
      if (n1 === null || n2 === null) {
        throw new Error("Please enter valid numeric KP numbers for both From KP and To KP (e.g. KP-1500 and KP-1600).");
      }
      const minNum = Math.min(n1, n2);
      const maxNum = Math.max(n1, n2);
      return { mode: "range", minNum, maxNum, stageFilter, label: `KP-${minNum} to KP-${maxNum}` };
    }

    const rawSingle = document.getElementById("sa-kp-remove-single")?.value || "";
    const tokens = rawSingle.split(",").map(normalizeKpToken).filter(Boolean);
    if (tokens.length === 0) {
      throw new Error("Please enter a KP Number (e.g. KP-1525 or 1525).");
    }
    return { mode: "particular", tokens, stageFilter, label: tokens.join(", ") };
  }

  function renderKpRemovalPreview(matches, criteria, messageText, isError) {
    const box = document.getElementById("sa-kp-remove-preview");
    if (!box) return;
    if (isError) {
      box.style.display = "block";
      box.style.borderColor = "#ef4444";
      box.style.background = "rgba(239, 68, 68, 0.1)";
      box.innerHTML = `<div style="color:#ef4444; font-weight:700; font-size:12px;">${messageText}</div>`;
      return;
    }
    if (messageText && !matches) {
      box.style.display = "block";
      box.style.borderColor = "#10b981";
      box.style.background = "rgba(16, 185, 129, 0.1)";
      box.innerHTML = `<div style="color:#10b981; font-weight:700; font-size:12px;">${messageText}</div>`;
      return;
    }

    box.style.display = "block";
    if (!matches || matches.length === 0) {
      box.style.borderColor = "#94a3b8";
      box.style.background = "rgba(148, 163, 184, 0.08)";
      box.innerHTML = `<div style="color:var(--text-muted, #94a3b8); font-size:12px; font-weight:600;">No active job cards found matching <strong>${criteria.label}</strong>${criteria.stageFilter !== "ALL" ? ` in <strong>${criteria.stageFilter}</strong>` : ""}.</div>`;
      return;
    }

    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const rowsHtml = matches.slice(0, 50).map(m =>
      `<div style="display:flex; justify-content:space-between; gap:10px; padding:4px 0; border-bottom:1px solid rgba(148,163,184,0.15); font-size:12px;">
        <span class="font-mono" style="font-weight:700;">${esc(m.kpNumber)}</span>
        <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(m.partName || "—")} · ${esc(m.customer || "—")}</span>
        <span class="badge badge-normal" style="font-size:10px;">${esc(m.currentDepartment)}</span>
      </div>`
    ).join("");
    const extra = matches.length > 50 ? `<div style="font-size:11px; color:var(--text-muted); margin-top:6px;">…and ${matches.length - 50} more job card(s).</div>` : "";

    box.style.borderColor = "#f59e0b";
    box.style.background = "rgba(245, 158, 11, 0.08)";
    box.innerHTML = `
      <div style="font-weight:700; font-size:12px; color:#f59e0b; margin-bottom:6px;">
        Found ${matches.length} active job card(s) matching ${esc(criteria.label)}${criteria.stageFilter !== "ALL" ? ` (${esc(criteria.stageFilter)})` : ""}:
      </div>
      <div style="max-height:160px; overflow-y:auto;">${rowsHtml}</div>
      ${extra}
    `;
  }

  async function handlePreviewKpRemoval() {
    if (!isSuperAdmin()) {
      alert("Unauthorized: Only Super Admin can access KP removal.");
      return;
    }
    try {
      const criteria = readKpRemovalCriteriaFromUI();
      const btn = document.getElementById("btn-sa-kp-preview");
      if (btn) btn.disabled = true;
      const matches = await findMatchingJobsForRemoval(criteria);
      renderKpRemovalPreview(matches, criteria);
    } catch (err) {
      renderKpRemovalPreview(null, null, err.message, true);
    } finally {
      const btn = document.getElementById("btn-sa-kp-preview");
      if (btn) btn.disabled = false;
    }
  }

  async function handleExecuteKpRemoval() {
    const u = getUser();
    if (!u || u.role !== "super_admin") {
      alert("Unauthorized: Only Super Admin can remove job cards.");
      return;
    }

    const btn = document.getElementById("btn-sa-kp-remove");
    try {
      const criteria = readKpRemovalCriteriaFromUI();
      if (btn) btn.disabled = true;
      const matches = await findMatchingJobsForRemoval(criteria);
      renderKpRemovalPreview(matches, criteria);

      if (matches.length === 0) {
        if (typeof showToast === "function") {
          showToast("No Matching Jobs", `No active job cards found for ${criteria.label}.`, "info");
        }
        return;
      }

      const sampleList = matches.slice(0, 12).map(m => `• ${m.kpNumber} (${m.currentDepartment})`).join("\n") +
        (matches.length > 12 ? `\n… and ${matches.length - 12} more` : "");

      const proceed = window.confirm(
        `🗑️ Confirm Job Card Removal (Super Admin)\n\n` +
        `This will permanently remove ${matches.length} job card(s) matching "${criteria.label}"` +
        `${criteria.stageFilter !== "ALL" ? ` in stage "${criteria.stageFilter}"` : " across ALL dashboards"} and update the database automatically:\n\n` +
        `${sampleList}\n\n` +
        `Do you want to proceed?`
      );

      if (!proceed) return;

      const count = await commitRemoveMatchingJobs(matches, `Super Admin KP Removal (${criteria.label})`);
      renderKpRemovalPreview(null, criteria, `✅ Successfully removed ${count} job card(s) (${criteria.label}) from dashboards and database.`, false);

      if (typeof showToast === "function") {
        showToast("Job Cards Removed", `Removed ${count} job card(s) (${criteria.label}) from dashboards and database.`, "success");
      }
    } catch (err) {
      renderKpRemovalPreview(null, null, err.message || String(err), true);
      if (typeof showToast === "function") {
        showToast("Removal Failed", err.message || String(err), "danger");
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }
  window.handlePreviewKpRemoval = handlePreviewKpRemoval;
  window.handleExecuteKpRemoval = handleExecuteKpRemoval;

  // One-time automatic cleanup of KP-1500 to KP-1600 from dashboards and database
  let kpRangeCleanupAttempted = false;
  async function runKpRangeStartupCleanup() {
    if (kpRangeCleanupAttempted) return;
    if (!isSuperAdmin()) return;
    kpRangeCleanupAttempted = true;

    const isMock = typeof isMockMode === "function" ? isMockMode() : false;
    if (isMock) {
      try {
        if (localStorage.getItem(KP_CLEANUP_LOCAL_KEY) === "true") return;
        const matches = await findMatchingJobsForRemoval({ mode: "range", minNum: 1500, maxNum: 1600, stageFilter: "ALL" });
        if (matches.length > 0) {
          await commitRemoveMatchingJobs(matches, "Cleanup KP-1500 to KP-1600");
          if (typeof showToast === "function") {
            showToast("KP-1500 to KP-1600 Cleaned", `Removed ${matches.length} job card(s) (KP-1500 to KP-1600) from dashboards.`, "info");
          }
        }
        localStorage.setItem(KP_CLEANUP_LOCAL_KEY, "true");
      } catch (e) {}
      return;
    }

    if (typeof firebase === "undefined" || !firebase.apps || !firebase.apps.length) {
      kpRangeCleanupAttempted = false;
      return;
    }
    let au = null;
    try { au = firebase.auth().currentUser; } catch (e) { kpRangeCleanupAttempted = false; return; }
    if (!au || au.isAnonymous) {
      kpRangeCleanupAttempted = false;
      return;
    }

    try {
      const db = firebase.firestore();
      const flagRef = db.collection("system_monitoring").doc("kp_1500_1600_cleanup");
      const flagDoc = await flagRef.get();
      if (flagDoc.exists && flagDoc.data() && flagDoc.data().completed === true) {
        return;
      }

      const matches = await findMatchingJobsForRemoval({ mode: "range", minNum: 1500, maxNum: 1600, stageFilter: "ALL" });
      let removedCount = 0;
      if (matches.length > 0) {
        removedCount = await commitRemoveMatchingJobs(matches, "Auto Cleanup KP-1500 to KP-1600");
      }

      const u = getUser();
      await flagRef.set({
        completed: true,
        removedCount,
        completedBy: (u && u.email) || "Super Admin",
        completedAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });

      if (removedCount > 0 && typeof showToast === "function") {
        showToast("KP-1500 to KP-1600 Removed", `Removed ${removedCount} job card(s) (KP-1500 to KP-1600) from dashboards and database.`, "success");
      }
    } catch (err) {
      console.warn("[KP Cleanup] One-time KP-1500..1600 cleanup notice:", err && err.message ? err.message : err);
    }
  }
  window.runKpRangeStartupCleanup = runKpRangeStartupCleanup;

  function updateKpRemovalModeUI() {
    const modeEl = document.querySelector('input[name="sa-kp-remove-mode"]:checked');
    const mode = modeEl ? modeEl.value : "particular";
    const partWrap = document.getElementById("sa-kp-remove-particular-wrap");
    const rangeWrap = document.getElementById("sa-kp-remove-range-wrap");
    if (partWrap) partWrap.style.display = mode === "particular" ? "block" : "none";
    if (rangeWrap) rangeWrap.style.display = mode === "range" ? "flex" : "none";
  }

  function attachListeners() {
    const btnInsp = document.getElementById("btn-sheet-toggle-inspection");
    if (btnInsp && !btnInsp._boundSheetLink) {
      btnInsp._boundSheetLink = true;
      btnInsp.addEventListener("click", toggleGoogleSheetLink);
    }

    const btnAdmin = document.getElementById("btn-sheet-toggle-admin");
    if (btnAdmin && !btnAdmin._boundSheetLink) {
      btnAdmin._boundSheetLink = true;
      btnAdmin.addEventListener("click", toggleGoogleSheetLink);
    }

    document.querySelectorAll('input[name="sa-kp-remove-mode"]').forEach(radio => {
      if (!radio._boundKpMode) {
        radio._boundKpMode = true;
        radio.addEventListener("change", updateKpRemovalModeUI);
      }
    });

    const btnPreview = document.getElementById("btn-sa-kp-preview");
    if (btnPreview && !btnPreview._boundKpPreview) {
      btnPreview._boundKpPreview = true;
      btnPreview.addEventListener("click", handlePreviewKpRemoval);
    }

    const btnRemove = document.getElementById("btn-sa-kp-remove");
    if (btnRemove && !btnRemove._boundKpRemove) {
      btnRemove._boundKpRemove = true;
      btnRemove.addEventListener("click", handleExecuteKpRemoval);
    }
  }

  // Ensure any stale queues are cleared on load when delinked
  if (isInspectionSheetDelinked()) {
    clearSheetSyncQueuesAndRecords();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      attachListeners();
      updateKpRemovalModeUI();
      updateSheetLinkUI();
      initSheetLinkFirestoreListener();
    });
  } else {
    attachListeners();
    updateKpRemovalModeUI();
    updateSheetLinkUI();
    initSheetLinkFirestoreListener();
  }
})();
