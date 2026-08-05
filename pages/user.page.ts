import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

export type UserRole = 'Admin' | 'Operations' | 'Business';

export interface UserFormFields {
  username?: string;
  password?: string;
}

/** The Add/Edit User form's Role picker, in on-screen order - single-select
 * (radio-style), unlike an old multi-select dashboard-access card layout. */
export const EXPECTED_ROLE_OPTIONS: UserRole[] = ['Admin', 'Operations', 'Business'];

/** "Business" is the default role assigned to a brand-new user. */
export const DEFAULT_ROLE: UserRole = 'Business';

/** Column order exactly as rendered by the Users table header. */
export const EXPECTED_USER_TABLE_COLUMNS = ['User', 'Role', 'Actions'];

/**
 * Locators and flows for the Users screen: the user table, search, the Role filter, the Add/Edit
 * User modal's fields and Role picker, and Delete's confirmation modal.
 *
 * Note: there is no separate "Email" field anywhere on this screen - the single "Username" field
 * doubles as the user's identifier (typically an email-shaped value, e.g. "john.doe@incyte.com").
 * There is also no "Status" field, and Save Changes/Create User never show a success toast -
 * success is instead observed via the modal closing and the table itself reflecting the change.
 */
export class UserPage extends BasePage {
  private readonly usersNavLink: Locator;
  private readonly pageHeading: Locator;
  private readonly addUserButton: Locator;
  private readonly searchInput: Locator;
  private readonly roleFilterButton: Locator;
  private readonly clearAllFiltersButton: Locator;

  private readonly tableHeaderRow: Locator;
  private readonly tableHeaderCells: Locator;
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
    // A plain name-based locator breaks once a role is selected: the trigger's accessible name
    // changes from "Role" to "Role" + an active-count badge (e.g. "Role1") (confirmed live), which
    // no longer matches an exact "Role" query and hangs any later click on it. Located
    // structurally instead - the trigger is always the first button inside its own wrapper - so it
    // keeps resolving correctly regardless of whether a filter is currently applied.
    this.roleFilterButton = page.locator('div.relative.inline-block').first().locator('button').first();
    this.clearAllFiltersButton = page.getByRole('button', { name: 'Clear all filters', exact: true });

    this.tableHeaderRow = page.locator('table thead tr');
    this.tableHeaderCells = this.tableHeaderRow.locator('th');
    this.tableBody = page.locator('table tbody');
    this.tableRows = this.tableBody.locator('tr');

