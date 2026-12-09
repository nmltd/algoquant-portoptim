package tech.nmfin.portoptim;

import java.io.ByteArrayOutputStream;
import java.net.InetAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import tech.nmfin.portoptim.performance.SpreadsheetWorkbook;

/** Uploaded and linked price files: parsing, link checks and run validation. Run with scripts/test.sh. */
public final class PriceTableTest {
    public static void main(String[] args) throws Exception {
        readsCsvWithHeaderAndSortsDates();
        readsSemicolonCsvWithDecimalCommasAndDayFirstDates();
        settlesTheDecimalMarkForAWholeColumn();
        findsDateColumnAnywhere();
        rejectsAmbiguousAndBadDates();
        dropsTextColumnsAndWarnsAboutGaps();
        readsXlsxWithSerialDates();
        readsXlsxWithSharedStringsAndTextDates();
        readsXlsxIn1904DateSystem();
        keepsSerialDatesOutOfLooselyNamedColumns();
        namesColumnsSoThatRunsAcceptThem();
        rejectsOldExcelAndTooFewColumns();
        rewritesSharingLinks();
        keepsEncodedLinksAndNames();
        blocksPrivateAddresses();
        validatesCustomRuns();
        acceptsDataEndingOnTheUsersToday();
        infersPeriodsPerYear();
        System.out.println("PriceTableTest passed");
    }

    private static void readsCsvWithHeaderAndSortsDates() {
        var table = PriceTable.parse("prices.csv", bytes("""
                ﻿Date,AAPL,MSFT
                2024-01-04,"1,183.50",370
                2024-01-02,185.5,$372.10
                2024-01-03,184,
                """));
        check(table.name().equals("prices.csv"), "name");
        check(table.dates().equals(List.of(LocalDate.of(2024, 1, 2), LocalDate.of(2024, 1, 3), LocalDate.of(2024, 1, 4))), "sorted dates");
        check(table.columns().get(0).name().equals("AAPL"), "first column");
        check(table.columns().get(0).values().equals(Arrays.asList(185.5, 184.0, 1183.5)), "thousands and order " + table.columns().get(0).values());
        check(table.columns().get(1).values().equals(Arrays.asList(372.1, null, 370.0)), "currency and blank " + table.columns().get(1).values());
    }

    private static void readsSemicolonCsvWithDecimalCommasAndDayFirstDates() {
        var table = PriceTable.parse("eu.csv", bytes("Datum;A;B\r\n31/01/2024;10,5;20\r\n01/02/2024;11,25;21\r\n02/02/2024;12;22\r\n"));
        check(table.dates().getFirst().equals(LocalDate.of(2024, 1, 31)), "day-first");
        check(table.dates().getLast().equals(LocalDate.of(2024, 2, 2)), "day-first last");
        check(table.columns().get(0).values().equals(List.of(10.5, 11.25, 12.0)), "decimal comma " + table.columns().get(0).values());
        var us = PriceTable.parse("us.csv", bytes("Date,A,B\n1/31/2024,1,2\n2/1/2024,1,2\n2/2/2024,1,2\n"));
        check(us.dates().getFirst().equals(LocalDate.of(2024, 1, 31)), "month-first");
        var named = PriceTable.parse("named.csv", bytes("Date,A,B\n2-Jan-2024,1,2\n\"Jan 3, 2024\",1,2\n2024-01-04T00:00:00Z,1,2\n"));
        check(named.dates().equals(List.of(LocalDate.of(2024, 1, 2), LocalDate.of(2024, 1, 3), LocalDate.of(2024, 1, 4))), "named " + named.dates());
    }

