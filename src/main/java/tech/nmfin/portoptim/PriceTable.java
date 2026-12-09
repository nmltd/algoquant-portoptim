package tech.nmfin.portoptim;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import javax.xml.stream.XMLInputFactory;
import javax.xml.stream.XMLStreamConstants;
import javax.xml.stream.XMLStreamException;
import javax.xml.stream.XMLStreamReader;

/**
 * Prices supplied by the user as a CSV or Excel (.xlsx) file: a header row, dates in the first column and one
 * column of prices per asset. Columns that hold no numbers are left out, and rows are sorted by date.
 */
record PriceTable(String name, List<LocalDate> dates, List<PriceTable.Column> columns, List<String> warnings) {
    static final int MAX_BYTES = 5 * 1024 * 1024;
    static final int MAX_ROWS = 50_000;
    static final int MAX_COLUMNS = 200;
    private static final int MAX_NAME = 60;

    /** One asset's prices, aligned with {@link #dates()}; null where the file has no usable price. */
    record Column(String name, List<Double> values) {}

    static PriceTable parse(String name, byte[] bytes) {
        if (bytes.length == 0) throw new IllegalArgumentException("The file is empty.");
        if (bytes.length > MAX_BYTES) throw new IllegalArgumentException("Files are limited to 5 MB.");
        boolean excel = startsWith(bytes, 0x50, 0x4B, 0x03, 0x04);
        if (startsWith(bytes, 0xD0, 0xCF, 0x11, 0xE0))
            throw new IllegalArgumentException("Old .xls workbooks are not supported. Save the file as .xlsx or .csv.");
        if (excel) {
            var book = Xlsx.read(bytes);
            return fromRows(name, book.rows(), book.date1904() ? Dates.EXCEL_1904_EPOCH : Dates.EXCEL_EPOCH, false);
        }
        var csv = Csv.read(bytes);
        return fromRows(name, csv.rows(), null, csv.delimiter() == ';');
    }

    private static boolean startsWith(byte[] bytes, int... prefix) {
        if (bytes.length < prefix.length) return false;
        for (int i = 0; i < prefix.length; i++) if ((bytes[i] & 0xFF) != prefix[i]) return false;
        return true;
    }

    // ---- Table assembly -------------------------------------------------------------------------------------

