// End-to-end checks of uploaded and linked prices in Chrome: choose or drop a file, or load a link, then
// run the optimizer and read the report. price_data_api.py writes the test files this script uploads.
//
// usage: node price_data_ui.mjs <origin> <folder with the test files> [folder for screenshots]
// Uses the installed Chrome; set CHROME_PATH to use another Chromium build.
import {chromium} from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const [origin = 'http://localhost:3000', files = '.', shots = path.join(files, 'screenshots')] = process.argv.slice(2);
const links = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'links.json'), 'utf8'));
const PAGE = origin.replace(/\/$/, '') + '/markowitz/basic';
fs.mkdirSync(shots, {recursive: true});

const results = [];
function record(name, ok, detail) {
  results.push({name, ok});
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + ' | ' + detail);
}

const oldExcel = path.join(files, 'old.xls');
fs.writeFileSync(oldExcel, Buffer.concat([Buffer.from([0xD0, 0xCF, 0x11, 0xE0]), Buffer.alloc(600)]));
const tooBig = path.join(files, 'big.csv');
fs.writeFileSync(tooBig, 'Date,A,B\n' + '2024-01-02,1,2\n'.repeat(400000));

const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {channel: 'chrome'});
const context = await browser.newContext({viewport: {width: 1440, height: 1000}});

async function open(mode) {
  const page = await context.newPage();
  await page.goto(PAGE);
  await page.getByRole('radio', {name: mode}).click();
  return page;
}

/** Waits for the preview of a file or link, or for the error shown in its place. */
async function outcome(page) {
  const preview = page.locator('.data-preview'), error = page.locator('.field-error');
  await preview.or(error).first().waitFor({timeout: 60000});
  return await preview.count() ? {preview: true} : {preview: false, error: (await error.innerText()).trim()};
}

/** Unticks columns that are not prices, runs the optimizer and checks the report that appears. */
async function runAndCheck(name, page, shot, untick = []) {
  for (const column of untick) await page.locator('.column-picker .pick').filter({hasText: column}).locator('input').uncheck();
  const file = (await page.locator('.data-file strong').innerText()).trim();
  const size = (await page.locator('.data-file .hint').allInnerTexts()).join(', ');
  const offered = await page.locator('.column-picker .pick').count();
  const chosen = await page.locator('.column-picker .pick input:checked').count();
  await page.screenshot({path: path.join(shots, shot + '-1-preview.png')});
  await page.getByRole('button', {name: 'Run optimization'}).click();
  // The status line shows progress ending in an ellipsis, then the outcome.
  await page.waitForFunction(() => {
    const text = document.getElementById('status')?.textContent?.trim() ?? '';
    return text !== '' && !text.endsWith('…');
  }, null, {timeout: 120000}).catch(() => {});
  const message = (await page.locator('#status').innerText()).trim();
  if (message !== 'Optimization complete. Report saved.') {
    await page.screenshot({path: path.join(shots, shot + '-2-failed.png')});
    return record(name, false, file + ' (' + size + ') | status: ' + message);
  }
  const title = (await page.locator('#report-title').textContent()).trim().replace(/\s+/g, ' ');
  const data = (await page.locator('.facts > div').first().innerText()).replace(/\s+/g, ' ').trim();
  const weights = await page.locator('#weights li').allInnerTexts();
  const total = weights.reduce((sum, row) => sum + parseFloat(row.match(/(-?[\d.]+)%/)?.[1] ?? '0'), 0);
  const analysis = (await page.locator('#analysis-status').innerText()).trim();
  const measures = (await page.locator('[id^="report-tab-"]').allInnerTexts()).find(text => text.includes('All measures'))?.trim() ?? '';
  const tiles = (await page.locator('.kpi-value').allInnerTexts()).join(' ');
  await page.screenshot({path: path.join(shots, shot + '-2-report.png'), fullPage: true});
  // The address now holds the run's link, which must reopen the same report.
  const again = await context.newPage();
  await again.goto(page.url());
  await again.getByText('Saved report loaded.').waitFor({timeout: 60000});
  const reopened = (await again.locator('#report-title').textContent()).trim().replace(/\s+/g, ' ') === title;
  await again.close();
  const ok = data.includes('Your file') && weights.length === chosen && Math.abs(total - 100) < .2 && analysis === ''
    && /All measures \(\d{3}\)/.test(measures) && !/NaN|Infinity|e\+/.test(tiles) && Math.abs(parseFloat(tiles)) < 1000
    && new URL(page.url()).searchParams.has('run') && reopened;
  record(name, ok, file + ' (' + size + '), ' + chosen + ' of ' + offered + ' columns | ' + title + ' | ' + weights.length
    + ' weights summing to ' + total.toFixed(2) + '% | tiles ' + tiles + ' | ' + measures + ' | reopened from link: ' + reopened);
}

