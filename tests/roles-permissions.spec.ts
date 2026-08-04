import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/page-fixtures';
import { EXPECTED_PERMISSION_COLUMNS } from '../pages/rolesPermissions.page';
import type { RolesPermissionsPage, PermissionRole } from '../pages/rolesPermissions.page';
import type { LoginPage } from '../pages/login.page';
import type { RichReport } from '../utils/rich-report';

// Credentials are loaded from .env via dotenv (configured in playwright.config.ts)
const BASE_URL = process.env.BASE_URL ?? '';
const USERNAME = process.env.APP_USERNAME ?? '';
const PASSWORD = process.env.APP_PASSWORD ?? '';

// Role-specific accounts (used by the TC67 regression suite below) - the same verified role
// accounts used by configuration.spec.ts and vendor-config.spec.ts.
const ADMIN_USERNAME = process.env.ADMIN_ROLE_USERNAME ?? '';
const ADMIN_PASSWORD = process.env.ADMIN_ROLE_PASSWORD ?? '';

const OPERATIONS_USERNAME = process.env.OPERATIONS_ROLE_USERNAME ?? '';
const OPERATIONS_PASSWORD = process.env.OPERATIONS_ROLE_PASSWORD ?? '';

const BUSINESS_USERNAME = process.env.BUSINESS_ROLE_USERNAME ?? '';
const BUSINESS_PASSWORD = process.env.BUSINESS_ROLE_PASSWORD ?? '';

function maskUsername(username: string): string {
  return `${username.slice(0, 5)}*****`;
}

function maskPassword(): string {
  return '********';
}

test('TC11 - Verify the Roles & Permissions page loads successfully and a permission checkbox can be selected and unselected without saving changes @smoke', async ({
  page,
  loginPage,
  rolesPermissionsPage,
  richReport,
}) => {
  richReport.scenario(
    'Navigate to Administration > Roles & Permissions and verify the page loads with its permission matrix table ' +
      '(Page / Widget / Action, Admin, Operations, Business columns), expand the first permission group, toggle ' +
      "a permission checkbox on and off on its first row, confirm it returns to its original state, and confirm " +
      "a page refresh still shows the original value - proving Save Changes was never clicked and nothing persisted.",
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  // Force a real viewport so the permission matrix table renders fully.
  await page.setViewportSize({ width: 1920, height: 1080 });

  await test.step('Log in and navigate to the Roles & Permissions page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await rolesPermissionsPage.goto();
    await richReport.screenshot(page, 'Roles & Permissions - Loaded', { fullPage: false });
  });

  await test.step('Verify the page title and permissions table are displayed with the expected columns', async () => {
    await rolesPermissionsPage.assertPageHeadingVisible();
    await rolesPermissionsPage.assertTableVisible();
    await rolesPermissionsPage.assertTableColumnHeaders(EXPECTED_PERMISSION_COLUMNS);

    richReport.list('Permission Table Columns', EXPECTED_PERMISSION_COLUMNS);
    await richReport.screenshot(page, 'Roles & Permissions - Table Columns', { fullPage: false });
  });

  await test.step('Expand the first permission group and locate its first editable row', async () => {
    await rolesPermissionsPage.ensureFirstGroupExpanded();

    const row = rolesPermissionsPage.firstEditableRowUnderFirstGroup();
    const rowLabel = await rolesPermissionsPage.getRowLabel(row);
    expect(rowLabel.length, 'First editable row under the first group has no label.').toBeGreaterThan(0);

    richReport.fact('First Group Editable Row', rowLabel);
    await richReport.screenshot(page, `Roles & Permissions - Group Expanded (${rowLabel})`, { fullPage: false });
  });

  await test.step('Select and unselect the Admin checkbox on that row, verifying its state changes each time - Save Changes is never clicked', async () => {
    const row = rolesPermissionsPage.firstEditableRowUnderFirstGroup();
    const rowLabel = await rolesPermissionsPage.getRowLabel(row);

    await rolesPermissionsPage.assertSaveChangesDisabled();
    const originalGranted = await rolesPermissionsPage.isPermissionGranted(row, 'Admin');

    // Select/unselect: toggle away from the original state, verify it changed and Save Changes
    // reflects an unsaved edit, then toggle back and verify it's restored and clean again.
    await rolesPermissionsPage.togglePermission(row, 'Admin');
    await rolesPermissionsPage.assertPermissionState(row, 'Admin', !originalGranted);
    await rolesPermissionsPage.assertSaveChangesEnabled();
    await richReport.screenshot(page, `Roles & Permissions - ${rowLabel} Admin Toggled`, { fullPage: false });

    await rolesPermissionsPage.togglePermission(row, 'Admin');
    await rolesPermissionsPage.assertPermissionState(row, 'Admin', originalGranted);
    await rolesPermissionsPage.assertSaveChangesDisabled();

    richReport.highlight(
      'Permission Checkbox Toggle',
      {
        Row: rowLabel,
        'Original State': originalGranted ? 'Granted' : 'Denied',
        'After Toggle + Revert': originalGranted ? 'Granted' : 'Denied',
        'Save Changes Clicked': 'No',
      },
      'success',
    );
  });

  await test.step('Refresh the page and verify the original permission value was never saved', async () => {
    const rowBeforeRefresh = rolesPermissionsPage.firstEditableRowUnderFirstGroup();
    const rowLabel = await rolesPermissionsPage.getRowLabel(rowBeforeRefresh);
    const originalGranted = await rolesPermissionsPage.isPermissionGranted(rowBeforeRefresh, 'Admin');

    await page.reload();
    await rolesPermissionsPage.assertPageHeadingVisible();
    await rolesPermissionsPage.assertTableVisible();

    const rowAfterRefresh = rolesPermissionsPage.firstEditableRowUnderFirstGroup();
    expect(await rolesPermissionsPage.getRowLabel(rowAfterRefresh)).toBe(rowLabel);
    await rolesPermissionsPage.assertPermissionState(rowAfterRefresh, 'Admin', originalGranted);
    await rolesPermissionsPage.assertSaveChangesDisabled();

    richReport.highlight(
      'Refresh Confirms No Save',
      { Row: rowLabel, 'Value After Refresh': originalGranted ? 'Granted' : 'Denied', Result: 'Unchanged - nothing was saved' },
      'success',
    );
    await richReport.screenshot(page, 'Roles & Permissions - After Refresh', { fullPage: false });
  });
});

