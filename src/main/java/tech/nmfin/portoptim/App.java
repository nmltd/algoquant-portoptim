package tech.nmfin.portoptim;

import com.google.gson.*;
import com.sun.net.httpserver.*;
import java.io.*;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;

public final class App {
    private static final Gson JSON = new GsonBuilder().serializeNulls()
            .registerTypeAdapter(LocalDate.class, (JsonSerializer<LocalDate>) (date, type, context) -> new JsonPrimitive(date.toString()))
            .registerTypeAdapter(LocalDate.class, (JsonDeserializer<LocalDate>) (value, type, context) -> LocalDate.parse(value.getAsString()))
            .create();
    private static final String CONTENT_SECURITY_POLICY =
            "default-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'"
            + ("1".equals(System.getenv("PORTOPTIM_EMBED_PREVIEW")) ? "" : "; frame-ancestors 'none'");
    private static final RunStore STORE = new RunStore();
    private static final Semaphore RUN_SLOTS = new Semaphore(3);

    public static void main(String[] args) throws IOException {
        int port = Integer.parseInt(System.getenv().getOrDefault("PORT", "3000"));
        var server = HttpServer.create(new InetSocketAddress("0.0.0.0", port), 32);
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        server.createContext("/", App::handle);
        server.start();
        System.out.println("PortOptim on port " + port);
    }

    private static void handle(HttpExchange exchange) throws IOException {
        try {
            exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
            exchange.getResponseHeaders().set("Referrer-Policy", "no-referrer");
            exchange.getResponseHeaders().set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
            String path = exchange.getRequestURI().getRawPath();
            String method = exchange.getRequestMethod();
            if (path.startsWith("/api/")) exchange.getResponseHeaders().set("Cache-Control", "no-store");
            if (method.equals("GET") && path.equals("/healthz")) {
                json(exchange, 200, Map.of("status", "ok"));
            } else if (method.equals("POST") && path.equals("/api/runs")) {
                create(exchange);
            } else if (method.equals("GET") && path.matches("/api/runs/[0-9a-f-]{36}")) {
                String report = STORE.read(path.substring("/api/runs/".length()));
                if (report == null) error(exchange, 404, "Run not found.");
                else send(exchange, 200, "application/json", report.getBytes(StandardCharsets.UTF_8));
            } else if (method.equals("GET") && path.matches("/(|markowitz/basic/?|app\\.js|style\\.css)")) {
                String name = switch (path) {
                    case "/" -> "/index.html";
                    case "/markowitz/basic", "/markowitz/basic/" -> "/markowitz-basic.html";
                    default -> path;
                };
                String type = switch (name) {
                    case "/index.html", "/markowitz-basic.html" -> "text/html";
                    case "/app.js" -> "text/javascript";
                    default -> "text/css";
                };
                try (var resource = App.class.getResourceAsStream("/web" + name)) {
                    send(exchange, 200, type, Objects.requireNonNull(resource).readAllBytes());
                }
            } else if (method.equals("GET") && path.matches("/docs/(index|usage|markowitz|demo|deployment)\\.html|/docs/wiki\\.css")) {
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

    private static void create(HttpExchange exchange) throws Exception {
        var type = exchange.getRequestHeaders().getFirst("Content-Type");
        if (type == null || !type.split(";")[0].trim().equalsIgnoreCase("application/json")) {
            error(exchange, 415, "Send JSON run inputs.");
            return;
        }
        if (!RUN_SLOTS.tryAcquire()) {
            error(exchange, 429, "All run slots are busy. Try again shortly.");
            return;
        }
        try {
            byte[] input = exchange.getRequestBody().readNBytes(8193);
            if (input.length > 8192) {
                error(exchange, 413, "Run inputs are too large.");
                return;
            }
            var request = JSON.fromJson(new String(input, StandardCharsets.UTF_8), Portfolio.Request.class);
            var report = Portfolio.run(request);
            var body = JSON.toJson(report);
            STORE.write(report.id(), body);
            send(exchange, 201, "application/json", body.getBytes(StandardCharsets.UTF_8));
        } finally {
            RUN_SLOTS.release();
        }
    }

    private static void json(HttpExchange exchange, int status, Object body) throws IOException {
        send(exchange, status, "application/json", JSON.toJson(body).getBytes(StandardCharsets.UTF_8));
    }

    private static void error(HttpExchange exchange, int status, String message) throws IOException {
        json(exchange, status, Map.of("error", message));
    }

    private static void send(HttpExchange exchange, int status, String type, byte[] body) throws IOException {
        exchange.getResponseHeaders().set("Content-Type", type + "; charset=utf-8");
        exchange.sendResponseHeaders(status, body.length);
        exchange.getResponseBody().write(body);
    }
}
