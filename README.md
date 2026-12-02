# Plasma Spray Processors (PSP) — MES Operations Dashboard

An enterprise-grade, real-time **Manufacturing Execution System (MES)** and shop-floor operations control platform built for **Plasma Spray Processors (PSP)**. The platform orchestrates end-to-end job card lifecycle tracking, quality assurance (PIR/FIR), operator OEE & cycle timing, material consumption, dispatch clearance, and optional two-way Google Sheets (Q2P) synchronization backed by **Cloud Firestore**.

---

## Table of Contents

- [System Overview & Workflow](#system-overview--workflow)
- [Core Capabilities](#core-capabilities)
- [Role-Based Access Control (RBAC)](#role-based-access-control-rbac)
- [Super Admin Operational Controls](#super-admin-operational-controls)
- [Repository Architecture](#repository-architecture)
- [Technology Stack](#technology-stack)
- [Local Development](#local-development)
- [Deployment & Security](#deployment--security)

---

## System Overview & Workflow

Every job card (tracked by **KP Number** and **JC Number**) progresses across shop-floor work centers with real-time state updates, split-quantity lineage (`-R1`, `-R2`, etc.), rework routing, and immutable audit logging.

```mermaid
flowchart LR
    Q2P["Q2P Google Sheet\n(Optional Two-Way Sync)"] <-->|"Super Admin Toggle\n(Link / Delink)"| INSP["01. Inspection\n(PIR Form)"]
    INSP --> MACH["Machining"]
    INSP --> MASK["02. Masking"]
    MACH --> MASK
    MASK --> BLAST["Blasting"]
    MASK --> SPRAY["03. Spraying"]
    BLAST --> SPRAY
    SPRAY --> SEAL["Sealing"]
    SPRAY --> GRIND["04. Grinding"]
    SEAL --> GRIND
    GRIND --> POL["05. Polishing"]
    POL --> FIN["06. Final Inspection\n(FIR Form)"]
    FIN --> DSP["07. Dispatch\n(Clearance & Close)"]
    INSP -.->|"Blank PIR / Hold"| QUAR["Quarantine"]
    MASK -.->|"Vendor Processing"| OUT["Outsourcing"]
```

---

## Core Capabilities

### Shop-Floor Stage Execution & Telemetry
- **Full Multi-Stage Pipeline:** Tracks jobs across **Inspection**, **Machining**, **Masking**, **Blasting**, **Spraying**, **Sealing**, **Grinding**, **Polishing**, **Final Inspection**, **Dispatch**, **Outsourcing**, and **Quarantine**.
- **Real-Time Cycle Timers & OEE Tracking:** Tracks active runtime, pause/hold reasons (`holdHistory`), and station OEE (`Active`, `Idle`, `No Work`) per department.
- **Partial & Split Job Handling:** Supports partial batch completions across stages with automatic split KP creation (`-R` suffixes) and quantity history preservation.
- **Stage Board & Drag-and-Drop Transitions:** Visual Kanban and stage-board transitions with a 10-second undo safeguard and operator assignment tracking.

### Quality Assurance, Dispatch & Traceability
- **Built-in PIR & FIR Forms:** Integrated Pre-Inspection Report (`pir-form.js`) and Final Inspection Report (`fir-form.js`) modals with multi-photo capture and validation.
- **Dispatch & Customer Clearance:** Dedicated Dispatch queue and history views (`dispatch-history.js`) supporting customer clearance holds, release approvals, dimension/weight capture, and CSV export.
- **Contextual Job Comments:** Sheet-style right-click / long-press job card commenting (`job-comments.js`) with moderator controls and live badges.
- **Immutable Audit Trail:** Every cycle event, transition, report, skip, and administrative action writes to `audit_logs` in Cloud Firestore.

### Analytics, Backlog & Data Management
- **Department Backlog Report:** Live aging and delivery due-date tracking across open jobs with native `.xlsx` (SheetJS) and CSV export (`backlog-report.js`).
- **IT Data Management Dashboard (DMD):** Real-time Firestore telemetry, error console, live machine/operator monitoring, and entity CRUD panels.
- **Performance Reports:** Shift, operator, and stage performance analytics (`reports.js`).

### Plant Security & Geo-Lock
- **Corporate Domain Enforcement:** Account provisioning and sign-in are restricted to authorized `@plasmaspray.co.in` emails (enforced in both UI and `database/firestore.rules`).
- **Operator Geo-Fencing:** Optional plant-radius enforcement (`geo-lock.js`) validating device coordinates against configured PSP plant zones (`B-37`, `C-20/4`) for shop-floor operators.

---

## Role-Based Access Control (RBAC)

| Role | Access Scope |
| :--- | :--- |
| `super_admin` | Full system access, User Management (`ADM`), Backlog & Sheet Sync, Two-Way Q2P Sheet Link/Delink, KP Job Card Removal (particular/range), PIR/FIR skip, and Data Reset |
| `production_admin` | All production stages, Dispatch & Clearance management, Data Management (`DMD`), Performance Reports, comment moderation |
| `production_manager` | All production & auxiliary stages (including Machining, Sealing, Outsourcing), Overview, Performance Reports |
| `quality_admin` | Overview, Inspection, Final Inspection, Performance Reports |
| `it_team` | Overview, IT Data Management Dashboard (`DMD`), Performance Reports, Audit/Error telemetry |
| `hr_admin` | Read-only monitoring across stages, Overview, Performance Reports |
| `operator` | Department-scoped access via fast 6-digit Security PIN gateway (Inspection operators also access Final Inspection) |

---

## Super Admin Operational Controls

Located in **`ADM` → User Management** (strictly restricted to `super_admin`):

1. **Two-Way Q2P Google Sheet Integration (`Link / Delink`)**
   - Defaults to **DELINKED** for safe, independent MES operation on Cloud Firestore.
   - **When Delinked:** Blocks all incoming GViz sheet reads/auto-syncs to Inspection, planned/backlog sheet lookups, and all outgoing Q2P sheet writes (MES stage logs, PIR, FIR, Dispatch, Clearance, and Backfill). Queued sync items are cleared so changes made while delinked never leak to the sheet.
   - **When Re-linked:** Prompts for explicit confirmation, synchronizes state across all connected clients via `system_monitoring/inspection_sync_status`, resumes two-way sync, and immediately fetches incoming Inspection entries.

2. **Remove Job Card(s) by KP Number or Range**
   - Supports removing a **Particular KP No.** (single or comma-separated, e.g., `KP-1525` or `KP-1501, KP-1502-01`) or a **KP Range** (e.g., `KP-1500` to `KP-1600`), with optional stage filtering (`All Stages` or a specific stage).
   - Provides a live **Preview** of matched records, requires confirmation before execution, automatically updates Firestore (`jobs`), updates local/cached state, prevents auto-sync re-import, and writes an audit log entry.

3. **Database Cleanup Utility (`Cleanup.html`)**
   - Standalone administrative utility for reconciling open Firestore jobs against historical (`25-26`) and current (`26-27`) Q2P sheets with automatic JSON backup download prior to applying batch updates.

---

## Repository Architecture

```text
psp-dashboard-v1/
├── frontend/
│   ├── index.html                  # Main MES operations dashboard
│   ├── login.html                  # Corporate login & operator PIN gateway
│   ├── spraying.html               # Dedicated spray booth control interface
│   ├── css/
│   │   ├── styles.css              # Dark/light industrial theme system
│   │   └── login.css               # Authentication UI styling
│   ├── img/                        # Brand assets (psp-logo.webp)
│   └── js/
│       ├── app.js                  # Application bootstrap & event delegation
│       ├── state.js                # Reactive store, split helpers & local cache
│       ├── utils.js                # RBAC matrix, auto-sync engine & initialization
│       ├── timer.js                # Live stage cycle & OEE timers
│       ├── firebase-config.js      # Firebase & Apps Script endpoints
│       ├── firestore-service.js    # Real-time Firestore snapshot listeners & seeding
│       ├── google-sheet-service.js # GViz row parser & masking sync adapter
│       ├── inspection-sheet-link.js# Super Admin Q2P delink/link & KP removal engine
│       ├── mes-stage-sync.js       # Stage-to-sheet event queue & sender
│       ├── dashboard.js            # Core backend transaction dispatcher & DMD CRUD
│       ├── render.js               # Board, overview & Gantt rendering
│       ├── inspection.js           # Inspection intake, Kanban & workload table
│       ├── masking.js              # Masking queue, materials & timers
│       ├── spraying.js             # Spraying stage controller
│       ├── spraying_frontend.js    # React spray booth console
│       ├── grinding.js             # Grinding machine & cycle controller
│       ├── machining.js            # Machining stage module
│       ├── blasting.js             # Blasting stage module
│       ├── sealing.js              # Sealing stage module
│       ├── polishing.js            # Polishing stage module
│       ├── outsourcing.js          # Vendor outsourcing module
│       ├── quarantine.js           # Quarantine hold & release module
│       ├── pir-form.js             # Pre-Inspection Report modal & Firebase/sheet sync
│       ├── fir-form.js             # Final Inspection Report modal & clearance trigger
│       ├── inspection-form.js      # Legacy inspection form integration
│       ├── dispatch-history.js     # Dispatch form, clearance holds & history export
│       ├── backlog-report.js       # Department backlog report & Excel backfill
│       ├── reports.js              # Performance reporting & PDF/Excel exports
│       ├── stage-board.js          # Interactive stage board & drag-move persistence
│       ├── history-columns.js      # Stage history tabular extensions
│       ├── job-comments.js         # Card context-menu comments
│       ├── job-guards.js           # Duplicate & deleted-job protection guards
│       ├── operator-choice.js      # Operator selection & assignment normalization
│       ├── process-phase.js        # Process phase metadata handling
│       ├── psp-common.js           # Shared add-on utilities & planned date loader
│       ├── role-production-manager.js # Production Manager role extensions
│       ├── geo-lock.js             # Plant geo-fencing enforcement
│       ├── ui-tweaks.js            # Responsive & workflow UI enhancements
│       ├── login.js                # Firebase Auth & PIN authentication flow
│       └── seed.js                 # Offline/mock fallback dataset
│
├── backend/
│   ├── google-apps-script/
│   │   ├── PSP_Backend_API.js      # Google Apps Script API for FMS sheet
│   │   └── spraying_backend.js     # Spraying sheet macro handlers
│   ├── scripts/                    # Diagnostic & sheet inspection utilities
│   └── README.md
│
├── database/
│   ├── firestore.rules             # Cloud Firestore security & RBAC rules
│   ├── seed.js                     # Canonical master data seed
│   └── README.md
│
├── Cleanup.html                    # Super Admin Firebase-to-sheet reconciliation tool
├── package.json                    # Local static server scripts
├── serve.json                      # Static rewrite config
└── vercel.json                     # Production Vercel routing & security headers
```

---

## Technology Stack

- **Frontend:** Vanilla JavaScript (ES6+ modular architecture), HTML5, CSS3 (industrial dark/light themes), React (for standalone `spraying.html` booth console)
- **Database & Auth:** Firebase Authentication & Cloud Firestore (`firebase-app-compat`, `firebase-firestore-compat`, `firebase-auth-compat` v10.8.0)
- **External Integration (Optional):** Google Sheets GViz JSONP API & Google Apps Script Web Apps
- **Hosting & Routing:** Vercel static deployment (`vercel.json` with security headers and SPA/clean rewrites)

---

## Local Development

### Prerequisites
- **Node.js** (v16 or higher) or **Python 3**

### Start Local Server

Using npm:
```bash
npm run dev
```

Or using Python:
```bash
python -m http.server 3000
```

Access locally:
- **Login Gateway:** `http://localhost:3000/login.html`
- **MES Dashboard:** `http://localhost:3000/` (unauthenticated users are automatically redirected to `login.html`)

---

## Deployment & Security

1. **Vercel Hosting:** Configured via `vercel.json` to rewrite root and asset paths to `/frontend/`, enforce security headers (`X-Content-Type-Options`, `X-Frame-Options`, `X-XSS-Protection`, `Referrer-Policy`), and disable caching on `login.html`.
2. **Firestore Security Rules:** Defined in `database/firestore.rules` — enforces authenticated corporate sessions (`@plasmaspray.co.in`), role-based document access, and immutable audit log creation (`update, delete: if false` on `audit_logs`).
