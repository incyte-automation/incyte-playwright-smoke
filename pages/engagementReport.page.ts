import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

const WAIT_TIMEOUT = 60_000;

export type DropdownFilterLabel = 'Vendor' | 'Brand' | 'Disease state' | 'Activity code';
export const DROPDOWN_FILTERS: DropdownFilterLabel[] = ['Vendor', 'Brand', 'Disease state', 'Activity code'];

export type GroupByOption = 'Campaign' | 'Vendor' | 'Brand' | 'Disease state' | 'Activity code';
export const GROUP_BY_OPTIONS: GroupByOption[] = ['Campaign', 'Vendor', 'Brand', 'Disease state', 'Activity code'];

/** Escapes regex metacharacters so an arbitrary option name can be matched as a literal, exact
 * string via RegExp rather than interpreted as a pattern - same helper already used by
 * targetLists.page.ts, duplicated here rather than shared since neither page imports the other. */
function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Locators and flows for the Engagement Report screen, scoped to what the current smoke suite
 * needs: navigation/load, the filter bar labels and summary card labels (both render regardless of
 * data), the Vendor/Brand/Disease state/Activity code dropdown filters, and the Grouped-by-Campaign
 * table (this page's "main table" in its default view).
 *
 * The environment this suite runs against currently has zero engagement activity records (verified
 * directly against the underlying /api/ingest/engagement-report response, not just the UI), so the
 * main table's exact columns aren't knowable yet - headers are read generically rather than
 * hardcoded, and the data-dependent parts of EngagementReport.spec.ts are commented out until real
 * data exists.
 */
export class EngagementReportPage extends BasePage {
  private readonly engagementReportNavLink: Locator;
  private readonly pageHeading: Locator;
  private readonly headerSubtitle: Locator;
  private readonly refreshButton: Locator;

  // The custom Vendor/Brand/Disease state/Activity code dropdowns render their option list as
  // <li role="option">, the same component the Error Report page's own dropdowns use.
  private readonly dropdownOptions: Locator;

  private readonly groupedByHeading: Locator;
  private readonly groupedByPanel: Locator;
  private readonly tableRows: Locator;
  private readonly groupBySelect: Locator;

  // The filter row (Activity start/end + the 4 dropdowns) and the 5-card summary grid both render
  // regardless of whether there's any engagement activity data - unlike the main table below.
  private readonly filterBarLabels: Locator;
  private readonly summaryCardLabels: Locator;

  constructor(page: Page) {
    super(page);
    this.engagementReportNavLink = page.getByRole('link', { name: 'Engagement Report', exact: true });
    this.pageHeading = page.getByRole('heading', { name: 'Engagement Report', exact: true });
    this.headerSubtitle = this.pageHeading.locator('xpath=following-sibling::p[1]');
    this.refreshButton = page.getByRole('button', { name: 'Refresh', exact: true });

    this.dropdownOptions = page.locator('li[role="option"]');

    this.groupedByHeading = page.locator('h3', { hasText: /^Grouped by/ });
    this.groupedByPanel = this.groupedByHeading.locator('xpath=ancestor::div[contains(@class,"bg-surface")][1]');

    // Skeleton placeholder rows can render briefly before real data loads - excluded here so row
    // counts/reads below are always trustworthy, the same guard Error Report's table uses.
    this.tableRows = this.groupedByPanel.locator('table tbody tr:not(:has(.animate-shimmer))');

    this.groupBySelect = page.locator("xpath=//label[normalize-space()='Group by']/following-sibling::select");

    // Every <label> in the filter row whose own field is a date input or a dropdown-trigger button
    // - this is exactly the 6 Activity start/end + Vendor/Brand/Disease state/Activity code labels,
    // structurally excluding Search campaign (a plain text input) and Group by (a <select>) rather
    // than by hardcoding their names, since both live in the same flex-wrap container and only
    // visually wrap onto a second row. Label and field are siblings (not label > field), so this
    // needs an xpath sibling predicate rather than Playwright's `has` (which only matches descendants).
    this.filterBarLabels = page.locator(
      'xpath=//label[following-sibling::input[@type="date"] or following-sibling::div[.//button]]',
    );

    // The label text of every summary card in the 5-card grid, identified by its own distinctive
    // utility classes rather than by name, so this reads however many cards actually render.
    this.summaryCardLabels = page.locator('div.text-\\[10px\\].font-semibold.text-muted.uppercase');
  }

  // ----- Navigation -----

  async goto(): Promise<void> {
    await this.click(this.engagementReportNavLink);
    await expect(this.pageHeading).toBeVisible({ timeout: WAIT_TIMEOUT });
    await this.waitForDataLoaded();
  }

  /** Waits for the header's "<N> activities across <M> campaigns" summary to render a real count,
   * and for the Refresh button (which disables while a fetch is in flight) to be enabled again -
   * both settle together once the page has actually finished its initial load. */
  async waitForDataLoaded(): Promise<void> {
    await expect(this.headerSubtitle).toContainText(/\d+ activit(?:y|ies) across \d+ campaigns?/i, { timeout: WAIT_TIMEOUT });
    await expect(this.refreshButton).toBeEnabled({ timeout: WAIT_TIMEOUT });
  }

  // ----- Filter bar labels and summary card labels (render regardless of data) -----

  async getFilterBarLabelTexts(): Promise<string[]> {
    return (await this.filterBarLabels.allTextContents()).map((text) => text.trim());
  }

  async getSummaryCardLabelTexts(): Promise<string[]> {
    return (await this.summaryCardLabels.allTextContents()).map((text) => text.trim());
  }

  // ----- Main table (the Grouped-by-<X> panel; which columns it shows depends on Group By) -----

  /** Switches the Group By selector (Campaign / Vendor / Brand / Disease state / Activity code) and
   * waits for the resulting re-fetch to settle - the main table's columns are expected to depend on
   * this selection, so callers should re-read columns after switching, not reuse a prior read. */
  async selectGroupBy(option: GroupByOption): Promise<void> {
    await this.groupBySelect.selectOption({ label: option });
    await this.waitForDataLoaded();
  }

  /** Confirms which Group By state the main table is actually showing right now (e.g. "Grouped by
   * Vendor") - read directly from the panel heading rather than trusted from whatever was last
   * selected, so a column read is never silently mismatched against a stale heading. */
  async getGroupedByHeadingText(): Promise<string> {
    return ((await this.groupedByHeading.textContent()) ?? '').trim();
  }

  async getMainTableColumnHeaders(): Promise<string[]> {
    return (await this.groupedByPanel.locator('table thead th').allTextContents()).map((text) => text.trim());
  }

  async getMainTableRowCount(): Promise<number> {
    return this.tableRows.count();
  }

  // ----- Custom dropdown filters (Vendor / Brand / Disease state / Activity code) -----

  private customDropdownTrigger(label: DropdownFilterLabel): Locator {
    return this.page.locator(`xpath=//label[normalize-space()='${label}']/following-sibling::div//button`);
  }

  async openCustomDropdown(label: DropdownFilterLabel): Promise<void> {
    await this.click(this.customDropdownTrigger(label));
    await expect(this.dropdownOptions.first()).toBeVisible({ timeout: WAIT_TIMEOUT });
  }

  async getCustomDropdownOptionTexts(): Promise<string[]> {
    const texts = await this.dropdownOptions.allTextContents();
    return texts.map((text) => text.trim());
  }

  /**
   * Selects a dropdown option by its exact visible text (the panel must already be open) and waits
   * for the resulting re-fetch to settle. Whether this component auto-closes on selection (like
   * the Target List filter dropdowns do) can't be confirmed until the environment has a real,
   * selectable value to click - today every dropdown here only ever offers its "All ..." entry -
   * so this defensively closes the panel only if it's still open afterward, rather than assuming
   * either behavior.
   */
  async selectCustomDropdownOption(optionText: string): Promise<void> {
    await this.click(this.dropdownOptions.filter({ hasText: new RegExp(`^${escapeForRegExp(optionText)}$`) }).first());
    if (await this.dropdownOptions.count()) {
      await this.closeCustomDropdown();
    }
    await this.waitForDataLoaded();
  }

  /** Closes the currently open dropdown panel via the page heading, without selecting anything. */
  async closeCustomDropdown(): Promise<void> {
    await this.click(this.pageHeading);
    await expect(this.dropdownOptions).toHaveCount(0);
  }
}
