import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import * as fs from 'fs';
import * as path from 'path';
import {
  RICH_REPORT_ATTACHMENT_NAME,
  RICH_REPORT_CONTENT_TYPE,
  RichReportPayload,
  RichReportScreenshot,
  RichReportSection,
} from './rich-report';

const OUTPUT_DIR = path.resolve(__dirname, '..', 'reports', 'rich-report');
const REPORT_TITLE = 'Incyte Dashboard Test Report';

interface ReportEntry {
  slug: string;
  humanTitle: string;
  browser: string;
  status: TestResult['status'];
  durationMs: number;
  payload: RichReportPayload;
  section: string;
  roleGroup: string;
  failureReason: string | null;
  /** Titles of every `test.step()` this test ran, in order - Playwright's own record of what
   * actions were performed, so "Actions Performed" never has to be guessed or hand-authored. */
  steps: string[];
}

interface ReportSectionGroup {
  title: string;
  entries: ReportEntry[];
}

interface ReportRoleGroup {
  title: string;
  entries: ReportEntry[];
}

// Matched against a test's title when it has no `describe()` wrapper to read the role from -
// e.g. Vendor Config's role-variant tests are flat, distinguished only by their title text
// ("Operation User: verify ..."). Order matters: business/operation are checked before the
// admin fallback so a title mentioning one of them is never miscategorized as Admin.
const ROLE_TITLE_KEYWORDS: Array<{ match: RegExp; title: string }> = [
  { match: /\bbusiness user\b/i, title: 'Business User Verification' },
  { match: /\boperations? user\b/i, title: 'Operation User Verification' },
];

/**
 * Which user role a test belongs to. Prefers the `test.describe()` chain - e.g. a test nested
 * under `test.describe('Operation User Verification', ...)` belongs to that role group. If a
 * describe title embeds a page-name prefix ahead of an en dash, only the text after the last
 * dash is used, since the page name is already shown by the enclosing topic heading.
 *
 * When there's no describe chain at all (a flat test), the role is read from the test's own
 * title text instead, so role-variant tests that aren't wrapped in per-role describe blocks
 * still group correctly. Falls back to "Admin User Verification", since every test in this
 * suite that mentions no other role is exercising the Admin account.
 */
function getRoleGroupTitle(describeChain: string, humanTitle: string): string {
  if (describeChain) {
    const dashIndex = describeChain.lastIndexOf('–');
    return dashIndex === -1 ? describeChain : describeChain.slice(dashIndex + 1).trim();
  }
  const keywordMatch = ROLE_TITLE_KEYWORDS.find((rule) => rule.match.test(humanTitle));
  return keywordMatch ? keywordMatch.title : 'Admin User Verification';
}

/**
 * Splits a topic's entries into role sub-groups, in first-seen order (Admin naturally first,
 * since flat tests execute before any describe block in the same file), each internally sorted by
 * TC number.
 */
function groupByRole(entries: ReportEntry[]): ReportRoleGroup[] {
  const byRole = new Map<string, ReportEntry[]>();
  const order: string[] = [];
  for (const entry of entries) {
    if (!byRole.has(entry.roleGroup)) {
      byRole.set(entry.roleGroup, []);
      order.push(entry.roleGroup);
    }
    byRole.get(entry.roleGroup)!.push(entry);
  }

  return order.map((title) => ({
    title,
    entries: [...byRole.get(title)!].sort((a, b) => getTestCaseNumber(a.humanTitle) - getTestCaseNumber(b.humanTitle)),
  }));
}

// Sections appear in this order when present; any test that doesn't match one of these falls
// into a trailing "Other Verifications" group. Matched by spec file (lowercased) — each topic
// lives in its own spec file. Scoped to the Smoke framework's 12 topics only.
const SECTION_RULES: Array<{ title: string; matches: (specFile: string, testTitle: string) => boolean }> = [
  { title: 'Login Page Verification', matches: (f) => f.includes('/login/') || f.includes('login.spec') },
  { title: 'Operations Home Verification', matches: (f) => f.includes('operation_home') || f.includes('operation-home') },
  { title: 'Vendor Onboarding Form Verification', matches: (f) => f.includes('vendor_onboarding_form') || f.includes('vendor-onboarding') },
  { title: 'Tactics Page Verification', matches: (f) => f.includes('tactics.spec') },
  { title: 'Target List Verification', matches: (f) => f.includes('targetlist.spec') || f.includes('target-list') },
  { title: 'Data Ingestion Verification', matches: (f) => f.includes('data_ingestion') || f.includes('data-ingestion') },
  { title: 'Engagement Report Verification', matches: (f) => f.includes('engagementreport') },
  { title: 'Error Report Verification', matches: (f) => f.includes('error.spec') },
  { title: 'Users Page Verification', matches: (f) => f.includes('user.spec') },
  { title: 'Roles & Permissions Verification', matches: (f) => f.includes('roles-permissions') || f.includes('roles_permissions') },
  { title: 'Vendor Configuration Verification', matches: (f) => f.includes('vendor-config') },
  { title: 'Configuration Page Verification', matches: (f) => f.includes('configuration.spec') },
];
const OTHER_SECTION_TITLE = 'Other Verifications';

// Groups the sidebar navigation the same way the actual application's own left nav is grouped,
// so the report's structure reads as familiar rather than as an arbitrary list of 12 pages.
const SECTION_CATEGORY: Record<string, string> = {
  'Login Page Verification': 'Overview',
  'Operations Home Verification': 'Overview',
  'Vendor Onboarding Form Verification': 'Campaigns',
  'Tactics Page Verification': 'Campaigns',
  'Target List Verification': 'Campaigns',
  'Data Ingestion Verification': 'Delivery & Data',
  'Engagement Report Verification': 'Reporting',
  'Error Report Verification': 'Reporting',
  'Users Page Verification': 'Administration',
  'Roles & Permissions Verification': 'Administration',
  'Vendor Configuration Verification': 'Administration',
  'Configuration Page Verification': 'Administration',
};
const OTHER_CATEGORY = 'Other';

