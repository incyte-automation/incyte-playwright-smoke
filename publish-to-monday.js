/**
 * Publishes one Monday.com subitem per topic in reports/rich-report/manifest.json,
 * attaching that topic's standalone HTML export and a status update.
 *
 * Node/TypeScript port of the old publish_report_mondaycom.ts — same Monday.com column
 * IDs, subitem-per-topic granularity, and env vars (MONDAY_API_KEY, MONDAY_PARENT_ITEM_ID),
 * but reads structured data from manifest.json instead of regex-scraping each report's
 * rendered HTML for its failure count.
 *
 * Usage: node publish-to-monday.js
 * Requires Node 18+ (built-in fetch/FormData/Blob).
 */

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env'), override: true });

const MONDAY_GRAPHQL_URL = 'https://api.monday.com/v2';
const FILE_UPLOAD_URL = 'https://api.monday.com/v2/file';
const MONDAY_API_KEY = process.env.MONDAY_API_KEY;
const PARENT_ITEM_ID = process.env.MONDAY_PARENT_ITEM_ID;

const REPORT_DIR = path.resolve(__dirname, 'reports', 'rich-report');
const MANIFEST_PATH = path.join(REPORT_DIR, 'manifest.json');

const TYPE_VALUE = 'Daily';
const ENVIRONMENT_VALUE = 'PROD';

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

/** Same "MMM D, YYYY" display format the old suite used, in US Eastern time. */
function displayDate() {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'America/New_York',
  }).format(new Date());
}

async function mondayGraphQL(query) {
  const response = await fetch(MONDAY_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      Authorization: MONDAY_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query }),
  });
  const data = await response.json();
  if (data.errors) {
    throw new Error(`Monday.com API error: ${JSON.stringify(data.errors)}`);
  }
  return data.data;
}

async function createSubitem(parentItemId, subitemName, statusValue, executedDateValue, typeValue, environmentValue) {
  const columnValues = {
    status: { label: statusValue },
    date0: { date: executedDateValue },
    dropdown_mkwfg7bg: { labels: [typeValue] },
    color_mkwf3n5: { label: environmentValue },
  };
  const columnValuesStr = JSON.stringify(columnValues).replace(/"/g, '\\"');

  const query = `
    mutation {
      create_subitem (
        parent_item_id: "${parentItemId}",
        item_name: "${subitemName.replace(/"/g, '\\"')}",
        column_values: "${columnValuesStr}"
      ) {
        id
      }
    }
  `;

  const data = await mondayGraphQL(query);
  const subitemId = data.create_subitem.id;
  console.log(`Created Monday.com subitem: ${subitemId} (${statusValue}) -> ${subitemName}`);
  return subitemId;
}

async function createUpdate(itemId, message) {
  const safeMessage = message.replace(/"/g, '\\"').replace(/\n/g, '\\n');
  const query = `
    mutation {
      create_update (item_id: ${itemId}, body: "${safeMessage}") {
        id
      }
    }
  `;
  const data = await mondayGraphQL(query);
  console.log(`Added update ${data.create_update.id} to subitem ${itemId}`);
}

async function uploadFileToSubitem(subitemId, docName, filePath) {
  const query = `
    mutation ($file: File!) {
      add_file_to_column (
        file: $file,
        item_id: ${subitemId},
        column_id: "file_mm26rwsk"
      ) {
        id
      }
    }
  `;

  const form = new FormData();
  form.append('query', query);
  form.append('variables', JSON.stringify({ file: null }));
  form.append('map', JSON.stringify({ image: ['variables.file'] }));
  form.append('image', new Blob([fs.readFileSync(filePath)], { type: 'text/html' }), docName);

  const response = await fetch(FILE_UPLOAD_URL, {
    method: 'POST',
    headers: { Authorization: MONDAY_API_KEY },
    body: form,
  });

  const text = await response.text();
  console.log('Upload status:', response.status);
  if (!response.ok) {
    throw new Error(`File upload failed (${response.status}): ${text}`);
  }
  console.log('File uploaded successfully.');
}

async function main() {
  if (!MONDAY_API_KEY || !PARENT_ITEM_ID) {
    console.error('MONDAY_API_KEY and MONDAY_PARENT_ITEM_ID must be set (see .env).');
    process.exitCode = 1;
    return;
  }

  if (!fs.existsSync(MANIFEST_PATH)) {
    console.error(`No manifest found at ${MANIFEST_PATH} — run the test suite first so the rich-html reporter generates it.`);
    process.exitCode = 1;
    return;
  }

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8'));
  const executedDateValue = todayIsoDate();
  const formattedDisplayDate = displayDate();

  for (const entry of manifest) {
    const subitemName = `${entry.topic} (${formattedDisplayDate})`;
    const message = `This is a status update for <b>${formattedDisplayDate}</b>: ${entry.passed}/${entry.total} passed.`;

    console.log(`subitem_name: ${subitemName}`);
    console.log(`status_value: ${entry.status}`);

    try {
      const subitemId = await createSubitem(PARENT_ITEM_ID, subitemName, entry.status, executedDateValue, TYPE_VALUE, ENVIRONMENT_VALUE);
      if (subitemId) {
        const filePath = path.join(REPORT_DIR, entry.file);
        const docName = `${entry.slug} - ${formattedDisplayDate}.html`;
        await uploadFileToSubitem(subitemId, docName, filePath);
        await createUpdate(subitemId, message);
      }
    } catch (error) {
      console.error(`Failed to publish topic "${entry.topic}" to Monday.com:`, error);
    }
  }
}

main();