    /**
     * @param serials    the day Excel counts date serial numbers from, or null for a CSV file, whose numbers are
     *                   never dates
     * @param semicolons whether the file separates cells with semicolons, as files with decimal commas do
     */
    private static PriceTable fromRows(String name, List<List<String>> rows, LocalDate serials, boolean semicolons) {
        int headerIndex = 0;
        while (headerIndex < rows.size() && blank(rows.get(headerIndex))) headerIndex++;
        if (headerIndex == rows.size()) throw new IllegalArgumentException("The file has no rows.");
        List<String> header = rows.get(headerIndex);
        if (header.size() > MAX_COLUMNS + 1)
            throw new IllegalArgumentException("The file has more than " + MAX_COLUMNS + " columns.");

        List<List<String>> allRows = new ArrayList<>();
        for (int r = headerIndex + 1; r < rows.size(); r++) {
            if (blank(rows.get(r))) continue;
            allRows.add(rows.get(r));
            if (allRows.size() > MAX_ROWS) throw new IllegalArgumentException("The file has more than " + MAX_ROWS + " rows.");
        }
        int dateColumn = dateColumn(header, allRows, serials);
        List<String> rawDates = new ArrayList<>();
        List<List<String>> body = new ArrayList<>();
        for (List<String> row : allRows) {
            if (cell(row, dateColumn).isEmpty()) continue;
            rawDates.add(cell(row, dateColumn));
            body.add(row);
        }
        if (body.size() < 3) throw new IllegalArgumentException("The file needs a header row and at least three rows of prices.");
        List<LocalDate> parsedDates = Dates.parseColumn(rawDates, serials);

        List<String> warnings = new ArrayList<>();
        List<String> names = columnNames(header);
        List<Column> columns = new ArrayList<>();
        // "180,123" is 180.123 in one file and 180123 in another, so the decimal mark is settled for a whole
        // column from cells that are not ambiguous, then from the rest of the file, then from the delimiter.
        List<String> priceCells = new ArrayList<>();
        for (List<String> row : body)
            for (int c = 0; c < names.size(); c++) if (c != dateColumn) priceCells.add(cell(row, c));
        char fileMark = Numbers.decimalMark(priceCells);
        if (fileMark == Numbers.UNKNOWN && semicolons) fileMark = ',';
        for (int c = 0; c < names.size(); c++) {
            if (c == dateColumn) continue;
            List<String> cells = new ArrayList<>(body.size());
            for (List<String> row : body) cells.add(cell(row, c));
            char mark = Numbers.decimalMark(cells);
            if (mark == Numbers.UNKNOWN) mark = fileMark;
            List<Double> values = new ArrayList<>(body.size());
            int numbers = 0, text = 0, nonPositive = 0;
            for (List<String> row : body) {
                Double value = Numbers.parse(cell(row, c), mark);
                if (value == null && !Numbers.missing(cell(row, c))) text++;
                if (value != null && !(value > 0)) { nonPositive++; value = null; }
                if (value != null) numbers++;
                values.add(value);
            }
            if (numbers == 0) {
                if (!names.get(c).startsWith("Column ")) warnings.add("Skipped “" + names.get(c) + "”: it has no prices.");
                continue;
            }
            if (text > 0) warnings.add("“" + names.get(c) + "”: " + text + " non-numeric cell" + (text == 1 ? " was" : "s were") + " treated as missing.");
            if (nonPositive > 0) warnings.add("“" + names.get(c) + "”: " + nonPositive + " zero or negative price" + (nonPositive == 1 ? " was" : "s were") + " treated as missing.");
            columns.add(new Column(names.get(c), values));
        }
        if (columns.size() < 2)
            throw new IllegalArgumentException("Found " + columns.size() + " price column" + (columns.size() == 1 ? "" : "s")
                    + ". The file needs a date column and at least two columns of prices.");

        // Sort rows by date; files exported newest-first are common.
        Integer[] order = new Integer[parsedDates.size()];
        for (int i = 0; i < order.length; i++) order[i] = i;
        Arrays.sort(order, Comparator.comparing(parsedDates::get));
        List<LocalDate> dates = new ArrayList<>(order.length);
        for (int i = 0; i < order.length; i++) {
            LocalDate date = parsedDates.get(order[i]);
            if (i > 0 && date.equals(dates.getLast()))
                throw new IllegalArgumentException("The date " + date + " appears more than once.");
            dates.add(date);
        }
        List<Column> sorted = columns.stream().map(column -> {
            List<Double> values = new ArrayList<>(order.length);
            for (Integer i : order) values.add(column.values().get(i));
            return new Column(column.name(), Collections.unmodifiableList(values));
        }).toList();
        return new PriceTable(fileLabel(name), List.copyOf(dates), sorted, List.copyOf(warnings));
    }

    /**
     * The column holding dates: one headed "Date" or similar, else the first column, else one whose header
     * mentions a time or period, else any column of written dates. Excel serial numbers only count in the first
     * two cases, since prices are numbers too: a "Day high" column of prices must not be taken for dates.
     */
    private static int dateColumn(List<String> header, List<List<String>> rows, LocalDate serials) {
        int width = header.size();
        for (List<String> row : rows) width = Math.max(width, row.size());
        for (int c = 0; c < width; c++)
            if (headed(header, c, "date|datum|datetime|timestamp") && datesIn(rows, c, serials)) return c;
        if (datesIn(rows, 0, serials)) return 0;
        for (int c = 0; c < width; c++)
            if (headed(header, c, "time|day|period|when") && datesIn(rows, c, null)) return c;
        for (int c = 1; c < width; c++) if (datesIn(rows, c, null)) return c;
        return 0; // Report the problem against the first column.
    }

    private static boolean headed(List<String> header, int column, String words) {
        return cell(header, column).toLowerCase(Locale.ROOT).matches(".*\\b(" + words + ")\\b.*");
    }

