import { Page, TestInfo } from '@playwright/test';

export interface ComparisonField {
  field: string;
  dashboardValue: string;
  exportedValue: string;
  match: boolean;
}

export interface ComparisonRow {
  rowLabel: string;
  passed: boolean;
  fields: ComparisonField[];
}

export interface RoleMatrixRow {
  role: string;
  scenario: string;
  status: 'PASS' | 'FAIL' | 'N/A';
  details: string;
}

export type RichReportSection =
  | { type: 'scenario'; text: string }
  | { type: 'fact'; label: string; value: string }
  | { type: 'list'; label: string; items: string[] }
  | { type: 'highlight'; label: string; status: 'success' | 'failure'; fields: Record<string, string> }
  | { type: 'dataComparison'; label: string; rows: ComparisonRow[] }
  | { type: 'roleMatrix'; rows: RoleMatrixRow[] };

export interface RichReportScreenshot {
  title: string;
  timestamp: string;
  base64: string;
}

export interface RichReportPayload {
  sections: RichReportSection[];
  screenshots: RichReportScreenshot[];
}

export const RICH_REPORT_ATTACHMENT_NAME = 'rich-report';
export const RICH_REPORT_CONTENT_TYPE = 'application/vnd.rich-report+json';

/**
 * Lets a test narrate itself as it runs — a scenario statement, labeled
 * facts, bulleted lists, success/failure highlight cards, and captioned
 * screenshots — instead of leaving that story implicit in assertions.
 * Call `attach()` once at the end (the `richReport` fixture in
 * fixtures/page-fixtures.ts does this automatically); utils/rich-html-reporter.ts
 * picks the attachment up and renders it into reports/rich-report/.
 */
export class RichReport {
  private readonly sections: RichReportSection[] = [];
  private readonly screenshots: RichReportScreenshot[] = [];

  /** The one-paragraph "what this test verifies" statement shown at the top. */
  scenario(text: string): void {
    this.sections.push({ type: 'scenario', text });
  }

  /** A single labeled data point, e.g. fact('Vendor Table', '50 vendors'). */
  fact(label: string, value: string): void {
    this.sections.push({ type: 'fact', label, value });
  }

  /** A labeled bullet list, e.g. list('Column Filters', ['Vendor', 'Delivery', ...]). */
  list(label: string, items: string[]): void {
    this.sections.push({ type: 'list', label, items });
  }

  /** A success/failure callout card summarizing a mutation's before/after fields. */
  highlight(label: string, fields: Record<string, string>, status: 'success' | 'failure' = 'success'): void {
    this.sections.push({ type: 'highlight', label, status, fields });
  }

  /** A field-by-field Dashboard-vs-exported-file comparison, one card per row, each field colored by match/mismatch. */
  dataComparison(label: string, rows: ComparisonRow[]): void {
    this.sections.push({ type: 'dataComparison', label, rows });
  }

  /**
   * A Role x Scenario results table - one row per (role, sub-scenario) pair, each PASS/FAIL/N/A
   * with a details message. Build the full row list across every role first (accumulate it
   * locally as the test runs each role in turn) and call this once at the end, since the
   * matrix renders as a single panel.
   */
  roleMatrix(rows: RoleMatrixRow[]): void {
    this.sections.push({ type: 'roleMatrix', rows });
  }

  /**
   * Captures a screenshot with a caption, timestamped at capture time. Full-page by default —
   * pass `{ fullPage: false }` when the evidence is a specific, already-scrolled-to area (e.g. a
   * section far down the page): a full-page capture there just buries it deep inside one tall
   * stitched image instead of showing it directly.
   */
  async screenshot(page: Page, title: string, options?: { fullPage?: boolean }): Promise<void> {
    const buffer = await page.screenshot({ fullPage: options?.fullPage ?? true });
    this.screenshots.push({
      title,
      timestamp: new Date().toISOString(),
      base64: buffer.toString('base64'),
    });
  }

  async attach(testInfo: TestInfo): Promise<void> {
    if (this.sections.length === 0 && this.screenshots.length === 0) {
      return;
    }

    const payload: RichReportPayload = { sections: this.sections, screenshots: this.screenshots };
    await testInfo.attach(RICH_REPORT_ATTACHMENT_NAME, {
      body: JSON.stringify(payload),
      contentType: RICH_REPORT_CONTENT_TYPE,
    });
  }
}
