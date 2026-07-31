import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

export type UserRole = 'Admin' | 'Operations' | 'Business';

export interface UserFormFields {
  username?: string;
  password?: string;
}

/** The Add/Edit User form's Role picker, in on-screen order - single-select
 * (radio-style), unlike the old multi-select dashboard-access cards. */
export const EXPECTED_ROLE_OPTIONS: UserRole[] = ['Admin', 'Operations', 'Business'];

/** "Business" is the default role assigned to a brand-new user. */
export const DEFAULT_ROLE: UserRole = 'Business';

/**
 * Locators and flows for the Users screen: the user table, search, and the
 * Add/Edit User modal's fields and Role picker.
 *
 * Scoped to what the Smoke suite exercises (table load, search, viewing an
 * existing user's Edit form, and the Add User form's fields/Role picker) -
 * it never saves an Add/Edit, so no create/update/delete flows live here.
 */
export class UserPage extends BasePage {
  private readonly usersNavLink: Locator;
  private readonly pageHeading: Locator;
  private readonly addUserButton: Locator;
  private readonly searchInput: Locator;

  private readonly tableBody: Locator;
  private readonly tableRows: Locator;

  private readonly modal: Locator;
  private readonly usernameInput: Locator;
  private readonly passwordInput: Locator;

  constructor(page: Page) {
    super(page);
    this.usersNavLink = page.getByRole('link', { name: 'Users', exact: true });
    this.pageHeading = page.getByRole('heading', { name: 'Users', exact: true });
    this.addUserButton = page.getByRole('button', { name: 'Add User' });
    this.searchInput = page.getByPlaceholder(/Search users by name or role/i);

    this.tableBody = page.locator('table tbody');
    this.tableRows = this.tableBody.locator('tr');

    this.modal = page.locator('.fixed.inset-0.z-50');
    this.usernameInput = this.modal.getByPlaceholder('e.g. john.doe');
    this.passwordInput = this.modal.locator('input[type="password"]');
  }

  async goto(): Promise<void> {
    await this.click(this.usersNavLink);
    await expect(this.pageHeading).toBeVisible();
    await this.waitForTableDataLoaded();
  }

  /**
   * Waits for the table's real data to replace its loading-skeleton rows. Skeleton rows are
   * `<tr>` elements too (and therefore already "visible"), but render with no text at all, so
   * checking that the first row is non-empty is a direct, reliable signal of real data on screen.
   */
  async waitForTableDataLoaded(): Promise<void> {
    await expect(this.tableRows.first()).not.toBeEmpty({ timeout: 20_000 });
  }

  // ----- Row helpers -----

  private row(username: string): Locator {
    return this.page.locator('tr', { hasText: username });
  }

  private roleOptionInModal(role: UserRole): Locator {
    return this.modal.getByRole('button', { name: role, exact: true });
  }

  async assertUserRowVisible(username: string): Promise<void> {
    await expect(this.row(username)).toBeVisible();
  }

  async getTableUserCount(): Promise<number> {
    return this.tableRows.count();
  }

  /**
   * Every username currently rendered in the table's User column, in row order. Scoped to the
   * `.truncate` email span specifically - the cell also renders an avatar-initials badge, an
   * optional "You" badge, and an "ID #N" caption, which would otherwise get concatenated into
   * the same string.
   */
  async getTableUsernames(): Promise<string[]> {
    const raw = await this.tableRows.locator('td:nth-child(1) span.truncate').allTextContents();
    return raw.map((text) => text.trim()).filter((text) => text.length > 0);
  }

  // ----- Search -----

  async searchUsers(term: string): Promise<void> {
    await this.fill(this.searchInput, term);
  }

  /** Clears the search box via real key events - this app's search box only reacts to real key
   * events, not the value removal `.fill('')` does. */
  async clearSearch(): Promise<void> {
    await this.searchInput.press('Control+A');
    await this.searchInput.press('Delete');
  }

  /** Retries until the (debounced) filter settles and every rendered row matches the search term. */
  async assertSearchResultsMatch(term: string): Promise<void> {
    const lowerTerm = term.toLowerCase();
    await expect(async () => {
      const rowTexts = await this.tableRows.allTextContents();
      expect(rowTexts.length).toBeGreaterThan(0);
      for (const rowText of rowTexts) {
        expect(rowText.toLowerCase()).toContain(lowerTerm);
      }
    }).toPass();
  }

  // ----- Add/Edit User modal -----

  async openAddUserModal(): Promise<void> {
    await this.click(this.addUserButton);
    await expect(this.modal).toBeVisible();
  }

  async openEditUserModal(username: string): Promise<void> {
    await this.click(this.row(username).getByRole('button', { name: 'Edit' }));
    await expect(this.modal).toBeVisible();
  }

  /** The modal's full inner text, for confirming which mode ("Edit — <user>" vs. "Add New User")
   * is actually showing. */
  async getModalText(): Promise<string> {
    return this.modal.innerText();
  }

  /** Username is only editable in the Add modal; the Edit modal disables it. */
  async fillUserForm(details: UserFormFields): Promise<void> {
    if (details.username) {
      await this.fill(this.usernameInput, details.username);
    }
    if (details.password) {
      await this.fill(this.passwordInput, details.password);
    }
  }

  async getUsernameFieldValue(): Promise<string> {
    return this.usernameInput.inputValue();
  }

  async getPasswordFieldValue(): Promise<string> {
    return this.passwordInput.inputValue();
  }

  async getPasswordFieldType(): Promise<string | null> {
    return this.passwordInput.getAttribute('type');
  }

  /** Exact token match matters - an *unselected* button's class list includes "hover:border-strong",
   * which contains "border-strong" as a plain substring and would false-positive with `.includes()`
   * on the raw class string. */
  async isRoleOptionSelected(role: UserRole): Promise<boolean> {
    const classAttr = await this.roleOptionInModal(role).getAttribute('class');
    const classes = (classAttr ?? '').split(/\s+/);
    return classes.includes('border-strong') || classes.includes('border-transparent');
  }

  async selectRoleOption(role: UserRole): Promise<void> {
    await this.click(this.roleOptionInModal(role));
  }

  async cancelUserForm(): Promise<void> {
    await this.click(this.modal.getByRole('button', { name: 'Cancel', exact: true }));
    await expect(this.modal).toBeHidden();
  }
}
