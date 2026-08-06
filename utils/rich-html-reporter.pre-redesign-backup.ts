import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import * as fs from 'fs';
import * as path from 'path';
import {
  RICH_REPORT_ATTACHMENT_NAME,
  RICH_REPORT_CONTENT_TYPE,
  RichReportPayload,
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
}

interface ReportSectionGroup {
  title: string;
  entries: ReportEntry[];
}

interface ReportRoleGroup {
  title: string;
  entries: ReportEntry[];
}

/**
 * Which user role a test belongs to, from its `test.describe()` chain - e.g. a test nested under
 * `test.describe('Operation User Verification', ...)` belongs to the "Operation User
 * Verification" role group. A test with no describe chain (every existing flat test in the suite)
 * defaults to "Admin User Verification", since Admin is the only role that has run flat, un-nested
 * tests so far. If a describe title embeds a page-name prefix ahead of an en dash (e.g. "Vendor
 * Onboarding – Operation User Verification"), only the text after the last dash is used, since the
 * page name is already shown by the enclosing topic heading.
 */
function getRoleGroupTitle(describeChain: string): string {
  if (!describeChain) return 'Admin User Verification';
  const dashIndex = describeChain.lastIndexOf('–');
  return dashIndex === -1 ? describeChain : describeChain.slice(dashIndex + 1).trim();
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

// A distinct color per topic group, cycling by group index — gives each section its own
// identity at a glance. Reds/roses are deliberately excluded so a topic's color is never
// mistaken for the FAILED status pill.
const TOPIC_PALETTE: Array<{ bg: string; ink: string; strong: string }> = [
  { bg: '#eef2ff', ink: '#4338ca', strong: '#6366f1' }, // indigo
  { bg: '#ecfeff', ink: '#0e7490', strong: '#06b6d4' }, // cyan
  { bg: '#fff7ed', ink: '#c2410c', strong: '#f97316' }, // orange
  { bg: '#f0fdf4', ink: '#15803d', strong: '#22c55e' }, // green
  { bg: '#f5f3ff', ink: '#6d28d9', strong: '#8b5cf6' }, // violet
  { bg: '#fefce8', ink: '#a16207', strong: '#eab308' }, // amber
  { bg: '#eff6ff', ink: '#1d4ed8', strong: '#3b82f6' }, // blue
  { bg: '#f0fdfa', ink: '#0f766e', strong: '#14b8a6' }, // teal
  { bg: '#fdf4ff', ink: '#a21caf', strong: '#d946ef' }, // fuchsia
  { bg: '#f7fee7', ink: '#4d7c0f', strong: '#84cc16' }, // lime
];

function getTopicColor(index: number): { bg: string; ink: string; strong: string } {
  return TOPIC_PALETTE[index % TOPIC_PALETTE.length];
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

// Same project order as playwright.config.ts's `projects` array, so same-TC rows across
// browsers stay adjacent and in a predictable order instead of whatever order workers finished.
const BROWSER_ORDER = ['chromium', 'firefox', 'webkit'];

function browserRank(browser: string): number {
  const index = BROWSER_ORDER.indexOf(browser.toLowerCase());
  return index === -1 ? BROWSER_ORDER.length : index;
}

/**
 * Orders every entry strictly by its TCnn number (then browser) regardless of topic, splitting
 * into groups only where the topic actually changes along that sequence — so the main combined
 * report reads as TC01, TC02, TC03... straight through, while a topic whose TCs aren't contiguous
 * simply gets a second header further down instead of dragging its early TC out of order.
 */
function buildTestCaseOrderedGroups(entries: ReportEntry[]): ReportSectionGroup[] {
  const sorted = [...entries].sort((a, b) => {
    const byNumber = getTestCaseNumber(a.humanTitle) - getTestCaseNumber(b.humanTitle);
    if (byNumber !== 0) return byNumber;
    return browserRank(a.browser) - browserRank(b.browser);
  });

  const groups: ReportSectionGroup[] = [];
  for (const entry of sorted) {
    const current = groups[groups.length - 1];
    if (current && current.title === entry.section) {
      current.entries.push(entry);
    } else {
      groups.push({ title: entry.section, entries: [entry] });
    }
  }
  return groups;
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

function renderSection(section: RichReportSection): string {
  if (section.type === 'scenario') {
    return `
      <div class="panel scenario">
        <div class="block-label">Test Scenario</div>
        <p class="scenario-text">${escapeHtml(section.text)}</p>
      </div>`;
  }

  if (section.type === 'fact') {
    return `
      <div class="panel fact">
        <span class="fact-label">${escapeHtml(section.label)}:</span>
        <span class="fact-value">${escapeHtml(section.value)}</span>
      </div>`;
  }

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

  const isSuccess = section.status === 'success';
  const fieldRows = Object.entries(section.fields)
    .map(
      ([key, value]) => `
        <div class="highlight-field">
          <span class="highlight-field-key">${escapeHtml(key)}</span>
          <span class="highlight-field-value">${escapeHtml(value)}</span>
        </div>`,
    )
    .join('');

  return `
    <div class="panel highlight-card ${isSuccess ? 'highlight-success' : 'highlight-failure'}">
      <div class="highlight-heading">
        <span class="highlight-icon">${isSuccess ? '✓' : '✗'}</span>
        ${escapeHtml(section.label)}
      </div>
      <div class="highlight-fields">${fieldRows}</div>
    </div>`;
}

function renderScreenshot(shot: { title: string; timestamp: string; base64: string }): string {
  return `
    <figure class="shot-card">
      <figcaption>
        <div class="shot-title">${escapeHtml(shot.title)}</div>
        <div class="shot-timestamp">${escapeHtml(formatTimestamp(shot.timestamp))}</div>
      </figcaption>
      <img src="data:image/png;base64,${shot.base64}" alt="${escapeHtml(shot.title)}" />
    </figure>`;
}

const PAGE_STYLES = `
  :root {
    --ink: #12181f; --ink-soft: #5c6672; --ink-faint: #8b94a1; --line: #e4e8ee; --paper: #f4f6fa; --surface: #ffffff;
    --pass-bg: #e3faec; --pass-ink: #0f7a3d; --pass-strong: #16a34a;
    --fail-bg: #fdecec; --fail-ink: #b3261e; --fail-strong: #dc2626;
    --accent: #0f6e66; --accent-ink: #0b5a53; --accent-soft: #e3f6f3; --accent-strong: #0d9488;
    --navy: #0f172a;
    --highlight-bg: #eefdf5; --highlight-border: #34d399; --highlight-ink: #047857;
    --shadow-sm: 0 1px 2px rgba(15, 23, 42, 0.05), 0 1px 3px rgba(15, 23, 42, 0.06);
    --shadow-md: 0 6px 16px rgba(15, 23, 42, 0.08), 0 2px 6px rgba(15, 23, 42, 0.05);
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body { margin: 0; font-family: -apple-system, "Segoe UI", system-ui, Roboto, sans-serif; background: var(--paper); color: var(--ink); -webkit-font-smoothing: antialiased; }
  .top-accent-strip { height: 4px; background: linear-gradient(90deg, #6366f1, #06b6d4, #22c55e, #eab308, #f97316, #d946ef); }
  .topbar { display: flex; align-items: center; gap: 14px; background: var(--surface); border-bottom: 1px solid var(--line); padding: 14px 28px; position: sticky; top: 0; z-index: 6; box-shadow: var(--shadow-sm); }
  .brand { display: flex; align-items: center; gap: 10px; }
  .brand-mark { width: 34px; height: 34px; flex: none; border-radius: 9px; background: linear-gradient(155deg, var(--navy), #1e293b); color: #fff; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 15px; box-shadow: var(--shadow-sm); }
  .brand-text { display: flex; flex-direction: column; line-height: 1.2; }
  .brand-name { font-weight: 700; font-size: 13px; color: var(--ink); }
  .brand-sub { font-size: 9.5px; font-weight: 600; letter-spacing: 0.08em; color: var(--ink-faint); text-transform: uppercase; }
  .brand-divider { width: 1px; align-self: stretch; background: var(--line); }
  .report-title { font-weight: 700; font-size: 17px; letter-spacing: -0.01em; }
  .topbar .spacer { flex: 1; }
  .summary-counts { display: flex; gap: 8px; font-size: 13px; }
  .tabs { display: flex; gap: 4px; padding: 0 28px; background: var(--surface); border-bottom: 1px solid var(--line); position: sticky; top: 63px; z-index: 5; }
  .tab-button { padding: 13px 20px; font-size: 13.5px; font-weight: 600; border: none; background: none; color: var(--ink-faint); cursor: pointer; border-bottom: 3px solid transparent; transition: color 0.15s ease, border-color 0.15s ease; }
  .tab-button.active { color: var(--accent); border-bottom-color: var(--accent-strong); }
  .tab-button:hover:not(.active) { color: var(--ink); }
  .status-icon { width: 24px; height: 24px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 700; flex: none; }
  .status-icon.passed { background: var(--pass-bg); color: var(--pass-ink); }
  .status-icon.failed, .status-icon.timedOut { background: var(--fail-bg); color: var(--fail-ink); }
  .test-title { font-weight: 650; font-size: 15px; letter-spacing: -0.005em; }
  .duration { color: var(--ink-faint); font-size: 13px; font-variant-numeric: tabular-nums; }
  .pill { font-size: 10.5px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; padding: 4px 11px; border-radius: 999px; }
  .pill.passed { background: var(--pass-bg); color: var(--pass-ink); }
  .pill.failed, .pill.timedOut { background: var(--fail-bg); color: var(--fail-ink); }
  .pill.na { background: var(--line); color: var(--ink-faint); }
  .badge { font-size: 11px; font-weight: 600; padding: 3px 9px; border-radius: 999px; background: var(--line); color: var(--ink-soft); text-transform: capitalize; }
  .back-link { color: var(--ink-faint); font-size: 13px; text-decoration: none; font-weight: 500; }
  .back-link:hover { color: var(--accent); }
  .container { max-width: 1400px; margin: 0 auto; padding: 28px 28px 60px; }
  .stats-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-bottom: 28px; }
  @media (max-width: 800px) { .stats-row { grid-template-columns: repeat(2, 1fr); } }
  .stat-card { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 18px 20px; box-shadow: var(--shadow-sm); }
  .stat-card .stat-label { font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink-faint); margin-bottom: 8px; }
  .stat-card .stat-value { font-size: 28px; font-weight: 700; letter-spacing: -0.02em; color: var(--ink); line-height: 1; }
  .stat-card.stat-total { background: linear-gradient(135deg, #eef2ff, #ffffff 70%); border-color: #c7d2fe; }
  .stat-card.stat-total .stat-value { color: #4338ca; }
  .stat-card.stat-passed { background: linear-gradient(135deg, #ecfdf5, #ffffff 70%); border-color: #86efac; }
  .stat-card.stat-passed .stat-value { color: var(--pass-ink); }
  .stat-card.stat-failed { background: linear-gradient(135deg, #fef2f2, #ffffff 70%); border-color: #fca5a5; }
  .stat-card.stat-failed .stat-value { color: var(--fail-ink); }
  .stat-card.stat-rate { background: linear-gradient(135deg, #ecfeff, #ffffff 70%); border-color: #67e8f9; }
  .stat-card.stat-rate .stat-value { color: var(--accent-ink); }
  table.index-table { width: 100%; border-collapse: collapse; background: var(--surface); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; margin-bottom: 36px; box-shadow: var(--shadow-sm); }
  table.index-table th { text-align: left; padding: 12px 18px; font-size: 11.5px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: var(--ink-faint); background: var(--paper); border-bottom: 1px solid var(--line); }
  table.index-table td { text-align: left; padding: 13px 18px; border-bottom: 1px solid var(--line); font-size: 13.5px; }
  table.index-table tbody tr.summary-row:hover td { background: var(--paper); }
  table.index-table a { color: var(--accent-ink); text-decoration: none; font-weight: 600; }
  table.index-table a:hover { text-decoration: underline; }
  table.index-table tr.section-row td { background: var(--accent-soft); font-weight: 700; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--accent-ink); border-bottom: 1px solid var(--line); }
  table.index-table tr.role-row td { padding: 9px 18px 9px 34px; font-weight: 700; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; background: var(--paper); border-bottom: 1px solid var(--line); }
  .section-group { margin-bottom: 44px; }
  .section-group-title { font-size: 19px; font-weight: 700; letter-spacing: -0.01em; margin: 0 0 18px; padding: 4px 0 12px 14px; border-left: 4px solid var(--accent-strong); border-bottom: 1px solid var(--line); color: var(--ink); }
  .role-group { margin: 0 0 28px 14px; padding-left: 18px; border-left: 2px solid var(--line); }
  .role-group:last-child { margin-bottom: 0; }
  .role-group-title { font-size: 14.5px; font-weight: 700; letter-spacing: 0.01em; margin: 0 0 14px; text-transform: uppercase; }
  .role-group-count { font-weight: 600; font-size: 11.5px; color: var(--ink-faint); text-transform: none; letter-spacing: normal; }
  .test-section { border-top: 1px solid var(--line); padding-top: 28px; margin-top: 28px; }
  .test-section:first-of-type { border-top: none; margin-top: 0; padding-top: 0; }
  .section-header { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; flex-wrap: wrap; }
  .layout { display: grid; grid-template-columns: minmax(320px, 42%) 1fr; gap: 24px; align-items: start; margin-bottom: 40px; }
  @media (max-width: 900px) { .layout { grid-template-columns: 1fr; } }
  .section-body { display: none; }
  .test-section.expanded .section-body, .test-section:target .section-body { display: grid; }
  .toggle-arrow { cursor: pointer; background: none; border: none; padding: 2px 4px; margin: -2px 0; font-size: 11px; line-height: 1; color: var(--ink-faint); transition: transform 0.15s ease; flex: none; }
  .toggle-arrow:hover { color: var(--ink); }
  .test-section.expanded .toggle-arrow { transform: rotate(90deg); }
  .section-header { cursor: pointer; }
  .panel { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 18px 20px; margin-bottom: 16px; box-shadow: var(--shadow-sm); }
  .reason-panel { background: var(--fail-bg); border: 1px solid #f3a3a0; border-left: 4px solid var(--fail-strong); border-radius: 10px; padding: 14px 18px; margin: 0 0 16px; }
  .reason-panel-label { font-weight: 700; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--fail-ink); margin-bottom: 6px; }
  .reason-panel ul { margin: 0; padding-left: 18px; font-size: 13.5px; line-height: 1.6; color: var(--fail-ink); }
  .summary-reason { font-size: 12px; color: var(--fail-ink); margin-top: 3px; line-height: 1.4; }
  .block-label { font-weight: 700; font-size: 12.5px; letter-spacing: 0.01em; margin-bottom: 6px; color: var(--ink); }
  .scenario-text { margin: 0; font-size: 14px; line-height: 1.6; color: var(--ink); }
  .fact-label { font-weight: 700; font-size: 13.5px; }
  .fact-value { font-size: 13.5px; color: var(--ink-soft); margin-left: 4px; }
  .list-block ul { margin: 4px 0 0; padding-left: 18px; font-size: 13.5px; color: var(--ink-soft); }
  .list-block li { margin-bottom: 2px; }
  .highlight-card { border-radius: 12px; padding: 15px 18px; border: 1px solid var(--line); }
  .highlight-card.highlight-success { background: var(--highlight-bg); border-color: var(--highlight-border); }
  .highlight-card.highlight-failure { background: var(--fail-bg); border-color: #f3a3a0; }
  .highlight-heading { font-weight: 700; font-size: 13.5px; color: var(--highlight-ink); display: flex; align-items: center; gap: 7px; margin-bottom: 10px; }
  .highlight-card.highlight-failure .highlight-heading { color: var(--fail-ink); }
  .highlight-icon { display: inline-flex; width: 19px; height: 19px; border-radius: 50%; background: rgba(255,255,255,0.75); align-items: center; justify-content: center; font-size: 11px; box-shadow: var(--shadow-sm); }
  .failure-reason-panel { background: var(--fail-bg); border: 1px solid #f3a3a0; }
  .failure-reason-heading { font-weight: 700; font-size: 13.5px; color: var(--fail-ink); display: flex; align-items: center; gap: 7px; margin-bottom: 8px; }
  .failure-reason-text { margin: 0; font-size: 13.5px; line-height: 1.6; color: var(--fail-ink); white-space: pre-line; }
  .highlight-fields { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 7px 16px; }
  .highlight-field { font-size: 13px; display: flex; gap: 6px; }
  .highlight-field-key { color: var(--ink-soft); }
  .highlight-field-value { font-weight: 600; }
  .data-comparison .comparison-row { border: 1px solid var(--line); border-radius: 10px; overflow: hidden; margin-top: 10px; }
  .data-comparison .comparison-row:first-of-type { margin-top: 6px; }
  .comparison-row-heading { padding: 9px 14px; font-weight: 700; font-size: 13px; display: flex; align-items: center; gap: 6px; background: var(--paper); }
  .comparison-row.comparison-pass .comparison-row-heading { color: var(--highlight-ink); }
  .comparison-row.comparison-fail .comparison-row-heading { color: var(--fail-ink); }
  .comparison-icon { display: inline-flex; width: 16px; height: 16px; border-radius: 50%; background: rgba(0,0,0,0.06); align-items: center; justify-content: center; font-size: 10px; }
  table.comparison-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  table.comparison-table th, table.comparison-table td { padding: 7px 12px; border-top: 1px solid var(--line); text-align: left; }
  table.comparison-table th { background: var(--paper); font-size: 11px; text-transform: uppercase; letter-spacing: 0.03em; color: var(--ink-faint); }
  table.comparison-table tr.cell-match td { background: var(--pass-bg); color: var(--pass-ink); }
  table.comparison-table tr.cell-mismatch td { background: var(--fail-bg); color: var(--fail-ink); }
  .shot-card { margin: 0 0 22px; }
  .shot-title { font-weight: 700; font-size: 13.5px; }
  .shot-timestamp { color: var(--accent-ink); font-size: 12px; margin: 2px 0 8px; font-weight: 500; }
  .shot-card img { width: 100%; border: 1px solid var(--line); border-radius: 10px; box-shadow: var(--shadow-md); }
  .empty-state { padding: 60px 24px; text-align: center; color: var(--ink-faint); font-size: 14px; }
  .tab-count { display: inline-block; margin-left: 7px; padding: 1px 8px; border-radius: 999px; background: var(--line); color: var(--ink-soft); font-size: 11px; font-weight: 700; }
  .tab-button.active .tab-count { background: var(--accent-soft); color: var(--accent-ink); }
`;

function renderSummaryRow(entry: ReportEntry): string {
  // A short, plain-language reason shown right in the overview table for anything that didn't
  // pass, so a reader scanning the summary doesn't have to open every failed row just to learn why.
  const reasonLine =
    entry.status !== 'passed' && entry.payload.failureReasons.length > 0
      ? `<div class="summary-reason">${escapeHtml(entry.payload.failureReasons[0])}</div>`
      : '';

  return `
    <tr class="summary-row" data-status="${entry.status}">
      <td><a href="#${entry.slug}">${escapeHtml(entry.humanTitle)}</a>${reasonLine}</td>
      <td><span class="badge">${escapeHtml(entry.browser)}</span></td>
      <td><span class="pill ${entry.status}">${entry.status.toUpperCase()}</span></td>
      <td>${formatDuration(entry.durationMs)}</td>
    </tr>`;
}

function renderFailureReason(reason: string): string {
  return `
    <div class="panel failure-reason-panel">
      <div class="failure-reason-heading">
        <span class="highlight-icon">✗</span> Test Failed
      </div>
      <p class="failure-reason-text">${escapeHtml(reason)}</p>
    </div>`;
}

/**
 * The "why this failed" callout shown above a failed/timed-out test's own narrative - the plain-
 * language reason(s) extracted from whatever actually threw, so a reader never has to open the
 * trace just to learn a search found no matches or an element never appeared.
 */
function renderReasonPanel(entry: ReportEntry): string {
  if (entry.status === 'passed' || entry.payload.failureReasons.length === 0) {
    return '';
  }

  const items = entry.payload.failureReasons
    .map((reason) => `<li>${escapeHtml(reason)}</li>`)
    .join('');

  const label =
    entry.status === 'timedOut'
      ? 'Why this timed out'
      : 'Why this failed';

  return `
    <div class="reason-panel">
      <div class="reason-panel-label">${escapeHtml(label)}</div>
      <ul>${items}</ul>
    </div>`;
}

function renderTestSection(entry: ReportEntry): string {
  const icon = entry.status === 'passed' ? '✓' : '✗';
  const statusLabel = entry.status === 'passed' ? 'PASSED' : entry.status === 'timedOut' ? 'TIMED OUT' : 'FAILED';

  const failureBanner = entry.failureReason ? renderFailureReason(entry.failureReason) : '';
  const left = failureBanner + entry.payload.sections.map(renderSection).join('\n');
  const right = entry.payload.screenshots.map(renderScreenshot).join('\n');

  return `
    <section class="test-section" id="${entry.slug}" data-status="${entry.status}">
      <div class="section-header">
        <button type="button" class="toggle-arrow" aria-expanded="false" aria-controls="${entry.slug}-body" title="Expand/collapse details">&#9656;</button>
        <span class="status-icon ${entry.status}">${icon}</span>
        <span class="test-title">${escapeHtml(entry.humanTitle)}</span>
        <span class="badge">${escapeHtml(entry.browser)}</span>
        <span class="spacer"></span>
        <span class="duration">${formatDuration(entry.durationMs)}</span>
        <span class="pill ${entry.status}">${statusLabel}</span>
        <a class="back-link" href="#top">&uarr; Top</a>
      </div>
      <div class="layout section-body" id="${entry.slug}-body">
        <div class="left-col">${renderReasonPanel(entry)}${left || '<div class="panel">No narrative recorded.</div>'}</div>
        <div class="right-col">${right}</div>
      </div>
    </section>`;
}

function renderSummaryTable(groups: ReportSectionGroup[]): string {
  return groups
    .map((group, index) => {
      const color = getTopicColor(index);
      const roleGroups = groupByRole(group.entries);
      // A sub-header row per role is only worth showing once a topic actually mixes more than one
      // role (e.g. Admin + Operation User on Vendor Onboarding Form) - every other topic today is
      // Admin-only, and would otherwise gain a redundant "Admin User Verification" row for no
      // reader benefit.
      const rows =
        roleGroups.length > 1
          ? roleGroups
              .map(
                (roleGroup) => `
                  <tr class="role-row"><td colspan="4" style="color:${color.ink};">${escapeHtml(roleGroup.title)}</td></tr>
                  ${roleGroup.entries.map(renderSummaryRow).join('')}`,
              )
              .join('')
          : group.entries.map(renderSummaryRow).join('');

      return `
        <tr class="section-row"><td colspan="4" style="background:${color.bg}; color:${color.ink};">${escapeHtml(group.title)}</td></tr>
        ${rows}`;
    })
    .join('');
}

function renderGroupedSections(groups: ReportSectionGroup[]): string {
  return groups
    .map((group, index) => {
      const color = getTopicColor(index);
      const roleGroups = groupByRole(group.entries);
      const body =
        roleGroups.length > 1
          ? roleGroups
              .map(
                (roleGroup) => `
                  <div class="role-group">
                    <h3 class="role-group-title" style="color:${color.ink};">${escapeHtml(roleGroup.title)} <span class="role-group-count">${roleGroup.entries.length}</span></h3>
                    ${roleGroup.entries.map(renderTestSection).join('\n')}
                  </div>`,
              )
              .join('\n')
          : group.entries.map(renderTestSection).join('\n');

      return `
        <div class="section-group">
          <h2 class="section-group-title" style="border-left-color:${color.strong}; color:${color.ink};">${escapeHtml(group.title)}</h2>
          ${body}
        </div>`;
    })
    .join('\n');
}

function renderReport(entries: ReportEntry[], titleOverride?: string, groupsOverride?: ReportSectionGroup[]): string {
  const reportTitle = titleOverride ?? REPORT_TITLE;
  const passed = entries.filter((e) => e.status === 'passed').length;
  const failed = entries.length - passed;
  const passRate = entries.length > 0 ? Math.round((passed / entries.length) * 100) : 0;
  const groups = groupsOverride ?? groupBySection(entries);
  const summaryRows = renderSummaryTable(groups);
  const sections = renderGroupedSections(groups);
  const statsRow = `
    <div class="stats-row">
      <div class="stat-card stat-total"><div class="stat-label">Total Tests</div><div class="stat-value" id="stat-total">${entries.length}</div></div>
      <div class="stat-card stat-passed"><div class="stat-label">Passed</div><div class="stat-value" id="stat-passed">${passed}</div></div>
      <div class="stat-card stat-failed"><div class="stat-label">Failed</div><div class="stat-value" id="stat-failed">${failed}</div></div>
      <div class="stat-card stat-rate"><div class="stat-label">Pass Rate</div><div class="stat-value" id="stat-rate">${passRate}%</div></div>
    </div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(reportTitle)}</title>
<style>${PAGE_STYLES}</style>
</head>
<body id="top">
  <div class="top-accent-strip"></div>
  <div class="topbar">
    <div class="brand">
      <span class="brand-mark">I</span>
      <span class="brand-text">
        <span class="brand-name">Incyte</span>
        <span class="brand-sub">Media Operations</span>
      </span>
    </div>
    <span class="brand-divider"></span>
    <span class="report-title">${escapeHtml(reportTitle)}</span>
    <span class="spacer"></span>
    <span class="summary-counts" id="header-summary-counts">${passed}/${entries.length} passed</span>
  </div>
  <div class="tabs" role="tablist">
    <button type="button" class="tab-button active" data-tab="total" role="tab" aria-selected="true">Total Test Cases <span class="tab-count">${entries.length}</span></button>
    <button type="button" class="tab-button" data-tab="failed" role="tab" aria-selected="false">Failed <span class="tab-count">${failed}</span></button>
  </div>
  <div class="container">
    ${statsRow}
    <table class="index-table">
      <thead><tr><th>Test Case</th><th>Browser</th><th>Status</th><th>Duration</th></tr></thead>
      <tbody>${summaryRows || '<tr><td colspan="4">No tests recorded a rich report.</td></tr>'}</tbody>
    </table>
    ${sections || '<div class="empty-state">No tests used the richReport fixture in this run.</div>'}
    <div class="empty-state tab-empty-state" style="display:none;">No tests match this view.</div>
  </div>
  <script>
  (function () {
    var tabButtons = document.querySelectorAll('.tab-button');
    var summaryRows = document.querySelectorAll('tr.summary-row');
    var testSections = document.querySelectorAll('section.test-section');
    var groupDivs = document.querySelectorAll('.section-group');
    var tabEmptyState = document.querySelector('.tab-empty-state');

    function hasTag(el, tab) {
      // "Total Test Cases" is everything, unfiltered. "Failed" filters by outcome —
      // any status other than "passed" (failed or timedOut).
      if (tab === 'total') return true;
      return el.getAttribute('data-status') !== 'passed';
    }

    function applyTab(tab) {
      var anyVisible = false;
      var total = 0;
      var passed = 0;

      summaryRows.forEach(function (row) {
        var visible = hasTag(row, tab);
        row.style.display = visible ? '' : 'none';
        if (visible) {
          anyVisible = true;
          total++;
          if (row.getAttribute('data-status') === 'passed') passed++;
        }
      });

      var failed = total - passed;
      var rate = total > 0 ? Math.round((passed / total) * 100) : 0;
      var statTotal = document.getElementById('stat-total');
      var statPassed = document.getElementById('stat-passed');
      var statFailed = document.getElementById('stat-failed');
      var statRate = document.getElementById('stat-rate');
      var headerCounts = document.getElementById('header-summary-counts');
      if (statTotal) statTotal.textContent = total;
      if (statPassed) statPassed.textContent = passed;
      if (statFailed) statFailed.textContent = failed;
      if (statRate) statRate.textContent = rate + '%';
      if (headerCounts) headerCounts.textContent = passed + '/' + total + ' passed';

      testSections.forEach(function (section) {
        section.style.display = hasTag(section, tab) ? '' : 'none';
      });

      // Hide an index-table topic header (and any role sub-header nested under it) if every row
      // underneath it is hidden for this tab.
      document.querySelectorAll('table.index-table tbody').forEach(function (tbody) {
        var currentHeader = null;
        var groupHasVisibleRow = false;
        var currentRoleHeader = null;
        var roleHasVisibleRow = false;

        function flushRole() {
          if (currentRoleHeader) currentRoleHeader.style.display = roleHasVisibleRow ? '' : 'none';
          currentRoleHeader = null;
          roleHasVisibleRow = false;
        }

        Array.prototype.forEach.call(tbody.children, function (row) {
          if (row.classList.contains('section-row')) {
            flushRole();
            if (currentHeader) currentHeader.style.display = groupHasVisibleRow ? '' : 'none';
            currentHeader = row;
            groupHasVisibleRow = false;
          } else if (row.classList.contains('role-row')) {
            flushRole();
            currentRoleHeader = row;
          } else if (row.style.display !== 'none') {
            groupHasVisibleRow = true;
            roleHasVisibleRow = true;
          }
        });
        flushRole();
        if (currentHeader) currentHeader.style.display = groupHasVisibleRow ? '' : 'none';
      });

      // Hide a detailed-view topic group (or role sub-group) if every test section inside it is
      // hidden for this tab.
      document.querySelectorAll('.role-group').forEach(function (roleGroup) {
        var sections = roleGroup.querySelectorAll('section.test-section');
        var hasVisible = Array.prototype.some.call(sections, function (s) {
          return s.style.display !== 'none';
        });
        roleGroup.style.display = hasVisible ? '' : 'none';
      });

      groupDivs.forEach(function (group) {
        var sections = group.querySelectorAll('section.test-section');
        var groupHasVisible = Array.prototype.some.call(sections, function (s) {
          return s.style.display !== 'none';
        });
        group.style.display = groupHasVisible ? '' : 'none';
      });

      if (tabEmptyState) tabEmptyState.style.display = anyVisible ? 'none' : '';
    }

    tabButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        tabButtons.forEach(function (b) {
          b.classList.remove('active');
          b.setAttribute('aria-selected', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        applyTab(btn.getAttribute('data-tab'));
      });
    });

    applyTab('total');

    // Expand/collapse: each test section starts collapsed, showing only its header row.
    // Clicking the header (or its arrow) reveals the scenario/facts/screenshots below it.
    // The back-link ("Top") is excluded so it still just scrolls instead of toggling.
    document.querySelectorAll('section.test-section').forEach(function (section) {
      var header = section.querySelector('.section-header');
      if (!header) return;
      var arrow = section.querySelector('.toggle-arrow');

      header.addEventListener('click', function (event) {
        if (event.target.closest('a.back-link')) return;
        var isExpanded = section.classList.toggle('expanded');
        if (arrow) arrow.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
      });
    });

    // Jumping in from the summary table (or any #slug link) should land on an expanded section.
    function expandFromHash() {
      var id = window.location.hash.slice(1);
      if (!id) return;
      var target = document.getElementById(id);
      if (!target || !target.classList.contains('test-section')) return;
      target.classList.add('expanded');
      var arrow = target.querySelector('.toggle-arrow');
      if (arrow) arrow.setAttribute('aria-expanded', 'true');
    }
    window.addEventListener('hashchange', expandFromHash);
    expandFromHash();
  })();
  </script>
</body>
</html>`;
}

/**
 * Renders a narrative + screenshot report as a single, self-contained HTML
 * file: a summary table at the top linking down to one section per test
 * (scenario, facts, lists, and success/failure highlight cards on the left;
 * captioned, timestamped screenshots on the right). Reads the `rich-report`
 * JSON attachment a test builds via utils/rich-report.ts — tests that never
 * touch that API simply don't get a section here.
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
      : { sections: [], screenshots: [] };
    const { humanTitle, browser, describeChain } = buildDisplayInfo(test);
    const slug = `${slugify(`${browser}_${humanTitle}`)}_${result.retry}`;
    const section = getSectionTitle(test.location.file, humanTitle);
    const roleGroup = getRoleGroupTitle(describeChain);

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
    });
  }

  onEnd(result: FullResult): void {
    void result;
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    // The combined index reads straight through in TC01, TC02, TC03... order rather than
    // topic-then-number, since it's the one place someone reviewing the whole run wants to
    // follow the test-case sequence rather than the feature breakdown.
    fs.writeFileSync(
      path.join(OUTPUT_DIR, 'index.html'),
      renderReport(this.entries, undefined, buildTestCaseOrderedGroups(this.entries)),
    );

    // One standalone export per topic group, alongside a JSON manifest describing each one —
    // read by publish-to-monday.js to create/update one Monday.com subitem per topic.
    const byTopicDir = path.join(OUTPUT_DIR, 'individual-reports');
    fs.mkdirSync(byTopicDir, { recursive: true });

    const groups = groupBySection(this.entries);
    const manifest = groups.map((group) => {
      const slug = slugify(group.title);
      const fileName = `${slug}.html`;
      fs.writeFileSync(path.join(byTopicDir, fileName), renderReport(group.entries, `${REPORT_TITLE} — ${group.title}`));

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
