import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

/** Escapes regex metacharacters in a literal string being turned into a match pattern. */
function toExactCaseInsensitivePattern(literal: string): RegExp {
  return new RegExp(`^${literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
}

/** Sidebar links every authenticated role sees, regardless of permission tier. */
export const BASE_NAV_ITEMS = ['Operations Home', 'Tactics', 'Target Lists', 'Engagement Report', 'Error Report'] as const;

/** Sidebar links available to the Operations and Admin tiers, but not to Business. */
export const OPERATIONS_TIER_NAV_ITEMS = ['Vendor Onboarding Form', 'Data Ingestion', 'Vendor Config'] as const;

/** Sidebar links available to Admin only. */
export const ADMIN_ONLY_NAV_ITEMS = ['Users', 'Roles & Permissions', 'Configuration'] as const;

/** The 6 stage buttons in the "End-to-end pipeline" section, left to right. */
export const PIPELINE_STAGES = ['Tactics', 'Target Lists', 'Send', 'Monitor', 'Ingest', 'Report'] as const;

/** The 3 "by Brand" dashboard widgets gated to the Operations/Admin permission tier. */
export const BRAND_WIDGETS = ['Live Tactics by Brand', 'Recent Target Lists by Brand', 'Recent Data Ingestion by Brand and Vendor'] as const;
export type BrandWidget = (typeof BRAND_WIDGETS)[number];

/** The 4 stat panels inside the Admin-only "Admin overview" dashboard section. */
export const ADMIN_OVERVIEW_PANELS = ['Users & roles', 'Storage sources', 'Vendor onboarding', 'Recent admin activity'] as const;

/**
 * Page object for Operations Home: the welcome banner, quick actions, the ingestion-issues
 * alert, the "by Brand" widgets, the End-to-end pipeline, Needs attention, Active tactics,
 * and the Admin-only Admin overview section - plus the app shell controls it owns
 * (notification bell, dark mode toggle, profile menu).
 */
export class OperationHomePage extends BasePage {
  private readonly welcomeHeading: Locator;
  private readonly operationsHomeNavLink: Locator;
  private readonly notificationButton: Locator;
  private readonly profileMenuButton: Locator;
  private readonly vendorConfigQuickAction: Locator;
  private readonly newTacticQuickAction: Locator;
  private readonly reviewNowButton: Locator;
  private readonly liveTacticsHeading: Locator;
  private readonly recentTargetListsHeading: Locator;
  private readonly recentDataIngestionHeading: Locator;
  private readonly pipelineHeading: Locator;
  private readonly needsAttentionHeading: Locator;
  private readonly activeTacticsHeading: Locator;
  private readonly adminOverviewHeading: Locator;
  private readonly viewAllButton: Locator;
  private readonly allAlertsButton: Locator;

  constructor(page: Page) {
    super(page);
    this.welcomeHeading = page.getByRole('heading', { name: /^Welcome back,/i });
    this.operationsHomeNavLink = page.getByRole('link', { name: 'Operations Home', exact: true });
    this.notificationButton = page.getByRole('button', { name: /notifications?/i });
    this.profileMenuButton = page.getByRole('button', { name: 'Account menu' });
    this.vendorConfigQuickAction = page.getByRole('button', { name: 'Vendor config', exact: true });
    this.newTacticQuickAction = page.getByRole('button', { name: 'New tactic', exact: true });
    this.reviewNowButton = page.getByRole('button', { name: 'Review now', exact: true });
    this.liveTacticsHeading = page.getByRole('heading', { name: 'Live Tactics by Brand', exact: true });
    this.recentTargetListsHeading = page.getByRole('heading', { name: 'Recent Target Lists by Brand', exact: true });
    this.recentDataIngestionHeading = page.getByRole('heading', { name: 'Recent Data Ingestion by Brand and Vendor', exact: true });
    this.pipelineHeading = page.getByRole('heading', { name: 'End-to-end pipeline', exact: true });
    this.needsAttentionHeading = page.getByRole('heading', { name: 'Needs attention', exact: true });
    this.activeTacticsHeading = page.getByRole('heading', { name: 'Active tactics', exact: true });
    this.adminOverviewHeading = page.getByRole('heading', { name: 'Admin overview', exact: true, level: 2 });
    this.viewAllButton = page.getByRole('button', { name: 'View all', exact: true });
    this.allAlertsButton = page.getByRole('button', { name: 'All alerts', exact: true });
  }

  async goto(): Promise<void> {
    await this.click(this.operationsHomeNavLink);
    await expect(this.welcomeHeading).toBeVisible();
  }

  // ----- Welcome banner -----

  /** The heading renders the email's local part, capitalized, without the domain suffix (e.g. "admin@incyte.com" -> "Admin@incyte"). */
  async assertWelcomeMessage(username: string): Promise<void> {
    await expect(this.welcomeHeading).toBeVisible();
    const heading = (await this.welcomeHeading.innerText()).trim();
    const localPart = username.split('@')[0];
    expect(heading.toLowerCase(), `Welcome message '${heading}' does not include the logged-in user '${username}'.`).toContain(localPart.toLowerCase());
  }

  async getWelcomeMessageText(): Promise<string> {
    await expect(this.welcomeHeading).toBeVisible();
    return (await this.welcomeHeading.innerText()).trim();
  }

  // ----- Home Dashboard / Admin Overview sections, by label -----

  /**
   * Locates any Home Dashboard section or Admin Overview widget by its exact label, matched
   * case-insensitively - the app renders several labels in sentence case (e.g. "End-to-end
   * pipeline") while callers pass their own casing (e.g. "End-to-end Pipeline"). Scoped to
   * `<main>` so a sidebar link (e.g. "Vendor Onboarding Form") is never mistaken for a
   * similarly-worded dashboard widget (e.g. "Vendor Onboarding").
   */
  private homeSectionLocator(label: string): Locator {
    return this.page.locator('main').getByText(toExactCaseInsensitivePattern(label)).first();
  }

  /** Confirms a Home Dashboard section or Admin Overview widget (identified by its label) is visible. */
  async assertHomeSectionVisible(label: string): Promise<void> {
    await expect(this.homeSectionLocator(label), `Home section '${label}' is not visible.`).toBeVisible();
  }

  /** Confirms a Home Dashboard section or Admin Overview widget is not present at all for a role
   * that shouldn't see it - not merely hidden, but absent from the DOM. */
  async assertHomeSectionNotPresent(label: string): Promise<void> {
    await expect(this.homeSectionLocator(label), `Home section '${label}' should NOT be visible.`).toHaveCount(0);
  }

  // ----- Sidebar navigation -----

  async getVisibleSidebarItems(): Promise<string[]> {
    return this.getSidebarNavItems();
  }

  // ----- Quick actions -----

  /** Clicks a nav shortcut and returns the destination URL, leaving the browser there (no auto-return) - for callers that need to screenshot the destination page before navigating back themselves via `returnToOperationsHome()`. */
  private async captureNavigation(locator: Locator, label: string): Promise<string> {
    await expect(locator, `'${label}' is not visible.`).toBeVisible();
    const before = this.page.url();
    await this.click(locator);
    await expect(this.page, `'${label}' did not navigate.`).not.toHaveURL(before);
    return this.page.url();
  }

  private async clickAndAssertNavigated(locator: Locator, label: string): Promise<string> {
    const destination = await this.captureNavigation(locator, label);
    await this.returnToOperationsHome();
    return destination;
  }

  /** Navigates back from a quick-action destination page and waits for the Operations Home welcome banner to reappear. */
  async returnToOperationsHome(): Promise<void> {
    await this.page.goBack();
    await expect(this.welcomeHeading).toBeVisible();
  }

  async captureVendorConfigNavigation(): Promise<string> {
    return this.captureNavigation(this.vendorConfigQuickAction, 'Vendor config quick action');
  }

  async captureNewTacticNavigation(): Promise<string> {
    return this.captureNavigation(this.newTacticQuickAction, 'New tactic quick action');
  }

  async captureReviewNowNavigation(): Promise<string> {
    return this.captureNavigation(this.reviewNowButton, 'Review now');
  }

  async captureAllAlertsNavigation(): Promise<string> {
    return this.captureNavigation(this.allAlertsButton, 'All alerts');
  }

  async captureActiveTacticsViewAllNavigation(): Promise<string> {
    return this.captureNavigation(this.viewAllButton, 'Active tactics View all');
  }

  async openNewTacticQuickActionAndReturn(): Promise<string> {
    return this.clickAndAssertNavigated(this.newTacticQuickAction, 'New tactic quick action');
  }

  async openVendorConfigQuickActionAndReturn(): Promise<string> {
    return this.clickAndAssertNavigated(this.vendorConfigQuickAction, 'Vendor config quick action');
  }

  // ----- Ingestion issues banner -----

  async isIngestionIssuesBannerVisible(): Promise<boolean> {
    return this.reviewNowButton.isVisible().catch(() => false);
  }

  /** Returns the numeric issue count parsed out of the banner text, e.g. "26" from "26 ingestion issues need review.". */
  async assertIngestionIssuesBanner(): Promise<string> {
    await expect(this.reviewNowButton, 'Review now shortcut is not visible.').toBeVisible();
    const bannerText = await this.page.locator('main').innerText();
    const match = bannerText.match(/(\d+)\s+ingestion issues?\s+need review/i);
    expect(match, 'Ingestion issues banner has no numeric issue count.').not.toBeNull();
    return match ? match[1] : '';
  }

  async openReviewNowAndReturn(): Promise<string> {
    return this.clickAndAssertNavigated(this.reviewNowButton, 'Review now');
  }

  // ----- "By Brand" widgets (Operations/Admin tier) -----

  private brandWidgetHeading(widget: BrandWidget): Locator {
    if (widget === 'Live Tactics by Brand') return this.liveTacticsHeading;
    if (widget === 'Recent Target Lists by Brand') return this.recentTargetListsHeading;
    return this.recentDataIngestionHeading;
  }

  async isBrandWidgetVisible(widget: BrandWidget): Promise<boolean> {
    return this.brandWidgetHeading(widget).isVisible().catch(() => false);
  }

  /** Waits out the widget's own loading skeleton, then returns each list entry's trimmed text. */
  async getBrandWidgetEntries(widget: BrandWidget): Promise<string[]> {
    const heading = this.brandWidgetHeading(widget);
    await expect(heading, `'${widget}' heading is not visible.`).toBeVisible();
    const list = heading.locator('xpath=following::ul[1]');
    await expect(async () => {
      const count = await list.locator('li').count();
      expect(count, `'${widget}' list has not loaded any entries.`).toBeGreaterThan(0);
      const text = (await list.innerText()).trim();
      expect(text.length, `'${widget}' list entries are still loading.`).toBeGreaterThan(0);
    }).toPass({ timeout: 30_000 });
    return (await list.locator('li').allTextContents()).map((text) => text.trim()).filter(Boolean);
  }

  /** Number of brand entries currently rendered in "Live Tactics by Brand" - drives an index-based loop over every brand, never a hardcoded list. */
  async getLiveTacticsBrandDialogCount(): Promise<number> {
    const brandButtons = this.liveTacticsHeading.locator('xpath=following::ul[1]//button');
    await expect(brandButtons.first(), 'No Live Tactics by Brand entries are visible.').toBeVisible();
    return brandButtons.count();
  }

  /**
   * Opens the Nth "Live Tactics by Brand" entry's drill-down dialog and closes it. The brand name
   * is read off the dialog's own heading (never hardcoded). `onOpen` runs while the dialog is
   * still open - e.g. so the caller can screenshot it - before this closes it.
   */
  async openLiveTacticsBrandDialogAndClose(
    index: number,
    onOpen?: (info: { brand: string; details: string[] }) => Promise<void>,
  ): Promise<{ brand: string; details: string[] }> {
    const brandButtons = this.liveTacticsHeading.locator('xpath=following::ul[1]//button');
    await this.click(brandButtons.nth(index));

    const dialog = this.page.getByRole('dialog');
    await expect(dialog, 'Brand drill-down dialog did not open.').toBeVisible();
    const brand = (await dialog.getByRole('heading').innerText()).trim();
    const details = (await dialog.getByRole('listitem').allTextContents()).map((text) => text.trim()).filter(Boolean);
    expect(details.length, 'Brand drill-down dialog has no status breakdown.').toBeGreaterThan(0);

    if (onOpen) await onOpen({ brand, details });

    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog, 'Brand drill-down dialog did not close.').toBeHidden();
    return { brand, details };
  }

  /** Clicks the first brand entry in "Live Tactics by Brand" and verifies its drill-down dialog. */
  async openFirstLiveTacticsBrandDialogAndClose(): Promise<{ brand: string; details: string[] }> {
    return this.openLiveTacticsBrandDialogAndClose(0);
  }

  private static readonly RECORD_DATE_PATTERN = /[A-Z][a-z]{2}\s+\d{1,2},\s+\d{4}/;

  /**
   * Opens the "+N more" dialog for a Recent Target Lists / Recent Data Ingestion widget, leaving
   * it open (for the caller to screenshot), and returns each row's brand name and date - both
   * read dynamically off the dialog (the brand from its own bold "primary" label element, never
   * hardcoded), in on-screen order - verifying that order is most-recent-first by date.
   */
  async openBrandWidgetMoreDialog(
    widget: Exclude<BrandWidget, 'Live Tactics by Brand'>,
  ): Promise<{ brands: string[]; dates: string[]; items: string[] }> {
    const heading = this.brandWidgetHeading(widget);
    await expect(heading, `'${widget}' heading is not visible.`).toBeVisible();
    const moreButton = heading.locator('xpath=following::button[contains(., "more")][1]');
    await expect(moreButton, `'${widget}' has no "+N more" control.`).toBeVisible();
    await this.click(moreButton);

    const dialog = this.page.getByRole('dialog');
    await expect(dialog, `'${widget}' dialog did not open.`).toBeVisible();
    const listItems = dialog.getByRole('listitem');
    const itemCount = await listItems.count();
    expect(itemCount, `'${widget}' dialog has no list items.`).toBeGreaterThan(0);

    const items = (await listItems.allTextContents()).map((text) => text.trim()).filter(Boolean);

    const brands: string[] = [];
    for (let i = 0; i < itemCount; i++) {
      // The brand name is the item's own bold "primary" label, distinct from the sublabel
      // (indication, or "by <vendor>") beneath it - read via that element rather than splitting
      // the item's full text, since it's the row's actual identifying element, not a text-format assumption.
      const brand = (await listItems.nth(i).locator('.font-semibold.text-primary').first().innerText()).trim();
      expect(brand.length, `'${widget}' dialog item ${i} has no recognizable brand name.`).toBeGreaterThan(0);
      brands.push(brand);
    }

    const dates = items.map((text) => {
      const match = text.match(OperationHomePage.RECORD_DATE_PATTERN);
      expect(match, `'${widget}' dialog item '${text}' has no recognizable date.`).not.toBeNull();
      return match![0];
    });
    const sortedDescending = [...dates].sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
    expect(dates, `'${widget}' dialog items are not sorted by most recent date.`).toEqual(sortedDescending);

    return { brands, dates, items };
  }

  /** Clicks "View all" inside the currently open brand-widget dialog and returns the destination URL - a one-way trip to the list page, so it doesn't navigate back on its own. */
  async clickBrandWidgetDialogViewAllAndCapture(): Promise<string> {
    const dialog = this.page.getByRole('dialog');
    const before = this.page.url();
    await dialog.getByRole('button', { name: 'View all', exact: true }).click();
    await expect(this.page, '"View all" did not navigate.').not.toHaveURL(before);
    return this.page.url();
  }

  /** Clicks the "+N more" control on a Recent Target Lists / Recent Data Ingestion widget and verifies its full-list dialog. */
  async openBrandWidgetMoreDialogAndClose(widget: Exclude<BrandWidget, 'Live Tactics by Brand'>): Promise<{ total: string; items: string[] }> {
    const heading = this.brandWidgetHeading(widget);
    await expect(heading, `'${widget}' heading is not visible.`).toBeVisible();
    const moreButton = heading.locator('xpath=following::button[contains(., "more")][1]');
    await expect(moreButton, `'${widget}' has no "+N more" control.`).toBeVisible();
    await this.click(moreButton);

    const dialog = this.page.getByRole('dialog');
    await expect(dialog, `'${widget}' dialog did not open.`).toBeVisible();
    const total = (await dialog.locator('p').first().innerText()).trim();
    const items = (await dialog.getByRole('listitem').allTextContents()).map((text) => text.trim()).filter(Boolean);
    expect(items.length, `'${widget}' dialog has no list items.`).toBeGreaterThan(0);

    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog, `'${widget}' dialog did not close.`).toBeHidden();
    return { total, items };
  }

  // ----- End-to-end pipeline (always available) -----

  private pipelineStageButton(stage: string): Locator {
    return this.page.getByRole('button', { name: new RegExp(`^${stage}\\s+\\d`) });
  }

  /** The End-to-end pipeline section has no permission gating - every role sees it. */
  async assertPipelineVisible(): Promise<void> {
    await expect(this.pipelineHeading, 'End-to-end pipeline heading is not visible.').toBeVisible();
  }

  /** {stage label: {value, sublabel}} for every End-to-end pipeline stage button, e.g. {"Tactics": {value:"179", sublabel:"live · Define"}, ...}. */
  async getPipelineValues(): Promise<Record<string, { value: string; sublabel: string }>> {
    await expect(this.pipelineHeading, 'End-to-end pipeline heading is not visible.').toBeVisible();
    const values: Record<string, { value: string; sublabel: string }> = {};
    for (const stage of PIPELINE_STAGES) {
      const button = this.pipelineStageButton(stage);
      await expect(button, `Pipeline stage '${stage}' is not visible.`).toBeVisible();
      const lines = (await button.innerText()).split('\n').map((line) => line.trim()).filter(Boolean);
      const value = (lines[1] ?? '').replace(/,/g, '');
      expect(/^\d+$/.test(value), `Pipeline stage '${stage}' has no numeric value.`).toBe(true);
      values[stage] = { value, sublabel: lines[2] ?? '' };
    }
    return values;
  }

  // ----- Needs attention (Operations/Admin tier) -----

  async isNeedsAttentionVisible(): Promise<boolean> {
    return this.needsAttentionHeading.isVisible().catch(() => false);
  }

  async assertNeedsAttentionPanel(): Promise<string> {
    await expect(this.needsAttentionHeading, 'Needs attention heading is not visible.').toBeVisible();
    const subtitle = (await this.needsAttentionHeading.locator('xpath=following-sibling::p[1]').innerText()).trim();
    expect(/\d+/.test(subtitle), 'Needs attention subtitle has no numeric item count.').toBe(true);
    const reviewButtons = this.needsAttentionHeading.locator('xpath=following::ul[1]//button[normalize-space()="Review"]');
    expect(await reviewButtons.count(), 'Needs attention list has no Review actions.').toBeGreaterThan(0);
    return subtitle;
  }

  async openAllAlertsAndReturn(): Promise<string> {
    return this.clickAndAssertNavigated(this.allAlertsButton, 'All alerts');
  }

  async openFirstAlertReviewAndReturn(): Promise<string> {
    const button = this.needsAttentionHeading.locator('xpath=following::ul[1]//button[normalize-space()="Review"]').first();
    return this.clickAndAssertNavigated(button, 'Alert Review action');
  }

  // ----- Active tactics (always available) -----

  async assertActiveTacticsTable(): Promise<{ subtitle: string; headers: string[]; rowCount: number }> {
    await expect(this.activeTacticsHeading, 'Active tactics heading is not visible.').toBeVisible();
    const subtitle = (await this.activeTacticsHeading.locator('xpath=following-sibling::p[1]').innerText()).trim();
    expect(/\d+/.test(subtitle), 'Active tactics subtitle has no numeric count.').toBe(true);

    const table = this.activeTacticsHeading.locator('xpath=following::table[1]');
    await expect(table, 'Active tactics table is not visible.').toBeVisible();
    const headers = (await table.locator('thead th').allTextContents()).map((text) => text.trim()).filter(Boolean);
    const rowCount = await table.locator('tbody tr').count();
    expect(headers.length, 'Active tactics table has no headers.').toBeGreaterThan(0);
    expect(rowCount, 'Active tactics table has no data rows.').toBeGreaterThan(0);
    return { subtitle, headers, rowCount };
  }

  async openActiveTacticsViewAllAndReturn(): Promise<string> {
    return this.clickAndAssertNavigated(this.viewAllButton, 'Active tactics View all');
  }

  // ----- Admin overview (Admin tier only) -----

  async isAdminOverviewVisible(): Promise<boolean> {
    return this.adminOverviewHeading.isVisible().catch(() => false);
  }

  /** The Admin overview section header - Admin tier only. */
  async assertAdminOverviewVisible(): Promise<void> {
    await expect(this.adminOverviewHeading, 'Admin overview heading is not visible.').toBeVisible();
  }

  async assertAdminOverview(): Promise<string[]> {
    await expect(this.adminOverviewHeading, 'Admin overview heading is not visible.').toBeVisible();
    for (const panel of ADMIN_OVERVIEW_PANELS) {
      await expect(this.page.getByText(panel, { exact: true }).first(), `Admin overview panel '${panel}' is not visible.`).toBeVisible();
    }
    const mainText = await this.page.locator('main').innerText();
    expect(/\d+\s*users?/i.test(mainText), 'Admin overview has no numeric user count.').toBe(true);
    expect(/\d+\s*configured/i.test(mainText), 'Admin overview has no numeric storage-source count.').toBe(true);
    expect(/\d+\s*vendors?/i.test(mainText), 'Admin overview has no numeric vendor count.').toBe(true);
    return [...ADMIN_OVERVIEW_PANELS];
  }

  // ----- Header: notification bell (Operations/Admin tier) -----

  async isNotificationBellVisible(): Promise<boolean> {
    return this.notificationButton.isVisible().catch(() => false);
  }

  /** Opens the notification panel and leaves it open, for the caller to screenshot before closing it via `closeNotificationPanel()`. */
  async openNotificationPanel(): Promise<void> {
    await expect(this.notificationButton, 'Notification bell is not visible.').toBeVisible();
    await this.click(this.notificationButton);
    await expect(this.page.getByRole('button', { name: 'Mark read', exact: true }), 'Notification panel did not open.').toBeVisible();
  }

  async closeNotificationPanel(): Promise<void> {
    const markRead = this.page.getByRole('button', { name: 'Mark read', exact: true });
    await this.click(this.notificationButton);
    await expect(markRead, 'Notification panel did not close.').toBeHidden();
  }

  async openNotificationPanelAndClose(): Promise<void> {
    await this.openNotificationPanel();
    await this.closeNotificationPanel();
  }

  // ----- Header: profile menu (always available) -----

  /** Opens the account menu and returns the header's full text (email + role + Log out), leaving the panel open for the caller to screenshot before closing it via `closeProfileMenu()`. */
  async openProfileMenu(): Promise<string> {
    await this.click(this.profileMenuButton);
    const logout = this.page.getByRole('button', { name: 'Log out', exact: true });
    await expect(logout, 'Profile menu did not open.').toBeVisible();
    return (await this.page.getByRole('banner').innerText()).trim();
  }

  async closeProfileMenu(): Promise<void> {
    const logout = this.page.getByRole('button', { name: 'Log out', exact: true });
    await this.click(this.profileMenuButton);
    await expect(logout, 'Profile menu did not close.').toBeHidden();
  }

  /** Opens the account menu and returns the header's full text (email + role + Log out), so the caller can assert on it without logging out. */
  async openProfileMenuAndClose(): Promise<string> {
    const panelText = await this.openProfileMenu();
    await this.closeProfileMenu();
    return panelText;
  }
}