// ----- TC67-69: Roles & Permissions regression suite (Admin / Operations / Business) -----

/**
 * Full round trip for one permission checkbox: captures its initial granted/denied state, applies
 * the opposite, saves and verifies the update (toast + the new value), restores the original
 * value, saves again, then reloads the page and asserts the final state matches the initial one -
 * so no permission change is ever left behind.
 *
 * Looks the row back up by its exact label (via `rowByLabel`) after every save rather than reusing
 * a stored row reference - Save Changes re-renders the whole table back to its default,
 * fully-expanded state, so a position-based row reference would silently drift to a different row
 * once that happens (confirmed directly against the app while building this suite).
 */
async function verifyPermissionRoundTrip(
  page: Page,
  richReport: RichReport,
  rolesPermissionsPage: RolesPermissionsPage,
  rowLabel: string,
  role: PermissionRole,
): Promise<void> {
  await test.step(`Permission update round trip - "${rowLabel}" / ${role}`, async () => {
    const originalGranted = await rolesPermissionsPage.isPermissionGranted(rolesPermissionsPage.rowByLabel(rowLabel), role);
    let restored = false;

    try {
      // Capture the initial state (above), then apply the change
      await rolesPermissionsPage.togglePermission(rolesPermissionsPage.rowByLabel(rowLabel), role);
      await rolesPermissionsPage.assertPermissionState(rolesPermissionsPage.rowByLabel(rowLabel), role, !originalGranted);
      await rolesPermissionsPage.assertSaveChangesEnabled();

      // Save and verify the update
      await rolesPermissionsPage.saveChanges();
      const savedToast = await rolesPermissionsPage.getLatestToastText();
      expect(savedToast, 'Save should show the "Permissions saved" toast.').toContain('Permissions saved');
      await rolesPermissionsPage.assertPermissionState(rolesPermissionsPage.rowByLabel(rowLabel), role, !originalGranted);

      richReport.fact(
        `${rowLabel} / ${role} - Update Saved`,
        `${originalGranted ? 'Granted' : 'Denied'} -> ${!originalGranted ? 'Granted' : 'Denied'}`,
      );
      await richReport.screenshot(page, `Roles & Permissions - ${rowLabel} / ${role} updated`, { fullPage: false });

      // Restore to the original state and save again
      await rolesPermissionsPage.togglePermission(rolesPermissionsPage.rowByLabel(rowLabel), role);
      await rolesPermissionsPage.assertPermissionState(rolesPermissionsPage.rowByLabel(rowLabel), role, originalGranted);
      await rolesPermissionsPage.saveChanges();
      restored = true;
      const restoredToast = await rolesPermissionsPage.getLatestToastText();
      expect(restoredToast, 'Restoring should also show the "Permissions saved" toast.').toContain('Permissions saved');

      // Refresh and assert the final state matches the initial state
      await page.reload();
      await rolesPermissionsPage.assertPageHeadingVisible();
      await rolesPermissionsPage.assertTableVisible();
      await rolesPermissionsPage.assertPermissionState(rolesPermissionsPage.rowByLabel(rowLabel), role, originalGranted);
      await rolesPermissionsPage.assertSaveChangesDisabled();

      richReport.highlight(
        `${rowLabel} / ${role} - Restored`,
        {
          Row: rowLabel,
          Role: role,
          'Original State': originalGranted ? 'Granted' : 'Denied',
          'Final State After Refresh': originalGranted ? 'Granted' : 'Denied',
          Result: 'No permission changes remain',
        },
        'success',
      );
    } finally {
      // Defensive safety net: this touches the app's real, shared permission matrix, so if an
      // assertion above throws before the restore-save completes, force the permission back to
      // its original value here rather than leaving it altered by a failed test run.
      if (!restored) {
        const currentlyGranted = await rolesPermissionsPage
          .isPermissionGranted(rolesPermissionsPage.rowByLabel(rowLabel), role)
          .catch(() => originalGranted);
        if (currentlyGranted !== originalGranted) {
          await rolesPermissionsPage.togglePermission(rolesPermissionsPage.rowByLabel(rowLabel), role).catch(() => {});
          await rolesPermissionsPage.saveChanges().catch(() => {});
        }
      }
    }
  });
}

