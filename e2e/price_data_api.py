"""End-to-end checks of uploaded and linked prices through the server's API.

Each case sends a file or a link to POST /api/data as the page does. Those that should be read then run the
optimizer on the columns read (POST /api/runs) and fetch the saved run back.

usage: python3 price_data_api.py <origin> [folder for the generated test files]
"""
import datetime, io, json, os, random, sys, tempfile, urllib.error, urllib.parse, urllib.request, zipfile

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3000').rstrip('/')
OUT = sys.argv[2] if len(sys.argv) > 2 else tempfile.mkdtemp(prefix='portoptim-e2e-')
LINKS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'links.json')))
MAX_ASSETS = 8
results = []


def call(path, body=None, headers=None):
    request = urllib.request.Request(BASE + path, data=body, headers=headers or {})
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as error:
        text = error.read()
        try:
            return error.code, json.loads(text)
        except ValueError:
            return error.code, {'error': text[:200].decode('utf-8', 'replace')}


def upload(name, data):
    return call('/api/data', data, {'Content-Type': 'application/octet-stream', 'X-File-Name': urllib.parse.quote(name)})


def link(url):
    return call('/api/data', json.dumps({'url': url}).encode(), {'Content-Type': 'application/json'})


def run_on(table, columns):
    """Runs the optimizer on the chosen columns, with the request the page builds."""
    request = {'source': 'custom', 'symbols': columns, 'start': table['dates'][0], 'end': table['dates'][-1],
               'risk': 10, 'trainingShare': .7,
               'data': {'name': table['name'], 'dates': table['dates'],
                        'series': {c['name']: c['values'] for c in table['columns'] if c['name'] in columns}}}
    return call('/api/runs', json.dumps(request).encode(), {'Content-Type': 'application/json'})


def record(case, ok, detail):
    results.append((case, ok))
    print(('PASS  ' if ok else 'FAIL  ') + case + ' | ' + detail)


def expect_table(case, status, table, columns=None, values=None, untick=()):
    """The file was read as a table, optionally with these columns and prices, and a run on it succeeds."""
    if status != 200:
        return record(case, False, 'HTTP %s: %s' % (status, table.get('error')))
    names = [c['name'] for c in table['columns']]
    detail = '%s rows %s to %s, columns %s' % (len(table['dates']), table['dates'][0], table['dates'][-1], names[:MAX_ASSETS])
    if columns and names != columns:
        return record(case, False, 'expected columns %s; ' % columns + detail)
    for name, wanted in (values or {}).items():
        got = next(c['values'] for c in table['columns'] if c['name'] == name)
        if len(got) != len(wanted):
            return record(case, False, '%s: read %d prices, expected %d' % (name, len(got), len(wanted)))
        wrong = [(i, g, w) for i, (g, w) in enumerate(zip(got, wanted)) if g is None or abs(g - w) > 1e-9]
        if wrong:
            return record(case, False, '%s: %d of %d prices read wrongly, e.g. row %d read %s for %s'
                          % ((name, len(wrong), len(wanted)) + wrong[0]))
    chosen = [n for n in names if n not in untick][:MAX_ASSETS]
    status, run = run_on(table, chosen)
    if status != 201:
        return record(case, False, detail + ' | run HTTP %s: %s' % (status, run.get('error')))
    measures = len((run.get('performance') or {}).get('accounts', [{}])[0].get('measures', []))
    saved_status, saved = call('/api/runs/' + run['id'])
    ok = (saved_status == 200 and saved['request']['source'] == 'custom' and abs(sum(run['weights']) - 1) < 1e-6
          and all(w > -1e-9 for w in run['weights']) and measures > 100 and abs(run['optimized']['totalReturn']) < 10)
    record(case, ok, detail + ' | run on %d columns: weights sum %.4f, test return %.2f%%, %d measures, saved run re-read %s'
           % (len(chosen), sum(run['weights']), run['optimized']['totalReturn'] * 100, measures, saved_status))


def expect_refusal(case, status, body, wanted_status, phrase):
    message = body.get('error', '') if status != 200 else 'was read as a table'
    record(case, status == wanted_status and phrase.lower() in message.lower(), 'HTTP %s: %s' % (status, message))


# ---- Test files: 300 weekdays of three assets ----------------------------------------------------------------
random.seed(19)
days, day = [], datetime.date(2024, 1, 2)
while len(days) < 300:
    if day.weekday() < 5:
        days.append(day)
    day += datetime.timedelta(days=1)
prices = {'Gold ETF': [180.0], 'Oil Fund': [72.0], 'Bond Index': [98.0]}
for _ in days[1:]:
    for name, drift, vol in (('Gold ETF', .0006, .009), ('Oil Fund', .0002, .02), ('Bond Index', .0001, .003)):
        prices[name].append(round(prices[name][-1] * (1 + random.gauss(drift, vol)), 4))
names = list(prices)

csv_text = 'Date,' + ','.join(names) + '\n' + ''.join(
    d.isoformat() + ',' + ','.join(str(prices[n][i]) for n in names) + '\n' for i, d in enumerate(days))
# The layout common in Europe: semicolons, decimal commas and day-first dates. Some prices have exactly three
# decimals, which read alone would look like thousands.
european = 'Datum;' + ';'.join(names) + '\n' + ''.join(
    d.strftime('%d.%m.%Y') + ';' + ';'.join(str(prices[n][i]).replace('.', ',') for n in names) + '\n' for i, d in enumerate(days))


