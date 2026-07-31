import { test, expect } from '../fixtures/page-fixtures';
import { EXPECTED_PERMISSION_COLUMNS } from '../pages/rolesPermissions.page';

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