    private static void settlesTheDecimalMarkForAWholeColumn() {
        // 180,123 has three decimals. Read alone it looks like 180 thousand; its neighbours show it is not.
        var mixed = PriceTable.parse("eu.csv", bytes("Datum;A;B\n29.01.2024;180,1234;72,5\n30.01.2024;180,123;72,125\n31.01.2024;181,9;1.072,25\n"));
        check(mixed.columns().get(0).values().equals(List.of(180.1234, 180.123, 181.9)), "three decimals among others " + mixed.columns().get(0).values());
        check(mixed.columns().get(1).values().equals(List.of(72.5, 72.125, 1072.25)), "dot thousands " + mixed.columns().get(1).values());
        // Every price has exactly three decimals: another column settles it, and failing that the semicolons do.
        var borrowed = PriceTable.parse("eu.csv", bytes("Datum;A;B\n29.01.2024;180,123;72,5\n30.01.2024;180,456;72,25\n31.01.2024;181,789;73\n"));
        check(borrowed.columns().get(0).values().equals(List.of(180.123, 180.456, 181.789)), "from another column " + borrowed.columns().get(0).values());
        var semicolons = PriceTable.parse("eu.csv", bytes("Datum;A;B\n29.01.2024;180,123;72,500\n30.01.2024;180,456;72,250\n31.01.2024;181,789;73,125\n"));
        check(semicolons.columns().get(0).values().equals(List.of(180.123, 180.456, 181.789)), "from the delimiter " + semicolons.columns().get(0).values());
        check(PriceTable.parse("zero.csv", bytes("Date;A;B\n2024-01-02;0,123;1\n2024-01-03;0,456;2\n2024-01-04;0,789;3\n"))
                .columns().get(0).values().equals(List.of(.123, .456, .789)), "leading zero");
        // Comma-separated files keep thousands commas, and a dot before three digits stays a decimal point.
        var us = PriceTable.parse("us.csv", bytes("Date,A,B\n2024-01-02,\"1,183\",23.951\n2024-01-03,\"1,185\",23.911\n2024-01-04,\"1,190\",24.105\n"));
        check(us.columns().get(0).values().equals(List.of(1183.0, 1185.0, 1190.0)), "thousands commas " + us.columns().get(0).values());
        check(us.columns().get(1).values().equals(List.of(23.951, 23.911, 24.105)), "decimal point " + us.columns().get(1).values());
        var grouped = PriceTable.parse("us.csv", bytes("Date,A,B\n2024-01-02,\"1,234,567\",\"1,183.50\"\n2024-01-03,\"985,100\",\"995\"\n2024-01-04,\"1,000,250\",\"1,001.25\"\n"));
        check(grouped.columns().get(0).values().equals(List.of(1234567.0, 985100.0, 1000250.0)), "repeated commas " + grouped.columns().get(0).values());
        check(grouped.columns().get(1).values().equals(List.of(1183.5, 995.0, 1001.25)), "both marks " + grouped.columns().get(1).values());
    }

    private static void findsDateColumnAnywhere() {
        var table = PriceTable.parse("last.csv", bytes("\"MSFT\",\"IBM\",\"Date\"\n23.9,80.5,\"2007-01-03\"\n23.8,81.3,\"2007-01-04\"\n24.1,81.0,\"2007-01-05\"\n"));
        check(table.dates().getFirst().equals(LocalDate.of(2007, 1, 3)), "date column last");
        check(table.columns().stream().map(PriceTable.Column::name).toList().equals(List.of("MSFT", "IBM")), "prices around it");
        var unnamed = PriceTable.parse("mid.csv", bytes("A,When it happened,B\n1,2024-01-02,2\n1,2024-01-03,2\n1,2024-01-04,2\n"));
        check(unnamed.columns().size() == 2 && unnamed.dates().size() == 3, "unnamed date column");
    }

    private static void rejectsAmbiguousAndBadDates() {
        fails(() -> PriceTable.parse("x.csv", bytes("Date,A,B\n01/02/2024,1,2\n03/04/2024,1,2\n05/06/2024,1,2\n")), "day-first or month-first");
        fails(() -> PriceTable.parse("x.csv", bytes("Date,A,B\nsoon,1,2\n2024-01-02,1,2\n2024-01-03,1,2\n")), "Could not read the date “soon”");
        fails(() -> PriceTable.parse("x.csv", bytes("Date,A,B\n2024-01-02,1,2\n2024-01-02,1,2\n2024-01-03,1,2\n")), "appears more than once");
    }

