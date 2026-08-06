import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Generic interactions shared by every page object.
 */
export class BasePage {
  // The header's light/dark theme toggle — part of the app shell rendered on every
  // authenticated page, so it lives here instead of on any one page object.
  protected readonly darkModeToggle: Locator;

  // Header notifications bell — gated by the "Notifications Bell (header)" row in Roles &
  // Permissions, so it can disappear entirely for a role that permission is revoked for.
  private readonly notificationsButton: Locator;

  // Header account menu (avatar) and its "Log out" entry — also part of the app shell.
  private readonly accountMenuButton: Locator;
  private readonly logoutButton: Locator;

  // The left sidebar - also part of the app shell, rendered on every authenticated page.
  private readonly sidebarNav: Locator;

  // Sidebar's own Collapse/Expand toggle at the bottom - same button throughout, its title/icon
  // just swap depending on the sidebar's current state.
  private readonly sidebarCollapseToggle: Locator;
  private readonly firstSidebarLinkLabel: Locator;
  // Every sidebar nav link "panel" (icon + label container) - collapsing only hides the text
  // label span, not the link itself, so these should stay visible whether the sidebar is
  // collapsed or expanded.
  private readonly sidebarNavLinks: Locator;

  // Real browser console "error"-level messages, collected from page-object construction onward
  // - lets a test assert none were logged during whatever it just did, without a separate
  // opt-in/start step.
  private readonly consoleErrorMessages: string[] = [];

  constructor(protected readonly page: Page) {
    this.darkModeToggle = page.getByRole('button', { name: 'Toggle theme' });
    this.notificationsButton = page.getByRole('button', { name: 'Notifications' });
    this.accountMenuButton = page.getByRole('button', { name: 'Account menu' });
    this.logoutButton = page.getByRole('button', { name: 'Log out', exact: true });
    this.sidebarNav = page.locator('nav').first();
    this.sidebarCollapseToggle = page.getByTitle(/^(Collapse|Expand) sidebar$/);
    this.firstSidebarLinkLabel = this.sidebarNav.locator('a span.whitespace-nowrap').first();
    this.sidebarNavLinks = this.sidebarNav.locator('a[title]');

    this.page.on('console', (message) => {
      if (message.type() === 'error') this.consoleErrorMessages.push(message.text());
    });
  }

  async goto(path: string): Promise<void> {
    await this.page.goto(path);
  }

  async fill(locator: Locator, value: string): Promise<void> {
    await locator.fill(value);
  }

  async click(locator: Locator): Promise<void> {
    await locator.click();
  }

  async hover(locator: Locator): Promise<void> {
    await locator.hover();
  }

  /** Draws a green outline around an element, for annotating report screenshots. */
  async highlight(locator: Locator): Promise<void> {
    await locator.evaluate((el) => {
      (el as HTMLElement).style.outline = '3px solid #22c55e';
      (el as HTMLElement).style.outlineOffset = '2px';
    });
  }

  async clearHighlight(locator: Locator): Promise<void> {
    await locator.evaluate((el) => {
      (el as HTMLElement).style.outline = '';
      (el as HTMLElement).style.outlineOffset = '';
    });
  }

  async screenshot(): Promise<Buffer> {
    return this.page.screenshot({ fullPage: true });
  }

  // ----- Header: dark/light mode toggle -----

  async assertDarkModeToggleVisible(): Promise<void> {
    await expect(this.darkModeToggle).toBeVisible();
    await expect(this.darkModeToggle).toBeEnabled();
  }

  /**
   * Clicks the theme toggle and verifies it actually switched: `<html>` gains/loses the "dark"
   * class and the button's title swaps between "Switch to dark mode" / "Switch to light mode".
   * Reads the state beforehand so this works correctly regardless of which theme is active.
   */
  async toggleDarkModeAndVerify(): Promise<void> {
    const html = this.page.locator('html');
    const wasDark = await html.evaluate((el) => el.classList.contains('dark'));

    await this.click(this.darkModeToggle);

    if (wasDark) {
      await expect(html).not.toHaveClass(/dark/);
      await expect(this.darkModeToggle).toHaveAttribute('title', 'Switch to dark mode');
    } else {
      await expect(html).toHaveClass(/dark/);
      await expect(this.darkModeToggle).toHaveAttribute('title', 'Switch to light mode');
    }
  }

  // ----- Header: notifications bell -----

  async assertNotificationsBellVisible(): Promise<void> {
    await expect(this.notificationsButton).toBeVisible();
  }

  /** Confirms the bell is gone from the header entirely - not merely obscured - since revoking
   * the "Notifications Bell (header)" permission removes it from the DOM rather than just
   * hiding it visually. */
  async assertNotificationsBellHidden(): Promise<void> {
    await expect(this.notificationsButton).toBeHidden();
  }

  // ----- Header: account menu / logout -----

  /** Opens the account menu (avatar button) and clicks "Log out", landing back on /login. */
  async logout(): Promise<void> {
    await this.click(this.accountMenuButton);
    await this.click(this.logoutButton);
    await expect(this.page).toHaveURL(/\/login/);
  }

  /** Verifies a sidebar module link (e.g. "Tactics", "Vendor Config") is available - used to
   * confirm a role's permitted module list. */
  async assertSidebarLinkVisible(name: string): Promise<void> {
    await expect(
      this.page.getByRole('link', { name, exact: true }),
      `Sidebar link '${name}' should be available to this role.`,
    ).toBeVisible();
  }