    this.modal = page.locator('.fixed.inset-0.z-50');
    this.usernameInput = this.modal.getByPlaceholder('e.g. john.doe');
    this.passwordInput = this.modal.locator('input[type="password"]');
  }

  // ----- Page load / UI elements -----

  async assertPageHeadingVisible(): Promise<void> {
    await expect(this.pageHeading).toBeVisible();
  }

  async assertSearchBoxVisible(): Promise<void> {
    await expect(this.searchInput).toBeVisible();
  }

  async assertRoleFilterVisible(): Promise<void> {
    await expect(this.roleFilterButton).toBeVisible();
  }

  async assertAddUserButtonVisible(): Promise<void> {
    await expect(this.addUserButton).toBeVisible();
    await expect(this.addUserButton).toBeEnabled();
  }

  async getTableColumnHeaders(): Promise<string[]> {
    await expect(this.tableHeaderCells.first()).toBeVisible();
    const rawHeaders = await this.tableHeaderCells.allTextContents();
    return rawHeaders.map((header) => header.trim()).filter((header) => header.length > 0);
  }

  async assertTableColumnHeaders(expectedColumns: string[]): Promise<void> {
    const actualColumns = await this.getTableColumnHeaders();
    expect(actualColumns).toEqual(expectedColumns);
  }

  /** Every action button rendered across the table - "Edit" on every row, "Delete" on every row
   * except the currently logged-in user's own (that row has no Delete action). */
  async assertActionButtonsVisible(): Promise<void> {
    const editButtons = this.tableRows.locator('button', { hasText: 'Edit' });
    await expect(editButtons.first()).toBeVisible();
    const deleteButtons = this.tableRows.locator('button', { hasText: 'Delete' });
    await expect(deleteButtons.first()).toBeVisible();
  }

  async goto(): Promise<void> {
    await this.click(this.usersNavLink);
    await expect(this.pageHeading).toBeVisible();
    await this.waitForTableDataLoaded();
  }

  /**
   * Confirms Users is not accessible to the current (role-restricted) user: the sidebar link is
   * hidden. Only the nav-link check is asserted here - unlike RolesPermissionsPage/
   * ConfigurationPage's equivalents, this deliberately skips a direct-URL-redirect check since the
   * exact admin route for this screen hasn't been confirmed live.
   */
  async assertUsersNotAccessible(): Promise<void> {
    await expect(this.usersNavLink).toBeHidden();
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

  /** Confirms a user no longer appears anywhere in the table - used after deleting one. Checks
   * absence by username rather than `.toBeHidden()` on a stored row reference, since a deleted
   * row is removed from the DOM entirely (and the table may fall back to its own "No users match"
   * placeholder row instead), not merely hidden. */
  async assertUserRowNotPresent(username: string): Promise<void> {
    await expect(this.row(username)).toHaveCount(0);
  }

  /** The Role column's text for a specific user's row (e.g. "Admin", "Operations", "Business"). */
  async getRowRole(username: string): Promise<string> {
    return (await this.row(username).locator('td:nth-child(2)').innerText()).trim();
  }

  /**
   * Raw `<tr>` count - NOT a reliable "how many users are shown" figure: when a search/filter has
   * zero matches, the table renders a single "No users match these filters" placeholder row, which
   * is itself a `<tr>` and would be miscounted as one real user. Use {@link getTableUsernames}'s
   * length for an accurate user count instead; this is kept only for callers that only ever read
   * it against an already-non-empty result.
   */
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

  /** Whether the app's own transient-network banner ("Failed to fetch") is currently shown. */
  private async hasFetchError(): Promise<boolean> {
    return (await this.page.getByText('Failed to fetch', { exact: false }).count()) > 0;
  }

  /**
   * Retries until the (debounced) filter settles and every rendered row matches the search term.
   * Bounded to 30s so a stuck app state fails fast with a clear assertion message instead of
   * silently inheriting the rest of the test's own timeout budget. Re-searches (clearing and
   * re-typing the term) whenever the visible "Failed to fetch" banner is showing, or whenever the
   * currently-rendered rows simply don't match the term yet - a stale/out-of-order network
   * response can leave a previous search's rows displayed with no error banner at all, and
   * repeatedly re-reading that same DOM state would never recover on its own.
   */
  async assertSearchResultsMatch(term: string): Promise<void> {
    const lowerTerm = term.toLowerCase();
    await expect(async () => {
      if (await this.hasFetchError()) {
        await this.clearSearch();
        await this.searchUsers(term);
      }
      let rowTexts = await this.tableRows.allTextContents();
      const isStale = rowTexts.length === 0 || !rowTexts.every((rowText) => rowText.toLowerCase().includes(lowerTerm));
      if (isStale) {
        await this.clearSearch();
        await this.searchUsers(term);
        rowTexts = await this.tableRows.allTextContents();
      }
      expect(rowTexts.length).toBeGreaterThan(0);
      for (const rowText of rowTexts) {
        expect(rowText.toLowerCase()).toContain(lowerTerm);
      }
    }).toPass({ timeout: 30_000 });
  }

  // ----- Role filter -----

  private roleFilterPopover(): Locator {
    return this.page.locator('div.absolute.z-30.shadow-lg');
  }

  async openRoleFilter(): Promise<void> {
    await this.click(this.roleFilterButton);
    await expect(this.roleFilterPopover()).toBeVisible();
  }

  /** Clicks one role's checkbox in the already-open Role filter popover. Leaves the popover open -
   * unlike this app's other column filters, this one is checkbox-styled and does *not* auto-close
   * on selection. */
  async clickRoleFilterOption(role: UserRole): Promise<void> {
    await this.click(this.roleFilterPopover().getByRole('button', { name: role, exact: true }));
  }

  /** Closes the Role filter popover by re-clicking the same "Role" trigger that opened it (Escape
   * does not close it). */
  async closeRoleFilter(): Promise<void> {
    await this.click(this.roleFilterButton);
    await expect(this.roleFilterPopover()).toBeHidden();
  }

  /** Opens the Role filter, selects one role, and closes it - a convenience wrapper around
   * {@link openRoleFilter}/{@link clickRoleFilterOption}/{@link closeRoleFilter} for callers that
   * don't need to pace or observe each step individually. */
  async selectRoleFilter(role: UserRole): Promise<void> {
    await this.openRoleFilter();
    await this.clickRoleFilterOption(role);
    await this.closeRoleFilter();
  }

  async assertClearAllFiltersVisible(): Promise<void> {
    await expect(this.clearAllFiltersButton).toBeVisible();
  }

  async clearAllFilters(): Promise<void> {
    await this.click(this.clearAllFiltersButton);
    await expect(this.clearAllFiltersButton).toBeHidden();
  }

  /** Every currently-visible row's Role column value, in row order - used to confirm the Role
   * filter narrowed the table to exactly one role. */
  async getVisibleRoles(): Promise<string[]> {
    const raw = await this.tableRows.locator('td:nth-child(2)').allInnerTexts();
    return raw.map((text) => text.trim()).filter((text) => text.length > 0);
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

  /** Verifies the Add/Edit User modal's fields and buttons are all visible - Username, Password,
   * the Role picker, Cancel, and its submit button (labeled "Create User" for Add, "Save Changes"
   * for Edit). There is no separate "Email" or "Status" field on this form. */
  async assertUserFormFieldsVisible(submitButtonName: string): Promise<void> {
    await expect(this.usernameInput).toBeVisible();
    await expect(this.passwordInput).toBeVisible();
    await expect(this.modal.getByText('Role', { exact: true })).toBeVisible();
    for (const role of EXPECTED_ROLE_OPTIONS) {
      await expect(this.roleOptionInModal(role)).toBeVisible();
    }
    await expect(this.modal.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    await expect(this.modal.getByRole('button', { name: submitButtonName, exact: true })).toBeVisible();
  }

  async assertUsernameFieldDisabled(): Promise<void> {
    await expect(this.usernameInput).toBeDisabled();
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

  /** Submits the Add New User form and waits for it to close. There is no success toast on this
   * screen - the modal closing, followed by the table itself showing the new user, is the only
   * observable confirmation. */
  async createUser(): Promise<void> {
    await this.click(this.modal.getByRole('button', { name: 'Create User', exact: true }));
    await expect(this.modal).toBeHidden();
  }

  /** Submits the Edit User form's changes and waits for it to close - same no-toast behavior as
   * {@link createUser}. */
  async saveUserChanges(): Promise<void> {
    await this.click(this.modal.getByRole('button', { name: 'Save Changes', exact: true }));
    await expect(this.modal).toBeHidden();
  }

  // ----- Delete -----

  /** Opens the row-level Delete button's confirmation modal (shares the same overlay as
   * Add/Edit User - `.fixed.inset-0.z-50`) for a given user. */
  async openDeleteConfirmModal(username: string): Promise<void> {
    await this.click(this.row(username).getByRole('button', { name: 'Delete', exact: true }));
    await expect(this.modal).toBeVisible();
  }

  /** Confirms the confirmation modal names the exact user about to be deleted. */
  async assertDeleteConfirmModalMentions(username: string): Promise<void> {
    await expect(this.modal.getByText('Delete this user?', { exact: true })).toBeVisible();
    await expect(this.modal).toContainText(username);
  }

  /** Clicks the confirmation modal's own "Delete" button (distinct from the row-level trigger
   * that opened it) and waits for the modal to close. No success toast on this screen - the row
   * disappearing from the table is the only observable confirmation. */
  async confirmDelete(): Promise<void> {
    await this.click(this.modal.getByRole('button', { name: 'Delete', exact: true }));
    await expect(this.modal).toBeHidden();
  }

  async cancelDelete(): Promise<void> {
    await this.click(this.modal.getByRole('button', { name: 'Cancel', exact: true }));
    await expect(this.modal).toBeHidden();
  }
}
