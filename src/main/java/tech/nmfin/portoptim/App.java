package tech.nmfin.portoptim;

import com.google.gson.*;
import com.sun.net.httpserver.*;
import tech.nmfin.portoptim.performance.PerformanceAnalysis;
import tech.nmfin.portoptim.performance.SpreadsheetWorkbook;
import java.io.*;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.*;
import java.util.zip.GZIPOutputStream;

public final class App {
    private static final Gson JSON = new GsonBuilder().serializeNulls()
            .registerTypeAdapter(LocalDate.class, (JsonSerializer<LocalDate>) (date, type, context) -> new JsonPrimitive(date.toString()))
            .registerTypeAdapter(LocalDate.class, (JsonDeserializer<LocalDate>) (value, type, context) -> LocalDate.parse(value.getAsString()))
            .create();
    private static final String CONTENT_SECURITY_POLICY =
            "default-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'"
            + ("1".equals(System.getenv("PORTOPTIM_EMBED_PREVIEW")) ? "" : "; frame-ancestors 'none'");
    /** Paths of pages rendered by the React app. Keep in step with frontend/src/routes.tsx. */
    private static final String PAGES = "/|/markowitz/(basic|running|socp)/?";
    /** Built frontend files: dot-separated names without slashes, so a path cannot leave the assets folder. */
    private static final String ASSETS = "/assets/[A-Za-z0-9_-]+(\\.[A-Za-z0-9_-]+)*\\.(js|css|woff2)";
    /** Run inputs can include uploaded prices: up to 8 columns of 50,000 rows. */
    private static final int MAX_RUN_BYTES = 8 * 1024 * 1024;
    private static final RunStore STORE = new RunStore();
    private static final Semaphore RUN_SLOTS = new Semaphore(3);
    /** Analyses of the most recently used runs. A saved run never changes, so its analysis can be reused. */
    private static final Map<String, PerformanceAnalysis.Result> ANALYSES = Collections.synchronizedMap(
            new LinkedHashMap<>(16, .75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, PerformanceAnalysis.Result> eldest) {
                    return size() > 32;
                }
            });

    public static void main(String[] args) throws IOException {
        int port = Integer.parseInt(System.getenv().getOrDefault("PORT", "3000"));
        // Warm up before binding: Cloud Run counts an instance as started once the port accepts connections.
        warmUp();
        var server = HttpServer.create(new InetSocketAddress("0.0.0.0", port), 32);
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        server.createContext("/", App::handle);
        server.start();
        System.out.println("PortOptim on port " + port);
    }

    /**
     * Loads what the first request would otherwise wait for, before the port opens and Cloud Run sends traffic:
     * AlgoQuant's optimizer and the performance measures, on a small made-up run that is not saved, and the
     * Cloud Storage token and connection. A new instance took about 4.5 s to answer its first report without
     * this. A failure or a slow step only costs the head start, never the server.
     */
    private static void warmUp() {
        long started = System.nanoTime();
        var task = Thread.ofPlatform().daemon().name("warm-up").start(() -> {
            warmStep("storage", () -> STORE.read("00000000-0000-0000-0000-000000000000"));
            warmStep("optimizer and measures", () -> {
                var dates = new ArrayList<LocalDate>();
                var a = new ArrayList<Double>();
                var b = new ArrayList<Double>();
                for (int i = 0; i < 120; i++) {
                    dates.add(LocalDate.of(2024, 1, 1).plusDays(i));
                    a.add(100 * Math.pow(1.001, i) * (1 + .02 * Math.sin(i)));
                    b.add(50 * Math.pow(1.0005, i) * (1 + .03 * Math.cos(.7 * i)));
                }
                var request = new Portfolio.Request("custom", List.of("A", "B"), dates.getFirst(), dates.getLast(), 10, .7,
                        new Portfolio.CustomData("warm-up", dates, Map.of("A", a, "B", b)));
                var report = Portfolio.run(request);
                gzip(JSON.toJson(report).getBytes(StandardCharsets.UTF_8));
                gzip(JSON.toJson(analysisOf(report)).getBytes(StandardCharsets.UTF_8));
                return null;
            });
        });
        try {
            if (!task.join(java.time.Duration.ofSeconds(30))) {
                var where = new StringBuilder("Warm-up still running; starting anyway. It was at:");
                for (var frame : Arrays.copyOf(task.getStackTrace(), Math.min(12, task.getStackTrace().length)))
                    where.append("\n    ").append(frame);
                System.err.println(where);
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
        }
        System.out.println("Warm-up took " + (System.nanoTime() - started) / 1_000_000 + " ms");
    }

    /** Runs one warm-up step; anything it throws, such as a missing licence, is logged and skipped. */
    private static void warmStep(String name, Callable<?> step) {
        long started = System.nanoTime();
        try {
            step.call();
            System.out.println("Warm-up " + name + ": " + (System.nanoTime() - started) / 1_000_000 + " ms");
        } catch (VirtualMachineError ex) {
            throw ex;
        } catch (Throwable ex) {
            System.err.println("Warm-up skipped " + name + ": " + ex.getClass().getSimpleName());
        }
    }

    private static void handle(HttpExchange exchange) throws IOException {
        try {
            exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
            exchange.getResponseHeaders().set("Referrer-Policy", "no-referrer");
            // The site is only served over HTTPS, so browsers may refuse plain HTTP to it for a year.
            exchange.getResponseHeaders().set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
            exchange.getResponseHeaders().set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
            String path = exchange.getRequestURI().getRawPath();
            String method = exchange.getRequestMethod();
            if (path.startsWith("/api/")) exchange.getResponseHeaders().set("Cache-Control", "no-store");
            if (method.equals("GET") && path.equals("/healthz")) {
                json(exchange, 200, Map.of("status", "ok"));
            } else if (method.equals("POST") && path.equals("/api/runs")) {
                create(exchange, inputs -> Portfolio.run(JSON.fromJson(inputs, Portfolio.Request.class)));
            } else if (method.equals("POST") && path.equals("/api/runs/running")) {
                create(exchange, inputs -> RunningMarkowitz.run(JSON.fromJson(inputs, RunningMarkowitz.Request.class)));
            } else if (method.equals("POST") && path.equals("/api/runs/socp")) {
                create(exchange, inputs -> SocpMarkowitz.run(JSON.fromJson(inputs, SocpMarkowitz.Request.class)));
            } else if (method.equals("POST") && path.equals("/api/data")) {
                data(exchange);
            } else if (method.equals("GET") && path.matches("/api/runs/[0-9a-f-]{36}/performance(\\.xlsx)?")) {
                performance(exchange, path);
            } else if (method.equals("GET") && path.matches("/api/runs/[0-9a-f-]{36}")) {
                String report = STORE.read(path.substring("/api/runs/".length()));
                if (report == null) error(exchange, 404, "Run not found.");
                else send(exchange, 200, "application/json", withAnalysis(report, false).getBytes(StandardCharsets.UTF_8));
            } else if (method.equals("GET") && path.matches(PAGES)) {
                // The React app picks the page from the path. Revalidate so a deploy's new asset names load.
                exchange.getResponseHeaders().set("Cache-Control", "no-cache");
                send(exchange, 200, "text/html", webResource("/index.html"));
            } else if (method.equals("GET") && path.matches(ASSETS)) {
                byte[] content = optionalWebResource(path);
                if (content == null) {
                    error(exchange, 404, "Page not found.");
                } else {
                    // Vite puts a content hash in each asset name, so a name never changes meaning.
                    exchange.getResponseHeaders().set("Cache-Control", "public, max-age=31536000, immutable");
                    String type = path.endsWith(".js") ? "text/javascript" : path.endsWith(".woff2") ? "font/woff2" : "text/css";
                    send(exchange, 200, type, content);
                }
            } else if (method.equals("GET") && (path.equals("/favicon.svg") || path.equals("/favicon.ico"))) {
                // Browsers ask for /favicon.ico on pages that name no icon, such as the docs; both get the SVG.
                exchange.getResponseHeaders().set("Cache-Control", "public, max-age=86400");
                send(exchange, 200, "image/svg+xml", webResource("/favicon.svg"));
            } else if (method.equals("GET") && path.matches("/samples/portoptim-sample\\.(csv|xlsx)")) {
                // Public sample price files: the Link box is pre-filled with one, and Upload offers both.
                exchange.getResponseHeaders().set("Cache-Control", "public, max-age=3600");
                exchange.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
                send(exchange, 200, path.endsWith(".csv") ? "text/csv" : SpreadsheetWorkbook.MIME, webResource(path));
            } else if (method.equals("GET") && path.matches("/docs/(index|usage|markowitz|running|socp|demo|deployment)\\.html|/docs/wiki\\.css")) {
                String type = path.endsWith(".css") ? "text/css" : "text/html";
                try (var resource = App.class.getResourceAsStream(path)) {
                    send(exchange, 200, type, Objects.requireNonNull(resource).readAllBytes());
                }
            } else {
                error(exchange, 404, "Page not found.");
            }
        } catch (IllegalArgumentException ex) {
            error(exchange, 422, ex.getMessage() == null ? "Check the run inputs." : ex.getMessage());
        } catch (JsonParseException | NullPointerException | java.time.DateTimeException ex) {
            error(exchange, 400, "Malformed or incomplete run inputs.");
        } catch (Exception ex) {
            System.err.println("Request failed: " + ex.getClass().getSimpleName());
            error(exchange, 503, "The service could not complete the request. Try again shortly.");
        } finally {
            exchange.close();
        }
    }

    private static byte[] webResource(String name) throws IOException {
        return Objects.requireNonNull(optionalWebResource(name));
    }

    /** A file of the built frontend (frontend/dist, copied to /web on the classpath), or null if absent. */
    private static byte[] optionalWebResource(String name) throws IOException {
        try (var resource = App.class.getResourceAsStream("/web" + name)) {
            return resource == null ? null : resource.readAllBytes();
        }
    }

    private static void performance(HttpExchange exchange, String path) throws IOException, InterruptedException {
        String id = path.split("/")[3];
        if (!RUN_SLOTS.tryAcquire()) {
            error(exchange, 429, "The service is busy. Try again shortly.");
            return;
        }
        try {
            String saved = STORE.read(id);
            if (saved == null) {
                error(exchange, 404, "Run not found.");
                return;
            }
            var report = JSON.fromJson(saved, Portfolio.SavedTest.class);
            var analysis = analyze(report);
            if (path.endsWith(".xlsx")) {
                var rows = report.curve().stream()
                        .map(point -> List.<Object>of(LocalDate.parse(point.date()), point.optimized(),
                                point.equalWeight(), point.drawdown(), point.equalDrawdown()))
                        .toList();
                var data = SpreadsheetWorkbook.table(
                        new String[]{"Date", "Markowitz NAV", "Equal-weight NAV", "Markowitz drawdown",
                                     "Equal-weight drawdown"}, rows);
                var sheets = analysis.accounts().stream()
                        .map(account -> SpreadsheetWorkbook.statistics(account.measures())).toList();
                var names = new ArrayList<>(List.of("Markowitz statistics", "Equal-weight statistics", "Test-period data"));
                var contents = new ArrayList<>(List.of(sheets.get(0), sheets.get(1), data));
                // Only a Running Markowitz report lists rebalances, with weights that change over the test period.
                var fields = JsonParser.parseString(saved).getAsJsonObject();
                if (fields.has("rebalances")) {
                    names.add("Running weights");
                    contents.add(weightsSheet(JSON.fromJson(saved, RunningMarkowitz.Report.class)));
                }
                // Only an SOCP Markowitz report checks its weights against constraints.
                if (fields.has("checks")) {
                    var socp = JSON.fromJson(saved, SocpMarkowitz.Report.class);
                    names.add("Weights and limits");
                    contents.add(limitsSheet(socp));
                    names.add("Constraint checks");
                    contents.add(checksSheet(socp));
                }
                byte[] workbook = SpreadsheetWorkbook.export(names.toArray(String[]::new), contents.toArray(String[]::new));
                exchange.getResponseHeaders().set("Content-Disposition",
                        "attachment; filename=portoptim-" + id + ".xlsx");
                send(exchange, 200, SpreadsheetWorkbook.MIME, workbook);
            } else {
                json(exchange, 200, analysis);
            }
        } finally {
            RUN_SLOTS.release();
        }
    }

    /** One row per rebalance: its date, the start of its training window, the returns in it and each asset's weight. */
    private static String weightsSheet(RunningMarkowitz.Report report) {
        var headers = new ArrayList<>(List.of("Rebalance date", "Window start", "Training returns"));
        headers.addAll(report.request().symbols());
        int[] widths = new int[headers.size()];
        Arrays.fill(widths, 18);
        var sheet = SpreadsheetWorkbook.start(widths);
        SpreadsheetWorkbook.header(sheet, headers.toArray(String[]::new));
        var epoch = LocalDate.of(1899, 12, 30);
        int row = 1;
        for (var rebalance : report.rebalances()) {
            row++;
            sheet.append("<row r=\"").append(row).append("\">");
            // Styles of the workbook: 4 is a date, 0 a plain number and 3 a percentage.
            SpreadsheetWorkbook.number(sheet, "A" + row, (double) ChronoUnit.DAYS.between(epoch, LocalDate.parse(rebalance.date())), 4);
            SpreadsheetWorkbook.number(sheet, "B" + row, (double) ChronoUnit.DAYS.between(epoch, LocalDate.parse(rebalance.windowStart())), 4);
            SpreadsheetWorkbook.number(sheet, "C" + row, (double) rebalance.trainingReturns(), 0);
            for (int a = 0; a < rebalance.weights().length; a++)
                SpreadsheetWorkbook.number(sheet, SpreadsheetWorkbook.column(3 + a) + row, rebalance.weights()[a], 3);
            sheet.append("</row>");
        }
        return SpreadsheetWorkbook.finish(sheet, SpreadsheetWorkbook.column(headers.size() - 1), row);
    }

    /** One row per asset of an SOCP Markowitz report: its weight, its limits and Basic Markowitz's weight beside it. */
    private static String limitsSheet(SocpMarkowitz.Report report) {
        var rows = new ArrayList<List<Object>>();
        for (int i = 0; i < report.weights().length; i++) {
            var position = report.positions().get(i);
            // List.of refuses nulls, and an asset may have no sector, no maximum and no comparison weight.
            rows.add(Arrays.asList(report.request().symbols().get(i), position.sector(), report.weights()[i], position.min(),
                    position.max(), positionWords(position), report.markowitz() == null ? null : report.markowitz()[i]));
        }
        return SpreadsheetWorkbook.table(new String[]{"Asset", "Sector", "Weight", "Minimum weight", "Maximum weight",
                "Position", "Basic Markowitz weight"}, rows);
    }

    /** Where a weight sits against its limits, in the words of the report page. */
    private static String positionWords(SocpMarkowitz.Position position) {
        return switch (position.status()) {
            case "excluded" -> "Excluded";
            case "atMax" -> "At maximum";
            case "atMin" -> position.min() == 0 ? "Not held" : "At minimum";
            default -> "Inside its limits";
        };
    }

    /** One row per portfolio-wide constraint of an SOCP Markowitz report: the limit and the value the weights give. */
    private static String checksSheet(SocpMarkowitz.Report report) {
        var rows = new ArrayList<List<Object>>();
        for (var check : report.checks())
            rows.add(Arrays.asList(switch (check.kind()) {
                case "budget" -> "Budget: sum of weights";
                case "gross" -> "Gross exposure: long plus short";
                case "sectorNeutral" -> "Net weight of sector";
                default -> "Exposure of sector";
            }, check.name(), check.relation(), check.limit(), check.value(), check.limit() == null ? "No limit set"
                    : check.relation().equals("=") ? "Met" : check.binding() ? "On the limit" : "Within limit"));
        return SpreadsheetWorkbook.table(new String[]{"Constraint", "Sector", "Relation", "Limit", "Portfolio", "Status"}, rows);
    }

    /** The analysis of a run's test period against equal weight, kept for the next request for the same run. */
    private static PerformanceAnalysis.Result analyze(Portfolio.Tested report) {
        var cached = ANALYSES.get(report.id());
        if (cached != null) return cached;
        var analysis = analysisOf(report);
        ANALYSES.put(report.id(), analysis);
        return analysis;
    }

    private static PerformanceAnalysis.Result analysisOf(Portfolio.Tested report) {
        var dates = report.curve().stream().map(point -> LocalDate.parse(point.date())).toList();
        var optimized = new PerformanceAnalysis.Series("Markowitz",
                report.curve().stream().map(Portfolio.Point::optimized).toList());
        var benchmark = new PerformanceAnalysis.Series("Equal weight",
                report.curve().stream().map(Portfolio.Point::equalWeight).toList());
        return PerformanceAnalysis.calculate(dates, List.of(optimized, benchmark), benchmark, report.periodsPerYear());
    }

    /**
     * A saved report with its analysis added as "performance", so the page shows both from one response
     * instead of waiting on a second request. If the analysis cannot be added, because it fails or every run
     * slot is busy, the report is returned as saved and the page asks for the analysis separately.
     *
     * @param slotHeld whether the caller already holds a run slot
     */
    private static String withAnalysis(String saved, boolean slotHeld) {
        boolean acquired = false;
        try {
            var report = JSON.fromJson(saved, Portfolio.SavedTest.class);
            if (!slotHeld && !ANALYSES.containsKey(report.id()) && !(acquired = RUN_SLOTS.tryAcquire())) return saved;
            var body = JsonParser.parseString(saved).getAsJsonObject();
            body.add("performance", JSON.toJsonTree(analyze(report)));
            return JSON.toJson(body);
        } catch (RuntimeException ex) {
            System.err.println("Analysis not attached: " + ex.getClass().getSimpleName());
            return saved;
        } finally {
            if (acquired) RUN_SLOTS.release();
        }
    }

    /** A model as the server runs it: the JSON inputs of a run in, the report to save and send back out. */
    private interface Model {
        Portfolio.Tested run(String inputs) throws Exception;
    }

    private static void create(HttpExchange exchange, Model model) throws Exception {
        var type = exchange.getRequestHeaders().getFirst("Content-Type");
        if (type == null || !type.split(";")[0].trim().equalsIgnoreCase("application/json")) {
            error(exchange, 415, "Send JSON run inputs.");
            return;
        }
        // Read the body before taking a run slot, so that slow uploads cannot hold every slot while they arrive.
        byte[] input = exchange.getRequestBody().readNBytes(MAX_RUN_BYTES + 1);
        if (input.length > MAX_RUN_BYTES) {
            discard(exchange.getRequestBody());
            error(exchange, 413, "Run inputs are too large.");
            return;
        }
        if (!RUN_SLOTS.tryAcquire()) {
            error(exchange, 429, "All run slots are busy. Try again shortly.");
            return;
        }
        try {
            var report = model.run(new String(input, StandardCharsets.UTF_8));
            var body = JSON.toJson(report);
            STORE.write(report.id(), body);
            send(exchange, 201, "application/json", withAnalysis(body, true).getBytes(StandardCharsets.UTF_8));
        } finally {
            RUN_SLOTS.release();
        }
    }

    private record DataLink(String url) {}

    /**
     * Reads a user's price file for preview: the request body is the file itself, or JSON {"url": ...} naming a
     * link the server downloads. Nothing is stored; the browser sends the chosen columns back with the run.
     */
    private static void data(HttpExchange exchange) throws Exception {
        var type = exchange.getRequestHeaders().getFirst("Content-Type");
        boolean link = type != null && type.split(";")[0].trim().equalsIgnoreCase("application/json");
        // Read the body before taking a run slot, so that slow uploads cannot hold every slot while they arrive.
        byte[] input = exchange.getRequestBody().readNBytes((link ? 8192 : PriceTable.MAX_BYTES) + 1);
        if (input.length > (link ? 8192 : PriceTable.MAX_BYTES)) {
            discard(exchange.getRequestBody());
            error(exchange, 413, link ? "The link is too long." : "Files are limited to 5 MB.");
            return;
        }
        if (!RUN_SLOTS.tryAcquire()) {
            error(exchange, 429, "The service is busy. Try again shortly.");
            return;
        }
        try {
            PriceTable table;
            if (link) {
                var request = JSON.fromJson(new String(input, StandardCharsets.UTF_8), DataLink.class);
                var download = RemoteData.fetch(request == null ? null : request.url());
                table = PriceTable.parse(download.name(), download.bytes());
            } else {
                String name = exchange.getRequestHeaders().getFirst("X-File-Name");
                table = PriceTable.parse(name == null ? null : RemoteData.percentDecode(name), input);
            }
            json(exchange, 200, table);
        } finally {
            RUN_SLOTS.release();
        }
    }

    /**
     * Reads and drops the rest of a request that is being refused for its size. If the server replied and
     * closed the connection while the browser was still sending, the proxy in front of it would report a
     * gateway error and the reason would be lost. Cloud Run itself stops requests at 32 MB.
     */
    private static void discard(InputStream body) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        long left = 64L * 1024 * 1024;
        for (int read; left > 0 && (read = body.read(buffer)) > 0; ) left -= read;
    }

    private static void json(HttpExchange exchange, int status, Object body) throws IOException {
        send(exchange, status, "application/json", JSON.toJson(body).getBytes(StandardCharsets.UTF_8));
    }

    private static void error(HttpExchange exchange, int status, String message) throws IOException {
        json(exchange, status, Map.of("error", message));
    }

    /** Whether the browser's Accept-Encoding header lists gzip without ruling it out with q=0. */
    private static boolean acceptsGzip(HttpExchange exchange) {
        for (String header : exchange.getRequestHeaders().getOrDefault("Accept-Encoding", List.of())) {
            for (String coding : header.toLowerCase(Locale.ROOT).replace(" ", "").split(",")) {
                if (coding.equals("gzip") || coding.startsWith("gzip;")) return !coding.matches("gzip;q=0(\\.0*)?");
            }
        }
        return false;
    }

    /**
     * Sends a response, compressed when the browser accepts gzip. A run with its analysis is about 200 kB of
     * JSON and the page's script about 300 kB; both shrink to a fraction, which is most of the wait on a slow
     * or distant connection. Workbooks are already compressed and small bodies are not worth it.
     */
    private static byte[] gzip(byte[] body) throws IOException {
        var packed = new ByteArrayOutputStream(body.length / 4);
        try (var gzip = new GZIPOutputStream(packed)) {
            gzip.write(body);
        }
        return packed.toByteArray();
    }

    private static void send(HttpExchange exchange, int status, String type, byte[] body) throws IOException {
        // Fonts are binary and woff2 is already compressed: no charset, no gzip.
        boolean font = type.startsWith("font/");
        exchange.getResponseHeaders().set("Content-Type", font ? type : type + "; charset=utf-8");
        exchange.getResponseHeaders().add("Vary", "Accept-Encoding");
        if (body.length >= 1024 && !font && !type.equals(SpreadsheetWorkbook.MIME) && acceptsGzip(exchange)) {
            body = gzip(body);
            exchange.getResponseHeaders().set("Content-Encoding", "gzip");
        }
        exchange.sendResponseHeaders(status, body.length);
        exchange.getResponseBody().write(body);
    }
}
