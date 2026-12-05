package tech.nmfin.portoptim;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.NavigableMap;
import java.util.TreeMap;
import tech.nmfin.algoquant.data.historicaldata.coinbase.CoinbaseDailyCloseDownloader;

final class CoinbaseHistory {
    private final CoinbaseDailyCloseDownloader downloader;
    private final CloudObjects objects;

    CoinbaseHistory() {
        String bucket = System.getenv("RUN_BUCKET");
        String defaultDirectory = bucket == null ? "data" : "/tmp/portoptim-cache";
        downloader = new CoinbaseDailyCloseDownloader(
                System.getenv().getOrDefault("COINBASE_CACHE_DIR", defaultDirectory));
        objects = bucket == null ? null : new CloudObjects(bucket);
    }

    NavigableMap<LocalDate, Double> download(String symbol, LocalDate start, LocalDate end)
            throws IOException, InterruptedException {
        if (objects == null) return downloader.download(symbol, start, end);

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

        var prices = downloader.download(symbol, start, end);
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
