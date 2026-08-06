import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

export type PermissionRole = 'Admin' | 'Operations' | 'Business';

/** Column order exactly as rendered by the permission matrix header. */
export const EXPECTED_PERMISSION_COLUMNS = ['Page / Widget / Action', 'Admin', 'Operations', 'Business'];

const ROLE_COLUMN_INDEX: Record<PermissionRole, number> = { Admin: 2, Operations: 3, Business: 4 };

/**
 * Locators and flows for the Roles & Permissions screen (Administration > Roles & Permissions):
 * the permission matrix table, its expandable page/widget/action groups, and the per-role grant
 * toggle buttons.
 *
 * Scoped to what the Smoke suite exercises (page load, table/column verification, expanding the
 * first group, and toggling a single permission on then back off) - it never clicks Save Changes,
 * so no permission changes are ever persisted.
 */
export class RolesPermissionsPage extends BasePage {
  private readonly rolesPermissionsNavLink: Locator;
  private readonly pageHeading: Locator;
  private readonly saveChangesButton: Locator;

  private readonly tableHeaderRow: Locator;
  private readonly tableHeaderCells: Locator;
  private readonly tableBody: Locator;
  private readonly tableRows: Locator;

  // Toast notifications (e.g. "Permissions saved...") render into a fixed corner region outside
  // the table - same toast component/region used elsewhere in the app (ConfigurationPage).
  private readonly toastRegion: Locator;

  constructor(page: Page) {
    super(page);
    this.rolesPermissionsNavLink = page.getByRole('link', { name: 'Roles & Permissions', exact: true });
    this.pageHeading = page.getByRole('heading', { name: 'Roles & Permissions', exact: true });
    this.saveChangesButton = page.getByRole('button', { name: 'Save Changes', exact: true });

    this.tableHeaderRow = page.locator('table thead tr');
    this.tableHeaderCells = this.tableHeaderRow.locator('th');
    this.tableBody = page.locator('table tbody');
    this.tableRows = this.tableBody.locator('tr');

    this.toastRegion = page.locator('div.fixed.top-4.right-4');
  }

  async goto(): Promise<void> {
    await this.click(this.rolesPermissionsNavLink);
    await expect(this.pageHeading).toBeVisible();
    await expect(this.tableRows.first()).toBeVisible();
  }

  // ----- Page / table validation -----

  async assertPageHeadingVisible(): Promise<void> {
    await expect(this.pageHeading).toBeVisible();
  }