/**
 * Verifies the "Notifications Bell (header)" permission actually gates the header bell icon for
 * the Admin role, not just its own checkbox state: disables it, saves, refreshes, and confirms the
 * bell disappears from the header; then re-enables it, saves, refreshes, and confirms the bell
 * reappears - leaving the permission exactly as it started. Reuses the same toggle/save/toast
 * methods as {@link verifyPermissionRoundTrip}, but checks a real UI consequence (the header icon)
 * at each refresh rather than only the checkbox's own persisted value, and refreshes twice (once
 * per direction) rather than once at the end, matching the explicitly-requested step sequence.
 */
async function verifyNotificationsBellHeaderPermission(
  page: Page,
  richReport: RichReport,
  rolesPermissionsPage: RolesPermissionsPage,
): Promise<void> {
  const rowLabel = 'Notifications Bell (header)';
  const role: PermissionRole = 'Admin';

  await test.step(`Notifications Bell (header) permission (${role}): disable, verify hidden, re-enable, verify visible`, async () => {
    const originalGranted = await rolesPermissionsPage.isPermissionGranted(rolesPermissionsPage.rowByLabel(rowLabel), role);
    let restored = false;

    try {
      // Uncheck the permission and save
      await rolesPermissionsPage.togglePermission(rolesPermissionsPage.rowByLabel(rowLabel), role);
      await rolesPermissionsPage.assertPermissionState(rolesPermissionsPage.rowByLabel(rowLabel), role, !originalGranted);
      await rolesPermissionsPage.saveChanges();
      const disableToast = await rolesPermissionsPage.getLatestToastText();
      expect(disableToast, 'Disabling should show the "Permissions saved" toast.').toContain('Permissions saved');
      richReport.fact(`${rowLabel} / ${role} - Disabled`, 'Saved successfully');

      // Refresh and verify the bell icon is gone from the header
      await page.reload();
      await rolesPermissionsPage.assertPageHeadingVisible();
      await rolesPermissionsPage.assertNotificationsBellHidden();
      richReport.highlight(
        'Notifications Bell - Hidden',
        { Result: 'Bell icon correctly removed from the header after disabling the permission' },
        'success',
      );
      await richReport.screenshot(page, 'Header - Notifications Bell hidden', { fullPage: false });

      // Edit the permission again and re-enable it
      await rolesPermissionsPage.togglePermission(rolesPermissionsPage.rowByLabel(rowLabel), role);
      await rolesPermissionsPage.assertPermissionState(rolesPermissionsPage.rowByLabel(rowLabel), role, originalGranted);
      await rolesPermissionsPage.saveChanges();
      restored = true;
      const enableToast = await rolesPermissionsPage.getLatestToastText();
      expect(enableToast, 'Re-enabling should show the "Permissions saved" toast.').toContain('Permissions saved');

      // Refresh and verify the bell icon is back in the header
      await page.reload();
      await rolesPermissionsPage.assertPageHeadingVisible();
      await rolesPermissionsPage.assertNotificationsBellVisible();
      richReport.highlight(
        'Notifications Bell - Restored',
        { Result: 'Bell icon correctly visible again after re-enabling the permission - no permission changes remain' },
        'success',
      );
      await richReport.screenshot(page, 'Header - Notifications Bell visible again', { fullPage: false });
    } finally {
      // Defensive safety net: this touches the app's real, shared permission matrix, so if an
      // assertion above throws before the re-enable-save completes, force the permission back to
      // its original value here rather than leaving it altered by a failed test run.
      if (!restored) {
        const currentlyGranted = await rolesPermissionsPage
          .isPermissionGranted(rolesPermissionsPage.rowByLabel(rowLabel), role)
          .catch(() => originalGranted);
        if (currentlyGranted !== originalGranted) {
          await rolesPermissionsPage.togglePermission(rolesPermissionsPage.rowByLabel(rowLabel), role).catch(() => {});
          await rolesPermissionsPage.saveChanges().catch(() => {});
        }
      }
    }
  });
}