function getSectionTitle(specFile: string, testTitle: string): string {
  const normalizedFile = specFile.replace(/\\/g, '/').toLowerCase();
  const normalizedTitle = testTitle.toLowerCase();
  return SECTION_RULES.find((rule) => rule.matches(normalizedFile, normalizedTitle))?.title ?? OTHER_SECTION_TITLE;
}

/** Extracts the leading "TCnn" number from a test title, for sorting within a topic group - also
 * matches a module-scoped id with either separator style, e.g. "DI-TC01" (letters-dash prefix) or
 * the standardized "OH_TC_01" / "VF_TC_01" (letters-underscore prefix, underscore before the number). */
function getTestCaseNumber(humanTitle: string): number {
  const match = humanTitle.match(/^(?:[A-Za-z]+[-_])?TC[-_]?(\d+)/i);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

/** The leading "XX_TC_nn" id token itself, for display as its own badge separate from the title. */
function getTestCaseId(humanTitle: string): string | null {
  const match = humanTitle.match(/^((?:[A-Za-z]+[-_])?TC[-_]?\d+)/i);
  return match ? match[1] : null;
}

/** The title with its leading "XX_TC_nn - " id stripped off, since the id renders as its own badge. */
function stripTestCaseId(humanTitle: string): string {
  return humanTitle.replace(/^(?:[A-Za-z]+[-_])?TC[-_]?\d+\s*-\s*/i, '');
}

// A distinct color per topic group, cycling by group index — gives each page its own identity
// at a glance. Reds/roses are deliberately excluded so a topic's color is never mistaken for
// the FAILED status pill.
const TOPIC_PALETTE: Array<{ ink: string; strong: string }> = [
  { ink: '#4338ca', strong: '#6366f1' }, // indigo
  { ink: '#0e7490', strong: '#06b6d4' }, // cyan
  { ink: '#c2410c', strong: '#f97316' }, // orange
  { ink: '#15803d', strong: '#22c55e' }, // green
  { ink: '#6d28d9', strong: '#8b5cf6' }, // violet
  { ink: '#a16207', strong: '#eab308' }, // amber
  { ink: '#1d4ed8', strong: '#3b82f6' }, // blue
  { ink: '#0f766e', strong: '#14b8a6' }, // teal
  { ink: '#a21caf', strong: '#d946ef' }, // fuchsia
  { ink: '#4d7c0f', strong: '#84cc16' }, // lime
];

function getTopicColor(index: number): { ink: string; strong: string } {
  return TOPIC_PALETTE[index % TOPIC_PALETTE.length];
}

// Fixed, semantic colors per role - kept separate from the topic palette above so a role's
// identity stays the same everywhere it appears, rather than shifting with whichever topic it's
// nested under. Any role name outside these three (none exist in this suite today) falls back to
// the same teal used for Admin.
const ROLE_COLOR: Record<string, string> = {
  'Admin User Verification': '#0b6e5f',
  'Operation User Verification': '#7a4fb0',
  'Business User Verification': '#b8722a',
};
const DEFAULT_ROLE_COLOR = '#0b6e5f';

function getRoleColor(roleTitle: string): string {
  return ROLE_COLOR[roleTitle] ?? DEFAULT_ROLE_COLOR;
}

function groupBySection(entries: ReportEntry[]): ReportSectionGroup[] {
  const bySection = new Map<string, ReportEntry[]>();
  for (const entry of entries) {
    const bucket = bySection.get(entry.section) ?? [];
    bucket.push(entry);
    bySection.set(entry.section, bucket);
  }

  const knownOrder = SECTION_RULES.map((rule) => rule.title).filter((title) => bySection.has(title));
  const remaining = [...bySection.keys()].filter((title) => !knownOrder.includes(title)).sort();

  return [...knownOrder, ...remaining].map((title) => ({
    title,
    entries: [...bySection.get(title)!].sort((a, b) => getTestCaseNumber(a.humanTitle) - getTestCaseNumber(b.humanTitle)),
  }));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugify(value: string): string {
  return value.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 120);
}

const REPORT_TIME_ZONE = 'America/New_York';

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  const datePart = date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: REPORT_TIME_ZONE,
  });
  const timePart = date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: REPORT_TIME_ZONE,
    timeZoneName: 'short',
  });
  return `${datePart.replace(/ /g, '-')} ${timePart}`;
}

function formatDuration(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}