  async assertTableVisible(): Promise<void> {
    await expect(this.tableBody).toBeVisible();
    await expect(this.tableRows.first()).toBeVisible();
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

  async getRowCount(): Promise<number> {
    return this.tableRows.count();
  }

  /**
   * Verifies Roles & Permissions is not accessible to the current (role-restricted) user: the
   * sidebar link is hidden, and the route itself redirects away when hit directly - mirroring
   * ConfigurationPage.assertConfigurationNotAccessible(). Uses `this.page.goto()` directly rather
   * than `this.goto()`, since this class's own `goto()` override (click the sidebar link) takes no
   * URL argument.
   */
  async assertRolesPermissionsNotAccessible(): Promise<void> {
    await expect(this.rolesPermissionsNavLink).toBeHidden();
    await this.page.goto('/admin/roles');
    await expect(this.page).not.toHaveURL(/\/admin\/roles/);
    // Let the post-redirect dashboard fully settle before a caller (e.g. logout()) interacts with
    // the header - clicking immediately after the redirect was occasionally flaky (see
    // ConfigurationPage's identical fix).
    await expect(this.page.getByRole('link', { name: 'Operations Home', exact: true })).toBeVisible();
  }

  // ----- Groups -----

  /** The first top-level Page/Widget group's own row (its header row, not a child permission row). */
  firstGroupRow(): Locator {
    return this.tableRows.first();
  }

  /** A group row's expand/collapse control - its first cell renders a chevron + name button;
   * a plain child permission row renders a bare span there instead, with no button. */
  private groupToggleButton(groupRow: Locator): Locator {
    return groupRow.locator('td').first().locator('button');
  }

  /**
   * Expands the first group if it's currently collapsed, leaving it expanded either way. Detects
   * which case it started in from the only observable signal available (no aria-expanded state
   * is rendered): whether the total row count grows (was collapsed) or shrinks (was already
   * expanded) after one click - and if it shrank, clicks again to restore it to expanded.
   */
  async ensureFirstGroupExpanded(): Promise<void> {
    const totalBefore = await this.getRowCount();
    await this.click(this.groupToggleButton(this.firstGroupRow()));

    await expect(async () => {
      expect(await this.getRowCount()).not.toBe(totalBefore);
    }).toPass();

    const totalAfterClick = await this.getRowCount();
    if (totalAfterClick < totalBefore) {
      await this.click(this.groupToggleButton(this.firstGroupRow()));
      await expect(async () => {
        expect(await this.getRowCount()).toBe(totalBefore);
      }).toPass();
    }
  }

  /** The first child permission row rendered directly under the first group, once expanded. */
  firstEditableRowUnderFirstGroup(): Locator {
    return this.tableRows.nth(1);
  }

  async getRowLabel(row: Locator): Promise<string> {
    return (await row.locator('td').first().innerText()).trim();
  }

  /**
   * Finds any row (group header or child permission row) by its exact label text - unlike a
   * position-based lookup (e.g. {@link firstEditableRowUnderFirstGroup}), this keeps resolving to
   * the correct row even after the table's expand/collapse state changes or resets (which Save
   * Changes does - it re-renders the whole table back to its default, fully-expanded state).
   *
   * Matched via a regex that tolerates *zero or more* whitespace between words, rather than a
   * plain `hasText` string: a group row's first cell renders its name and section as two separate
   * elements with no actual whitespace character between them in the source markup (e.g.
   * "Operations Home" + "Overview") - CSS alone stacks them onto visually separate lines. A label
   * captured via {@link getRowLabel} uses `.innerText()`, which reflects that rendered layout and
   * so carries a newline between them (e.g. "Operations Home\nOverview") - but `hasText` matches
   * against the element's raw `textContent`, which has no such separator at all (confirmed live:
   * `textContent` here is exactly "Operations HomeOverview", zero characters between "Home" and
   * "Overview") - so a `\s+`-joined pattern still fails to match and hangs any later action on the
   * resulting empty locator.
   */
  private matchingRows(label: string): Locator {
    const pattern = label
      .split(/\s+/)
      .filter((word) => word.length > 0)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s*');
    // Case-insensitive: an "ACTION" row label renders that way via CSS `text-transform:
    // uppercase` - `.innerText()` (used to capture labels) reflects that rendered casing, but
    // `hasText` matches against the raw, un-transformed `textContent` ("Action"), so a
    // case-sensitive pattern silently matches zero rows (confirmed live).
    return this.tableRows.filter({ hasText: new RegExp(pattern, 'i') });
  }

  rowByLabel(label: string): Locator {
    return this.matchingRows(label).first();
  }

  /** Toggles a group's expand/collapse chevron - generalizes {@link ensureFirstGroupExpanded} to
   * any group row, for tests that need to explicitly verify both the collapsed and expanded
   * states rather than only ending up expanded. */
  async toggleGroup(groupRow: Locator): Promise<void> {
    await this.click(this.groupToggleButton(groupRow));
  }

  /** Whether a row is a group header (renders its own expand/collapse chevron+name button in the
   * first cell) rather than a plain child permission row (a bare span there, no button). */
  private async isGroupRow(row: Locator): Promise<boolean> {
    return (await this.groupToggleButton(row).count()) > 0;
  }

  /** Every row's label, in current on-screen order - used to walk the table structurally (e.g. to
   * find a specific group's child rows) rather than relying on any single fixed position. */
  async getAllRowLabels(): Promise<string[]> {
    const count = await this.getRowCount();
    const labels: string[] = [];
    for (let i = 0; i < count; i++) {
      labels.push(await this.getRowLabel(this.tableRows.nth(i)));
    }
    return labels;
  }

  /** Every top-level group's own label, in on-screen order - discovered live from the table
   * (never hardcoded), so a group added, renamed, or removed later is automatically covered. */
  async getAllGroupLabels(): Promise<string[]> {
    const count = await this.getRowCount();
    const labels: string[] = [];
    for (let i = 0; i < count; i++) {
      const row = this.tableRows.nth(i);
      if (await this.isGroupRow(row)) {
        labels.push(await this.getRowLabel(row));
      }
    }
    return labels;
  }

  /**
   * Every child row label directly under the given group, read live from the table rather than
   * hardcoded - found by position while the table is in its default, fully-expanded state: every
   * row between the group's own row and the next group row (or the end of the table) is one of
   * its children. Lets a test verify an entire group's children (not just a single spot-checked
   * row) correctly hide/reappear together when that group is collapsed/expanded.
   */
  async getGroupChildLabels(groupLabel: string): Promise<string[]> {
    const labels = await this.getAllRowLabels();
    // A group row's full label is its name plus a second line naming its section (e.g.
    // "Operations Home\nOverview") - matched by prefix rather than exact equality, since callers
    // pass just the group's own name.
    const groupIndex = labels.findIndex((label) => label.startsWith(groupLabel));
    if (groupIndex === -1) {
      throw new Error(`Group "${groupLabel}" not found in the table. Available rows: ${labels.join(', ')}`);
    }

    const children: string[] = [];
    for (let i = groupIndex + 1; i < labels.length; i++) {
      if (await this.isGroupRow(this.tableRows.nth(i))) break;
      children.push(labels[i]);
    }
    return children;
  }

  // ----- Permission toggles -----

  private permissionToggleButton(row: Locator, role: PermissionRole): Locator {
    return row.locator(`td:nth-child(${ROLE_COLUMN_INDEX[role]}) button`);
  }

  async isPermissionGranted(row: Locator, role: PermissionRole): Promise<boolean> {
    const pressed = await this.permissionToggleButton(row, role).getAttribute('aria-pressed');
    return pressed === 'true';
  }

  async togglePermission(row: Locator, role: PermissionRole): Promise<void> {
    await this.click(this.permissionToggleButton(row, role));
  }

  /**
   * Confirms every child permission row (every row that isn't a group header) renders all three
   * role controls (Admin, Operations, Business) - existence/visibility only, never clicked.
   * Returns the number of child rows checked, so a caller can report it without a second pass.
   */
  async assertEveryChildRowHasRoleControls(): Promise<number> {
    const count = await this.getRowCount();
    let childRowsChecked = 0;
    for (let i = 0; i < count; i++) {
      const row = this.tableRows.nth(i);
      if (await this.isGroupRow(row)) continue;
      const rowLabel = await this.getRowLabel(row);
      for (const role of ['Admin', 'Operations', 'Business'] as PermissionRole[]) {
        await expect(
          this.permissionToggleButton(row, role),
          `Row "${rowLabel}" is missing its '${role}' permission control.`,
        ).toBeVisible();
      }
      childRowsChecked++;
    }
    return childRowsChecked;
  }

  /** Auto-retrying assertion of a single toggle's granted/denied state - avoids racing the
   * click's re-render with a fixed wait. */
  async assertPermissionState(row: Locator, role: PermissionRole, granted: boolean): Promise<void> {
    await expect(this.permissionToggleButton(row, role)).toHaveAttribute('aria-pressed', String(granted));
  }

  // ----- Save Changes - never clicked by this suite, only its dirty/clean state is asserted -----

  async assertSaveChangesButtonVisible(): Promise<void> {
    await expect(this.saveChangesButton).toBeVisible();
  }

  async assertSaveChangesDisabled(): Promise<void> {
    await expect(this.saveChangesButton).toBeDisabled();
  }

  async assertSaveChangesEnabled(): Promise<void> {
    await expect(this.saveChangesButton).toBeEnabled();
  }

  /** Clicks Save Changes and waits for it to go back to its clean (disabled) state, confirming
   * the save round-tripped rather than racing a fixed wait. */
  async saveChanges(): Promise<void> {
    await this.click(this.saveChangesButton);
    await expect(this.saveChangesButton).toBeDisabled();
  }

  /** The most recently shown toast's text (e.g. "Permissions saved. Users see changes on their
   * next page load.") - same toast component/region used elsewhere in the app (e.g.
   * ConfigurationPage.getLatestToastText()). */
  async getLatestToastText(): Promise<string> {
    const toasts = this.toastRegion.locator('> div');
    await expect(toasts.last()).toBeVisible();
    return (await toasts.last().innerText()).trim();
  }
}
