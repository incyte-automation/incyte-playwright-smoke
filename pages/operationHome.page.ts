import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

/** The 3 stat tiles at the top of Operations Home, in on-screen order. */
export const DASHBOARD_CARDS = ['Live Tactics', 'Ingestion Issues', 'Files Ingested Today'] as const;

/** The 6 stage buttons in the "End-to-end pipeline" section, left to right. */
export const PIPELINE_STAGES = ['Tactics', 'Target Lists', 'Send', 'Monitor', 'Ingest', 'Report'] as const;

/** Escapes regex metacharacters so an arbitrary section/widget label (e.g. "End-to-end pipeline")
 * can be matched as a literal, exact string via RegExp. */
function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Locators and flows for the Operation Home dashboard: stat cards, the
 * End-to-end pipeline section, its "Needs attention"/"Active tactics" panels,
 * and the "Review now"/"View all" navigation shortcuts.
 */
export class OperationHomePage extends BasePage {
  private readonly welcomeHeading: Locator;
  private readonly cardGrid: Locator;
  private readonly pipelineHeading: Locator;
  private readonly reviewNowButton: Locator;
  private readonly viewAllButton: Locator;
  private readonly operationsHomeNavLink: Locator;
  private readonly ingestMonitorHeading: Locator;
  private readonly tacticsHeading: Locator;
  private readonly activeTacticsHeading: Locator;

  constructor(page: Page) {
    super(page);
    this.welcomeHeading = page.getByRole('heading', { name: /^Welcome back,/ });
    this.cardGrid = page.locator('xpath=//div[contains(@class,"grid") and contains(@class,"lg:grid-cols-3")]');
    this.pipelineHeading = page.getByRole('heading', { name: 'End-to-end pipeline', exact: true });
    this.reviewNowButton = page.getByRole('button', { name: 'Review now', exact: true });
    this.viewAllButton = page.getByRole('button', { name: 'View all', exact: true });
    this.operationsHomeNavLink = page.getByRole('link', { name: 'Operations Home', exact: true });
    this.ingestMonitorHeading = page.getByRole('heading', { name: 'Ingest Monitor', exact: true });
    this.tacticsHeading = page.getByRole('heading', { name: 'Tactics', exact: true });
    this.activeTacticsHeading = page.getByRole('heading', { name: 'Active tactics', exact: true });
  }

  async goto(): Promise<void> {
    await super.goto('/');
    await expect(this.welcomeHeading).toBeVisible();
    // Dashboard cards render a placeholder (a loading shimmer for summary cards, a literal "0"
    // for pipeline cards) until their data fetch resolves — network idle reliably lands after
    // that initial fetch completes, so field labels are always fully rendered by the time we read them.
    await this.page.waitForLoadState('networkidle');
  }

  /** Every stat tile's rendered text, so any card beyond the 3 known ones still shows up instead of being silently ignored. */
  async getAllCardTexts(): Promise<string[]> {
    const cards = this.cardGrid.locator('> div');
    const count = await cards.count();
    const texts: string[] = [];
    for (let i = 0; i < count; i++) {
      texts.push((await cards.nth(i).innerText()).trim().replace(/\n/g, ' · '));
    }
    return texts;
  }

  private statCardValueLocator(label: string): Locator {
    return this.page.locator(`xpath=//div[normalize-space()='${label}']/following-sibling::div[1]`);
  }

  async getStatCardValue(label: string): Promise<string> {
    return ((await this.statCardValueLocator(label).textContent()) ?? '').trim();
  }

  /** Stat cards render as skeletons before their real numbers arrive — some query a slower data
   * source than others, so each card is waited on individually instead of a single flat delay. */
  async waitForStatCardNumeric(label: string): Promise<void> {
    await expect(async () => {
      const value = (await this.getStatCardValue(label)).replace(/,/g, '');
      expect(value).toMatch(/^\d+$/);
    }).toPass({ timeout: 60_000 });
  }

  /** The one-line subtitle under a panel's heading (e.g. '3 items', '179 live'). */
  async getPanelSubtitle(heading: string): Promise<string> {
    const subtitle = this.page.getByRole('heading', { name: heading, exact: true }).locator('xpath=following-sibling::p[1]');
    return ((await subtitle.textContent()) ?? '').trim();
  }

  /** {stage label: {value, sublabel}} for every End-to-end pipeline stage button, e.g. {"Tactics": {value:"179", sublabel:"live . Define"}, ...}. */
  async getPipelineValues(): Promise<Record<string, { value: string; sublabel: string }>> {
    const card = this.pipelineHeading.locator('xpath=ancestor::div[contains(@class,"bg-surface")][1]');
    const buttons = card.locator('button');
    const count = await buttons.count();

    const values: Record<string, { value: string; sublabel: string }> = {};
    for (let i = 0; i < count; i++) {
      const text = (await buttons.nth(i).innerText()).trim();
      const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
      if (lines.length >= 2) {
        values[lines[0]] = { value: lines[1], sublabel: lines[2] ?? '' };
      }
    }
    return values;
  }

  /** Clicks "Review now" and verifies it navigates to the Data Ingestion page. */
  async clickReviewNowAndAssertNavigation(): Promise<void> {
    await this.click(this.reviewNowButton);
    await expect(this.ingestMonitorHeading).toBeVisible();
    await expect(this.page).toHaveURL(/\/media-internalization\/ingest-monitor/);
  }

  /** Clicks the "Operations Home" sidebar link and waits for the dashboard shell to reload. */
  async returnHome(): Promise<void> {
    await this.click(this.operationsHomeNavLink);
    await expect(this.activeTacticsHeading).toBeVisible();
  }

  /** Clicks "View all" and verifies it navigates to the Tactics page. */
  async clickViewAllAndAssertNavigation(): Promise<void> {
    await this.click(this.viewAllButton);
    await expect(this.tacticsHeading).toBeVisible();
    await expect(this.page).toHaveURL(/\/media-internalization\/tactics/);
  }

  /**
   * Matches an element whose entire text is the given dashboard section or Admin Overview widget
   * label, case-insensitively - the app renders several of these in sentence case ("End-to-end
   * pipeline", "Admin overview", "Users & roles", ...), so this verifies the label itself rather
   * than its typographic casing. Scoped to `<main>` and anchored so the sidebar's similarly-named
   * nav link ("Vendor Onboarding Form") is never mistaken for the "Vendor Onboarding" admin widget.
   */
  private homeSectionLocator(label: string): Locator {
    const pattern = new RegExp(`^\\s*${escapeForRegExp(label)}\\s*$`, 'i');
    return this.page.locator('main').getByText(pattern);
  }

  async assertHomeSectionVisible(label: string): Promise<void> {
    await expect(this.homeSectionLocator(label).first(), `Home section '${label}' is not displayed.`).toBeVisible();
  }

  /** Confirms a section/widget is absent for a role that shouldn't see it. */
  async assertHomeSectionNotPresent(label: string): Promise<void> {
    await expect(this.homeSectionLocator(label), `Home section '${label}' should not be visible for this role.`).toHaveCount(0);
  }

  /** Scrolls to and verifies the Admin Overview section - visible only for the Admin role. */
  async assertAdminOverviewVisible(): Promise<void> {
    const adminOverview = this.homeSectionLocator('Admin Overview').first();
    await adminOverview.scrollIntoViewIfNeeded();
    await expect(adminOverview, "The 'Admin Overview' section is not displayed.").toBeVisible();
  }
}
