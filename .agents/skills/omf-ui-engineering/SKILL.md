---
name: omf-ui-engineering
description: Safely improve the OMF Booking Reader interface using reference-led design, deliberate interaction design, responsive implementation, and screenshot-based visual QA. Use when asked to redesign or refine the dashboard, navigation, booking invoices, import flows, catalogs, bonus policies, validation, exports, storage screens, themes, animations, or mobile layouts.
---

# OMF UI Engineering

## Mission

Deliver a polished, dependable interface for a data-sensitive booking workspace. Use the useful parts of MotionSites Web Builder's method—strong visual references, a written design direction, disciplined craft, and screenshot-and-fix QA—without treating this operational application like a cinematic marketing landing page.

The product is a static browser application built with HTML, CSS, and vanilla JavaScript. It uses browser storage (IndexedDB, sessionStorage, localStorage), Chart.js, SheetJS, Lucide, and Leaflet via CDN. There is no application server database or build step in the current architecture.

## Non-negotiable product invariants

Preserve these unless the user explicitly asks to change them:

1. **Booking correctness:** OMF parsing, customer/product code matching, quantities, rates, bonus calculations, invoice totals, sorting, and filtering must retain their existing semantics.
2. **Bonus policy correctness:** Do not change policy eligibility, date handling, customer/product matching, tiers, FOC behavior, approval assumptions, or CSV import rules as part of a visual task.
3. **Data safety:** Do not clear, migrate, rename, overwrite, or silently reset IndexedDB, sessionStorage, or localStorage keys. Do not add cloud persistence or upload customer/booking data.
4. **Import/export integrity:** Preserve accepted file formats, preview/validation steps, source values, exported workbook sheets, and customer area/region fields.
5. **Existing workflows:** Preserve Browse Bookings invoice navigation, company filters, bonus-only display behavior, saved sort preferences, temporary browser settings, and all working page actions.
6. **Scope control:** Change only the requested page/component and its necessary shared styles. Do not perform unrelated cleanup, dependency changes, framework migrations, or broad rewrites.
7. **Approval gate:** For a fresh visual redesign, first prepare a design direction or preview and obtain the user's approval before changing the existing UI. For a small, explicitly specified UI fix, implement only that fix.
8. **Review gate:** Work on a feature branch and open a pull request. Never merge to `main` unless the user explicitly asks.

## Workflow

### 1. Understand the request and inspect the current implementation

- Translate the request into a concrete outcome and identify the exact page, viewport, and interaction affected.
- Inspect the current HTML, CSS, and JavaScript before proposing edits. Search for the actual selectors, IDs, event handlers, state variables, storage keys, and render functions involved.
- Trace the affected interaction end-to-end. A visual control may be coupled to import state, invoice state, browser storage, or calculations.
- Establish a baseline: current behavior, relevant screenshots, and any known regressions. Do not assume a remembered implementation is still present; inspect the current branch.
- Ask one focused question only if a missing decision blocks safe progress. Otherwise state reasonable assumptions briefly.

### 2. Choose a design direction (reference-led, not reference-copied)

- Choose one coherent reference or design pattern that solves the actual interface problem. Prefer references for information hierarchy, layout, typography, density, interaction patterns, and motion—not decorative effects for their own sake.
- For this operational app, prioritize clarity, scanability, data density, predictable controls, and speed over cinematic storytelling.
- Use the existing product identity and design tokens as the starting point. Extend the established light/dark themes instead of introducing an unrelated visual system.
- Never copy third-party brand names, page copy, proprietary media, or complete design assets. Use reference material as inspiration and create original implementation.
- Avoid unnecessary video backgrounds, oversized hero sections, parallax, cursor gimmicks, excessive glass effects, or motion that competes with reading invoices and tables.
- Before a full redesign, present a compact design preview/spec covering layout, hierarchy, typography, color direction, key interactions, desktop/mobile behavior, and what will remain unchanged. Wait for approval.

### 3. Write a small implementation plan

Before editing, record:
- Files and components/selectors expected to change.
- User-visible behavior that must remain unchanged.
- Responsive states to verify.
- Tests or manual checks that prove the change is safe.

Keep the plan narrow. If inspection reveals the change crosses into business logic or persistence, isolate the UI work from that logic or stop and explain the risk.

### 4. Implement in the existing stack

