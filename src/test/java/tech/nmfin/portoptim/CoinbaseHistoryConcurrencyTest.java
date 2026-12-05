package tech.nmfin.portoptim;

import java.io.IOException;
import java.nio.file.Files;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import tech.nmfin.algoquant.data.historicaldata.coinbase.CoinbaseDailyCloseDownloader;
import tech.nmfin.algoquant.data.historicaldata.coinbase.CoinbaseTestSource;

public final class CoinbaseHistoryConcurrencyTest {
    public static void main(String[] args) throws Exception {
        downloadsDifferentProductsConcurrently();
        downloadsLongHistoryAcrossListingDate();
    }

    private static void downloadsDifferentProductsConcurrently() throws Exception {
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

    private static void downloadsLongHistoryAcrossListingDate() throws Exception {
        var directory = Files.createTempDirectory("coinbase-long-history-");
        var start = LocalDate.of(2020, 1, 1);
        int span = CoinbaseDailyCloseDownloader.MAX_DATE_SPAN_DAYS;
        var listing = start.plusDays(span + 1);
        var secondEnd = listing.plusDays(span);
        var end = secondEnd.plusDays(2);
        var clock = Clock.fixed(end.plusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC), ZoneOffset.UTC);
        var windows = new ArrayList<String>();
        var history = new CoinbaseHistory(() -> CoinbaseTestSource.downloader(directory.toString(), clock, url -> {
            String query = url.getQuery();
            windows.add(query);
            if (query.contains("&start=" + start)) return "[]";
            if (query.contains("&start=" + listing))
                return "[" + candle(listing, 101) + "," + candle(secondEnd, 102) + "]";
            return "[" + candle(secondEnd.plusDays(1), 103) + "," + candle(end, 104) + "]";
        }));
        try {
            var prices = history.download("SOL-USD", start, end);
            var expected = Map.of(listing, 101.0, secondEnd, 102.0,
                    secondEnd.plusDays(1), 103.0, end, 104.0);
            if (!prices.equals(expected) || !prices.firstKey().equals(listing))
                throw new AssertionError("History should start at the first available candle and join adjacent chunks");
            var expectedWindows = List.of(start, listing, secondEnd.plusDays(1));
            var exclusiveEnds = List.of(listing, secondEnd.plusDays(1), end.plusDays(1));
            if (windows.size() != expectedWindows.size()) throw new AssertionError("Unexpected window count: " + windows);
            for (int i = 0; i < windows.size(); i++) {
                String expectedRange = "&start=" + expectedWindows.get(i) + "T00:00:00Z&end=" + exclusiveEnds.get(i) + "T00:00:00Z";
                if (!windows.get(i).endsWith(expectedRange)) throw new AssertionError("Unexpected window: " + windows.get(i));
            }
            new Portfolio.Request("coinbase", List.of("BTC-USD", "SOL-USD"), start, end, 10, .7).validate();
        } finally {
            try (var paths = Files.walk(directory)) {
                for (var path : paths.sorted(Comparator.reverseOrder()).toList()) Files.delete(path);
            }
        }
    }

    private static String candle(LocalDate date, int close) {
        return "[" + date.atStartOfDay().toEpochSecond(ZoneOffset.UTC)
                + ",95,110,100," + close + ",80]";
    }

}
