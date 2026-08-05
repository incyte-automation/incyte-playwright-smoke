import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

/**
 * Locators and login/logout flows for the Incyte Dashboard login screen.
 */
export class LoginPage extends BasePage {
  private readonly usernameInput: Locator;
  private readonly passwordInput: Locator;
  private readonly signInButton: Locator;

  constructor(page: Page) {
    super(page);
    this.usernameInput = page.locator('input[name="username"]');
    this.passwordInput = page.locator('input[name="password"]');
    this.signInButton = page.getByRole('button', { name: 'Sign in' });
  }

  async goto(): Promise<void> {
    await super.goto('/login');
  }

  /** Highlights the whole login form (username, password, sign-in button). */
  async highlightLoginForm(): Promise<void> {
    await this.highlight(this.usernameInput);
    await this.highlight(this.passwordInput);
    await this.highlight(this.signInButton);
  }

  /** Highlights just the credential fields, once they've been filled in. */
  async highlightCredentialFields(): Promise<void> {
    await this.highlight(this.usernameInput);
    await this.highlight(this.passwordInput);
  }

  async clearHighlights(): Promise<void> {
    await this.clearHighlight(this.usernameInput);
    await this.clearHighlight(this.passwordInput);
    await this.clearHighlight(this.signInButton);
  }

  async login(username: string, password: string): Promise<void> {
    await this.fill(this.usernameInput, username);
    await this.fill(this.passwordInput, password);
  }

  async submit(): Promise<void> {
    await this.click(this.signInButton);
  }

  async assertLoginSuccess(): Promise<void> {
    // Successful login navigates away from the /login page. The sign-in click triggers a real
    // network round trip that can occasionally take longer than the default 5s assertion
    // timeout under a slow/cold-starting backend, so give the redirect real room rather than
    // failing on transient latency that has nothing to do with whether login actually worked.
    await expect(this.page).not.toHaveURL(/\/login/, { timeout: 30_000 });
    // The login page's own subtitle also contains "Welcome back", so a URL check alone would
    // false-positive on a redirect that isn't actually the dashboard — confirm the dashboard
    // shell itself rendered by checking for the sidebar nav link specifically.
    await expect(this.page.getByRole('link', { name: 'Operations Home', exact: true })).toBeVisible({ timeout: 30_000 });
  }
}