// Lines that are Playwright/Jest matcher plumbing rather than the human-authored message that
// precedes them - e.g. "expect(received).toBe(expected)", "Expected: 0", a "Call log:" block, a
// source code frame ("  416 |     ).toBe(0);"), its caret pointer line ("     |       ^"), or a
// stack trace line ("    at file.ts:416:7"). Every assertion in this suite is written with a
// descriptive second-arg message (e.g. `expect(count, 'Duplicate records were found for the
// searched value.').toBe(1)`), so that message always appears first in the raw error, followed by
// a blank line and then this boilerplate - cutting the message off at the first such line leaves
// just the plain-English reason a failure occurred.
const CODE_FRAME_LINE = /^\s*>?\s*\d+\s*\|/;
const CARET_LINE = /^\s*\|\s*\^*\s*$/;
const STACK_LINE = /^\s*at\s.+/;
const MATCHER_LINE = /^\s*(expect\(|Expected:|Received:|Call log:|Locator:|Locator string:)/i;

function isBoilerplateLine(line: string): boolean {
  return CODE_FRAME_LINE.test(line) || CARET_LINE.test(line) || STACK_LINE.test(line) || MATCHER_LINE.test(line);
}

function stripAnsi(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/\x1b\[[0-9;]*m/g, '');
}

/** Strips ANSI color codes, the leading "Error: " prefix, and every matcher/stack-trace/code-frame
 * line, keeping only the human-authored message an assertion was given. */
function cleanFailureMessage(rawMessage: string): string {
  const stripped = stripAnsi(rawMessage).replace(/^Error:\s*/, '');
  const lines = stripped.split('\n');
  const cutIndex = lines.findIndex(isBoilerplateLine);
  const kept = cutIndex === -1 ? lines : lines.slice(0, cutIndex);
  return kept.join('\n').trim();
}

/** A concise, non-technical reason a test failed, read from the first error Playwright recorded
 * for it. Falls back to the error's raw first line on the rare assertion with no custom message,
 * rather than showing nothing. Returns null for passing tests or one with no recorded error. */
function extractFailureReason(result: TestResult): string | null {
  const error = result.errors[0] ?? result.error;
  if (!error?.message) return null;

  const cleaned = cleanFailureMessage(error.message);
  if (cleaned) return cleaned;

  const firstLine = stripAnsi(error.message)
    .split('\n')
    .find((line) => line.trim().length > 0);
  return firstLine ? firstLine.replace(/^Error:\s*/, '').trim() : 'The test failed for an unspecified reason.';
}

/**
 * Turns Playwright's raw title path (['', project, spec file, ...describe
 * blocks, test title + inline @tags]) into what a reader actually wants: a
 * plain-English name with the inline @tags stripped out, and the browser
 * kept separate rather than jammed into the title text. Reads from the end
 * (test title) and skips the file path (index 2) rather than assuming a
 * fixed length, so it still works with nested describe blocks.
 */
function buildDisplayInfo(test: TestCase): { humanTitle: string; browser: string; describeChain: string } {
  const parts = test.titlePath();
  const browser = parts[1] || 'test';
  const rawTestTitle = parts[parts.length - 1] ?? test.title;
  const describeChain = parts.slice(3, parts.length - 1).join(' › ');

  const cleanTestTitle = rawTestTitle.replace(/\s*@[a-z0-9_-]+/gi, '').trim();
  const humanTitle = describeChain ? `${describeChain} — ${cleanTestTitle}` : cleanTestTitle;

  return { humanTitle, browser, describeChain };
}

/** Renders a supplemental section type (anything beyond scenario/fact/highlight, which the detail
 * panel already surfaces as Actions Performed / Expected Result / Actual Result / Other Details) -
 * a bulleted list, a Dashboard-vs-export comparison table, or a Role x Scenario results matrix. */
function renderSection(section: RichReportSection): string {
  if (section.type === 'list') {
    const items = section.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
    return `
      <div class="panel list-block">
        <div class="block-label">${escapeHtml(section.label)}</div>
        <ul>${items}</ul>
      </div>`;
  }

  if (section.type === 'dataComparison') {
    const rowCards = section.rows
      .map((row) => {
        const fieldRows = row.fields
          .map(
            (f) => `
              <tr class="${f.match ? 'cell-match' : 'cell-mismatch'}">
                <td>${escapeHtml(f.field)}</td>
                <td>${escapeHtml(f.dashboardValue)}</td>
                <td>${escapeHtml(f.exportedValue)}</td>
                <td>${f.match ? '✓ Match' : '✗ Mismatch'}</td>
              </tr>`,
          )
          .join('');
        return `
          <div class="comparison-row ${row.passed ? 'comparison-pass' : 'comparison-fail'}">
            <div class="comparison-row-heading">
              <span class="comparison-icon">${row.passed ? '✓' : '✗'}</span>
              ${escapeHtml(row.rowLabel)}
            </div>
            <table class="comparison-table">
              <thead><tr><th>Field</th><th>Dashboard Value</th><th>Exported Value</th><th>Result</th></tr></thead>
              <tbody>${fieldRows}</tbody>
            </table>
          </div>`;
      })
      .join('');

    return `
      <div class="panel data-comparison">
        <div class="block-label">${escapeHtml(section.label)}</div>
        ${rowCards}
      </div>`;
  }

  if (section.type === 'roleMatrix') {
    const rows = section.rows
      .map((row) => {
        const statusClass = row.status === 'PASS' ? 'passed' : row.status === 'FAIL' ? 'failed' : 'na';
        return `
          <tr>
            <td>${escapeHtml(row.role)}</td>
            <td>${escapeHtml(row.scenario)}</td>
            <td><span class="pill ${statusClass}">${escapeHtml(row.status)}</span></td>
            <td>${escapeHtml(row.details)}</td>
          </tr>`;
      })
      .join('');

    return `
      <div class="panel role-matrix">
        <div class="block-label">Role-Based Scenario Results</div>
        <table class="comparison-table">
          <thead><tr><th>Role</th><th>Scenario</th><th>Status</th><th>Details</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  return '';
}

/** "Actions Performed" - the real, ordered list of `test.step()` titles Playwright recorded for
 * this test, rather than a hand-written narrative that could drift from what the test actually
 * does. Omitted entirely for a test that recorded no steps. */
function renderActionsPerformed(entry: ReportEntry): string {
  if (entry.steps.length === 0) return '';
  const items = entry.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join('');
  return `
    <div class="detail-field">
      <div class="detail-label">Actions Performed</div>
      <ol class="detail-steps">${items}</ol>
    </div>`;
}

/** "Expected Result" - the test's own `scenario()` narrative, which already states what the test
 * set out to verify. Falls back to a generic line for the rare test with no scenario recorded. */
function renderExpectedResult(entry: ReportEntry): string {
  const scenario = entry.payload.sections.find((s) => s.type === 'scenario');
  const text = scenario && scenario.type === 'scenario' ? scenario.text : 'See the actions performed above.';
  return `
    <div class="detail-field">
      <div class="detail-label">Expected Result</div>
      <p class="detail-text">${escapeHtml(text)}</p>
    </div>`;
}

/** "Actual Result" - the plain-language failure reason for a failed/timed-out test (the same
 * text used suite-wide, see extractFailureReason), or the test's own `highlight()` outcome for a
 * pass. Highlighted green/success or red/failure so the verdict reads before the sentence does. */
function renderActualResult(entry: ReportEntry): string {
  const isBad = entry.status !== 'passed';
  let text: string;
  if (isBad) {
    text = entry.failureReason ?? entry.payload.failureReasons[0] ?? 'This test did not pass, but no specific reason was recorded.';
  } else {
    const highlight = entry.payload.sections.find((s) => s.type === 'highlight');
    text =
      highlight && highlight.type === 'highlight'
        ? Object.entries(highlight.fields)
            .map(([key, value]) => `${key}: ${value}`)
            .join(' · ')
        : 'Completed successfully — matched the expected result above.';
  }
  return `
    <div class="detail-field ${isBad ? 'result-fail' : 'result-pass'}">
      <div class="detail-label">Actual Result</div>
      <p class="detail-text">${escapeHtml(text)}</p>
    </div>`;
}

/** "Other Details" - every `fact()` this test recorded (plus browser/duration), and any
 * `highlight()` beyond the first one already used for Actual Result above. */
function renderOtherDetails(entry: ReportEntry): string {
  const facts = entry.payload.sections.filter((s) => s.type === 'fact');
  const extraHighlights = entry.payload.sections.filter((s) => s.type === 'highlight').slice(1);

  const items = [
    ...facts.map((f) => (f.type === 'fact' ? `<li>${escapeHtml(f.label)}: ${escapeHtml(f.value)}</li>` : '')),
    ...extraHighlights.flatMap((h) =>
      h.type === 'highlight' ? Object.entries(h.fields).map(([key, value]) => `<li>${escapeHtml(key)}: ${escapeHtml(value)}</li>`) : [],
    ),
    `<li>Browser: ${escapeHtml(entry.browser)}</li>`,
    `<li>Duration: ${formatDuration(entry.durationMs)}</li>`,
  ];

  return `
    <div class="detail-field">
      <div class="detail-label">Other Details</div>
      <ul class="detail-list">${items.join('')}</ul>
    </div>`;
}

/** Anything beyond the four structured fields above - a bulleted list, a data-comparison table,
 * or a role matrix - rendered as extra panels underneath them. */
function renderSupplementalSections(entry: ReportEntry): string {
  const supplemental = entry.payload.sections.filter((s) => s.type === 'list' || s.type === 'dataComparison' || s.type === 'roleMatrix');
  if (supplemental.length === 0) return '';
  return `<div class="detail-supplemental">${supplemental.map(renderSection).join('\n')}</div>`;
}

/** A single screenshot, shown directly - full width, no click required - the moment its test
 * case is opened. Matches the current report's own behavior: nothing is gated behind a second
 * click once a reader has already opened the row to look at it. */
function renderScreenshot(shot: RichReportScreenshot): string {
  return `
    <figure class="shot-card">
      <img class="shot-card-img" src="data:image/png;base64,${shot.base64}" alt="${escapeHtml(shot.title)}" />
      <figcaption>
        <div class="shot-title">${escapeHtml(shot.title)}</div>
        <div class="shot-timestamp">${escapeHtml(formatTimestamp(shot.timestamp))}</div>
      </figcaption>
    </figure>`;
}

/**
 * One test case: a summary row (id badge, title, browser, duration, status) that's always
 * visible, and a detail panel below it that opens on click - closed by default, exactly like the
 * current report's click-to-reveal behavior. The detail panel's left side is the structured
 * Actions Performed / Expected Result / Actual Result / Other Details breakdown; its right side
 * is every screenshot the test recorded, shown directly - no further click required.
 */
function renderTestRow(entry: ReportEntry): string {
  const statusClass = entry.status === 'passed' ? 'pass' : 'fail';
  const statusLabel = entry.status === 'passed' ? 'Pass' : entry.status === 'timedOut' ? 'Timed Out' : 'Fail';
  const tcId = getTestCaseId(entry.humanTitle);
  const displayTitle = stripTestCaseId(entry.humanTitle);
  const shots = entry.payload.screenshots.map(renderScreenshot).join('');

  return `
    <div class="tc-row" data-status="${statusClass}" tabindex="0" id="${entry.slug}">
      ${tcId ? `<span class="tc-id">${escapeHtml(tcId)}</span>` : ''}
      <span class="tc-title">${escapeHtml(displayTitle)}</span>
      <span class="badge">${escapeHtml(entry.browser)}</span>
      <span class="tc-dur">${formatDuration(entry.durationMs)}</span>
      <span class="status-pill ${statusClass}">${statusLabel}</span>
      <span class="chevron">▸</span>
    </div>
    <div class="tc-detail">
      <div class="detail-cols">
        <div>
          ${renderActionsPerformed(entry)}
          ${renderExpectedResult(entry)}
          ${renderActualResult(entry)}
          ${renderOtherDetails(entry)}
          ${renderSupplementalSections(entry)}
        </div>
        <div class="detail-media">${shots || '<div class="detail-media-label">No screenshots recorded.</div>'}</div>
      </div>
    </div>`;
}

function renderRoleLane(role: ReportRoleGroup): string {
  const color = getRoleColor(role.title);
  const passed = role.entries.filter((e) => e.status === 'passed').length;
  const total = role.entries.length;
  const countClass = passed === total ? 'ok' : 'bad';
  const rows = role.entries.map(renderTestRow).join('\n');

  return `
    <div class="role-lane">
      <div class="role-lane-head">
        <span class="role-dot" style="background:${color}"></span>
        <span class="role-name" style="color:${color}">${escapeHtml(role.title)}</span>
        <span class="role-count ${countClass}">${passed}/${total} passed</span>
      </div>
      ${rows}
    </div>`;
}

/** One page/topic (e.g. "Tactics Page Verification") as its own card: a header with pass/fail
 * chips, then one role lane per role that topic was tested under. */
function renderPageCard(group: ReportSectionGroup, index: number): string {
  const color = getTopicColor(index);
  const roleGroups = groupByRole(group.entries);
  const passed = group.entries.filter((e) => e.status === 'passed').length;
  const total = group.entries.length;
  const failed = total - passed;
  const rate = total > 0 ? Math.round((passed / total) * 100) : 0;
  const category = SECTION_CATEGORY[group.title] ?? OTHER_CATEGORY;
  const lanes = roleGroups.map(renderRoleLane).join('\n');

  return `
    <section class="page-card" id="${slugify(group.title)}">
      <div class="page-head" style="border-left-color:${color.strong}">
        <div class="page-head-text">
          <p class="page-eyebrow" style="color:${color.ink}">${escapeHtml(category)}</p>
          <h2 class="page-title">${escapeHtml(group.title)}</h2>
        </div>
        <div class="page-chips">
          <div class="chip passC"><div class="n">${passed}</div><div class="l">Passed</div></div>
          <div class="chip failC"><div class="n">${failed}</div><div class="l">Failed</div></div>
          <div class="chip rateC"><div class="n">${rate}%</div><div class="l">Pass rate</div></div>
        </div>
      </div>
      <div class="role-lanes">${lanes}</div>
    </section>`;
}

/** The left-hand navigation: one entry per page/topic, grouped into the same categories the
 * actual application's own left nav uses (Overview / Campaigns / Delivery & Data / Reporting /
 * Administration), each with a pass/fail badge so a reader can see what's broken before opening
 * anything. */
function renderSidebarNav(groups: ReportSectionGroup[]): string {
  const byCategory = new Map<string, ReportSectionGroup[]>();
  const order: string[] = [];
  for (const group of groups) {
    const category = SECTION_CATEGORY[group.title] ?? OTHER_CATEGORY;
    if (!byCategory.has(category)) {
      byCategory.set(category, []);
      order.push(category);
    }
    byCategory.get(category)!.push(group);
  }

  return order
    .map((category) => {
      const links = byCategory
        .get(category)!
        .map((group) => {
          const passed = group.entries.filter((e) => e.status === 'passed').length;
          const total = group.entries.length;
          const hasFail = passed < total;
          return `<a class="nav-link" href="#${slugify(group.title)}">${escapeHtml(group.title)} <span class="nav-badge ${hasFail ? 'has-fail' : ''}">${passed}/${total}</span></a>`;
        })
        .join('');
      return `<div class="nav-group"><div class="nav-group-label">${escapeHtml(category)}</div>${links}</div>`;
    })
    .join('\n');
}

const PAGE_STYLES = `
  :root {
    --ink: #101820; --ink-soft: #4b5a66; --ink-faint: #7c8a93;
    --paper: #eef4f3; --surface: #ffffff; --surface-sunken: #f4f8f7;
    --line: #dbe3e2; --line-strong: #c3cfce;
    --accent: #0b6e5f; --accent-ink: #084f45; --accent-soft: #e2f2ef;
    --pass-bg: #e6f4ec; --pass-ink: #146c43; --pass-strong: #1f9d5c;
    --fail-bg: #fbeae9; --fail-ink: #9c3b34; --fail-strong: #c1483e;
    --shadow-sm: 0 1px 2px rgba(16, 24, 32, 0.05), 0 1px 3px rgba(16, 24, 32, 0.05);
    --shadow-md: 0 8px 20px rgba(16, 24, 32, 0.09), 0 2px 6px rgba(16, 24, 32, 0.05);
    --shadow-lg: 0 24px 60px rgba(16, 24, 32, 0.25);
    --font-ui: -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    --font-mono: ui-monospace, "Cascadia Code", "SF Mono", Consolas, "Liberation Mono", monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --ink: #e8edec; --ink-soft: #b7c2c2; --ink-faint: #8393a1;
      --paper: #0c1313; --surface: #141d1d; --surface-sunken: #101818;
      --line: #223030; --line-strong: #2c3d3c;
      --accent: #2bb39c; --accent-ink: #7fe0cd; --accent-soft: #10302c;
      --pass-bg: #10301f; --pass-ink: #6fd39a; --pass-strong: #33b673;
      --fail-bg: #331413; --fail-ink: #f0968f; --fail-strong: #e2645a;
      --shadow-sm: 0 1px 2px rgba(0,0,0,0.35), 0 1px 3px rgba(0,0,0,0.3);
      --shadow-md: 0 8px 22px rgba(0,0,0,0.45), 0 2px 8px rgba(0,0,0,0.3);
      --shadow-lg: 0 24px 60px rgba(0,0,0,0.55);
    }
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body { margin: 0; background: var(--paper); color: var(--ink); font-family: var(--font-ui); -webkit-font-smoothing: antialiased; }
  a { color: inherit; }
  button { font-family: inherit; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

  .shell { display: grid; grid-template-columns: 264px 1fr; max-width: 1400px; margin: 18px auto 80px; gap: 20px; padding: 0 24px; align-items: start; }
  .shell.standalone { grid-template-columns: 1fr; }
  @media (max-width: 900px) { .shell:not(.standalone) { grid-template-columns: 1fr; } .sidebar { position: static !important; } }

  .sidebar { position: sticky; top: 18px; background: var(--surface); border: 1px solid var(--line); border-radius: 14px; box-shadow: var(--shadow-sm); overflow: hidden; }
  .sidebar-head { padding: 18px 18px 16px; border-bottom: 1px solid var(--line); }
  .brand-row { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
  .brand-mark { width: 30px; height: 30px; border-radius: 8px; background: linear-gradient(155deg, var(--accent), var(--accent-ink)); color: #fff; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 13px; flex: none; }
  .brand-name { font-weight: 700; font-size: 14px; letter-spacing: -0.01em; }
  .brand-sub { font-size: 10.5px; color: var(--ink-faint); text-transform: uppercase; letter-spacing: 0.07em; font-weight: 600; }
  .run-meta { font-size: 11.5px; color: var(--ink-faint); margin-bottom: 12px; }
  .run-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 10px; }
  .run-stat { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: 9px; padding: 8px 6px; text-align: center; }
  .run-stat .n { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: 17px; font-weight: 700; line-height: 1.1; }
  .run-stat .l { font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--ink-faint); font-weight: 600; margin-top: 3px; }
  .run-stat.passN .n { color: var(--pass-strong); }
  .run-stat.failN .n { color: var(--fail-strong); }
  .rate-bar-row { display: flex; align-items: center; gap: 8px; }
  .rate-bar { flex: 1; height: 6px; border-radius: 999px; background: var(--fail-bg); overflow: hidden; }
  .rate-bar-fill { height: 100%; background: var(--pass-strong); }
  .rate-bar-label { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: 11px; font-weight: 700; color: var(--pass-ink); flex: none; }

  .nav-group { padding: 10px 10px 4px; }
  .nav-group-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.07em; font-weight: 700; color: var(--ink-faint); padding: 8px 10px 4px; }
  .nav-link { display: flex; align-items: center; gap: 9px; padding: 8px 10px; border-radius: 8px; text-decoration: none; font-size: 13px; font-weight: 600; color: var(--ink-soft); }
  .nav-link:hover { background: var(--surface-sunken); color: var(--ink); }
  .nav-badge { margin-left: auto; font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: 10.5px; font-weight: 700; padding: 1px 7px; border-radius: 999px; background: var(--pass-bg); color: var(--pass-ink); }
  .nav-badge.has-fail { background: var(--fail-bg); color: var(--fail-ink); }

  main { display: flex; flex-direction: column; gap: 28px; min-width: 0; }

  .view-tabs { position: sticky; top: 18px; z-index: 4; display: flex; gap: 6px; background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 6px; box-shadow: var(--shadow-sm); }
  .view-tab { flex: 1; display: flex; align-items: center; justify-content: center; gap: 8px; border: none; background: none; padding: 9px 14px; border-radius: 8px; font-size: 13px; font-weight: 700; color: var(--ink-faint); cursor: pointer; }
  .view-tab:hover { color: var(--ink); }
  .view-tab.active { background: var(--accent-soft); color: var(--accent-ink); }
  .view-tab .vt-count { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: 11px; padding: 1px 7px; border-radius: 999px; background: var(--surface-sunken); color: inherit; }
  .view-tab .vt-count.fail { background: var(--fail-bg); color: var(--fail-ink); }
  .view-tab.active .vt-count.fail { background: var(--fail-strong); color: #fff; }

  .page-card { background: var(--surface); border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow-sm); overflow: hidden; scroll-margin-top: 76px; }
  .page-head { padding: 20px 24px; border-bottom: 1px solid var(--line); border-left: 4px solid var(--line); display: flex; align-items: flex-start; gap: 18px; flex-wrap: wrap; }
  .page-head-text { flex: 1; min-width: 240px; }
  .page-eyebrow { font-size: 11px; text-transform: uppercase; letter-spacing: 0.07em; font-weight: 700; margin: 0 0 4px; }
  .page-title { font-size: 20px; font-weight: 700; letter-spacing: -0.015em; margin: 0; }
  .page-chips { display: flex; gap: 8px; flex: none; }
  .chip { text-align: center; border-radius: 10px; padding: 8px 14px; min-width: 64px; border: 1px solid var(--line); background: var(--surface-sunken); }
  .chip .n { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-weight: 700; font-size: 16px; line-height: 1.1; }
  .chip .l { font-size: 9.5px; text-transform: uppercase; color: var(--ink-faint); font-weight: 600; letter-spacing: 0.04em; margin-top: 2px; }
  .chip.passC .n { color: var(--pass-strong); }
  .chip.failC .n { color: var(--fail-strong); }
  .chip.rateC .n { color: var(--accent-ink); }

  .role-lanes { padding: 18px 24px 22px; display: flex; flex-direction: column; gap: 16px; }
  .role-lane { border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
  .role-lane-head { display: flex; align-items: center; gap: 10px; padding: 10px 16px; border-bottom: 1px solid var(--line); background: var(--surface-sunken); }
  .role-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
  .role-name { font-weight: 700; font-size: 13px; letter-spacing: 0.01em; }
  .role-count { margin-left: auto; font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: 11.5px; font-weight: 700; }
  .role-count.ok { color: var(--pass-ink); }
  .role-count.bad { color: var(--fail-ink); }

  .tc-row { display: flex; align-items: center; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--line); cursor: pointer; }
  .tc-row:last-child { border-bottom: none; }
  .tc-row:hover { background: var(--surface-sunken); }
  .tc-id { font-family: var(--font-mono); font-size: 11.5px; font-weight: 700; letter-spacing: 0.01em; color: var(--ink-soft); background: var(--surface-sunken); border: 1px solid var(--line); padding: 2px 7px; border-radius: 6px; flex: none; }
  .tc-title { font-size: 13.5px; font-weight: 550; flex: 1; min-width: 0; }
  .badge { font-size: 10.5px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: var(--surface-sunken); border: 1px solid var(--line); color: var(--ink-soft); text-transform: capitalize; flex: none; }
  .tc-dur { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: 11.5px; color: var(--ink-faint); flex: none; }
  .status-pill { font-size: 10px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; padding: 3px 10px; border-radius: 999px; flex: none; }
  .status-pill.pass { background: var(--pass-bg); color: var(--pass-ink); }
  .status-pill.fail { background: var(--fail-bg); color: var(--fail-ink); }
  .chevron { color: var(--ink-faint); font-size: 11px; flex: none; transition: transform 0.15s ease; }
  .tc-row.open .chevron { transform: rotate(90deg); }

  .tc-detail { display: none; padding: 6px 16px 20px 46px; border-bottom: 1px solid var(--line); }
  .tc-row.open + .tc-detail { display: block; }
  .tc-detail:last-child { border-bottom: none; }
  .detail-cols { display: grid; grid-template-columns: minmax(300px, 1fr) minmax(320px, 1fr); gap: 24px; }
  @media (max-width: 860px) { .detail-cols { grid-template-columns: 1fr; } }

  .detail-field { margin-bottom: 12px; }
  .detail-field:last-child { margin-bottom: 0; }
  .detail-label { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--ink-faint); margin-bottom: 3px; }
  .detail-text { font-size: 13.5px; line-height: 1.55; color: var(--ink-soft); margin: 0; }
  .detail-steps { margin: 0; padding-left: 18px; font-size: 13px; color: var(--ink-soft); line-height: 1.7; }
  .detail-field.result-pass .detail-label { color: var(--pass-ink); }
  .detail-field.result-pass .detail-text { color: var(--pass-ink); font-weight: 600; background: var(--pass-bg); border: 1px solid var(--pass-strong); border-radius: 8px; padding: 8px 11px; }
  .detail-field.result-fail .detail-label { color: var(--fail-ink); }
  .detail-field.result-fail .detail-text { color: var(--fail-ink); font-weight: 600; background: var(--fail-bg); border: 1px solid var(--fail-strong); border-radius: 8px; padding: 8px 11px; }
  .detail-list { margin: 0; padding-left: 16px; font-size: 12.5px; color: var(--ink-soft); line-height: 1.7; }
  .detail-supplemental { margin-top: 4px; }

  .detail-media { display: flex; flex-direction: column; gap: 16px; }
  .detail-media-label { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--ink-faint); }
  .shot-card { margin: 0; }
  .shot-card-img { width: 100%; display: block; border: 1px solid var(--line); border-radius: 10px; box-shadow: var(--shadow-md); background: var(--surface-sunken); }
  .shot-card figcaption { margin-top: 6px; }
  .shot-title { font-weight: 700; font-size: 12.5px; color: var(--ink); }
  .shot-timestamp { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: 11px; color: var(--ink-faint); margin-top: 2px; }

  .panel { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; margin-top: 10px; }
  .block-label { font-weight: 700; font-size: 12px; letter-spacing: 0.01em; margin-bottom: 6px; color: var(--ink); }
  .list-block ul { margin: 4px 0 0; padding-left: 18px; font-size: 13px; color: var(--ink-soft); }
  .data-comparison .comparison-row { border: 1px solid var(--line); border-radius: 10px; overflow: hidden; margin-top: 10px; background: var(--surface); }
  .data-comparison .comparison-row:first-of-type { margin-top: 6px; }
  .comparison-row-heading { padding: 9px 14px; font-weight: 700; font-size: 13px; display: flex; align-items: center; gap: 6px; background: var(--surface-sunken); }
  .comparison-row.comparison-pass .comparison-row-heading { color: var(--pass-ink); }
  .comparison-row.comparison-fail .comparison-row-heading { color: var(--fail-ink); }
  .comparison-icon { display: inline-flex; width: 16px; height: 16px; border-radius: 50%; background: rgba(0,0,0,0.06); align-items: center; justify-content: center; font-size: 10px; }
  table.comparison-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  table.comparison-table th, table.comparison-table td { padding: 7px 12px; border-top: 1px solid var(--line); text-align: left; }
  table.comparison-table th { background: var(--surface-sunken); font-size: 11px; text-transform: uppercase; letter-spacing: 0.03em; color: var(--ink-faint); }
  table.comparison-table tr.cell-match td { background: var(--pass-bg); color: var(--pass-ink); }
  table.comparison-table tr.cell-mismatch td { background: var(--fail-bg); color: var(--fail-ink); }
  .pill { font-size: 10.5px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; padding: 3px 10px; border-radius: 999px; }
  .pill.passed { background: var(--pass-bg); color: var(--pass-ink); }
  .pill.failed { background: var(--fail-bg); color: var(--fail-ink); }
  .pill.na { background: var(--line); color: var(--ink-faint); }

  .empty-state { padding: 60px 24px; text-align: center; color: var(--ink-faint); font-size: 14px; background: var(--surface); border-radius: 16px; border: 1px solid var(--line); }
`;

// Kept as a plain string (rather than an inline <script> body written by hand each time) so the
// same behavior is guaranteed identical between the combined index and every standalone
// per-topic export.
const REPORT_SCRIPT = `
  document.querySelectorAll('.tc-row').forEach(function (row) {
    row.addEventListener('click', function () { row.classList.toggle('open'); });
    row.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); row.classList.toggle('open'); }
    });
  });

  var viewTabs = document.querySelectorAll('.view-tab');
  function applyView(view) {
    document.querySelectorAll('.tc-row').forEach(function (row) {
      var show = view === 'all' || row.getAttribute('data-status') === 'fail';
      row.style.display = show ? '' : 'none';
      var detail = row.nextElementSibling;
      if (detail && detail.classList.contains('tc-detail')) detail.style.display = show ? '' : 'none';
    });
    document.querySelectorAll('.role-lane').forEach(function (lane) {
      var any = Array.prototype.some.call(lane.querySelectorAll('.tc-row'), function (r) { return r.style.display !== 'none'; });
      lane.style.display = any ? '' : 'none';
    });
    document.querySelectorAll('.page-card').forEach(function (card) {
      var any = Array.prototype.some.call(card.querySelectorAll('.tc-row'), function (r) { return r.style.display !== 'none'; });
      card.style.display = any ? '' : 'none';
    });
  }
  viewTabs.forEach(function (btn) {
    btn.addEventListener('click', function () {
      viewTabs.forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      applyView(btn.getAttribute('data-view'));
    });
  });

  function expandFromHash() {
    var id = window.location.hash.slice(1);
    if (!id) return;
    var target = document.getElementById(id);
    if (target && target.classList.contains('tc-row')) target.classList.add('open');
  }
  window.addEventListener('hashchange', expandFromHash);
  expandFromHash();