    private static boolean datesIn(List<List<String>> rows, int column, LocalDate serials) {
        List<String> values = new ArrayList<>();
        for (List<String> row : rows) if (!cell(row, column).isEmpty()) values.add(cell(row, column));
        if (values.size() < 3) return false;
        try {
            Dates.parseColumn(values, serials);
            return true;
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    private static List<String> columnNames(List<String> header) {
        List<String> names = new ArrayList<>();
        Set<String> used = new HashSet<>();
        for (int c = 0; c < header.size(); c++) {
            String base = cleanName(cell(header, c));
            if (base.isEmpty()) base = "Column " + (c + 1);
            String name = base;
            for (int n = 2; !used.add(name.toLowerCase(Locale.ROOT)); n++) {
                String suffix = " (" + n + ")";
                name = cut(base, MAX_NAME - suffix.length()) + suffix;
            }
            names.add(name);
        }
        return names;
    }

    /**
     * A column name safe to show and to put in a CSV: no control characters or leading formula signs. Cleaning
     * a cleaned name changes nothing, so a run can check the names it is sent against this.
     */
    static String cleanName(String raw) {
        String name = raw.replaceAll("[\\p{Cntrl}\\s]+", " ").replaceFirst("^[=+\\-@ ]+", "").trim();
        return cut(name, MAX_NAME);
    }

    private static String cut(String name, int length) {
        return name.length() > length ? name.substring(0, length).trim() : name;
    }

    static String fileLabel(String name) {
        if (name == null) return "Uploaded file";
        String label = name.replaceAll(".*[/\\\\]", "").replaceAll("\\p{Cntrl}", "").trim();
        if (label.isEmpty()) return "Uploaded file";
        return label.length() > 100 ? label.substring(0, 100) : label;
    }

    private static String cell(List<String> row, int index) {
        return index < row.size() && row.get(index) != null ? row.get(index).trim() : "";
    }

    private static boolean blank(List<String> row) {
        for (String value : row) if (value != null && !value.isBlank()) return false;
        return true;
    }

    // ---- Numbers ---------------------------------------------------------------------------------------------

    static final class Numbers {
        private static final Set<String> MISSING = Set.of("", "na", "n/a", "#n/a", "nan", "null", "none", "-", "—", ".");

        static boolean missing(String text) {
            return MISSING.contains(text.trim().toLowerCase(Locale.ROOT));
        }

        /** No cell shows which character marks decimals. */
        static final char UNKNOWN = 0;
        /** Cells disagree about the decimal mark, so each is read on its own. */
        static final char MIXED = 'x';
        private static final Pattern DIGITS_AND_MARKS = Pattern.compile("[+-]?[\\d.,]*\\d[\\d.,]*");
        /** One mark with one to three digits before it and exactly three after: thousands or decimals, it cannot say. */
        private static final Pattern AMBIGUOUS = Pattern.compile("[+-]?[1-9]\\d{0,2}[.,]\\d{3}");

        private static String clean(String text) {
            return text.trim().replaceAll("[\\s '$€£¥]", "");
        }

        /**
         * The character that marks decimals in these cells: ',' or '.', {@link #UNKNOWN} when no cell says, or
         * {@link #MIXED} when cells disagree. A cell says when it has both marks (the later one is the decimal
         * mark), repeats one mark (that one groups thousands), or has a single mark that cannot be a thousands
         * separator, as in 10,5 or 0,123 or 1234,567.
         */
        static char decimalMark(Iterable<String> cells) {
            boolean comma = false, dot = false;
            for (String cell : cells) {
                String value = clean(cell);
                if (!DIGITS_AND_MARKS.matcher(value).matches()) continue;
                int lastComma = value.lastIndexOf(','), lastDot = value.lastIndexOf('.');
                if (lastComma < 0 && lastDot < 0) continue;
                if (lastComma >= 0 && lastDot >= 0) {
                    if (lastComma > lastDot) comma = true; else dot = true;
                } else if (AMBIGUOUS.matcher(value).matches()) {
                    continue;
                } else if (lastComma >= 0) {
                    if (value.indexOf(',') != lastComma) dot = true; else comma = true;
                } else {
                    if (value.indexOf('.') != lastDot) comma = true; else dot = true;
                }
            }
            return comma && dot ? MIXED : comma ? ',' : dot ? '.' : UNKNOWN;
        }

        static Double parse(String text) {
            return parse(text, UNKNOWN);
        }

        /**
         * Reads 1234.5, 1,234.5, 1.234,5, $1,234.50 or 1 234,5; returns null when the text is not a number.
         *
         * @param decimal the column's decimal mark from {@link #decimalMark}; without one, a lone comma before
         *                exactly three digits groups thousands and any other lone comma marks decimals
         */
        static Double parse(String text, char decimal) {
            String value = text.trim();
            if (missing(value)) return null;
            value = clean(value);
            int comma = value.lastIndexOf(','), dot = value.lastIndexOf('.');
            if (decimal == ',') {
                value = value.replace(".", "").replace(',', '.');
            } else if (decimal == '.') {
                value = value.replace(",", "");
            } else if (comma >= 0 && dot >= 0) {
                value = comma > dot ? value.replace(".", "").replace(',', '.') : value.replace(",", "");
            } else if (comma >= 0) {
                // A single comma followed by exactly three digits is a thousands separator; otherwise a decimal comma.
                value = value.matches("-?\\d{1,3}(,\\d{3})+") ? value.replace(",", "") : value.replace(',', '.');
            }
            if (!value.matches("[+-]?(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?")) return null;
            double number = Double.parseDouble(value);
            return Double.isFinite(number) ? number : null;
        }
    }

    // ---- Dates -----------------------------------------------------------------------------------------------

    static final class Dates {
        private static final Pattern ISO = Pattern.compile("(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})");
        private static final Pattern COMPACT = Pattern.compile("(\\d{4})(\\d{2})(\\d{2})");
        private static final Pattern NUMERIC = Pattern.compile("(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4})");
        private static final Pattern SERIAL = Pattern.compile("\\d{1,6}(\\.\\d+)?");
        private static final List<DateTimeFormatter> NAMED = List.of(
                "d-MMM-uuuu", "d MMM uuuu", "d-MMMM-uuuu", "d MMMM uuuu", "MMM d, uuuu", "MMM d uuuu", "MMMM d, uuuu",
                "MMMM d uuuu", "EEE, d MMM uuuu", "EEE MMM d uuuu").stream()
                .map(pattern -> new DateTimeFormatterBuilder().parseCaseInsensitive().appendPattern(pattern)
                        .toFormatter(Locale.ENGLISH))
                .toList();
        /** Day 0 of Excel's usual date system, which counts the 1900 leap day that never was. */
        static final LocalDate EXCEL_EPOCH = LocalDate.of(1899, 12, 30);
        /** Day 0 of the 1904 date system that workbooks from older Mac versions of Excel use. */
        static final LocalDate EXCEL_1904_EPOCH = LocalDate.of(1904, 1, 1);

        /**
         * Parses a whole date column, so that day-first and month-first dates can be told apart.
         *
         * @param serials the day Excel serial numbers count from, or null when numbers are not dates
         */
        static List<LocalDate> parseColumn(List<String> raw, LocalDate serials) {
            boolean dayFirst = false, monthFirst = false;
            for (String text : raw) {
                Matcher m = NUMERIC.matcher(stripTime(text));
                if (!m.matches()) continue;
                if (Integer.parseInt(m.group(1)) > 12) dayFirst = true;
                if (Integer.parseInt(m.group(2)) > 12) monthFirst = true;
            }
            if (dayFirst && monthFirst)
                throw new IllegalArgumentException("The date column mixes day-first and month-first dates. Use YYYY-MM-DD.");
            List<LocalDate> dates = new ArrayList<>(raw.size());
            for (int i = 0; i < raw.size(); i++) {
                LocalDate date = parse(raw.get(i), serials, dayFirst, monthFirst);
                if (date == null)
                    throw new IllegalArgumentException("Could not read the date “" + raw.get(i) + "” in data row " + (i + 1)
                            + ". Put dates in the first column, for example 2024-01-31.");
                dates.add(date);
            }
            return dates;
        }

        private static String stripTime(String text) {
            return text.trim().replaceFirst("^(\\S+?)(?:[T ]\\d{1,2}:\\d{2}(?::\\d{2}(?:\\.\\d+)?)?(?:Z|[+-]\\d{2}:?\\d{2})?)$", "$1");
        }

        private static LocalDate parse(String text, LocalDate serials, boolean dayFirst, boolean monthFirst) {
            String value = stripTime(text);
            try {
                Matcher m = ISO.matcher(value);
                if (m.matches()) return LocalDate.of(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)), Integer.parseInt(m.group(3)));
                m = COMPACT.matcher(value);
                if (m.matches()) return LocalDate.of(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)), Integer.parseInt(m.group(3)));
                m = NUMERIC.matcher(value);
                if (m.matches()) {
                    int first = Integer.parseInt(m.group(1)), second = Integer.parseInt(m.group(2));
                    if (!dayFirst && !monthFirst && first != second)
                        throw new IllegalArgumentException("Dates such as “" + text.trim()
                                + "” could be day-first or month-first. Use YYYY-MM-DD.");
                    return dayFirst ? LocalDate.of(Integer.parseInt(m.group(3)), second, first)
                            : LocalDate.of(Integer.parseInt(m.group(3)), first, second);
                }
                if (serials != null && SERIAL.matcher(value).matches()) {
                    double serial = Double.parseDouble(value);
                    if (serial >= 1 && serial < 200_000) return serials.plusDays((long) Math.floor(serial));
                }
                for (DateTimeFormatter format : NAMED) {
                    try { return LocalDate.parse(value, format); } catch (DateTimeParseException ignored) { /* next */ }
                }
            } catch (DateTimeException ex) {
                return null;
            }
            return null;
        }
    }

    // ---- CSV -------------------------------------------------------------------------------------------------

    static final class Csv {
        /** The cells of a CSV file and the character that separated them. */
        record Sheet(List<List<String>> rows, char delimiter) {}

        static Sheet read(byte[] bytes) {
            String text = new String(bytes, StandardCharsets.UTF_8);
            if (text.startsWith("﻿")) text = text.substring(1);
            if (text.indexOf('\0') >= 0) throw new IllegalArgumentException("This does not look like a CSV or Excel file.");
            // Excel writes "sep=;" as the first line to name the delimiter.
            char delimiter;
            Matcher sep = Pattern.compile("^sep=(.)\\r?\\n").matcher(text);
            if (sep.find()) {
                delimiter = sep.group(1).charAt(0);
                text = text.substring(sep.end());
            } else {
                delimiter = detectDelimiter(text);
            }
            List<List<String>> rows = new ArrayList<>();
            List<String> row = new ArrayList<>();
            StringBuilder field = new StringBuilder();
            boolean quoted = false;
            for (int i = 0; i < text.length(); i++) {
                char ch = text.charAt(i);
                if (quoted) {
                    if (ch == '"' && i + 1 < text.length() && text.charAt(i + 1) == '"') { field.append('"'); i++; }
                    else if (ch == '"') quoted = false;
                    else field.append(ch);
                } else if (ch == '"' && field.isEmpty()) {
                    quoted = true;
                } else if (ch == delimiter) {
                    row.add(field.toString()); field.setLength(0);
                } else if (ch == '\n' || ch == '\r') {
                    if (ch == '\r' && i + 1 < text.length() && text.charAt(i + 1) == '\n') i++;
                    row.add(field.toString()); field.setLength(0);
                    rows.add(row); row = new ArrayList<>();
                    if (rows.size() > MAX_ROWS + 50) throw new IllegalArgumentException("The file has more than " + MAX_ROWS + " rows.");
                } else {
                    field.append(ch);
                }
            }
            if (!field.isEmpty() || !row.isEmpty()) { row.add(field.toString()); rows.add(row); }
            return new Sheet(rows, delimiter);
        }

        private static char detectDelimiter(String text) {
            int end = text.indexOf('\n');
            String line = end < 0 ? text : text.substring(0, end);
            char best = ',';
            long bestCount = 0;
            for (char candidate : new char[]{',', ';', '\t', '|'}) {
                long count = line.chars().filter(ch -> ch == candidate).count();
                if (count > bestCount) { best = candidate; bestCount = count; }
            }
            return best;
        }
    }

    // ---- XLSX ------------------------------------------------------------------------------------------------

    /** Reads the first worksheet of an Office Open XML workbook with the JDK's zip and StAX readers. */
    static final class Xlsx {
        private static final long MAX_UNZIPPED = 60L * 1024 * 1024;
        private static final int MAX_ENTRIES = 2_000;
        private static final XMLInputFactory XML = XMLInputFactory.newFactory();
        static {
            XML.setProperty(XMLInputFactory.SUPPORT_DTD, false);
            XML.setProperty(XMLInputFactory.IS_SUPPORTING_EXTERNAL_ENTITIES, false);
        }

        /** The cells of the first worksheet, and whether the workbook counts dates from 1904. */
        record Book(List<List<String>> rows, boolean date1904) {}

        private record Workbook(String firstSheet, boolean date1904) {}

        static Book read(byte[] bytes) {
            Map<String, byte[]> parts = unzip(bytes);
            try {
                Workbook book = workbook(parts);
                byte[] content = parts.get(book.firstSheet());
                if (content == null) throw new IllegalArgumentException("The workbook has no worksheet.");
                List<String> shared = parts.containsKey("xl/sharedStrings.xml") ? sharedStrings(parts.get("xl/sharedStrings.xml")) : List.of();
                return new Book(cells(content, shared), book.date1904());
            } catch (XMLStreamException ex) {
                throw new IllegalArgumentException("The Excel file could not be read. Save it again as .xlsx or .csv.");
            }
        }

        private static Map<String, byte[]> unzip(byte[] bytes) {
            Map<String, byte[]> parts = new HashMap<>();
            long total = 0;
            int entries = 0;
            try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
                for (ZipEntry entry; (entry = zip.getNextEntry()) != null; ) {
                    if (++entries > MAX_ENTRIES) throw new IllegalArgumentException("The Excel file has too many parts.");
                    String name = entry.getName();
                    if (entry.isDirectory() || !(name.equals("xl/workbook.xml") || name.equals("xl/_rels/workbook.xml.rels")
                            || name.equals("xl/sharedStrings.xml") || name.startsWith("xl/worksheets/"))) continue;
                    byte[] content = readLimited(zip, MAX_UNZIPPED - total);
                    total += content.length;
                    parts.put(name, content);
                }
            } catch (IOException ex) {
                throw new IllegalArgumentException("The Excel file could not be opened. Save it again as .xlsx or .csv.");
            }
            if (!parts.containsKey("xl/workbook.xml")) throw new IllegalArgumentException("This does not look like an Excel workbook.");
            return parts;
        }

        private static byte[] readLimited(InputStream in, long limit) throws IOException {
            byte[] content = in.readNBytes((int) Math.min(Integer.MAX_VALUE - 8, limit + 1));
            if (content.length > limit) throw new IllegalArgumentException("The Excel file is too large once unpacked.");
            return content;
        }

        /**
         * The worksheet listed first in the workbook, which is the first tab a reader sees, and the workbook's
         * date system from {@code <workbookPr date1904="1"/>}, which comes before the list of sheets.
         */
        private static Workbook workbook(Map<String, byte[]> parts) throws XMLStreamException {
            String relationship = null;
            boolean date1904 = false;
            XMLStreamReader book = XML.createXMLStreamReader(new ByteArrayInputStream(parts.get("xl/workbook.xml")));
            while (book.hasNext()) {
                if (book.next() != XMLStreamConstants.START_ELEMENT) continue;
                if (book.getLocalName().equals("workbookPr")) {
                    String flag = book.getAttributeValue(null, "date1904");
                    date1904 = "1".equals(flag) || "true".equalsIgnoreCase(flag);
                } else if (book.getLocalName().equals("sheet")) {
                    for (int i = 0; i < book.getAttributeCount(); i++)
                        if (book.getAttributeLocalName(i).equals("id")) relationship = book.getAttributeValue(i);
                    break;
                }
            }
            byte[] rels = parts.get("xl/_rels/workbook.xml.rels");
            if (relationship != null && rels != null) {
                XMLStreamReader reader = XML.createXMLStreamReader(new ByteArrayInputStream(rels));
                while (reader.hasNext()) {
                    if (reader.next() == XMLStreamConstants.START_ELEMENT && reader.getLocalName().equals("Relationship")
                            && relationship.equals(reader.getAttributeValue(null, "Id"))) {
                        String target = reader.getAttributeValue(null, "Target");
                        return new Workbook(target.startsWith("/") ? target.substring(1) : "xl/" + target, date1904);
                    }
                }
            }
            return new Workbook("xl/worksheets/sheet1.xml", date1904);
        }

        private static List<String> sharedStrings(byte[] content) throws XMLStreamException {
            List<String> strings = new ArrayList<>();
            XMLStreamReader reader = XML.createXMLStreamReader(new ByteArrayInputStream(content));
            StringBuilder current = null;
            int phonetic = 0;
            while (reader.hasNext()) {
                int event = reader.next();
                if (event == XMLStreamConstants.START_ELEMENT) {
                    switch (reader.getLocalName()) {
                        case "si" -> current = new StringBuilder();
                        case "rPh" -> phonetic++;
                        case "t" -> { if (current != null && phonetic == 0) current.append(reader.getElementText()); }
                        default -> { }
                    }
                } else if (event == XMLStreamConstants.END_ELEMENT) {
                    if (reader.getLocalName().equals("rPh")) phonetic--;
                    if (reader.getLocalName().equals("si") && current != null) { strings.add(current.toString()); current = null; }
                }
            }
            return strings;
        }

        private static List<List<String>> cells(byte[] content, List<String> shared) throws XMLStreamException {
            List<List<String>> rows = new ArrayList<>();
            XMLStreamReader reader = XML.createXMLStreamReader(new ByteArrayInputStream(content));
            List<String> row = null;
            String type = null;
            int column = 0;
            StringBuilder value = null;
            while (reader.hasNext()) {
                int event = reader.next();
                if (event == XMLStreamConstants.START_ELEMENT) {
                    switch (reader.getLocalName()) {
                        case "row" -> {
                            row = new ArrayList<>();
                            column = 0;
                            if (rows.size() > MAX_ROWS + 50) throw new IllegalArgumentException("The file has more than " + MAX_ROWS + " rows.");
                        }
                        case "c" -> {
                            String ref = reader.getAttributeValue(null, "r");
                            if (ref != null) column = columnIndex(ref);
                            type = reader.getAttributeValue(null, "t");
                            value = new StringBuilder();
                        }
                        case "v", "t" -> { if (value != null) value.append(reader.getElementText()); }
                        default -> { }
                    }
                } else if (event == XMLStreamConstants.END_ELEMENT) {
                    if (reader.getLocalName().equals("c") && row != null && value != null) {
                        if (column > MAX_COLUMNS + 1) throw new IllegalArgumentException("The file has more than " + MAX_COLUMNS + " columns.");
                        while (row.size() < column) row.add("");
                        row.add(cellText(type, value.toString(), shared));
                        column++;
                        value = null;
                    } else if (reader.getLocalName().equals("row") && row != null) {
                        rows.add(row);
                        row = null;
                    }
                }
            }
            return rows;
        }

        private static String cellText(String type, String raw, List<String> shared) {
            if ("s".equals(type)) {
                try {
                    int index = Integer.parseInt(raw.trim());
                    return index >= 0 && index < shared.size() ? shared.get(index) : "";
                } catch (NumberFormatException ex) {
                    return "";
                }
            }
            if ("e".equals(type)) return "";
            if ("b".equals(type)) return "1".equals(raw.trim()) ? "TRUE" : "FALSE";
            return raw;
        }

        private static int columnIndex(String reference) {
            int index = 0;
            for (int i = 0; i < reference.length() && Character.isLetter(reference.charAt(i)); i++)
                index = index * 26 + (Character.toUpperCase(reference.charAt(i)) - 'A' + 1);
            return Math.max(0, index - 1);
        }
    }
}