    private static void dropsTextColumnsAndWarnsAboutGaps() {
        var table = PriceTable.parse("x.csv", bytes("""
                Date,A,Notes,B,=HYPERLINK("x")
                2024-01-02,1,good,2,5
                2024-01-03,n/a,ok,-2,6
                2024-01-04,oops,fine,3,7
                """));
        check(table.columns().stream().map(PriceTable.Column::name).toList().equals(List.of("A", "B", "HYPERLINK(\"x\")")),
                "columns " + table.columns().stream().map(PriceTable.Column::name).toList());
        check(table.columns().get(1).values().equals(Arrays.asList(2.0, null, 3.0)), "negative price is missing");
        check(table.warnings().size() == 3, "warnings " + table.warnings());
    }

    private static void readsXlsxWithSerialDates() throws Exception {
        List<List<Object>> rows = new ArrayList<>();
        for (int i = 0; i < 5; i++) rows.add(List.of(LocalDate.of(2024, 3, 1).plusDays(i), 100.0 + i, 50.0 - i));
        byte[] workbook = SpreadsheetWorkbook.export(new String[]{"Prices"},
                new String[]{SpreadsheetWorkbook.table(new String[]{"Date", "SPY", "TLT"}, rows)});
        var table = PriceTable.parse("book.xlsx", workbook);
        check(table.dates().getFirst().equals(LocalDate.of(2024, 3, 1)) && table.dates().size() == 5, "xlsx dates " + table.dates());
        check(table.columns().get(1).name().equals("TLT") && table.columns().get(1).values().getLast() == 46.0, "xlsx values");
    }