/**
 * Verifies the header's Dark Mode / Light Mode toggle switches the theme correctly in both
 * directions. Unlike the Notifications Bell above, this toggle isn't gated by any Roles &
 * Permissions row (confirmed live - no row in the matrix mentions "dark", "light", or "theme"; the
 * toggle is always visible to every role), so there's no permission to disable/re-enable here -
 * this only covers switching the theme itself, reusing BasePage's existing
 * {@link RolesPermissionsPage.toggleDarkModeAndVerify}, which already asserts the `<html>` element's
 * "dark" class and the button's title both flip correctly.
 */
async function verifyDarkModeToggle(page: Page, richReport: RichReport, rolesPermissionsPage: RolesPermissionsPage): Promise<void> {
  await test.step('Dark Mode / Light Mode: switch between themes and verify each applies correctly', async () => {
    await rolesPermissionsPage.assertDarkModeToggleVisible();

    await rolesPermissionsPage.toggleDarkModeAndVerify();
    await richReport.screenshot(page, 'Roles & Permissions - theme switched (1st toggle)', { fullPage: false });

    await rolesPermissionsPage.toggleDarkModeAndVerify();
    await richReport.screenshot(page, 'Roles & Permissions - theme switched back (2nd toggle)', { fullPage: false });

    richReport.highlight(
      'Dark Mode / Light Mode Toggle',
      { Result: 'Theme switched correctly in both directions, no UI issues' },
      'success',
    );
  });
}

/** Every permission group this suite verifies expand/collapse for - covers a representative,
 * explicitly-named spread across the matrix (not every group in it) rather than every group,
 * keeping the full 3-role regression run within a few minutes. */
const GROUPS_TO_VERIFY_EXPAND_COLLAPSE = [
  'Operations Home',
  'Vendor Onboarding Form',
  'New Vendor Onboarding',
  'Target Lists',
  'Media Internalization',
  'Administration',
  'Monday Dashboard',
];