`;

/**
 * Renders the report as a single, self-contained HTML file: a left sidebar listing every page
 * with a pass/fail badge (grouped the same way the app's own navigation is grouped), and one card
 * per page containing a role lane per role tested, each row opening on click into a structured
 * Actions Performed / Expected Result / Actual Result / Other Details panel with thumbnail
 * screenshots. `standalone` renders without the sidebar, for the one-topic-per-file exports read
 * by publish-to-monday.js.
 */
function renderReport(entries: ReportEntry[], titleOverride?: string, standalone = false): string {
  const reportTitle = titleOverride ?? REPORT_TITLE;
  const passed = entries.filter((e) => e.status === 'passed').length;
  const total = entries.length;
  const failed = total - passed;
  const rate = total > 0 ? Math.round((passed / total) * 100) : 0;
  const groups = groupBySection(entries);
  const pages = groups.map(renderPageCard).join('\n');

  const sidebarHtml = standalone
    ? ''
    : `
    <aside class="sidebar">
      <div class="sidebar-head">
        <div class="brand-row">
          <span class="brand-mark">I</span>
          <div>
            <div class="brand-name">Incyte</div>
            <div class="brand-sub">Media Operations</div>
          </div>
        </div>
        <div class="run-meta">${escapeHtml(reportTitle)}</div>
        <div class="run-stats">
          <div class="run-stat"><div class="n">${total}</div><div class="l">Total</div></div>
          <div class="run-stat passN"><div class="n">${passed}</div><div class="l">Passed</div></div>
          <div class="run-stat failN"><div class="n">${failed}</div><div class="l">Failed</div></div>
        </div>
        <div class="rate-bar-row">
          <div class="rate-bar"><div class="rate-bar-fill" style="width:${rate}%"></div></div>
          <span class="rate-bar-label">${rate}%</span>
        </div>
      </div>
      ${renderSidebarNav(groups)}
    </aside>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(reportTitle)}</title>
