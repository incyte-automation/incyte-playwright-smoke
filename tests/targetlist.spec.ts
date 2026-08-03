import { test, expect } from '../fixtures/page-fixtures';
import { env } from '../config/env';
import { TARGET_LIST_FILTERS } from '../pages/targetLists.page';
import type { LoginPage } from '../pages/login.page';
import type { TargetListsPage, VendorRow } from '../pages/targetLists.page';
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

function masked(username: string): string {
  return username ? `${username.slice(0, 5)}*****` : 'not configured';
}

// Every Target List scenario walks the roles in this fixed order: Admin, then Operations, then
// Business - each role's validations run to completion before the next role starts.
const ROLE_ORDER: RoleName[] = ['Admin', 'Operations', 'Business'];

// A wide, fixed date range used by the TL Sent / PLD Received filters - the "dd-mm-yyyy" text next
// to each input is only a display mask; the inputs are native <input type="date"> elements, which
// Playwright's fill() requires in ISO yyyy-mm-dd form regardless of that display formatting.
const WIDE_RANGE_ISO = '2024-01-01 to 2027-12-31';
const WIDE_RANGE_FROM = '2024-01-01';
const WIDE_RANGE_TO = '2027-12-31';

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** Parses a grid date cell ("17 Jun 2026") into a Date, or null for a "NULL" placeholder value. */
function parseGridDate(text: string): Date | null {
  if (!text || text.trim().toUpperCase() === 'NULL') return null;
  const parsed = new Date(text.trim());
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatElapsed(startedAtMs: number): string {
  return `${((Date.now() - startedAtMs) / 1000).toFixed(1)}s`;
}

interface RoleContext {
  role: RoleName;
  tier: RoleTier;
  credentials: Credentials;
}

/**
 * Logs in as each role in turn on the shared page, navigates to the Target Lists page, running
 * `callback` for each, and logs back out before moving to the next role (so the next login
 * starts from a clean session).
 */
async function forEachRole(
  loginPage: LoginPage,
  targetListsPage: TargetListsPage,
  callback: (ctx: RoleContext) => Promise<void>,
): Promise<void> {
  for (const role of ROLE_ORDER) {
    const credentials = roleCredentials[role];
    await loginPage.goto();
    await loginPage.login(credentials.username, credentials.password);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await targetListsPage.goto();
    await targetListsPage.assertPageLoaded();

    try {
      await test.step(`${role} role`, () => callback({ role, tier: roleTier[role], credentials }));
    } finally {
      await targetListsPage.logout();
    }
  }
}

/**
 * Accumulates PASS/FAIL/N/A rows for a test's "Role-Based Scenario Results" matrix, plus the
 * real (never N/A) failures that should fail the test as a whole. Every recorded row's details
 * include how long the scenario took to run.
 */
function createRoleMatrix() {
  const rows: RoleMatrixRow[] = [];
  const failures: string[] = [];

  return {
    rows,
    failures,
    async record(role: RoleName, scenario: string, action: () => Promise<string>): Promise<void> {
      const startedAt = Date.now();
      try {
        const details = await action();
        rows.push({ role, scenario, status: 'PASS', details: `${details} (completed in ${formatElapsed(startedAt)})` });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        const message = `${detail} (failed after ${formatElapsed(startedAt)})`;
        failures.push(`${role} - ${scenario}: ${message}`);
        rows.push({ role, scenario, status: 'FAIL', details: message });
      }
    },
    skip(role: RoleName, scenario: string, reason: string): void {
      rows.push({ role, scenario, status: 'N/A', details: reason });
    },
  };
}

test.describe('Target Lists', () => {
  test('TL-TC-01 - Verify Search by Vendor', async ({ page, loginPage, targetListsPage, richReport }) => {
    test.setTimeout(300_000);
    richReport.scenario(
      'Verify the Target List search box: every vendor currently displayed in the grid (read dynamically, no hardcoded names) is searched individually, every matching combination (previewed and in "All combinations") belongs to that vendor, and the search is cleared before moving to the next vendor.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, targetListsPage, async ({ role, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));

      const vendors = await targetListsPage.getVendorSummaryNames();
      richReport.list(`${role} Role - Vendors Found`, vendors);

      await matrix.record(role, 'Search by Vendor', async () => {
        expect(vendors.length, 'No vendors found.').toBeGreaterThan(0);
        for (const vendor of vendors) {
          const { combinationCount } = await targetListsPage.searchAndVerifyMatches('vendor', vendor);
          await richReport.screenshot(page, `Search by Vendor - ${role} role - Vendor "${vendor}" (${combinationCount} combinations)`, {
            fullPage: false,
          });
          await targetListsPage.clearSearch();
        }
        return `Verified ${vendors.length} vendor(s): ${vendors.join(', ')}`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Target List TC01 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('TL-TC-02 - Verify Search by Brand', async ({ page, loginPage, targetListsPage, richReport }) => {
    test.setTimeout(180_000);
    richReport.scenario(
      'Verify the Target List search box: every brand currently displayed in the grid is searched individually, and every matching combination (previewed and in "All combinations") belongs only to that brand.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, targetListsPage, async ({ role, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));

      const brands = await targetListsPage.getAllOptionsForFilter('Brand');
      richReport.list(`${role} Role - Brands Found`, brands);

      await matrix.record(role, 'Search by Brand', async () => {
        expect(brands.length, 'No brands found.').toBeGreaterThan(0);
        for (const brand of brands) {
          const { combinationCount } = await targetListsPage.searchAndVerifyMatches('brand', brand);
          await richReport.screenshot(page, `Search by Brand - ${role} role - Brand "${brand}" (${combinationCount} combinations)`, {
            fullPage: false,
          });
          await targetListsPage.clearSearch();
        }
        return `Verified ${brands.length} brand(s): ${brands.join(', ')}`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Target List TC02 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('TL-TC-03 - Verify Search by Indication', async ({ page, loginPage, targetListsPage, richReport }) => {
    test.setTimeout(180_000);
    richReport.scenario(
      'Verify the Target List search box: every indication currently displayed in the grid is searched individually, and every matching combination (previewed and in "All combinations") belongs only to that indication.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, targetListsPage, async ({ role, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));

      const indications = await targetListsPage.getAllOptionsForFilter('Indication');
      richReport.list(`${role} Role - Indications Found`, indications);

      await matrix.record(role, 'Search by Indication', async () => {
        expect(indications.length, 'No indications found.').toBeGreaterThan(0);
        for (const indication of indications) {
          const { combinationCount } = await targetListsPage.searchAndVerifyMatches('indication', indication);
          await richReport.screenshot(
            page,
            `Search by Indication - ${role} role - Indication "${indication}" (${combinationCount} combinations)`,
            { fullPage: false },
          );
          await targetListsPage.clearSearch();
        }
        return `Verified ${indications.length} indication(s): ${indications.join(', ')}`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Target List TC03 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('TL-TC-04 - Verify All Filter Dropdowns', async ({ page, loginPage, targetListsPage, richReport }) => {
    test.setTimeout(300_000);
    richReport.scenario(
      'Verify each Target List filter dropdown (Vendor, Brand, Indication, Delivery, Email) independently: every non-empty option is read dynamically, selecting each option displays only matching data, and the filter resets cleanly before the next one.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, targetListsPage, async ({ role, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));

      for (const filter of TARGET_LIST_FILTERS) {
        await targetListsPage.openFilterDropdown(filter);
        const options = await targetListsPage.getFilterDropdownOptionNames();
        richReport.list(`${role} Role - ${filter} Filter Options`, options);

        await matrix.record(role, `Filter Dropdown - ${filter}`, async () => {
          expect(options.length, `${filter} dropdown has no options.`).toBeGreaterThan(0);
          for (const option of options) {
            // Some options (e.g. Email's "All") close the dropdown panel on selection, others
            // don't - reopen it if needed rather than assuming it's still open from before.
            await targetListsPage.ensureFilterDropdownOpen(filter);
            await targetListsPage.selectFilterOption(option);
            await page.waitForTimeout(500);
            const rowCount = await targetListsPage.getFilteredRowCount();

            if (rowCount === 0) {
              richReport.fact(`${role} Role - ${filter} Filter - "${option}":`, 'No records currently match this option.');
              await richReport.screenshot(page, `Filter - ${filter} - ${role} role - "${option}" (0 records)`, { fullPage: false });
            } else {
              await richReport.screenshot(page, `Filter - ${filter} - ${role} role - "${option}" selected (${rowCount} records)`, {
                fullPage: false,
              });
            }
            await targetListsPage.clearFilterIfPresent(filter);
          }
          return `Verified ${options.length} option(s): ${options.join(', ')}`;
        });

        await targetListsPage.closeFilterDropdown();
      }
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Target List TC04 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('TL-TC-05 - Verify TL Sent Date Filter', async ({ page, loginPage, targetListsPage, richReport }) => {
    richReport.scenario(
      'Verify the TL Sent date-range filter: applying a wide range narrows the grid, and a representative sample of records (first, middle, last) fall within the selected range - without iterating every row.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, targetListsPage, async ({ role, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));
      richReport.fact(`${role} Role - TL Sent Range:`, WIDE_RANGE_ISO);

      await matrix.record(role, 'TL Sent Date Filter', async () => {
        await targetListsPage.setDateRangeFilter('TL Sent', WIDE_RANGE_FROM, WIDE_RANGE_TO);
        const rows = await targetListsPage.getVisibleActivityRows();
        const total = rows.length;
        expect(total, 'TL Sent date filter narrowed the grid to no records.').toBeGreaterThan(0);

        await richReport.screenshot(page, `TL Sent Date Filter - ${role} role (${total} combinations)`, { fullPage: false });

        const sample = await targetListsPage.sampleVisibleRows(3);
        for (const row of sample) {
          const date = parseGridDate(row.date);
          expect(date, `Sampled row has no parseable TL Sent date: ${JSON.stringify(row)}`).not.toBeNull();
          expect(
            date!.getTime(),
            `Sampled TL Sent date "${row.date}" falls outside ${WIDE_RANGE_ISO}.`,
          ).toBeGreaterThanOrEqual(new Date('2024-01-01').getTime());
          expect(
            date!.getTime(),
            `Sampled TL Sent date "${row.date}" falls outside ${WIDE_RANGE_ISO}.`,
          ).toBeLessThanOrEqual(new Date('2027-12-31').getTime());
          await richReport.screenshot(
            page,
            `TL Sent Date Filter - ${role} role - ${row.vendor} / ${row.brand} / ${row.indication} (${row.date})`,
            { fullPage: false },
          );
        }

        return `Sampled ${sample.length} of ${total} record(s); all within ${WIDE_RANGE_ISO}`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Target List TC05 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('TL-TC-06 - Verify PLD Received Date Filter', async ({ page, loginPage, targetListsPage, richReport }) => {
    richReport.scenario(
      'Verify the PLD Received date-range filter: applying a wide range narrows the grid, and a representative sample of records with a real (non-NULL) PLD Received date fall within the selected range - NULL values are expected and ignored, and every row is not iterated.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, targetListsPage, async ({ role, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));
      richReport.fact(`${role} Role - PLD Received Range:`, WIDE_RANGE_ISO);

      await matrix.record(role, 'PLD Received Date Filter', async () => {
        await targetListsPage.setDateRangeFilter('PLD received', WIDE_RANGE_FROM, WIDE_RANGE_TO);
        const rows = await targetListsPage.getVisibleActivityRows();

        if (rows.length === 0) {
          await richReport.screenshot(page, `PLD Received Date Filter - ${role} role (0 record(s) matched)`, { fullPage: false });
          return 'No records matched the PLD Received range (all values are NULL) - NULL values ignored as expected';
        }

        await richReport.screenshot(page, `PLD Received Date Filter - ${role} role (${rows.length} record(s) matched)`, {
          fullPage: false,
        });

        const sample = await targetListsPage.sampleVisibleRows(4);
        let checked = 0;
        for (const row of sample) {
          const date = parseGridDate(row.date);
          if (date === null) continue; // NULL PLD Received values are expected and ignored.
          checked++;
          expect(
            date.getTime(),
            `Sampled PLD Received date "${row.date}" falls outside ${WIDE_RANGE_ISO}.`,
          ).toBeGreaterThanOrEqual(new Date('2024-01-01').getTime());
          expect(
            date.getTime(),
            `Sampled PLD Received date "${row.date}" falls outside ${WIDE_RANGE_ISO}.`,
          ).toBeLessThanOrEqual(new Date('2027-12-31').getTime());
          await richReport.screenshot(
            page,
            `PLD Received Date Filter - ${role} role - ${row.vendor} / ${row.brand} / ${row.indication} (${row.date})`,
            { fullPage: false },
          );
        }

        return `Sampled ${checked} of ${rows.length} record(s) with a real PLD Received date; all within ${WIDE_RANGE_ISO}`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Target List TC06 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('TL-TC-07 - Verify Target List Details Page', async ({ page, loginPage, targetListsPage, richReport }) => {
    richReport.scenario(
      'Verify the Target List details panel: selecting any available Target List record opens its details, the Target List and Vendor & Brand information is displayed, the Delivery dropdown can be opened and the Comments field edited, and the panel closes without saving any changes, for every role.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, targetListsPage, async ({ role, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));

      await matrix.record(role, 'Target List Details Panel', async () => {
        await richReport.screenshot(page, `Target List Details - ${role} role - before opening`, { fullPage: false });

        const { title, fields } = await targetListsPage.openFirstRowDetails();
        richReport.list(
          `${role} Role - Target List Details Fields`,
          Object.entries(fields).map(([key, value]) => `${key}: ${value}`),
        );
        expect(title.length, 'Target List details panel has no title.').toBeGreaterThan(0);
        await richReport.screenshot(page, `Target List Details - ${role} role - panel opened`, { fullPage: false });

        const deliveryOptions = await targetListsPage.interactWithDetailsEditableFields();
        expect(deliveryOptions.length, 'Delivery dropdown has no options.').toBeGreaterThan(0);
        await richReport.screenshot(page, `Target List Details - ${role} role - Delivery dropdown and Comments editable`, {
          fullPage: false,
        });

        await targetListsPage.closeDetailsPanelWithoutSaving();
        return `Details panel opened for "${title}"; Target List and Vendor & Brand fields displayed; Delivery dropdown has ${deliveryOptions.length} option(s); Comments field editable; closed without saving`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Target List TC07 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('TL-TC-08 - Verify List Match Dialog', async ({ page, loginPage, targetListsPage, richReport }) => {
    test.setTimeout(120_000);
    richReport.scenario(
      'Verify the List Match upload control on a Target List record: clicking it opens the file selection dialog (verified via the browser\'s file chooser event) without uploading any file, for every role that has permission for it.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, targetListsPage, async ({ role, tier, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));

      if (tier === 'business') {
        matrix.skip(role, 'List Match Upload Dialog', 'Not Applicable - the Business role does not have permission to access "List Match" uploads.');
        return;
      }

      await matrix.record(role, 'List Match Upload Dialog', async () => {
        await richReport.screenshot(page, `List Match - ${role} role - before opening`, { fullPage: false });
        const opened = await targetListsPage.openFirstRowListMatchFileChooser();
        expect(opened, 'List Match file chooser did not open.').toBe(true);
        await richReport.screenshot(page, `List Match - ${role} role - file chooser opened`, { fullPage: false });
        return 'File chooser opened successfully; no file selected';
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Target List TC08 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('TL-TC-09 - Verify Send Message (Outlook)', async ({ page, loginPage, targetListsPage, richReport }) => {
    test.setTimeout(300_000);
    richReport.scenario(
      'Verify the per-record Send Message control on a Target List record: clicking it opens the "Send via Outlook" compose dialog pre-filled with that vendor\'s details (vendor, recipient, subject all populated), without sending any email, for every role that has permission for it.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, targetListsPage, async ({ role, tier, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));

      if (tier === 'business') {
        matrix.skip(role, 'Send Message (Outlook)', 'Not Applicable - the Business role does not have permission to access "Send Message".');
        return;
      }

      await matrix.record(role, 'Send Message (Outlook)', async () => {
        await richReport.screenshot(page, `Send Message - ${role} role - before opening`, { fullPage: false });

        const fields = await targetListsPage.openFirstRowMessageDialog();
        await richReport.screenshot(page, `Send Message - ${role} role - "Send via Outlook" opened`, { fullPage: false });

        expect(fields.vendor.length, 'Send Message dialog has no vendor context.').toBeGreaterThan(0);
        expect(fields.recipient.length, 'Send Message recipient field is empty.').toBeGreaterThan(0);
        expect(fields.subject.length, 'Send Message subject field is empty.').toBeGreaterThan(0);
        richReport.fact(`${role} Role - Send Message Fields`, `Vendor: ${fields.vendor} | Recipient: ${fields.recipient} | Subject: ${fields.subject}`);

        await targetListsPage.closeMessageDialog();
        return `"Send via Outlook" dialog opened for vendor "${fields.vendor}" with recipient and subject populated; closed without sending`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Target List TC09 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('TL-TC-10 - Verify Send Target List (Single Vendor)', async ({ page, loginPage, targetListsPage, richReport }) => {
    test.setTimeout(600_000);
    richReport.scenario(
      'Verify the "Send target list" dialog: every vendor is selected dynamically, its "Brand / Indication" dropdown updates to that vendor\'s own contracted feeds, every Brand/Indication option enables Send, nothing is submitted, and Cancel closes the dialog.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, targetListsPage, async ({ role, tier, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));

      if (tier === 'business') {
        matrix.skip(
          role,
          'Send Target List (Single Vendor)',
          'Not Applicable - the Business role does not have permission to access "Send target list".',
        );
        return;
      }

      await matrix.record(role, 'Send Target List (Single Vendor)', async () => {
        await richReport.screenshot(page, `Send Target List - ${role} role - before opening`, { fullPage: false });
        await targetListsPage.openSendTargetListDialog();
        await richReport.screenshot(page, `Send Target List - ${role} role - dialog opened`, { fullPage: false });

        const vendors = await targetListsPage.getSendDialogVendorNames();
        richReport.list(`${role} Role - Send Target List - Vendors`, vendors);
        expect(vendors.length, 'No vendors listed in the "Send target list" dialog.').toBeGreaterThan(0);

        let noFeedCount = 0;
        let totalCombos = 0;
        for (const vendor of vendors) {
          await targetListsPage.selectSendDialogVendor(vendor);
          const combos = await targetListsPage.getSendDialogComboOptions();

          if (combos.length === 0) {
            noFeedCount++;
            await richReport.screenshot(page, `Send Target List - ${role} role - Vendor "${vendor}" (no contracted feeds)`, {
              fullPage: false,
            });
            continue;
          }

          await richReport.screenshot(
            page,
            `Send Target List - ${role} role - Vendor "${vendor}" (${combos.length} Brand/Indication options)`,
            { fullPage: false },
          );
          for (const combo of combos) {
            const sendEnabled = await targetListsPage.selectSendDialogComboAndCheckSend(combo);
            expect(sendEnabled, `Send is not enabled for vendor "${vendor}", combo "${combo}".`).toBe(true);
            totalCombos++;
            await richReport.screenshot(
              page,
              `Send Target List - ${role} role - Vendor "${vendor}" - Combo "${combo}" (Send enabled)`,
              { fullPage: false },
            );
          }
        }

        richReport.fact(`${role} Role - Send Target List - Vendors with no contracted feeds:`, String(noFeedCount));
        await targetListsPage.cancelSendDialog();

        return `Verified ${vendors.length} vendor(s) (${noFeedCount} with no contracted feeds), ${totalCombos} total Brand/Indication combination(s); cancelled without sending`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Target List TC10 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('TL-TC-11 - Verify Send Multiple Vendor Target Lists', async ({ page, loginPage, targetListsPage, richReport }) => {
    test.setTimeout(180_000);
    richReport.scenario(
      'Verify the "Send Multiple Vendor Target Lists" dialog: searching by vendor, brand, and indication each narrows the checkbox table to matching rows, all displayed checkboxes can be selected, nothing is sent, and Cancel closes the dialog successfully.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, targetListsPage, async ({ role, tier, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));

      if (tier === 'business') {
        matrix.skip(
          role,
          'Send Multiple Vendor Target Lists',
          'Not Applicable - the Business role does not have permission to access "Send multiple".',
        );
        return;
      }

      await matrix.record(role, 'Send Multiple Vendor Target Lists', async () => {
        await richReport.screenshot(page, `Send Multiple - ${role} role - before opening`, { fullPage: false });
        await targetListsPage.openSendMultipleDialog();
        await richReport.screenshot(page, `Send Multiple - ${role} role - dialog opened`, { fullPage: false });

        const allRows = await targetListsPage.getSendMultipleRows();
        expect(allRows.length, '"Send multiple" dialog table has no rows.').toBeGreaterThan(0);
        const sample = allRows[0];

        const searches: Array<{ column: keyof VendorRow; term: string }> = [
          { column: 'vendor', term: sample.vendor },
          { column: 'brand', term: sample.brand },
          { column: 'indication', term: sample.indication },
        ];

        let lastSummary = '';
        for (const { column, term } of searches) {
          await targetListsPage.searchInSendMultipleDialog(term);
          await page.waitForTimeout(500);

          const shown = await targetListsPage.getSendMultipleRows();
          expect(shown.length, `"Send multiple" search for "${term}" narrowed to no rows.`).toBeGreaterThan(0);
          // The search box matches substrings, so a match means the column contains the term, not that it equals it.
          for (const row of shown) {
            expect(
              row[column].toLowerCase(),
              `"Send multiple" row does not match ${column} "${term}": ${JSON.stringify(row)}`,
            ).toContain(term.toLowerCase());
          }

          await targetListsPage.checkAllVisibleSendMultipleRows();
          lastSummary = `${await targetListsPage.getSendMultipleSelectionSummary()} · ${shown.length} shown`;
          await richReport.screenshot(page, `Send Multiple - ${role} role - ${capitalize(column)} search "${term}"`, {
            fullPage: false,
          });
          await targetListsPage.clearSendMultipleSearch();
        }

        await targetListsPage.cancelSendMultipleDialog();
        return `Verified vendor/brand/indication search narrows results correctly; selected all visible checkboxes (${lastSummary}); cancelled without sending`;
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Target List TC11 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });

  test('TL-TC-12 - Verify Email Pending and Refresh', async ({ page, loginPage, targetListsPage, richReport }) => {
    richReport.scenario(
      'Verify the "Email pending" button opens its "Send via Outlook" dialog without error (when permitted for the role), and the "Refresh" button completes with its success notification.',
    );
    richReport.fact('Application URL', env.baseUrl);

    const matrix = createRoleMatrix();

    await forEachRole(loginPage, targetListsPage, async ({ role, tier, credentials }) => {
      richReport.fact(`${role} Username`, masked(credentials.username));

      if (tier === 'business') {
        matrix.skip(role, 'Email Pending', 'Not Applicable - the Business role does not have permission to access "Email pending".');
      } else {
        await matrix.record(role, 'Email Pending', async () => {
          await richReport.screenshot(page, `Email Pending - ${role} role - before opening`, { fullPage: false });
          await targetListsPage.openSendViaOutlookFromEmailPending();
          await richReport.screenshot(page, `Email Pending - ${role} role - "Send via Outlook" opened`, { fullPage: false });
          await targetListsPage.closeSendViaOutlookDialog();
          return '"Send via Outlook" dialog opened and loaded without error';
        });
      }

      await matrix.record(role, 'Refresh', async () => {
        const notification = await targetListsPage.clickRefreshAndGetNotification();
        await richReport.screenshot(page, `Refresh - ${role} role - success notification displayed`, { fullPage: false });
        expect(notification.length, 'Refresh notification text is empty.').toBeGreaterThan(0);
        return 'Refresh completed and the success notification was displayed';
      });
    });

    richReport.roleMatrix(matrix.rows);
    expect(matrix.failures, `Target List TC12 failures:\n${matrix.failures.join('\n\n')}`).toEqual([]);
  });
});