def xlsx(serial_dates=True):
    """A workbook as Excel writes one: shared strings for text, and dates as day serials or as typed text."""
    shared = ['Date'] + names
    rows = ['<row r="1">' + ''.join('<c r="%s1" t="s"><v>%d</v></c>' % ('ABCD'[i], i) for i in range(len(shared))) + '</row>']
    for r, d in enumerate(days, start=2):
        first = ('<c r="A%d" s="1"><v>%d</v></c>' % (r, (d - datetime.date(1899, 12, 30)).days) if serial_dates
                 else '<c r="A%d" t="inlineStr"><is><t>%s</t></is></c>' % (r, d.strftime('%d/%m/%Y')))
        rows.append('<row r="%d">%s%s</row>' % (r, first, ''.join(
            '<c r="%s%d"><v>%s</v></c>' % ('BCD'[i], r, prices[n][r - 2]) for i, n in enumerate(names))))
    ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    package = 'http://schemas.openxmlformats.org/package/2006'
    sheet_type = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
    parts = {
        '[Content_Types].xml': '<Types xmlns="%s/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="%s.sheet.main+xml"/>'
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="%s.worksheet+xml"/>'
            '<Override PartName="/xl/sharedStrings.xml" ContentType="%s.sharedStrings+xml"/>'
            '<Override PartName="/xl/styles.xml" ContentType="%s.styles+xml"/></Types>' % ((package,) + (sheet_type,) * 4),
        '_rels/.rels': '<Relationships xmlns="%s/relationships">'
            '<Relationship Id="rId1" Type="%s/officeDocument" Target="xl/workbook.xml"/></Relationships>' % (package, rel),
        'xl/workbook.xml': '<workbook xmlns="%s" xmlns:r="%s"><sheets><sheet name="Prices" sheetId="1" r:id="rId1"/></sheets></workbook>' % (ns, rel),
        'xl/_rels/workbook.xml.rels': '<Relationships xmlns="%s/relationships">'
            '<Relationship Id="rId1" Type="%s/worksheet" Target="worksheets/sheet1.xml"/>'
            '<Relationship Id="rId2" Type="%s/sharedStrings" Target="sharedStrings.xml"/>'
            '<Relationship Id="rId3" Type="%s/styles" Target="styles.xml"/></Relationships>' % (package, rel, rel, rel),
        'xl/sharedStrings.xml': '<sst xmlns="%s" count="4" uniqueCount="4">%s</sst>' % (ns, ''.join('<si><t>%s</t></si>' % s for s in shared)),
        'xl/styles.xml': '<styleSheet xmlns="%s"><fonts count="1"><font/></fonts><fills count="1"><fill/></fills>'
            '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>'
            '<cellXfs count="2"><xf/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>' % ns,
        'xl/worksheets/sheet1.xml': '<worksheet xmlns="%s"><sheetData>%s</sheetData></worksheet>' % (ns, ''.join(rows)),
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, text in parts.items():
            archive.writestr(name, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + text)
    return buffer.getvalue()


workbook = xlsx()
os.makedirs(OUT, exist_ok=True)
# The browser checks (price_data_ui.mjs) use these files.
for name, data in (('prices.csv', csv_text.encode()), ('preise.csv', european.encode()), ('prices.xlsx', workbook)):
    with open(os.path.join(OUT, name), 'wb') as file:
        file.write(data)

print('== Upload a CSV or Excel file ==')
expect_table('CSV', *upload('prices.csv', csv_text.encode()), columns=names, values=prices)
expect_table('Excel .xlsx with Excel date cells', *upload('prices.xlsx', workbook), columns=names, values=prices)
expect_table('Excel .xlsx with dates typed as dd/mm/yyyy', *upload('prices-text-dates.xlsx', xlsx(False)), columns=names, values=prices)
expect_table('European CSV: semicolons, decimal commas, dd.mm.yyyy', *upload('preise.csv', european.encode()), columns=names, values=prices)
gaps = csv_text.split('\n')
gaps[5] = gaps[5].rsplit(',', 1)[0] + ','
gaps[9] = gaps[9].split(',')[0] + ',n/a,' + ','.join(gaps[9].split(',')[2:])
expect_table('CSV with a blank and an n/a cell', *upload('gaps.csv', '\n'.join(gaps).encode()), columns=names)
expect_refusal('Old .xls workbook', *upload('old.xls', bytes([0xD0, 0xCF, 0x11, 0xE0]) + b'\0' * 600), 422, '.xlsx or .csv')
expect_refusal('Empty file', *upload('empty.csv', b''), 422, 'empty')
expect_refusal('File with no dates or prices', *upload('notes.csv', b'Name,Comment\nalpha,first\nbeta,second\ngamma,third\n'), 422, 'date')
expect_refusal('File over 5 MB', *upload('big.csv', b'Date,A,B\n' + b'2024-01-02,1,2\n' * 400000), 413, '5 MB')
expect_refusal('Run inputs over 8 MB', *call('/api/runs', b'{"pad":"' + b'x' * (9 * 1024 * 1024) + b'"}',
                                              {'Content-Type': 'application/json'}), 413, 'too large')

print('== Give a link to a Google Sheet, Excel or CSV file ==')
for item in LINKS['tables']:
    expect_table(item['name'], *link(item['url']), untick=item.get('untick', ()))
for item in LINKS['refused']:
    expect_refusal(item['name'], *link(item['url']), 422, item['message'])
expect_refusal('Empty link', *link('  '), 422, 'Paste a link')

failed = [case for case, ok in results if not ok]
print('\n%d of %d API checks passed' % (len(results) - len(failed), len(results)))
for case in failed:
    print('FAILED:', case)
sys.exit(1 if failed else 0)