/**
 * Verifies one group's section can collapse (every one of its child rows disappears from the
 * table entirely) and expand again (every child row reappears, in the same order) - using the
 * generic {@link RolesPermissionsPage.toggleGroup} rather than the smoke suite's direction-agnostic
 * {@link RolesPermissionsPage.ensureFirstGroupExpanded}, since this test needs to observe both
 * states explicitly rather than just end up expanded.
 *
 * Verified by exact counts and an ordered array comparison, not by asking "does a row with this
 * label exist" per child - several child names repeat across different groups (e.g. "Overview" is
 * both a group's own subtitle and a genuine child row name under four different groups), so a
 * plain existence/uniqueness check would false-positive or false-negative on those. Instead:
 * collapsing must remove *exactly* the number of child rows this group has (not more, not fewer),
 * expanding must restore the table to *exactly* its starting total row count, and the group's own
 * children read back afterward must be the *same list in the same order* as before - together
 * this catches a row being lost, duplicated, reordered, or swapped for another, even when child
 * names collide elsewhere in the table.
 */
async function verifyGroupExpandCollapse(
  page: Page,
  richReport: RichReport,
  rolesPermissionsPage: RolesPermissionsPage,
  groupLabel: string,
): Promise<void> {
  await test.step(`Verify the "${groupLabel}" group section can expand and collapse`, async () => {
    const baselineRowCount = await rolesPermissionsPage.getRowCount();
    const childLabels = await rolesPermissionsPage.getGroupChildLabels(groupLabel);
    expect(childLabels.length, `"${groupLabel}" has no child rows to verify.`).toBeGreaterThan(0);
    await richReport.screenshot(page, `Roles & Permissions - ${groupLabel} expanded`, { fullPage: false });

    // Collapse - exactly this group's child rows should disappear, nothing more or less.
    await rolesPermissionsPage.toggleGroup(rolesPermissionsPage.rowByLabel(groupLabel));
    await expect(async () => {
      expect(
        await rolesPermissionsPage.getRowCount(),
        `Expected exactly ${childLabels.length} row(s) to disappear when collapsing "${groupLabel}".`,
      ).toBe(baselineRowCount - childLabels.length);
    }).toPass();
    richReport.fact(`${groupLabel} - Collapsed`, `${childLabels.length} child row(s) hidden: ${childLabels.join(', ')}`);
    await richReport.screenshot(page, `Roles & Permissions - ${groupLabel} collapsed`, { fullPage: false });

    // Expand again - the table's overall row count should return to exactly its starting total,
    // and this group's own children should be the same list, in the same order, as before.
    await rolesPermissionsPage.toggleGroup(rolesPermissionsPage.rowByLabel(groupLabel));
    await expect(async () => {
      expect(await rolesPermissionsPage.getRowCount(), `Table row count did not return to its starting total of ${baselineRowCount}.`).toBe(
        baselineRowCount,
      );
    }).toPass();
    const childLabelsAfterReExpand = await rolesPermissionsPage.getGroupChildLabels(groupLabel);
    expect(
      childLabelsAfterReExpand,
      `"${groupLabel}"'s child rows after re-expanding do not match its original child rows, in order.`,
    ).toEqual(childLabels);
    await richReport.screenshot(page, `Roles & Permissions - ${groupLabel} re-expanded`, { fullPage: false });

    richReport.highlight(
      `${groupLabel} - Section Expand/Collapse`,
      {
        Group: groupLabel,
        'Child Rows': String(childLabels.length),
        Result: 'Collapsed then re-expanded correctly - no rows lost, duplicated, or reordered',
      },
      'success',
    );
  });
}

/** Every group in the navigation tree, in on-screen order - unlike
 * {@link GROUPS_TO_VERIFY_EXPAND_COLLAPSE} (a representative subset used for the per-group round
 * trip), this is the full set of all 9 groups the batch collapse-all/expand-all check below
 * exercises. Confirmed live against the table's current 9 top-level rows. */
const ALL_NAVIGATION_TREE_GROUPS = [
  'Operations Home',
  'Vendor Onboarding Form',
  'New Vendor Onboarding',
  'Target Lists',
  'Media Internalization',
  'Administration',
  'Monday Dashboard',
  'ISI Dashboard',
  'Partner Form',
];

/**
 * A deliberate pause after each collapse/expand action, so the UI has visibly finished
 * re-rendering before the next action reads or acts on it, and so this scenario's own repeated
 * validation (36 toggles: 9 sections x 2 phases x 2 cycles) runs at an observable pace rather than
 * firing near-instantly - explicitly requested so this scenario's execution lasts approximately
 * 3-5 minutes. Every assertion here also has its own real, auto-retrying wait (a row count, an
 * ordered array), so correctness never depends on this value; it only paces how the run feels.
 */
