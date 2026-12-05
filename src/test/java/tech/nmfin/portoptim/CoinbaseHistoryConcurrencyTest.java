package tech.nmfin.portoptim;

import java.io.IOException;
import java.nio.file.Files;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Comparator;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import tech.nmfin.algoquant.data.historicaldata.coinbase.CoinbaseTestSource;

public final class CoinbaseHistoryConcurrencyTest {
    public static void main(String[] args) throws Exception {
        var directory = Files.createTempDirectory("coinbase-concurrency-");
        var btcStarted = new CountDownLatch(1);
        var releaseBtc = new CountDownLatch(1);
        var date = LocalDate.of(2024, 7, 1);
        var clock = Clock.fixed(Instant.parse("2024-07-02T00:30:00Z"), ZoneOffset.UTC);
        var history = new CoinbaseHistory(() -> CoinbaseTestSource.downloader(directory.toString(), clock, url -> {
            boolean btc = url.getPath().contains("/BTC-USD/");
            if (btc) {
                btcStarted.countDown();
                try {
                    if (!releaseBtc.await(10, TimeUnit.SECONDS)) throw new IOException("BTC was never released");
                } catch (InterruptedException ex) {
                    Thread.currentThread().interrupt();
                    throw new IOException("BTC request interrupted", ex);
                }
            }
            double close = btc ? 101 : 102;
            return "[[" + date.atStartOfDay().toEpochSecond(ZoneOffset.UTC)
                    + ",95,110,100," + close + ",80]]";
        }));

        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            try {
                var btc = executor.submit(() -> history.download("BTC-USD", date, date));
                if (!btcStarted.await(5, TimeUnit.SECONDS)) throw new AssertionError("BTC never started");
                var eth = executor.submit(() -> history.download("ETH-USD", date, date));
                if (!eth.get(5, TimeUnit.SECONDS).equals(Map.of(date, 102.0)) || btc.isDone()) {
                    throw new AssertionError("ETH must complete while BTC is still blocked");
                }
                releaseBtc.countDown();
                if (!btc.get(5, TimeUnit.SECONDS).equals(Map.of(date, 101.0))) {
                    throw new AssertionError("BTC result did not match");
                }
            } finally {
                releaseBtc.countDown();
            }
        } finally {
            try (var paths = Files.walk(directory)) {
                for (var path : paths.sorted(Comparator.reverseOrder()).toList()) Files.delete(path);
            }
        }
    }
}
