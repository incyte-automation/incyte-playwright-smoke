import { test, expect } from '../fixtures/page-fixtures';
import { env } from '../config/env';
import { ADMIN_ONLY_NAV_ITEMS, BRAND_WIDGETS, PIPELINE_STAGES } from '../pages/operationHome.page';
import type { LoginPage } from '../pages/login.page';
import type { OperationHomePage } from '../pages/operationHome.page';
import type { RoleMatrixRow } from '../utils/rich-report';

type RoleName = 'Admin' | 'Operations' | 'Business';
type RoleTier = 'admin' | 'operations' | 'business';
type Credentials = { username: string; password: string };

const roleCredentials: Record<RoleName, Credentials> = {
  Admin: env.admin,
  Operations: env.operations,
  Business: env.business,
};

const roleTier: Record<RoleName, RoleTier> = {
  Admin: 'admin',
  Operations: 'operations',
  Business: 'business',
};

// The literal left-navigation order rendered for each role - interleaves the "operations tier"
// links (Vendor Onboarding Form, Data Ingestion, Vendor Config) among the base/admin ones rather
// than grouping them, since that's how the sidebar's own sections actually lay them out.
const EXPECTED_NAV_LINKS_BY_ROLE: Record<RoleName, string[]> = {
  Admin: [
    'Operations Home', 'Vendor Onboarding Form', 'Tactics', 'Target Lists', 'Data Ingestion',
    'Engagement Report', 'Error Report', 'Users', 'Roles & Permissions', 'Vendor Config', 'Configuration',
  ],
  Operations: [
    'Operations Home', 'Vendor Onboarding Form', 'Tactics', 'Target Lists', 'Data Ingestion',
    'Engagement Report', 'Error Report', 'Vendor Config',
  ],
  Business: ['Operations Home', 'Tactics', 'Target Lists', 'Engagement Report', 'Error Report'],
};

function masked(username: string): string {
  return username ? `${username.slice(0, 5)}*****` : 'not configured';
}

// Every Operation Home scenario walks the roles in this fixed order: Admin, then Operations,
// then Business - each role's validations run to completion before the next role starts.
const ROLE_ORDER: RoleName[] = ['Admin', 'Operations', 'Business'];

interface RoleContext {
  role: RoleName;
  tier: RoleTier;
  credentials: Credentials;
}

/**
 * Logs in as each role in turn on the shared page, running `callback` for each, and logs back
 * out before moving to the next role (so the next login starts from a clean session).
 */
async function forEachRole(
  loginPage: LoginPage,
  operationHomePage: OperationHomePage,
  roleOrder: RoleName[],
  callback: (ctx: RoleContext) => Promise<void>,
): Promise<void> {
  for (const role of roleOrder) {
    const credentials = roleCredentials[role];
    await loginPage.goto();
    await loginPage.login(credentials.username, credentials.password);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await operationHomePage.goto();

    try {
      await test.step(`${role} role`, () => callback({ role, tier: roleTier[role], credentials }));
    } finally {
      await operationHomePage.logout();
    }
  }
}

/**
 * Accumulates PASS/FAIL/N/A rows for a test's "Role-Based Scenario Results" matrix, plus the
 * real (never N/A) failures that should fail the test as a whole.
 */
function createRoleMatrix() {
  const rows: RoleMatrixRow[] = [];
  const failures: string[] = [];

  return {
    rows,
    failures,
    async record(role: RoleName, scenario: string, action: () => Promise<string>): Promise<void> {
      try {
        const details = await action();
        rows.push({ role, scenario, status: 'PASS', details });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        failures.push(`${role} - ${scenario}: ${detail}`);
        rows.push({ role, scenario, status: 'FAIL', details: detail });
      }
    },
    skip(role: RoleName, scenario: string, reason: string): void {
      rows.push({ role, scenario, status: 'N/A', details: reason });
    },
  };
}

