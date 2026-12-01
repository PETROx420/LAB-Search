# Pane controls hotfix — 2026-12-01

Base: PETROx420/LAB-Search main e5812a95a1f15cd5d39bcc64c5a29d2422e00027.
Isolated branch: fix/pane-controls-return. No merge/deploy performed.

Cause: Search fullscreen closes sbRoot, which also contained every pane-size
button. A user lost the controls required to reopen the canvas/split view.

Fix: move the same control nodes into a small reachable dock while Search is
maximized, and return them to the canvas toolbar when the canvas reopens.
Escape from maximized Search restores split view. Toolbar wraps on narrow
screens. Project content, imports, media, guide and contracts are unchanged.
Inline CSP hashes were recalculated; no CSP relaxation or dependencies added.

Real HOME-PC Edge, headless, native mouse events, separate fresh profiles:
- Original page reproduces hidden return buttons.
- 1366x900 and 480x900: Search fullscreen → half, Search fullscreen → Escape,
  native canvas fullscreen → half all PASS. Native Fullscreen API active.
- All four pane controls remain within viewport in canvas fullscreen.
- Project content before/after is identical (view preferences excluded).
- Offline CDP network mode; 0 HTTP/WS requests; 0 JS exceptions.

Reproduce on HOME-PC with existing Node/Edge:
node test-pane-layout.cjs fixed.html result.json
node test-pane-layout.cjs fixed.html mobile-result.json --mobile
node test-pane-layout.cjs before.html before-result.json --before

Local receipts: D:\LAB-2\LAB-Studio\web-pane-hotfix\*-result.json.
Rollback: revert this small commit; base page is preserved as before.html.
Publication waits for clarification of the earlier /no-merge restriction.