async function uploadCase(name, file, shot, {drop = false} = {}) {
  const page = await open('Upload file');
  if (drop) {
    const transfer = await page.evaluateHandle(({name, text}) => {
      const data = new DataTransfer();
      data.items.add(new File([text], name, {type: 'text/csv'}));
      return data;
    }, {name: path.basename(file), text: fs.readFileSync(file, 'utf8')});
    await page.dispatchEvent('.dropzone', 'drop', {dataTransfer: transfer});
  } else {
    await page.setInputFiles('input[aria-label="Price file"]', file);
  }
  const result = await outcome(page);
  if (result.preview) await runAndCheck(name, page, shot);
  else record(name, false, 'not read: ' + result.error);
  await page.close();
}

async function linkCase(item) {
  const page = await open('Link');
  await page.fill('#data-link', item.url);
  await page.getByRole('button', {name: 'Load'}).click();
  const result = await outcome(page);
  if (result.preview) await runAndCheck(item.name, page, 'link-' + item.id, item.untick);
  else record(item.name, false, 'not read: ' + result.error);
  await page.close();
}

/** The file or link must be refused with a message on screen that contains `phrase`. */
async function refusal(name, mode, act, phrase, shot) {
  const page = await open(mode);
  await act(page);
  const result = await outcome(page);
  await page.screenshot({path: path.join(shots, 'refused-' + shot + '.png')});
  record(name, !result.preview && result.error.toLowerCase().includes(phrase.toLowerCase()),
    result.preview ? 'was read as a table' : 'message shown: ' + result.error);
  await page.close();
}

console.log('== Upload a CSV or Excel file ==');
await uploadCase('Choose a CSV file', path.join(files, 'prices.csv'), 'upload-csv');
await uploadCase('Choose an Excel .xlsx file', path.join(files, 'prices.xlsx'), 'upload-xlsx');
await uploadCase('Drop a CSV file on the drop zone', path.join(files, 'prices.csv'), 'upload-drop', {drop: true});
await uploadCase('Choose a European CSV', path.join(files, 'preise.csv'), 'upload-european');
await refusal('Old .xls workbook', 'Upload file', page => page.setInputFiles('input[aria-label="Price file"]', oldExcel), '.xlsx or .csv', 'xls');
await refusal('File over 5 MB', 'Upload file', page => page.setInputFiles('input[aria-label="Price file"]', tooBig), '5 MB', 'too-big');

console.log('== Give a link to a Google Sheet, Excel or CSV file ==');
for (const item of links.tables) await linkCase(item);
for (const item of links.refused) {
  await refusal(item.name, 'Link', async page => {
    await page.fill('#data-link', item.url);
    await page.keyboard.press('Enter');
  }, item.message, item.id);
}
// The Link box starts with the public sample file (issue #41); clear it to test an empty link.
await refusal('Empty link', 'Link', async page => {
  await page.fill('#data-link', '');
  await page.getByRole('button', {name: 'Load'}).click();
}, 'Paste a link', 'empty-link');

{
  const page = await open('Link');
  const prefilled = await page.inputValue('#data-link');
  await page.getByRole('button', {name: 'Load'}).click();
  const loaded = await page.getByText('portoptim-sample.csv').waitFor({timeout: 30000}).then(() => true, () => false);
  record('Pre-filled sample link loads as is', prefilled.endsWith('/samples/portoptim-sample.csv') && loaded,
    'link: ' + prefilled + ' | loaded: ' + loaded);
  await page.close();
}

{
  const page = await open('Upload file');
  await page.getByRole('button', {name: 'Run optimization'}).click();
  const message = (await page.locator('#status').innerText()).trim();
  record('Run without a file says what is missing', message === 'Upload a price file first.', 'status: ' + message);
  await page.close();
}

await browser.close();
const failed = results.filter(result => !result.ok);
console.log('\n' + (results.length - failed.length) + ' of ' + results.length + ' browser checks passed');
for (const result of failed) console.log('FAILED: ' + result.name);
process.exit(failed.length ? 1 : 0);