    private static void readsXlsxWithSharedStringsAndTextDates() throws Exception {
        var out = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(out)) {
            put(zip, "xl/workbook.xml", "<workbook xmlns:r=\"r\"><sheets><sheet name=\"Data\" sheetId=\"1\" r:id=\"rId7\"/></sheets></workbook>");
            put(zip, "xl/_rels/workbook.xml.rels", "<Relationships><Relationship Id=\"rId7\" Target=\"worksheets/data.xml\"/></Relationships>");
            put(zip, "xl/sharedStrings.xml", "<sst><si><t>When</t></si><si><r><t>Gold</t></r><r><t> ETF</t></r></si><si><t>Oil</t></si>"
                    + "<si><t>2024-05-01</t></si><si><t>2024-05-02</t></si><si><t>2024-05-03</t></si></sst>");
            put(zip, "xl/worksheets/data.xml", "<worksheet><sheetData>"
                    + "<row r=\"1\"><c r=\"A1\" t=\"s\"><v>0</v></c><c r=\"B1\" t=\"s\"><v>1</v></c><c r=\"D1\" t=\"s\"><v>2</v></c></row>"
                    + "<row r=\"2\"><c r=\"A2\" t=\"s\"><v>3</v></c><c r=\"B2\"><v>10</v></c><c r=\"D2\"><v>1.5</v></c></row>"
                    + "<row r=\"3\"><c r=\"A3\" t=\"s\"><v>4</v></c><c r=\"B3\"><v>11</v></c><c r=\"D3\" t=\"e\"><v>#N/A</v></c></row>"
                    + "<row r=\"4\"><c r=\"A4\" t=\"s\"><v>5</v></c><c r=\"B4\"><v>12</v></c><c r=\"D4\"><v>1.7</v></c></row>"
                    + "</sheetData></worksheet>");
        }
        var table = PriceTable.parse("shared.xlsx", out.toByteArray());
        check(table.columns().stream().map(PriceTable.Column::name).toList().equals(List.of("Gold ETF", "Oil")), "shared names");
        check(table.columns().get(1).values().equals(Arrays.asList(1.5, null, 1.7)), "error cell is missing");
        check(table.dates().get(1).equals(LocalDate.of(2024, 5, 2)), "text dates");
    }

    private static byte[] workbook(String workbookXml, String sheetRows) throws Exception {
        var out = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(out)) {
            put(zip, "xl/workbook.xml", workbookXml);
            put(zip, "xl/worksheets/sheet1.xml", "<worksheet><sheetData>" + sheetRows + "</sheetData></worksheet>");
        }
        return out.toByteArray();
    }

    private static String row(int r, String a, String b, String c) {
        return "<row r=\"" + r + "\"><c r=\"A" + r + "\"" + a + "</c><c r=\"B" + r + "\"" + b + "</c><c r=\"C" + r + "\"" + c + "</c></row>";
    }

    private static void readsXlsxIn1904DateSystem() throws Exception {
        // Older Mac Excel counts from 1904-01-01, so 2024-01-02 is serial 43831 there, not 45293.
        String rows = row(1, " t=\"inlineStr\"><is><t>Date</t></is>", " t=\"inlineStr\"><is><t>A</t></is>", " t=\"inlineStr\"><is><t>B</t></is>");
        for (int i = 0; i < 3; i++) rows += row(i + 2, "><v>" + (43831 + i) + "</v>", "><v>" + (10 + i) + "</v>", "><v>" + (20 + i) + "</v>");
        var mac = PriceTable.parse("mac.xlsx", workbook("<workbook><workbookPr date1904=\"1\"/><sheets><sheet name=\"S\"/></sheets></workbook>", rows));
        check(mac.dates().getFirst().equals(LocalDate.of(2024, 1, 2)), "1904 dates " + mac.dates());
        var usual = PriceTable.parse("pc.xlsx", workbook("<workbook><sheets><sheet name=\"S\"/></sheets></workbook>", rows));
        check(usual.dates().getFirst().equals(LocalDate.of(2020, 1, 1)), "1900 dates " + usual.dates());
    }

    private static void keepsSerialDatesOutOfLooselyNamedColumns() throws Exception {
        // "Day High" holds prices, which also read as serial numbers; the dates are in the first column.
        String rows = row(1, " t=\"inlineStr\"><is><t>Datum</t></is>", " t=\"inlineStr\"><is><t>Day High</t></is>", " t=\"inlineStr\"><is><t>Close</t></is>");
        for (int i = 0; i < 3; i++) rows += row(i + 2, "><v>" + (45293 + i) + "</v>", "><v>" + (180.5 + i) + "</v>", "><v>" + (179 + i) + "</v>");
        var table = PriceTable.parse("day.xlsx", workbook("<workbook><sheets><sheet name=\"S\"/></sheets></workbook>", rows));
        check(table.dates().getFirst().equals(LocalDate.of(2024, 1, 2)), "dates from the first column " + table.dates());
        check(table.columns().stream().map(PriceTable.Column::name).toList().equals(List.of("Day High", "Close")), "Day High stays a price column");
    }

    private static void namesColumnsSoThatRunsAcceptThem() {
        String longName = "Total return index of a very long described fund share class"; // 60 characters
        var table = PriceTable.parse("long.csv", bytes("Date," + longName + "," + longName + ",- -Gold\n2024-01-02,1,2,3\n2024-01-03,1,2,3\n2024-01-04,1,2,3\n"));
        var names = table.columns().stream().map(PriceTable.Column::name).toList();
        check(names.get(1).endsWith(" (2)") && names.get(1).length() <= 60, "suffixed name " + names.get(1));
        check(names.get(2).equals("Gold"), "formula signs and spaces " + names.get(2));
        for (String name : names) check(PriceTable.cleanName(name).equals(name), "name a run accepts: " + name);
    }

    private static void rejectsOldExcelAndTooFewColumns() {
        fails(() -> PriceTable.parse("old.xls", new byte[]{(byte) 0xD0, (byte) 0xCF, 0x11, (byte) 0xE0, 0, 0}), "Old .xls");
        fails(() -> PriceTable.parse("one.csv", bytes("Date,A\n2024-01-02,1\n2024-01-03,2\n2024-01-04,3\n")), "Found 1 price column");
        fails(() -> PriceTable.parse("empty.csv", new byte[0]), "empty");
        fails(() -> PriceTable.parse("short.csv", bytes("Date,A,B\n2024-01-02,1,2\n")), "at least three rows");
    }

    private static void rewritesSharingLinks() {
        check(RemoteData.normalize("https://docs.google.com/spreadsheets/d/abc_DEF-123/edit#gid=456").toString()
                .equals("https://docs.google.com/spreadsheets/d/abc_DEF-123/export?format=csv&gid=456"), "sheet edit link");
        check(RemoteData.normalize("https://docs.google.com/spreadsheets/d/e/2PACX-1/pubhtml").toString()
                .equals("https://docs.google.com/spreadsheets/d/e/2PACX-1/pub?output=csv"), "published sheet");
        check(RemoteData.normalize("https://drive.google.com/file/d/FILE123/view?usp=sharing").toString()
                .equals("https://drive.google.com/uc?export=download&id=FILE123"), "drive file");
        check(RemoteData.normalize("https://www.dropbox.com/s/xyz/prices.csv?dl=0").toString()
                .equals("https://www.dropbox.com/s/xyz/prices.csv?dl=1"), "dropbox " + RemoteData.normalize("https://www.dropbox.com/s/xyz/prices.csv?dl=0"));
        check(RemoteData.normalize("https://example.com/data/prices.csv#top").toString().equals("https://example.com/data/prices.csv"), "plain");
        fails(() -> RemoteData.normalize("http://example.com/prices.csv"), "https://");
        fails(() -> RemoteData.normalize("https://user:pw@example.com/prices.csv"), "user name");
        fails(() -> RemoteData.normalize("https://example.com:8443/prices.csv"), "custom port");
        fails(() -> RemoteData.normalize("file:///etc/passwd"), "https://");
        fails(() -> RemoteData.normalize("  "), "Paste a link");
    }

    private static void keepsEncodedLinksAndNames() {
        String signed = "https://acct.blob.core.windows.net/c/my%20prices.csv?sv=2024&sig=ab%2Bcd%3D";
        check(RemoteData.normalize(signed).toString().equals(signed), "signed link " + RemoteData.normalize(signed));
        check(RemoteData.normalize("https://Example.com:443/a.csv").toString().equals("https://example.com:443/a.csv"), "explicit port");
        check(RemoteData.redirect(URI.create("https://example.com/a"), "/files/my prices.csv").toString()
                .equals("https://example.com/files/my%20prices.csv"), "redirect with a space");
        fails(() -> RemoteData.redirect(URI.create("https://example.com/a"), "https://exa mple.com/[x"), "could not be read");
        check(RemoteData.percentDecode("A+B%20prices.csv").equals("A+B prices.csv"), "plus kept");
        check(RemoteData.percentDecode("100%.csv").equals("100%.csv"), "malformed escape kept");
    }

    private static void blocksPrivateAddresses() throws Exception {
        for (String address : List.of("127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1",
                "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:169.254.169.254"))
            check(!RemoteData.isPublic(InetAddress.getByName(address)), "private " + address);
        for (String address : List.of("8.8.8.8", "142.250.4.100", "2607:f8b0:4004:c07::64"))
            check(RemoteData.isPublic(InetAddress.getByName(address)), "public " + address);
        for (String link : List.of("https://localhost/a.csv", "https://127.0.0.1/a.csv", "https://metadata.google.internal/computeMetadata/v1/",
                "https://169.254.169.254/latest", "https://[::1]/a.csv"))
            fails(() -> RemoteData.checkPublic(URI.create(link)), "private networks");
    }

    private static void validatesCustomRuns() {
        var dates = new ArrayList<LocalDate>();
        var a = new ArrayList<Double>();
        var b = new ArrayList<Double>();
        for (int i = 0; i < 120; i++) {
            dates.add(LocalDate.of(2024, 1, 1).plusDays(i));
            a.add(100.0 + i);
            b.add(i == 5 ? null : 50.0 + i % 7);
        }
        var data = new Portfolio.CustomData("prices.csv", dates, Map.of("Asset A", a, "Asset B", b));
        var request = new Portfolio.Request("custom", List.of("Asset A", "Asset B"), dates.getFirst(), dates.getLast(), 10, .7, data);
        request.validate();
        var prices = data.prices(request);
        check(prices.get(0).size() == 120 && prices.get(1).size() == 119, "missing price skipped");
        var saved = request.withoutPrices();
        check(saved.data().name().equals("prices.csv") && saved.data().dates() == null && saved.data().series() == null, "prices not saved");

        fails(() -> new Portfolio.Request("custom", List.of("Asset A", "Asset B"), dates.getFirst(), dates.getLast(), 10, .7, null).validate(), "Upload a price file");
        fails(() -> new Portfolio.Request("custom", List.of("Asset A", "Asset C"), dates.getFirst(), dates.getLast(), 10, .7, data).validate(), "exactly the chosen columns");
        fails(() -> new Portfolio.Request("custom", List.of("Asset A"), dates.getFirst(), dates.getLast(), 10, .7, data).validate(), "2–8 price columns");
        var formula = new Portfolio.CustomData("x.csv", dates, Map.of("=cmd", a, "Asset B", b));
        fails(() -> new Portfolio.Request("custom", List.of("=cmd", "Asset B"), dates.getFirst(), dates.getLast(), 10, .7, formula).validate(), "column name");
        fails(() -> new Portfolio.Request("custom", List.of("Asset A", "Asset B"), dates.getFirst(), dates.getFirst().plusDays(10), 10, .7, data).validate(), "at least 45 days");
        // Market-data runs are unchanged.
        new Portfolio.Request("yahoo", List.of("AAPL", "MSFT"), LocalDate.of(2020, 1, 1), LocalDate.of(2024, 1, 1), 10, .7, null).validate();
    }

    private static void acceptsDataEndingOnTheUsersToday() {
        // East of UTC, the user's today is tomorrow in UTC for part of the day.
        LocalDate end = LocalDate.now(java.time.ZoneOffset.UTC).plusDays(1);
        var dates = new ArrayList<LocalDate>();
        var a = new ArrayList<Double>();
        var b = new ArrayList<Double>();
        for (int i = 59; i >= 0; i--) {
            dates.add(end.minusDays(i));
            a.add(100.0 + i);
            b.add(50.0 + i % 5);
        }
        var data = new Portfolio.CustomData("today.csv", dates, Map.of("A", a, "B", b));
        new Portfolio.Request("custom", List.of("A", "B"), dates.getFirst(), end, 10, .7, data).validate();
        fails(() -> new Portfolio.Request("custom", List.of("A", "B"), dates.getFirst(), end.plusDays(1), 10, .7, data).validate(), "at least 45 days");
    }

    private static void infersPeriodsPerYear() {
        check(Portfolio.periodsPerYear(series(LocalDate.of(2024, 1, 1), 1, 30)) == 365, "calendar daily");
        var weekdays = new ArrayList<LocalDate>();
        for (LocalDate d = LocalDate.of(2024, 1, 1); weekdays.size() < 60; d = d.plusDays(1))
            if (d.getDayOfWeek().getValue() < 6) weekdays.add(d);
        check(Portfolio.periodsPerYear(weekdays) == 252, "trading days");
        check(Portfolio.periodsPerYear(series(LocalDate.of(2024, 1, 5), 7, 30)) == 52, "weekly");
        var months = new ArrayList<LocalDate>();
        for (int i = 0; i < 30; i++) months.add(LocalDate.of(2020, 1, 31).plusMonths(i));
        check(Portfolio.periodsPerYear(months) == 12, "monthly");
    }

    private static List<LocalDate> series(LocalDate start, int step, int count) {
        var dates = new ArrayList<LocalDate>();
        for (int i = 0; i < count; i++) dates.add(start.plusDays((long) i * step));
        return dates;
    }

    private static byte[] bytes(String text) {
        return text.getBytes(StandardCharsets.UTF_8);
    }

    private static void put(ZipOutputStream zip, String name, String content) throws Exception {
        zip.putNextEntry(new ZipEntry(name));
        zip.write(content.getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
    }

    private interface Action { void run() throws Exception; }

    private static void fails(Action action, String message) {
        try {
            action.run();
        } catch (IllegalArgumentException ex) {
            check(ex.getMessage() != null && ex.getMessage().contains(message), "expected “" + message + "” but got “" + ex.getMessage() + "”");
            return;
        } catch (Exception ex) {
            throw new AssertionError("expected “" + message + "” but got " + ex, ex);
        }
        throw new AssertionError("expected failure: " + message);
    }

    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