<style>${PAGE_STYLES}</style>
</head>
<body>
  <div class="shell${standalone ? ' standalone' : ''}">
    ${sidebarHtml}
    <main>
      <div class="view-tabs" role="tablist">
        <button type="button" class="view-tab active" data-view="all" role="tab" aria-selected="true">All Tests <span class="vt-count">${total}</span></button>
        <button type="button" class="view-tab" data-view="failed" role="tab" aria-selected="false">Failed Only <span class="vt-count fail">${failed}</span></button>
      </div>
      ${pages || '<div class="empty-state">No tests used the richReport fixture in this run.</div>'}
    </main>
  </div>
  <script>${REPORT_SCRIPT}</script>
</body>
</html>`;
}

/**
 * Renders a narrative + screenshot report as a single, self-contained HTML
 * file. Reads the `rich-report` JSON attachment a test builds via
 * utils/rich-report.ts — tests that never touch that API simply don't get a
 * row here.
 */
export default class RichHtmlReporter implements Reporter {
  private readonly entries: ReportEntry[] = [];

  onTestEnd(test: TestCase, result: TestResult): void {
    const attachment = result.attachments.find(
      (a) => a.name === RICH_REPORT_ATTACHMENT_NAME && a.contentType === RICH_REPORT_CONTENT_TYPE,
    );
    const failureReason = result.status === 'passed' ? null : extractFailureReason(result);

    // A passing test with no rich-report narrative has nothing worth showing. A failing one still
    // needs to appear so its failure reason is visible - this only happens if the test failed
    // before its first `richReport.scenario()` call could run (e.g. fixture setup itself failed).
    if (!attachment?.body && !failureReason) {
      return;
    }

    const payload: RichReportPayload = attachment?.body
      ? JSON.parse(attachment.body.toString('utf-8'))
      : { sections: [], screenshots: [], failureReasons: [] };
    const { humanTitle, browser, describeChain } = buildDisplayInfo(test);
    const slug = `${slugify(`${browser}_${humanTitle}`)}_${result.retry}`;
    const section = getSectionTitle(test.location.file, humanTitle);
    const roleGroup = getRoleGroupTitle(describeChain, humanTitle);
    const steps = result.steps.filter((step) => step.category === 'test.step').map((step) => step.title);

    this.entries.push({
      slug,
      humanTitle,
      browser,
      status: result.status,
      durationMs: result.duration,
      payload,
      section,
      roleGroup,
      failureReason,
      steps,
    });
  }

  onEnd(result: FullResult): void {
    void result;
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUTPUT_DIR, 'index.html'), renderReport(this.entries));

    // One standalone export per topic group, alongside a JSON manifest describing each one —
    // read by publish-to-monday.js to create/update one Monday.com subitem per topic.
    const byTopicDir = path.join(OUTPUT_DIR, 'individual-reports');
    fs.mkdirSync(byTopicDir, { recursive: true });

    const groups = groupBySection(this.entries);
    const manifest = groups.map((group) => {
      const slug = slugify(group.title);
      const fileName = `${slug}.html`;
      fs.writeFileSync(path.join(byTopicDir, fileName), renderReport(group.entries, `${REPORT_TITLE} — ${group.title}`, true));

      const passed = group.entries.filter((e) => e.status === 'passed').length;
      const failed = group.entries.length - passed;
      return {
        topic: group.title,
        slug,
        file: `individual-reports/${fileName}`,
        total: group.entries.length,
        passed,
        failed,
        status: failed > 0 ? 'Fail' : 'Pass',
      };
    });

    fs.writeFileSync(path.join(OUTPUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
  }
}
