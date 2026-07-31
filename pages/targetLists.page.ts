import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

const WAIT_TIMEOUT = 60_000;

/** Escapes regex metacharacters so an arbitrary option name (e.g. "3M", "Dr. Reddy's (US)") can be
 * matched as a literal, exact string via RegExp rather than interpreted as a pattern. */
function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Locators and flows for the Target Lists page, as exercised by the smoke suite: navigating to
 * the page, reading the initial vendor summary list, and opening/selecting/clearing each filter
 * dropdown (Vendor, Brand, Indication, Delivery, Email).
 */
export class TargetListsPage extends BasePage {
  private readonly targetListsNavLink: Locator;
  private readonly filterDropdownPanel: Locator;
  private readonly filterDropdownOptionSpans: Locator;
  private readonly vendorSummarySpans: Locator;

  constructor(page: Page) {
    super(page);
    // "Target Lists" also labels a pipeline-stage <button> on Operations Home, in addition to
    // this sidebar nav link - the sidebar item is the real <a> navigation link, so matching the
    // anchor tag specifically is unambiguous regardless of DOM order.
    this.targetListsNavLink = page.locator("xpath=//a[normalize-space()='Target Lists']");
    this.filterDropdownPanel = page.locator("xpath=//ul[contains(@class,'overflow-y-auto')]");
    this.filterDropdownOptionSpans = page.locator(
      "xpath=//ul[contains(@class,'overflow-y-auto')]//span[contains(@class,'truncate') and contains(@class,'text-ink-900')]",
    );
    this.vendorSummarySpans = page.locator("xpath=//span[contains(@class,'font-semibold') and contains(@class,'text-ink-900')]");
  }

  /** Navigates to the Target Lists page via the sidebar nav link. */
  async goto(): Promise<void> {
    await this.click(this.targetListsNavLink);
  }

  /**
   * Waits for the vendor summary list to finish loading. A visible-only check on the first match
   * can catch a transient loading/skeleton state that renders briefly with the same class
   * combination before the real list settles - waiting for the matched *count* to stop changing
   * (rather than just one element's visibility) confirms the list has actually finished loading.
   */
  async waitForVendorSummaryLoaded(): Promise<void> {
    await expect(this.vendorSummarySpans.first()).toBeAttached({ timeout: WAIT_TIMEOUT });

    let lastCount = -1;
    await expect
      .poll(
        async () => {
          const count = await this.vendorSummarySpans.count();
          const stable = count > 0 && count === lastCount;
          lastCount = count;
          return stable;
        },
        { timeout: WAIT_TIMEOUT },
      )
      .toBe(true);
  }

  /** Every vendor name from the page's initial summary spans, in on-screen order. */
  async getVendorSummaryNames(): Promise<string[]> {
    const texts = await this.vendorSummarySpans.allInnerTexts();
    return texts.map((text) => text.trim());
  }

  private filterTriggerButton(label: string): Locator {
    return this.page.locator(`xpath=//button[.//span[normalize-space()='${label}']]`);
  }

  /** Opens a Target List filter dropdown by its label (Vendor/Brand/Indication/Delivery/Email). */
  async openFilterDropdown(label: string): Promise<void> {
    const trigger = this.filterTriggerButton(label);
    await expect(trigger).toBeVisible({ timeout: WAIT_TIMEOUT });
    await this.click(trigger);
  }

  /**
   * Reads the currently open filter dropdown's option names. If no option ever appears, this
   * checks whether the panel itself rendered: if it did, the dropdown simply has no data for this
   * filter (an empty array is returned so the caller can soft-skip and report it); if it didn't,
   * the click that opened it never actually worked and that timeout is a genuine failure that's
   * re-raised instead of being swallowed.
   */
  async getFilterDropdownOptionNames(): Promise<string[]> {
    try {
      await expect(this.filterDropdownOptionSpans.first()).toBeVisible({ timeout: WAIT_TIMEOUT });
    } catch (exc) {
      if ((await this.filterDropdownPanel.count()) === 0) {
        throw exc;
      }
      return [];
    }
    return (await this.filterDropdownOptionSpans.allInnerTexts()).map((text) => text.trim());
  }

  /**
   * Selects whichever option is first available - never a hardcoded value. Matched by exact
   * option text (not substring) - a substring match would let an option name that's a prefix of
   * another (e.g. "Merck" vs "Merck Inc.") select the wrong button.
   */
  async selectFirstFilterOption(): Promise<string> {
    const names = await this.getFilterDropdownOptionNames();
    const chosen = names[0];
    const optionButton = this.filterDropdownPanel
      .locator('button')
      .filter({
        has: this.page.locator('span.truncate.text-ink-900', { hasText: new RegExp(`^${escapeForRegExp(chosen)}$`) }),
      })
      .first();
    await expect(optionButton).toBeVisible({ timeout: WAIT_TIMEOUT });
    await this.click(optionButton);
    return chosen;
  }

  /** The Target List table's currently displayed row count, after a filter has been applied. */
  async getFilteredRowCount(): Promise<number> {
    return this.page.locator('xpath=//table/tbody/tr').count();
  }

  /** Some filters (e.g. Email's "All") reset without ever creating an active filter chip - probed
   * for instead of assumed to always be there, so there may be nothing to clear. */
  async clearFilterIfPresent(label: string): Promise<void> {
    const clearButton = this.page.locator(`xpath=//button[@aria-label='Clear ${label} filter']`);
    try {
      await expect(clearButton).toBeVisible({ timeout: 5_000 });
      await this.click(clearButton);
      await expect(clearButton).toBeHidden({ timeout: WAIT_TIMEOUT });
    } catch {
      // No active filter chip present - nothing to clear.
    }
  }

  /** Closes the filter dropdown panel via the page heading, and doesn't proceed until it's
   * actually gone - otherwise a slow-closing panel can still be open when the next filter tries
   * to click through it. */
  async closeFilterDropdown(): Promise<void> {
    await this.click(this.page.locator('h1'));
    await expect(this.filterDropdownPanel).toBeHidden();
  }
}