  /** Confirms a sidebar module link is not rendered at all for a role that shouldn't have it - not
   * merely hidden, but absent from the DOM. */
  async assertSidebarLinkNotPresent(name: string): Promise<void> {
    await expect(
      this.page.getByRole('link', { name, exact: true }),
      `Sidebar link '${name}' should NOT be available to this role.`,
    ).toHaveCount(0);
  }

  // ----- Application-level error detection -----

  /** Crash/load-failure wording that should never appear on a healthy page. Deliberately narrow so
   * it never matches a page's own legitimate domain content (e.g. the Error Report's "Ingestion
   * failed" rows, or the Data Ingestion "Failed / quarantined" card). */
  private static readonly APP_ERROR_PATTERN =
    /(something went wrong|unexpected error|an error occurred|application error|failed to load|unable to load|failed to fetch|unable to fetch|internal server error|bad gateway|not found - 404)/i;

  /** Confirms the main content area shows none of this app's known crash/load-failure messages. */
  async assertNoApplicationError(pageLabel: string): Promise<void> {
    await expect(
      this.page.locator('main').getByText(BasePage.APP_ERROR_PATTERN),
      `'${pageLabel}' displayed an unexpected application error.`,
    ).toHaveCount(0);
  }

  // ----- Browser console error detection -----

  /** Discards any console errors collected so far - call right before the interactions a test
   * wants to verify produce none, so an unrelated error from earlier navigation/login isn't
   * attributed to them. */
  clearConsoleErrors(): void {
    this.consoleErrorMessages.length = 0;
  }

  /** Confirms no real browser console "error"-level message has been logged since construction
   * (or since {@link clearConsoleErrors} was last called). */
  assertNoConsoleErrors(pageLabel: string): void {
    expect(
      this.consoleErrorMessages,
      `'${pageLabel}' logged unexpected browser console error(s):\n${this.consoleErrorMessages.join('\n')}`,
    ).toEqual([]);
  }

  // ----- Sidebar navigation -----

  /**
   * Every sidebar section label and nav link title, in the order they're rendered - e.g.
   * ['Overview', 'Operations Home', 'Campaigns', 'Vendor Onboarding Form', ...]. Each link's
   * name is read from its `title` attribute rather than its rendered text, since the visible
   * label sits in its own `<span>` alongside an icon `<span>` within the link.
   */
  async getSidebarNavItems(): Promise<string[]> {
    await expect(this.sidebarNav, 'Sidebar navigation did not render.').toBeVisible();

    return this.sidebarNav.evaluate((nav) => {
      const items: string[] = [];
      nav.querySelectorAll(':scope > div').forEach((section) => {
        const sectionLabel = section.querySelector(':scope > div')?.textContent?.trim();
        if (sectionLabel) items.push(sectionLabel);

        section.querySelectorAll('a[title]').forEach((link) => {
          const title = link.getAttribute('title')?.trim();
          if (title) items.push(title);
        });
      });
      return items;
    });
  }

  // ----- Sidebar collapse/expand -----

  async getSidebarWidth(): Promise<number> {
    return this.sidebarNav.evaluate((element) => element.getBoundingClientRect().width);
  }

  /** Clicks the sidebar's Collapse/Expand toggle - same button both ways, its title/icon swap depending on the current state. */
  async toggleSidebarCollapse(): Promise<void> {
    await expect(this.sidebarCollapseToggle, 'Sidebar Collapse/Expand toggle is not visible.').toBeVisible();
    await this.click(this.sidebarCollapseToggle);
  }

  /** Verifies the sidebar is now collapsed: narrower than before, link labels hidden, the toggle now offers to expand it, and every nav link panel is still visible (icon-only). */
  async assertSidebarCollapsed(widthBeforeCollapse: number): Promise<void> {
    await expect(this.sidebarCollapseToggle, 'Sidebar toggle did not switch to "Expand sidebar" after collapsing.').toHaveAttribute(
      'title',
      'Expand sidebar',
    );
    await expect(this.firstSidebarLinkLabel, 'Sidebar nav link labels are still visible after collapsing.').toBeHidden();
    await expect
      .poll(() => this.getSidebarWidth(), { timeout: 5_000 })
      .toBeLessThan(widthBeforeCollapse);
    await this.assertSidebarPanelsVisible('Sidebar nav panel is not visible after collapsing.');
  }

  /** Verifies the sidebar is back to expanded: original width restored, link labels visible again, the toggle now offers to collapse it, and every nav link panel is still visible. */
  async assertSidebarExpanded(expectedWidth: number): Promise<void> {
    await expect(this.sidebarCollapseToggle, 'Sidebar toggle did not switch back to "Collapse sidebar" after expanding.').toHaveAttribute(
      'title',
      'Collapse sidebar',
    );
    await expect(this.firstSidebarLinkLabel, 'Sidebar nav link labels are not visible after expanding.').toBeVisible();
    await expect
      .poll(() => this.getSidebarWidth(), { timeout: 5_000 })
      .toBe(expectedWidth);
    await this.assertSidebarPanelsVisible('Sidebar nav panel is not visible after expanding.');
  }

  /** Verifies every sidebar nav link panel (icon + label container) is visible - true in both the collapsed (icon-only) and expanded state, since collapsing only hides the text label span, never the link itself. */
  private async assertSidebarPanelsVisible(message: string): Promise<void> {
    const count = await this.sidebarNavLinks.count();
    expect(count, 'Sidebar has no nav link panels to verify.').toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      await expect(this.sidebarNavLinks.nth(i), message).toBeVisible();
    }
  }
}