const NAVIGATION_TREE_SETTLE_MS = 5_000;

async function waitForNavigationTreeToSettle(page: Page): Promise<void> {
  await page.waitForTimeout(NAVIGATION_TREE_SETTLE_MS);
}

/**
 * Collapses every group in `groupLabels` one by one, in order, verifying after each one that
 * exactly that group's own child rows disappeared (not more, not fewer) - then, once every group
 * is collapsed, expands them all back one by one in the same order, verifying after each one that
 * the table's row count is growing by exactly the right amount and that group's children are back,
 * in the same order, matching what was there before any collapsing started.
 *
 * Every group's children are captured once, up front, while everything is still expanded (the
 * default state) - re-reading a group's children *after* some other group has already been
 * collapsed still works correctly (a group's own child block is found by scanning forward from its
 * row to the next group row, unaffected by unrelated groups elsewhere being collapsed), but
 * capturing everything before touching anything keeps the "expected children" baseline unambiguous
 * for every group throughout both phases.
 */
async function verifyAllGroupsCollapseThenExpand(
  page: Page,
  richReport: RichReport,
  rolesPermissionsPage: RolesPermissionsPage,
  groupLabels: string[],
): Promise<void> {
  const baselineTotalRowCount = await rolesPermissionsPage.getRowCount();

  // Not every group necessarily has children yet (e.g. "Partner Form" currently has none, being
  // the last page added to the tree) - a 0-child group is still verified below, just via a 0 row
  // count delta rather than an assertion that anything specific hides/reappears.
  const childrenByGroup = new Map<string, string[]>();
  for (const groupLabel of groupLabels) {
    childrenByGroup.set(groupLabel, await rolesPermissionsPage.getGroupChildLabels(groupLabel));
  }

  let expectedRowCount = baselineTotalRowCount;

  await test.step('Collapse every navigation tree section one by one, in order', async () => {
    for (const groupLabel of groupLabels) {
      const childCount = childrenByGroup.get(groupLabel)!.length;
      await rolesPermissionsPage.toggleGroup(rolesPermissionsPage.rowByLabel(groupLabel));
      await waitForNavigationTreeToSettle(page);
      expectedRowCount -= childCount;

      await expect(async () => {
        expect(
          await rolesPermissionsPage.getRowCount(),
          `Expected exactly ${childCount} row(s) to disappear when collapsing "${groupLabel}".`,
        ).toBe(expectedRowCount);
      }).toPass();
      richReport.fact(`${groupLabel} - Collapsed`, `${childCount} child row(s) hidden`);
    }
    await richReport.screenshot(page, 'Roles & Permissions - all navigation tree sections collapsed', { fullPage: false });
  });

  await test.step('Expand every navigation tree section back, in the same order', async () => {
    for (const groupLabel of groupLabels) {
      const childCount = childrenByGroup.get(groupLabel)!.length;
      await rolesPermissionsPage.toggleGroup(rolesPermissionsPage.rowByLabel(groupLabel));
      await waitForNavigationTreeToSettle(page);
      expectedRowCount += childCount;

      await expect(async () => {
        expect(
          await rolesPermissionsPage.getRowCount(),
          `Expected exactly ${childCount} row(s) to reappear when expanding "${groupLabel}".`,
        ).toBe(expectedRowCount);
      }).toPass();

      // No duplicate nodes, missing items, or reordering for this section specifically.
      const childrenNow = await rolesPermissionsPage.getGroupChildLabels(groupLabel);
      expect(
        childrenNow,
        `"${groupLabel}"'s child rows after expanding do not match its original child rows, in order.`,
      ).toEqual(childrenByGroup.get(groupLabel));
      richReport.fact(`${groupLabel} - Expanded`, `${childCount} child row(s) displayed correctly, no duplicates or reordering`);
    }
    expect(expectedRowCount, 'Table row count after expanding every section does not match the original baseline.').toBe(baselineTotalRowCount);
    await richReport.screenshot(page, 'Roles & Permissions - all navigation tree sections re-expanded', { fullPage: false });
  });
}

