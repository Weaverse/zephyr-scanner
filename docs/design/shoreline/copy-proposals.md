# Shoreline: wording proposals

None of this is in the build: every page keeps its current words. Each proposal shows today's text, the new text and why.

## 1. A skip link on every page

- Where: the first thing in the page, visible when it gets keyboard focus.
- Today: none. Keyboard users tab through the seven header links on every page before reaching the content.
- New: "Skip to content"
- Why: keyboard and screen reader users can jump past the header.

## 2. A name for the leaderboard filters

- Where: the Category and Period controls on /leaderboard, read by screen readers only.
- Today: the controls are named "Category" and "Period", with no name for the group.
- New: "Leaderboard filters"
- Why: screen readers announce the group, so the two controls are understood together.

## 3. A fix-first summary above the check results

- Where: the top of "Check results" on a result page.
- Today: none. The failing checks are open, but you find them by scrolling.
- New: "Fix first: 1 check" (or "Fix first: 3 checks"), linking to the first check that needs a fix.
- Why: the work to do comes first in the report.

## 4. The scan time with its time zone

- Where: under the store's name on a result page.
- Today: "Scanned 12/3/2026, 10:03:52 AM" (the server prints UTC without saying so).
- New: "Scanned Dec 3, 2026, 10:03 UTC"
- Why: a visitor in another time zone can't tell when the scan ran.

## 5. A Menu button on phones (a preference, not a fix)

- Where: the header on phones.
- Today: the seven links wrap onto three short rows of pills under the logo, so every link shows and no page scrolls sideways.
- New: a "Menu" button that opens the links in a sheet.
- Why: it saves about 80 px of height on phones.
