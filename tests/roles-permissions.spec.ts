import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/page-fixtures';
import { EXPECTED_PERMISSION_COLUMNS } from '../pages/rolesPermissions.page';
import type { RolesPermissionsPage } from '../pages/rolesPermissions.page';
import type { RichReport } from '../utils/rich-report';

// Credentials are loaded from .env via dotenv (configured in playwright.config.ts)
const BASE_URL = process.env.BASE_URL ?? '';
const USERNAME = process.env.APP_USERNAME ?? '';
const PASSWORD = process.env.APP_PASSWORD ?? '';

function maskUsername(username: string): string {
  return `${username.slice(0, 5)}*****`;
}

function maskPassword(): string {
  return '********';
}

// ----- TC17: Roles & Permissions smoke - structure, expand/collapse, scroll, theme, sidebar -----
// Purely read-only: no checkbox is ever toggled and Save Changes is never clicked.

/** The major sections this suite expects to still exist, as a minimum baseline - not the sole
 * source of truth. The table's actual group list is always read live (see
 * {@link RolesPermissionsPage.getAllGroupLabels}), and any section beyond this list is verified
 * and reported too, never silently ignored. */
const KNOWN_MAJOR_SECTIONS = [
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

async function verifyPageLoadsCleanly(page: Page, richReport: RichReport, rolesPermissionsPage: RolesPermissionsPage): Promise<void> {
  await test.step('Page loads successfully with no application or console errors', async () => {
    await rolesPermissionsPage.assertPageHeadingVisible();
    await rolesPermissionsPage.assertTableVisible();
    await rolesPermissionsPage.assertNoApplicationError('Roles & Permissions');

    const rowCount = await rolesPermissionsPage.getRowCount();
    expect(rowCount, 'Roles & Permissions table has no rows - permission data did not load.').toBeGreaterThan(0);

    richReport.fact('Roles & Permissions - Rows Loaded', String(rowCount));
    await richReport.screenshot(page, 'Roles & Permissions - Page Loaded', { fullPage: false });
  });
}

async function verifyColumnsDisplayed(richReport: RichReport, rolesPermissionsPage: RolesPermissionsPage): Promise<void> {
  await test.step('The Page / Widget / Action, Admin, Operations, and Business columns are displayed', async () => {
    await rolesPermissionsPage.assertTableColumnHeaders(EXPECTED_PERMISSION_COLUMNS);
    richReport.list('Permission Table Columns', EXPECTED_PERMISSION_COLUMNS);
  });
}

async function verifySaveChangesButtonState(richReport: RichReport, rolesPermissionsPage: RolesPermissionsPage): Promise<void> {
  await test.step('The Save Changes button is visible and correctly reflects the unedited (clean) state', async () => {
    // Visible, and - since nothing on this page has been touched yet - disabled: the app only
    // enables it once a permission is actually changed, so "enabled" here would be asserting a
    // state that never legitimately occurs on a fresh load. Confirming its live, correct clean
    // state (rather than a fixed "enabled") is what actually proves the button works.
    await rolesPermissionsPage.assertSaveChangesButtonVisible();
    await rolesPermissionsPage.assertSaveChangesDisabled();
    richReport.fact('Save Changes Button', 'Visible, disabled (no unsaved changes)');
  });
}

async function verifyRoleControlsOnEveryRow(richReport: RichReport, rolesPermissionsPage: RolesPermissionsPage): Promise<void> {
  await test.step('Every permission row renders Admin, Operations, and Business controls', async () => {
    const childRowsChecked = await rolesPermissionsPage.assertEveryChildRowHasRoleControls();
    expect(childRowsChecked, 'No child permission rows were found to verify.').toBeGreaterThan(0);
    richReport.fact('Permission Rows Verified', `${childRowsChecked} row(s), each with Admin/Operations/Business controls`);
  });
}

async function verifyMajorSectionsPresent(richReport: RichReport, rolesPermissionsPage: RolesPermissionsPage): Promise<string[]> {
  return test.step('Every expected major permission section is present - read live, not assumed', async () => {
    const discoveredGroups = await rolesPermissionsPage.getAllGroupLabels();
    expect(discoveredGroups.length, 'No permission groups were found in the table.').toBeGreaterThan(0);

    for (const expectedSection of KNOWN_MAJOR_SECTIONS) {
      expect(
        discoveredGroups.some((group) => group.startsWith(expectedSection)),
        `Expected section "${expectedSection}" was not found among the table's groups: ${discoveredGroups.join(', ')}`,
      ).toBe(true);
    }

    const extraSections = discoveredGroups.filter(
      (group) => !KNOWN_MAJOR_SECTIONS.some((expectedSection) => group.startsWith(expectedSection)),
    );
    richReport.list('Permission Sections - All Discovered', discoveredGroups);
    if (extraSections.length > 0) {
      richReport.list('Permission Sections - Beyond the Known Baseline', extraSections);
    }
    return discoveredGroups;
  });
}

/**
 * Collapses every discovered group one by one, verifying each one's own child rows disappear
 * (not more, not fewer), then expands them all back one by one in the same order, verifying the
 * table's row count grows back correctly and each group's children reappear in the same order as
 * before. Covers "expand and verify", "collapse and verify", and "expand again for consistency"
 * as a single, coherent round trip - the table loads with every group already expanded by
 * default, so this exercises collapse first and finishes back in that same starting state.
 */
async function verifyGroupExpandCollapseCycle(
  page: Page,
  richReport: RichReport,
  rolesPermissionsPage: RolesPermissionsPage,
  groupLabels: string[],
): Promise<void> {
  const baselineTotalRowCount = await rolesPermissionsPage.getRowCount();

  // Not every group necessarily has children yet (e.g. a newly-added page with no permission
  // rows configured under it yet) - a 0-child group is still verified below, just via a 0 row
  // count delta rather than an assertion that anything specific hides/reappears.
  const childrenByGroup = new Map<string, string[]>();
  for (const groupLabel of groupLabels) {
    childrenByGroup.set(groupLabel, await rolesPermissionsPage.getGroupChildLabels(groupLabel));
  }
  const totalChildren = [...childrenByGroup.values()].reduce((sum, c) => sum + c.length, 0);
  expect(totalChildren, 'No permission group across the entire table has any child rows.').toBeGreaterThan(0);
  richReport.fact('Groups Expanded (Default State)', `${groupLabels.length} group(s), ${totalChildren} child row(s) total`);
  await richReport.screenshot(page, 'Roles & Permissions - All groups expanded', { fullPage: false });

  let expectedRowCount = baselineTotalRowCount;

  await test.step('Collapse every permission group one by one and verify its child rows are hidden', async () => {
    for (const groupLabel of groupLabels) {
      const childCount = childrenByGroup.get(groupLabel)!.length;
      await rolesPermissionsPage.toggleGroup(rolesPermissionsPage.rowByLabel(groupLabel));
      expectedRowCount -= childCount;

      await expect(async () => {
        expect(
          await rolesPermissionsPage.getRowCount(),
          `Expected exactly ${childCount} row(s) to disappear when collapsing "${groupLabel}".`,
        ).toBe(expectedRowCount);
      }).toPass();
      richReport.fact(`${groupLabel} - Collapsed`, `${childCount} child row(s) hidden`);
    }
    await richReport.screenshot(page, 'Roles & Permissions - All groups collapsed', { fullPage: false });
  });

  await test.step('Expand every permission group back one by one and verify its child rows reappear correctly', async () => {
    for (const groupLabel of groupLabels) {
      const childCount = childrenByGroup.get(groupLabel)!.length;
      await rolesPermissionsPage.toggleGroup(rolesPermissionsPage.rowByLabel(groupLabel));
      expectedRowCount += childCount;

      await expect(async () => {
        expect(
          await rolesPermissionsPage.getRowCount(),
          `Expected exactly ${childCount} row(s) to reappear when expanding "${groupLabel}".`,
        ).toBe(expectedRowCount);
      }).toPass();

      const childrenNow = await rolesPermissionsPage.getGroupChildLabels(groupLabel);
      expect(
        childrenNow,
        `"${groupLabel}"'s child rows after expanding do not match its original child rows, in order.`,
      ).toEqual(childrenByGroup.get(groupLabel));
    }
    expect(expectedRowCount, 'Table row count after expanding every group does not match the original baseline.').toBe(
      baselineTotalRowCount,
    );
    richReport.highlight(
      'Group Expand/Collapse',
      { Groups: String(groupLabels.length), Result: 'Every group collapsed and re-expanded correctly - no rows lost, duplicated, or reordered' },
      'success',
    );
    await richReport.screenshot(page, 'Roles & Permissions - All groups re-expanded', { fullPage: false });
  });
}

/**
 * Scrolls down through every discovered group's row in on-screen order (covering the entire
 * table, top to bottom), confirming each is displayed with its data intact and no application
 * error appears - then repeats the same top-to-bottom pass a second time, confirming the page is
 * still stable (same heading, same row count, still no application error) rather than degrading
 * after repeated scrolling.
 */
async function verifyScrollStability(
  page: Page,
  richReport: RichReport,
  rolesPermissionsPage: RolesPermissionsPage,
  groupLabels: string[],
): Promise<void> {
  await test.step('Scroll through the entire page and verify every section is displayed without issues', async () => {
    for (const groupLabel of groupLabels) {
      const row = rolesPermissionsPage.rowByLabel(groupLabel);
      await row.scrollIntoViewIfNeeded();
      await expect(row, `Section "${groupLabel}" is not visible after scrolling to it.`).toBeVisible();
    }
    await rolesPermissionsPage.assertNoApplicationError('Roles & Permissions');
    richReport.fact('Scroll Pass 1', `${groupLabels.length} section(s) scrolled through and verified visible`);
    await richReport.screenshot(page, 'Roles & Permissions - Scrolled to bottom', { fullPage: false });
  });

  await test.step('Scroll through the page a second time and verify it remains stable', async () => {
    const rowCountBefore = await rolesPermissionsPage.getRowCount();

    await rolesPermissionsPage.rowByLabel(groupLabels[0]).scrollIntoViewIfNeeded();
    for (const groupLabel of groupLabels) {
      await rolesPermissionsPage.rowByLabel(groupLabel).scrollIntoViewIfNeeded();
    }

    await rolesPermissionsPage.assertPageHeadingVisible();
    await rolesPermissionsPage.assertTableVisible();
    await rolesPermissionsPage.assertNoApplicationError('Roles & Permissions');
    expect(await rolesPermissionsPage.getRowCount(), 'Row count changed after a second scroll pass.').toBe(rowCountBefore);

    richReport.highlight(
      'Scroll Stability',
      { Result: 'Page remained stable (same heading, table, and row count) after scrolling through it twice' },
      'success',
    );
    await richReport.screenshot(page, 'Roles & Permissions - After second scroll pass', { fullPage: false });
  });
}

async function verifySidebarCollapseExpand(page: Page, richReport: RichReport, rolesPermissionsPage: RolesPermissionsPage): Promise<void> {
  await test.step('The left navigation panel collapses and expands correctly', async () => {
    const originalWidth = await rolesPermissionsPage.getSidebarWidth();

    await rolesPermissionsPage.toggleSidebarCollapse();
    await rolesPermissionsPage.assertSidebarCollapsed(originalWidth);
    await richReport.screenshot(page, 'Roles & Permissions - Sidebar collapsed', { fullPage: false });

    await rolesPermissionsPage.toggleSidebarCollapse();
    await rolesPermissionsPage.assertSidebarExpanded(originalWidth);
    await richReport.screenshot(page, 'Roles & Permissions - Sidebar expanded', { fullPage: false });

    richReport.highlight(
      'Left Navigation Collapse/Expand',
      { Result: 'Panel collapsed (narrower, labels hidden, icons visible) and expanded back to its original width correctly' },
      'success',
    );
  });
}

async function verifyDarkModeToggle(page: Page, richReport: RichReport, rolesPermissionsPage: RolesPermissionsPage): Promise<void> {
  await test.step('The Dark Mode toggle switches the theme in both directions', async () => {
    await rolesPermissionsPage.assertDarkModeToggleVisible();

    await rolesPermissionsPage.toggleDarkModeAndVerify();
    await richReport.screenshot(page, 'Roles & Permissions - Dark Mode enabled', { fullPage: false });

    await rolesPermissionsPage.toggleDarkModeAndVerify();
    await richReport.screenshot(page, 'Roles & Permissions - Light Mode restored', { fullPage: false });

    richReport.highlight(
      'Dark Mode Toggle',
      { Result: 'Theme switched from Light to Dark and back, confirmed via the <html> "dark" class and toggle title each time' },
      'success',
    );
  });
}

test('RP_TC_92 - Verify the Roles & Permissions page loads successfully and a permission checkbox can be selected and unselected without saving changes @smoke', async ({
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

  await test.step('Verify the page title and permissions table are displayed with the expected columns, and no application error is shown', async () => {
    await rolesPermissionsPage.assertPageHeadingVisible();
    await rolesPermissionsPage.assertTableVisible();
    await rolesPermissionsPage.assertTableColumnHeaders(EXPECTED_PERMISSION_COLUMNS);
    await rolesPermissionsPage.assertNoApplicationError('Roles & Permissions');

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

test('RP_TC_93 - Verify the Roles & Permissions page structure, group expand/collapse, scroll stability, sidebar, and theme toggle @smoke', async ({
  page,
  loginPage,
  rolesPermissionsPage,
  richReport,
}) => {
  test.setTimeout(120_000);

  richReport.scenario(
    'Navigate to Roles & Permissions and verify: the page loads with no application or console errors; the ' +
      'Page/Widget/Action, Admin, Operations, and Business columns are displayed; the Save Changes button is ' +
      'visible and correctly disabled (no unsaved changes); every permission row renders all three role controls; ' +
      "every expected major section is present (discovered live, not hardcoded); every group's expand and " +
      'collapse works correctly and consistently; the page stays stable while scrolling through it repeatedly; ' +
      'the left navigation panel collapses and expands correctly; and the Dark Mode toggle switches the theme in ' +
      'both directions - never checking/unchecking a permission or clicking Save Changes.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await page.setViewportSize({ width: 1920, height: 1080 });

  await test.step('Log in and navigate to the Roles & Permissions page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    rolesPermissionsPage.clearConsoleErrors();
    await rolesPermissionsPage.goto();
  });

  await verifyPageLoadsCleanly(page, richReport, rolesPermissionsPage);
  await verifyColumnsDisplayed(richReport, rolesPermissionsPage);
  await verifySaveChangesButtonState(richReport, rolesPermissionsPage);
  await verifyRoleControlsOnEveryRow(richReport, rolesPermissionsPage);
  const groupLabels = await verifyMajorSectionsPresent(richReport, rolesPermissionsPage);
  await verifyGroupExpandCollapseCycle(page, richReport, rolesPermissionsPage, groupLabels);
  await verifyScrollStability(page, richReport, rolesPermissionsPage, groupLabels);
  await verifySidebarCollapseExpand(page, richReport, rolesPermissionsPage);
  await verifyDarkModeToggle(page, richReport, rolesPermissionsPage);

  await test.step('No browser console errors were logged throughout this test', async () => {
    rolesPermissionsPage.assertNoConsoleErrors('Roles & Permissions');
  });

  richReport.highlight(
    'Roles & Permissions Smoke (Structure, Expand/Collapse, Scroll, Sidebar, Theme)',
    {
      Result:
        'Page structure, columns, Save Changes state, role controls, major sections, group expand/collapse, ' +
        'scroll stability, sidebar collapse/expand, and Dark Mode toggle all verified - no permission changes ' +
        'made and Save Changes never clicked',
    },
    'success',
  );
});