/**
 * Runs the full collapse-all-then-expand-all batch check twice in a row, for every group in the
 * navigation tree - proving the tree behaves identically and stays stable (no residual state,
 * loading errors, or degradation) on a repeat pass, not just once.
 */
async function verifyNavigationTreeStability(page: Page, richReport: RichReport, rolesPermissionsPage: RolesPermissionsPage): Promise<void> {
  const totalCycles = 2;
  for (let cycle = 1; cycle <= totalCycles; cycle++) {
    await test.step(`Navigation tree collapse-all/expand-all cycle ${cycle} of ${totalCycles}`, async () => {
      await verifyAllGroupsCollapseThenExpand(page, richReport, rolesPermissionsPage, ALL_NAVIGATION_TREE_GROUPS);
    });
  }

  richReport.list('Navigation Tree - Sections Verified', ALL_NAVIGATION_TREE_GROUPS);
  richReport.highlight(
    'Navigation Tree Stability',
    {
      Cycles: String(totalCycles),
      Sections: String(ALL_NAVIGATION_TREE_GROUPS.length),
      Result: 'Every section collapsed and re-expanded correctly across repeated cycles - no rows lost, duplicated, reordered, or left in an unexpected state',
    },
    'success',
  );
}

/** Runs the full Admin regression flow: page load/UI elements, section expand/collapse (across
 * every group in {@link GROUPS_TO_VERIFY_EXPAND_COLLAPSE}), and permission update+save+persist
 * round trips across a child row (every role column) and a group-header row - reusing every check
 * above rather than duplicating assertions inline. */
async function runRolesPermissionsAdminFlow(page: Page, richReport: RichReport, rolesPermissionsPage: RolesPermissionsPage): Promise<void> {
  await test.step('Roles & Permissions: page loads with heading, table, and expected columns', async () => {
    await rolesPermissionsPage.goto();
    await rolesPermissionsPage.assertPageHeadingVisible();
    await rolesPermissionsPage.assertTableVisible();
    await rolesPermissionsPage.assertTableColumnHeaders(EXPECTED_PERMISSION_COLUMNS);
    await rolesPermissionsPage.assertSaveChangesDisabled();

    richReport.list('Permission Table Columns', EXPECTED_PERMISSION_COLUMNS);
    await richReport.screenshot(page, 'Roles & Permissions (Admin) - Page loaded', { fullPage: false });
  });

  for (const groupLabel of GROUPS_TO_VERIFY_EXPAND_COLLAPSE) {
    await verifyGroupExpandCollapse(page, richReport, rolesPermissionsPage, groupLabel);
  }
  richReport.list('Groups Verified - Expand/Collapse', GROUPS_TO_VERIFY_EXPAND_COLLAPSE);

  await verifyNavigationTreeStability(page, richReport, rolesPermissionsPage);

  await rolesPermissionsPage.ensureFirstGroupExpanded();
  const childLabel = await rolesPermissionsPage.getRowLabel(rolesPermissionsPage.firstEditableRowUnderFirstGroup());
  const groupLabel = await rolesPermissionsPage.getRowLabel(rolesPermissionsPage.firstGroupRow());

  const roles: PermissionRole[] = ['Admin', 'Operations', 'Business'];
  for (const role of roles) {
    await verifyPermissionRoundTrip(page, richReport, rolesPermissionsPage, childLabel, role);
  }
  // Also covers a group-header row - structurally different from a child row (it also renders its
  // own expand/collapse chevron in the same first cell).
  await verifyPermissionRoundTrip(page, richReport, rolesPermissionsPage, groupLabel, 'Business');

  // Header UI permissions: the Notifications Bell round trip has a real, observable header
  // consequence (checked at each refresh), and the Dark/Light Mode toggle switch itself (not
  // permission-gated - see verifyDarkModeToggle's own comment).
  await verifyNotificationsBellHeaderPermission(page, richReport, rolesPermissionsPage);
  await verifyDarkModeToggle(page, richReport, rolesPermissionsPage);
}

interface RolesPermissionsRoleUser {
  role: PermissionRole;
  username: string;
  password: string;
  // Admin is the only role the app grants Roles & Permissions access to - Operations and Business
  // don't get the sidebar link and are redirected away if they hit the route directly (same
  // access pattern as Configuration and Users).
  accessible: boolean;
}

