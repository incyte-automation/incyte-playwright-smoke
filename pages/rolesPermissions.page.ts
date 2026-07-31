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

  constructor(page: Page) {
    super(page);
    this.rolesPermissionsNavLink = page.getByRole('link', { name: 'Roles & Permissions', exact: true });
    this.pageHeading = page.getByRole('heading', { name: 'Roles & Permissions', exact: true });
    this.saveChangesButton = page.getByRole('button', { name: 'Save Changes', exact: true });

    this.tableHeaderRow = page.locator('table thead tr');
    this.tableHeaderCells = this.tableHeaderRow.locator('th');
    this.tableBody = page.locator('table tbody');
    this.tableRows = this.tableBody.locator('tr');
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

  /** Auto-retrying assertion of a single toggle's granted/denied state - avoids racing the
   * click's re-render with a fixed wait. */
  async assertPermissionState(row: Locator, role: PermissionRole, granted: boolean): Promise<void> {
    await expect(this.permissionToggleButton(row, role)).toHaveAttribute('aria-pressed', String(granted));
  }

  // ----- Save Changes - never clicked by this suite, only its dirty/clean state is asserted -----

  async assertSaveChangesDisabled(): Promise<void> {
    await expect(this.saveChangesButton).toBeDisabled();
  }

  async assertSaveChangesEnabled(): Promise<void> {
    await expect(this.saveChangesButton).toBeEnabled();
  }
}