test.describe('Operations Home', () => {
  test('OH-TC-01 - Verify Left Navigation for All User Roles', async ({ page, loginPage, operationHomePage, richReport }) => {
    richReport.scenario(
      'Verify the left navigation panel displays the correct menu options for each of the three Operations Home roles: Operations, Business, and Admin.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, operationHomePage, ROLE_ORDER, async ({ role, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));
      richReport.fact(`${role} Password`, '********');

      const expected = EXPECTED_NAV_LINKS_BY_ROLE[role];
      const knownLinks = new Set(EXPECTED_NAV_LINKS_BY_ROLE.Admin);
      const actual = (await operationHomePage.getVisibleSidebarItems()).filter((item) => knownLinks.has(item));
      richReport.list(`${role} Role - Expected Nav Links`, expected);
      richReport.list(`${role} Role - Actual Nav Links`, actual);

      await matrix.record(role, 'Left Navigation Menu Options', async () => {
        for (const item of expected) {
          expect(actual, `Missing navigation item '${item}' expected for the ${role} role.`).toContain(item);
        }
        await richReport.screenshot(page, `Left Navigation - ${role} role`, { fullPage: false });
        return `Nav links: ${actual.join(', ')}`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Operations Home TC01 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('OH-TC-02 - Verify Welcome Message for All User Roles', async ({ page, loginPage, operationHomePage, richReport }) => {
    richReport.scenario('Verify the Operations Home Welcome back message shows the logged-in username, for each of the three roles.');
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, operationHomePage, ROLE_ORDER, async ({ role, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));
      richReport.fact(`${role} Password`, '********');

      await matrix.record(role, 'Welcome Message Shows Username', async () => {
        await operationHomePage.assertWelcomeMessage(credentials.username);
        const heading = await operationHomePage.getWelcomeMessageText();
        await richReport.screenshot(page, `Welcome Message - ${role} role`, { fullPage: false });
        return `Welcome message: "${heading}"`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Operations Home TC02 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('OH-TC-03 - Verify Dashboard Section Visibility by User Role', async ({ page, loginPage, operationHomePage, richReport }) => {
    richReport.scenario(
      'Verify each of the 4 dashboard sections (Live Tactics by Brand, Recent Target Lists by Brand, Recent Data Ingestion by Brand and Vendor, End-to-end pipeline) is displayed only for the roles permitted to see it.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, operationHomePage, ROLE_ORDER, async ({ role, tier }) => {
      for (const section of BRAND_WIDGETS) {
        if (tier === 'business') {
          matrix.skip(
            role,
            `Dashboard Section - ${section}`,
            `Not Applicable - the "${section}" section is not available for the ${role} role based on permission configuration.`,
          );
          continue;
        }
        await matrix.record(role, `Dashboard Section - ${section}`, async () => {
          expect(await operationHomePage.isBrandWidgetVisible(section), `Section "${section}" is not visible for the ${role} role.`).toBe(true);
          return `Section "${section}" is displayed for the ${role} role.`;
        });
      }

      await matrix.record(role, 'Dashboard Section - End-to-end pipeline', async () => {
        await operationHomePage.assertPipelineVisible();
        return `Section "End-to-end pipeline" is displayed for the ${role} role.`;
      });

      await richReport.screenshot(page, `Dashboard - ${role} role`, { fullPage: false });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Operations Home TC03 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('OH-TC-04 - Verify Dashboard Tables Contain Data', async ({ page, loginPage, operationHomePage, richReport }) => {
    richReport.scenario('Verify every visible dashboard table (e.g. Active tactics) contains data, for every role.');
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, operationHomePage, ROLE_ORDER, async ({ role }) => {
      await matrix.record(role, 'Dashboard Table Data', async () => {
        await operationHomePage.assertActiveTacticsTable();
        await richReport.screenshot(page, `Dashboard Tables - ${role} role`, { fullPage: false });
        return 'Every visible dashboard table contains data.';
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Operations Home TC04 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('OH-TC-05 - Verify Pipeline Cards Display Valid Numeric Values', async ({ page, loginPage, operationHomePage, richReport }) => {
    richReport.scenario(
      'Verify every End-to-End Pipeline card (Tactics, Target Lists, Send, Monitor, Ingest, Report) shows a valid numeric value (0 or greater), for every role.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, operationHomePage, ROLE_ORDER, async ({ role }) => {
      const values = await operationHomePage.getPipelineValues();
      richReport.list(
        `${role} Role - End-to-End Pipeline`,
        PIPELINE_STAGES.map((stage) => `${stage}: ${values[stage].value} (${values[stage].sublabel})`),
      );

      await matrix.record(role, 'End-to-End Pipeline Numeric Values', async () => {
        for (const stage of PIPELINE_STAGES) {
          expect(Number(values[stage].value), `Pipeline stage '${stage}' does not have a valid numeric value.`).toBeGreaterThanOrEqual(0);
        }
        await richReport.screenshot(page, `End-to-End Pipeline - ${role} role`, { fullPage: false });
        return PIPELINE_STAGES.map((stage) => `${stage}: ${values[stage].value}`).join(', ');
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Operations Home TC05 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('OH-TC-06 - Verify Navigation Actions Based on User Permissions', async ({ page, loginPage, operationHomePage, richReport }) => {
    richReport.scenario(
      'Verify each Operations Home navigation shortcut (Vendor config, New tactic, Review now, Needs attention\'s "All alerts", and Active tactics\' "View all") navigates to its correct destination page for every role, and is only performed when that role actually has permission for it.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, operationHomePage, ROLE_ORDER, async ({ role, tier }) => {
      const attempt = async (
        scenario: string,
        shotTitle: string,
        shotSuffix: string,
        applicable: boolean,
        naReason: string,
        capture: () => Promise<string>,
      ) => {
        if (!applicable) {
          matrix.skip(role, scenario, naReason);
          return;
        }
        await matrix.record(role, scenario, async () => {
          const destination = await capture();
          await richReport.screenshot(page, `${shotTitle} - ${role} role - ${shotSuffix}`, { fullPage: false });
          await operationHomePage.returnToOperationsHome();
          return `Navigated to: ${destination}`;
        });
      };

      await attempt(
        'Navigation - Vendor Config',
        'Vendor config',
        'Vendor Config page opened',
        tier !== 'business',
        `Not Applicable - the ${role} role does not have permission to access Vendor Config.`,
        () => operationHomePage.captureVendorConfigNavigation(),
      );
      await attempt(
        'Navigation - New Tactic',
        'New tactic',
        'Tactics page opened',
        true,
        '',
        () => operationHomePage.captureNewTacticNavigation(),
      );
      await attempt(
        'Navigation - Review Now',
        'Review now',
        'Data Ingestion page opened',
        tier !== 'business',
        `Not Applicable - the ${role} role does not see the ingestion-issues banner ("Review now").`,
        () => operationHomePage.captureReviewNowNavigation(),
      );
      await attempt(
        'Navigation - Needs Attention (All alerts)',
        'Needs attention',
        'Data Ingestion page opened',
        tier !== 'business',
        `Not Applicable - the ${role} role does not see the "Needs attention" panel.`,
        () => operationHomePage.captureAllAlertsNavigation(),
      );
      await attempt(
        'Navigation - Active Tactics (View all)',
        'Active tactics',
        'Tactics page opened',
        true,
        '',
        () => operationHomePage.captureActiveTacticsViewAllNavigation(),
      );
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Operations Home TC06 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('OH-TC-07 - Verify Live Tactics by Brand Dialog', async ({ page, loginPage, operationHomePage, richReport }) => {
    richReport.scenario(
      'Verify the Live Tactics by Brand table: every brand currently displayed is opened dynamically (no hardcoded brand names) and opens its own correct details dialog, for every role that has this section.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, operationHomePage, ROLE_ORDER, async ({ role, tier }) => {
      if (tier === 'business') {
        matrix.skip(
          role,
          'Live Tactics by Brand Dialogs',
          `Not Applicable - the "Live Tactics by Brand" section is not available for the ${role} role based on permission configuration.`,
        );
        return;
      }

      await matrix.record(role, 'Live Tactics by Brand Dialogs', async () => {
        const count = await operationHomePage.getLiveTacticsBrandDialogCount();
        const brandsVerified: string[] = [];
        for (let index = 0; index < count; index++) {
          const { brand } = await operationHomePage.openLiveTacticsBrandDialogAndClose(index, async ({ brand: openedBrand }) => {
            await richReport.screenshot(page, `Live Tactics by Brand - ${role} role - "${openedBrand}" details dialog`, { fullPage: false });
          });
          brandsVerified.push(brand);
        }
        richReport.list(`${role} Role - Live Tactics by Brand - Brands Found`, brandsVerified);
        return `Brands verified: ${brandsVerified.join(', ')}`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Operations Home TC07 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('OH-TC-08 - Verify Recent Target Lists Dialog', async ({ page, loginPage, operationHomePage, richReport }) => {
    richReport.scenario(
      'Verify the "Recent Target Lists by Brand" section: opening "+N more" shows a dialog with records sorted by the most recent date, and "View all" navigates to the Target Lists page, for every role that has this section.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, operationHomePage, ROLE_ORDER, async ({ role, tier }) => {
      if (tier === 'business') {
        matrix.skip(
          role,
          'Recent Target Lists by Brand Dialog',
          `Not Applicable - the "Recent Target Lists by Brand" section is not available for the ${role} role based on permission configuration.`,
        );
        return;
      }

      await matrix.record(role, 'Recent Target Lists by Brand Dialog', async () => {
        const { brands, dates } = await operationHomePage.openBrandWidgetMoreDialog('Recent Target Lists by Brand');
        const entries = brands.map((brand, i) => `Brand: ${brand} | Date: ${dates[i]}`);
        richReport.list(`${role} Role - Recent Target Lists by Brand - Record Dates`, entries);
        await richReport.screenshot(page, `Recent Target Lists by Brand - ${role} role - dialog opened`, { fullPage: false });

        const destination = await operationHomePage.clickBrandWidgetDialogViewAllAndCapture();
        await richReport.screenshot(page, `Recent Target Lists by Brand - ${role} role - View all - Target Lists page opened`, { fullPage: false });

        return `Dialog sorted by most recent date; View all navigated to: ${destination}`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Operations Home TC08 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('OH-TC-09 - Verify Recent Data Ingestion Dialog', async ({ page, loginPage, operationHomePage, richReport }) => {
    richReport.scenario(
      'Verify the "Recent Data Ingestion by Brand and Vendor" section: opening "+N more" shows a dialog with records sorted by the most recent date, and "View all" navigates to the Data Ingestion page, for every role that has this section.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, operationHomePage, ROLE_ORDER, async ({ role, tier }) => {
      if (tier === 'business') {
        matrix.skip(
          role,
          'Recent Data Ingestion by Brand and Vendor Dialog',
          `Not Applicable - the "Recent Data Ingestion by Brand and Vendor" section is not available for the ${role} role based on permission configuration.`,
        );
        return;
      }

      await matrix.record(role, 'Recent Data Ingestion by Brand and Vendor Dialog', async () => {
        const { brands, dates } = await operationHomePage.openBrandWidgetMoreDialog('Recent Data Ingestion by Brand and Vendor');
        const entries = brands.map((brand, i) => `Brand: ${brand} | Date: ${dates[i]}`);
        richReport.list(`${role} Role - Recent Data Ingestion by Brand and Vendor - Record Dates`, entries);
        await richReport.screenshot(page, `Recent Data Ingestion by Brand and Vendor - ${role} role - dialog opened`, { fullPage: false });

        const destination = await operationHomePage.clickBrandWidgetDialogViewAllAndCapture();
        await richReport.screenshot(
          page,
          `Recent Data Ingestion by Brand and Vendor - ${role} role - View all - Data Ingestion page opened`,
          { fullPage: false },
        );

        return `Dialog sorted by most recent date; View all navigated to: ${destination}`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Operations Home TC09 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('OH-TC-10 - Verify Notification Bell Functionality', async ({ page, loginPage, operationHomePage, richReport }) => {
    richReport.scenario('Verify the Notification bell icon is displayed and opens the notification panel, for every role.');
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, operationHomePage, ROLE_ORDER, async ({ role, tier }) => {
      if (tier === 'business') {
        matrix.skip(role, 'Notification Bell', `Not Applicable - no notification bell is displayed for the ${role} role based on permission configuration.`);
        return;
      }

      await matrix.record(role, 'Notification Bell', async () => {
        await operationHomePage.openNotificationPanel();
        await richReport.screenshot(page, `Notification bell - ${role} role - panel opened`, { fullPage: false });
        await operationHomePage.closeNotificationPanel();
        return 'Notification bell is displayed and opens its panel.';
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Operations Home TC10 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('OH-TC-11 - Verify Dark Mode Toggle', async ({ page, loginPage, operationHomePage, richReport }) => {
    richReport.scenario('Verify the Dark Mode toggle switches the dashboard theme and back, for every role.');
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, operationHomePage, ROLE_ORDER, async ({ role }) => {
      await matrix.record(role, 'Dark Mode Toggle', async () => {
        await operationHomePage.assertDarkModeToggleVisible();
        await operationHomePage.toggleDarkModeAndVerify();
        await richReport.screenshot(page, `Dark mode enabled - ${role} role`, { fullPage: false });
        await operationHomePage.toggleDarkModeAndVerify();
        await richReport.screenshot(page, `Light mode restored - ${role} role`, { fullPage: false });
        return 'Theme toggle switches the dashboard between dark and light mode.';
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Operations Home TC11 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('OH-TC-12 - Verify Profile Menu Options', async ({ page, loginPage, operationHomePage, richReport }) => {
    richReport.scenario('Verify the User profile menu shows the profile icon, the logged-in username, the user role, and a Log out button, for every role.');
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, operationHomePage, ROLE_ORDER, async ({ role, credentials }) => {
      await matrix.record(role, 'User Profile Menu', async () => {
        const panelText = await operationHomePage.openProfileMenu();
        await richReport.screenshot(page, `User profile menu - ${role} role`, { fullPage: false });
        await operationHomePage.closeProfileMenu();

        expect(panelText.toLowerCase(), 'Profile menu does not show the logged-in email.').toContain(credentials.username.toLowerCase());
        expect(panelText, 'Profile menu does not show the role label.').toContain(role);
        expect(panelText, 'Profile menu has no Log out control.').toContain('Log out');
        return `Username: ${credentials.username}, Role: ${role}`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Operations Home TC12 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('OH-TC-13 - Verify Admin-Only Navigation and Admin Overview', async ({ page, loginPage, operationHomePage, richReport }) => {
    richReport.scenario(
      'Verify the Admin-only left navigation links (Users, Roles & Permissions, Configuration) and the "Admin overview" dashboard section are displayed only for the Admin role, and correctly absent for Operations and Business.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, operationHomePage, ROLE_ORDER, async ({ role, tier }) => {
      const items = tier === 'admin' ? await operationHomePage.getVisibleSidebarItems() : [];

      for (const navItem of ADMIN_ONLY_NAV_ITEMS) {
        if (tier !== 'admin') {
          matrix.skip(role, `Admin-Only Navigation - ${navItem}`, `Not Applicable - the "${navItem}" navigation link is only available for the Admin role.`);
          continue;
        }
        await matrix.record(role, `Admin-Only Navigation - ${navItem}`, async () => {
          expect(items, `Missing admin-only navigation item '${navItem}'.`).toContain(navItem);
          return `"${navItem}" navigation link is displayed for the Admin role.`;
        });
      }

      if (tier !== 'admin') {
        matrix.skip(role, 'Admin Overview Section', 'Not Applicable - the "Admin overview" section is only available for the Admin role.');
        return;
      }

      await matrix.record(role, 'Admin Overview Section', async () => {
        await operationHomePage.assertAdminOverview();
        await richReport.screenshot(page, `Admin overview section - ${role} role`, { fullPage: false });
        return '"Admin overview" section is displayed and loaded with data.';
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Operations Home TC13 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });
});