const ROLES_PERMISSIONS_ROLE_USERS: RolesPermissionsRoleUser[] = [
  { role: 'Admin', username: ADMIN_USERNAME, password: ADMIN_PASSWORD, accessible: true },
  { role: 'Operations', username: OPERATIONS_USERNAME, password: OPERATIONS_PASSWORD, accessible: false },
  { role: 'Business', username: BUSINESS_USERNAME, password: BUSINESS_PASSWORD, accessible: false },
];

/**
 * Runs the full Roles & Permissions regression flow for one logged-in user: logs in, then either
 * confirms the role has no access (Operations/Business today) or runs the full Admin flow (page
 * load, UI elements, section expand/collapse, and every permission round trip). Logs out at the
 * end so the next user in the loop starts from a clean session.
 */
async function runRolesPermissionsFlow(
  page: Page,
  loginPage: LoginPage,
  rolesPermissionsPage: RolesPermissionsPage,
  richReport: RichReport,
  user: RolesPermissionsRoleUser,
): Promise<void> {
  await test.step(`Log in as ${user.role} (${maskUsername(user.username)})`, async () => {
    await loginPage.goto();
    await loginPage.login(user.username, user.password);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
  });

  if (!user.accessible) {
    await test.step(`Verify Roles & Permissions is not accessible to the ${user.role} role`, async () => {
      await rolesPermissionsPage.assertRolesPermissionsNotAccessible();
      await richReport.screenshot(page, `Left navigation (${user.role}) - Roles & Permissions menu not displayed`);
      richReport.highlight(
        `${user.role} - Roles & Permissions Access`,
        { Role: user.role, Result: 'Roles & Permissions nav link hidden and /admin/roles route redirects away' },
        'success',
      );
    });
    await rolesPermissionsPage.logout();
    return;
  }

  await test.step('Verify the Roles & Permissions menu is visible and accessible', async () => {
    await expect(page.getByRole('link', { name: 'Roles & Permissions', exact: true })).toBeVisible();
  });

  await runRolesPermissionsAdminFlow(page, richReport, rolesPermissionsPage);

  richReport.highlight(
    `${user.role} - Roles & Permissions Regression`,
    {
      Result:
        'Page load, UI elements, section expand/collapse, and every permission update round trip all verified - no permission changes remain',
    },
    'success',
  );

  await rolesPermissionsPage.logout();
}

test('TC67 - Verify the Roles & Permissions regression suite (page load, UI elements, section expand/collapse, permission update/save/persist round trips, and role-based access) for the Admin, Operations, and Business roles @regression', async ({
  page,
  loginPage,
  rolesPermissionsPage,
  richReport,
}) => {
  // Several save+reload round trips across 3 roles, plus the navigation tree stability check's
  // deliberately-paced 36 toggles (2 cycles x 9 sections x 2 phases, ~5s settle each) - generous
  // headroom over that alone, consistent with the other long-running role-based regression suites
  // (Vendor Config's TC64/65 use 420s for a similar reason).
  test.setTimeout(420_000);

  richReport.scenario(
    'For each of the Admin, Operations, and Business roles: log in and verify Roles & Permissions\' actual access ' +
      'behavior for that role. Where it\'s accessible (Admin today), verify the page load (heading, table, ' +
      'expected columns), that the first group section can be expanded and collapsed, and that a permission ' +
      'checkbox update - on a child row (every role column) and a group-header row - can be saved, verified, ' +
      'restored, saved again, and confirmed unchanged after a page refresh. Where it\'s not accessible (Operations ' +
      'and Business today), verify that denial directly instead of assuming parity with Admin.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Password', maskPassword());

  await page.setViewportSize({ width: 1920, height: 1080 });

  const rolesValidated: string[] = [];
  for (const user of ROLES_PERMISSIONS_ROLE_USERS) {
    richReport.fact(`${user.role} Username`, maskUsername(user.username));
    await runRolesPermissionsFlow(page, loginPage, rolesPermissionsPage, richReport, user);
    rolesValidated.push(user.role);
  }

  richReport.list('Roles Validated', rolesValidated);
  richReport.highlight(
    'Roles & Permissions Role-Based Regression',
    {
      Result:
        'Verified the full Roles & Permissions regression flow for Admin, and verified actual (denied) access for Operations and Business',
    },
    'success',
  );
});
