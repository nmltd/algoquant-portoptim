package tech.nmfin.portoptim;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.NavigableMap;
import java.util.TreeMap;
import java.util.function.Supplier;
import tech.nmfin.algoquant.data.historicaldata.coinbase.CoinbaseDailyCloseDownloader;

final class CoinbaseHistory {
    private final Supplier<CoinbaseDailyCloseDownloader> downloaders;
    private final CloudObjects objects;

    CoinbaseHistory() {
        this(System.getenv("RUN_BUCKET"));
    }

    private CoinbaseHistory(String bucket) {
        String defaultDirectory = bucket == null ? "data" : "/tmp/portoptim-cache";
        String directory = System.getenv().getOrDefault("COINBASE_CACHE_DIR", defaultDirectory);
        downloaders = () -> new CoinbaseDailyCloseDownloader(directory);
        objects = bucket == null ? null : new CloudObjects(bucket);
    }

    CoinbaseHistory(Supplier<CoinbaseDailyCloseDownloader> downloaders) {
        this.downloaders = downloaders;
        objects = null;
    }

    NavigableMap<LocalDate, Double> download(String symbol, LocalDate start, LocalDate end)
            throws IOException, InterruptedException {
        if (end.isBefore(start)) throw new IllegalArgumentException("Coinbase end date must be on or after the start date.");
        LocalDate chunkEnd = start.plusDays(CoinbaseDailyCloseDownloader.MAX_DATE_SPAN_DAYS);
        if (!chunkEnd.isBefore(end)) return downloadChunk(symbol, start, end);

        var prices = new TreeMap<LocalDate, Double>();
        // Anchor chunks to the requested start so a later end date reuses completed chunks.
        for (LocalDate chunkStart = start; !chunkStart.isAfter(end); chunkStart = chunkEnd.plusDays(1)) {
            chunkEnd = chunkStart.plusDays(CoinbaseDailyCloseDownloader.MAX_DATE_SPAN_DAYS);
            if (chunkEnd.isAfter(end)) chunkEnd = end;
            prices.putAll(downloadChunk(symbol, chunkStart, chunkEnd));
        }
        return prices;
    }

    private NavigableMap<LocalDate, Double> downloadChunk(String symbol, LocalDate start, LocalDate end)
            throws IOException, InterruptedException {
        if (objects == null) return downloadFromDiskOrProvider(symbol, start, end);

        String key = "market-data/coinbase/v1/" + symbol + "/" + start + "_" + end + ".json";
        try {
            var stored = objects.read(key);
            if (stored != null) {
                var prices = decode(stored, start, end);
                if (prices != null) {
                    System.out.println("Coinbase history Cloud Storage hit: " + key);
                    return prices;
                }
            }
        } catch (IOException | RuntimeException ex) {
            System.err.println("Coinbase history cache read failed: " + ex.getMessage());
        }

        var prices = downloadFromDiskOrProvider(symbol, start, end);
        if (prices.size() == ChronoUnit.DAYS.between(start, end) + 1) {
            var json = new JsonObject();
            prices.forEach((date, price) -> json.addProperty(date.toString(), price));
            try {
                if (objects.create(key, json.toString())) {
                    System.out.println("Coinbase history Cloud Storage saved: " + key);
                }
            } catch (IOException ex) {
                System.err.println("Coinbase history cache write failed: " + ex.getMessage());
            }
        }
        return prices;
    }

    private NavigableMap<LocalDate, Double> downloadFromDiskOrProvider(String symbol, LocalDate start, LocalDate end)
            throws IOException {
        // The disk factory holds its monitor across provider I/O. Keep each request's
        // monitor local and share the on-disk files, which the factory publishes atomically.
        return downloaders.get().download(symbol, start, end);
    }

    private static NavigableMap<LocalDate, Double> decode(String stored, LocalDate start, LocalDate end) {
        var json = new JsonParser().parse(stored).getAsJsonObject();
        var prices = new TreeMap<LocalDate, Double>();
        for (LocalDate date = start; !date.isAfter(end); date = date.plusDays(1)) {
            var close = json.get(date.toString());
            if (close == null || close.isJsonNull()) return null;
            double price = close.getAsDouble();
            if (!Double.isFinite(price) || price <= 0) return null;
            prices.put(date, price);
        }
        return prices;
    }
}
