package tech.nmfin.portoptim;

import com.google.gson.*;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.time.*;
import java.util.*;

final class MarketData {
    static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(6)).build();

    static List<NavigableMap<LocalDate, Double>> load(Portfolio.Request run) throws Exception {
        if (run.source().equals("demo")) return demo(run);
        try (var pool = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
            var tasks = run.symbols().stream().map(symbol -> pool.submit(() -> fetch(run, symbol))).toList();
            var result = new ArrayList<NavigableMap<LocalDate, Double>>();
            for (var task : tasks) {
                try {
                    result.add(task.get());
                } catch (java.util.concurrent.ExecutionException ex) {
                    if (ex.getCause() instanceof IllegalArgumentException error) throw error;
                    throw new IOException("The data provider is unavailable.");
                }
            }
            return result;
        }
    }

    private static NavigableMap<LocalDate, Double> fetch(Portfolio.Request run, String symbol) throws Exception {
        try {
            return switch (run.source()) {
                case "coinbase" -> coinbase(run, symbol);
                case "yahoo" -> yahoo(run, symbol);
                default -> throw new IllegalStateException();
            };
        } catch (IOException | RuntimeException ex) {
            throw new IllegalArgumentException("Could not download " + symbol + " from " + run.source()
                    + ". Check the symbol and date range or try the demo.");
        }
    }

    private static JsonElement get(String url) throws IOException, InterruptedException {
        var response = HTTP.send(HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(12)).header("User-Agent", "NMFinTech-PortOptim/1.0").build(),
                HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) throw new IOException("Provider returned HTTP " + response.statusCode());
        return new JsonParser().parse(response.body());
    }

    private static NavigableMap<LocalDate, Double> coinbase(Portfolio.Request run, String symbol) throws Exception {
        String url = "https://api.exchange.coinbase.com/products/" + symbol + "/candles?granularity=86400"
                + "&start=" + run.start() + "T00:00:00Z&end=" + run.end().plusDays(1) + "T00:00:00Z";
        var result = new TreeMap<LocalDate, Double>();
        for (var value : get(url).getAsJsonArray()) {
            var candle = value.getAsJsonArray();
            var date = Instant.ofEpochSecond(candle.get(0).getAsLong()).atOffset(ZoneOffset.UTC).toLocalDate();
            add(result, run, date, candle.get(4));
        }
        return result;
    }

    private static NavigableMap<LocalDate, Double> yahoo(Portfolio.Request run, String symbol) throws Exception {
        String path = "/v8/finance/chart/" + symbol + "?interval=1d&period1="
                + run.start().atStartOfDay().toEpochSecond(ZoneOffset.UTC)
                + "&period2=" + run.end().plusDays(2).atStartOfDay().toEpochSecond(ZoneOffset.UTC);
        JsonElement data;
        try {
            data = get("https://query1.finance.yahoo.com" + path);
        } catch (IOException ex) {
            data = get("https://query2.finance.yahoo.com" + path);
        }
        var chart = data.getAsJsonObject().getAsJsonObject("chart").getAsJsonArray("result").get(0).getAsJsonObject();
        var zone = ZoneId.of(chart.getAsJsonObject("meta").get("exchangeTimezoneName").getAsString());
        if (!chart.getAsJsonObject("meta").get("currency").getAsString().equals("USD"))
            throw new IllegalArgumentException("Only USD listings are supported.");
        var timestamps = chart.getAsJsonArray("timestamp");
        var close = chart.getAsJsonObject("indicators").getAsJsonArray("adjclose").get(0)
                .getAsJsonObject().getAsJsonArray("adjclose");
        var result = new TreeMap<LocalDate, Double>();
        for (int i = 0; i < timestamps.size(); i++) {
            var date = Instant.ofEpochSecond(timestamps.get(i).getAsLong()).atZone(zone).toLocalDate();
            add(result, run, date, close.get(i));
        }
        return result;
    }

    private static void add(NavigableMap<LocalDate, Double> result, Portfolio.Request run,
                            LocalDate date, JsonElement element) {
        if (date.isBefore(run.start()) || date.isAfter(run.end()) || element.isJsonNull()) return;
        double price = element.getAsDouble();
        if (Double.isFinite(price) && price > 0) result.put(date, price);
    }

    private static List<NavigableMap<LocalDate, Double>> demo(Portfolio.Request run) {
        var result = new ArrayList<NavigableMap<LocalDate, Double>>();
        for (String symbol : run.symbols()) {
            int seed = symbol.hashCode();
            var independent = new Random(seed);
            var common = new Random(9045);
            var prices = new TreeMap<LocalDate, Double>();
            double close = 100;
            for (LocalDate date = run.start(); !date.isAfter(run.end()); date = date.plusDays(1)) {
                double drift = .00015 + Math.floorMod(seed, 400) / 1e6;
                close *= Math.exp(drift + .005 * common.nextGaussian() + .009 * independent.nextGaussian());
                prices.put(date, close);
            }
            result.add(prices);
        }
        return result;
    }
}