- Keep the current vanilla HTML/CSS/JavaScript architecture unless the user explicitly authorizes a migration.
- Reuse existing components, classes, tokens, and event patterns where practical. Avoid duplicate event listeners and conflicting CSS overrides.
- Prefer semantic HTML, accessible labels, keyboard operation, visible focus states, and meaningful ARIA state for interactive controls.
- Use Lucide icons consistently; do not substitute emoji or text glyphs for interface icons.
- Make responsive behavior intentional at narrow mobile, wider mobile/landscape, tablet, and desktop widths. Prevent horizontal overflow and keep primary controls reachable.
- Respect `prefers-reduced-motion`. Animations should be brief, purposeful, and must not delay access to data or controls.
- Preserve existing local-only data handling. Never add analytics, telemetry, remote storage, or external requests for private booking/customer data.
- Do not add a dependency for a small visual effect when CSS or existing libraries are sufficient.

### 5. Validate behavior before visual polish

Run the available project checks. The current repository is a static app and may not have a package manager or automated test suite; do not invent a test command.

At minimum, manually verify the affected workflow and its adjacent critical paths:
- Import a representative booking/master file if test fixtures are available; otherwise use a safe local test dataset.
- Confirm invoice line quantities, bonus quantities, prices, totals, and customer/product labels remain unchanged.
- Confirm filters, sorting, next/previous invoice navigation, and bonus-only mode still work where relevant.
- Confirm bonus policy create/edit/import behavior remains unchanged where relevant.
- Confirm browser storage survives refresh and no storage keys or records are unexpectedly removed.
- Confirm exports retain their expected sheets and fields where relevant.
- Check browser console errors and failed asset loads.

Never use real confidential customer or booking data in screenshots, test artifacts, or external services. Redact customer names, codes, phone numbers, addresses, and commercial values before sharing evidence.

### 6. Screenshot-driven visual QA

- Capture the affected screen before and after at representative viewport sizes. Include at least a narrow phone width and desktop; include landscape/tablet if the request touches navigation or responsive controls.
- Open and inspect the screenshots. Do not claim visual QA merely because a screenshot command completed.
- Check: clipping, overflow, overlap, alignment, text wrapping, contrast, focus visibility, touch target size, sticky/fixed elements, scroll behavior, and consistency across light/dark themes.
- Fix every blocking defect (unreadable content, hidden controls, broken layout, overflow, broken assets).
- Then fix the two weakest visual issues that are within scope. Re-capture once to verify the fixes.
- If browser automation or screenshot tooling is unavailable, state exactly what could not be verified. Never claim tests or screenshots were run when they were not.

### 7. Review and deliver

- Review the diff for accidental business-logic, data-storage, import/export, dependency, and unrelated style changes.
- Summarize changed files and user-visible behavior.
- Report the checks actually performed and any limitations.
- Include before/after screenshots when available, with private data redacted.
- Open a PR against `main`; do not merge it. The user reviews and decides whether to merge.

## OMF-specific visual principles

- **Dashboard:** metrics should be quickly scannable; visual effects must not reduce number legibility or card interaction.
- **Browse Bookings:** invoice identity and navigation remain obvious; item/company/quantity/bonus/price/amount relationships must be easy to scan. Avoid decorative density that slows order review.
- **Import and validation:** make source files, parsing status, row counts, unmatched codes, warnings, and preview/confirmation states explicit. Never imply a file was imported successfully before validation completes.
- **Customers and products:** optimize search, readable rows, filtering, and first-load visibility. Avoid layouts that hide data until a user types.
- **Bonus policies:** make policy product/company context and eligibility legible; never visually imply a policy applies when it does not.
- **Storage:** distinguish session data from persistent browser data and make destructive actions unmistakable.
- **Mobile:** prioritize usable controls, compact but readable invoice details, no accidental horizontal scrolling, and navigation reachable without returning to the top.

## Definition of done

A UI task is complete only when:
- The requested change is implemented and limited to its agreed scope.
- Existing business logic and local data behavior are preserved.
- The affected workflow passes the relevant manual checks.
- Desktop and mobile screenshots have been inspected, or limitations are disclosed.
- No blocking responsive, accessibility, or console issue remains in the affected area.
- The changes are on a feature branch and available in a reviewable PR, not merged without authorization.
