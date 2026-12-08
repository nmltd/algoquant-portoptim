package tech.nmfin.portoptim.performance;

import dev.nm.misc.datastructure.time.LocalDateTimeInterval;
import tech.nmfin.algoquant.data.cache.BufferCache;
import tech.nmfin.algoquant.execution.datatype.orderbook.cache.OrderBookCaches;
import tech.nmfin.algoquant.execution.performance.measure.BenchmarkLookup;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

/** Analyzes aligned account values, independently of how the portfolio weights were chosen. */
public final class PerformanceAnalysis {
    public record Series(String name, List<Double> nav) {}
    /** {@code cagr} is the total return compounded to one year of {@code periodsPerYear} periods. */
    public record Headline(double totalReturn, Double cagr, double maxDrawdown,
                           double annualizedVolatility, Double sharpe, double finalNav, double pnl) {}
    public record Account(String name, String valueUnit, Headline stats,
                          List<AllPerformanceMeasures.Metric> measures) {}
    public record Result(int periodsPerYear, String benchmarkName, List<Account> accounts) {}

    private PerformanceAnalysis() {}

    public static Result calculate(List<LocalDate> dates, List<Series> series,
                                   Series benchmark, int periodsPerYear) {
        LocalDate first = dates.getFirst(), last = dates.getLast();
        var interval = LocalDateTimeInterval.of(first.atStartOfDay(), last.plusDays(1).atStartOfDay());
        var levels = new TreeMap<LocalDateTime, Double>();
        for (int i = 0; i < dates.size(); i++) {
            levels.put(dates.get(i).atTime(16, 0), benchmark.nav().get(i));
        }
        BenchmarkLookup lookup = time -> {
            var observed = levels.floorEntry(time);
            return observed == null ? levels.firstEntry().getValue() : observed.getValue();
        };
        var accounts = series.stream()
                .map(account -> account(account, dates, interval, lookup, periodsPerYear))
                .toList();
        return new Result(periodsPerYear, benchmark.name(), accounts);
    }

    private static Account account(Series series, List<LocalDate> dates,
                                   LocalDateTimeInterval interval, BenchmarkLookup benchmark,
                                   int periodsPerYear) {
        var values = series.nav();
        double initial = values.getFirst(), previous = initial, peak = initial, drawdown = 0;
        var nav = new BufferCache<Double>();
        nav.add(interval.start(), initial);
        double[] returns = new double[values.size() - 1];
        double mean = 0, sumSquares = 0;
        for (int i = 0; i < values.size(); i++) {
            double value = values.get(i);
            nav.add(dates.get(i).atTime(16, 0), value);
            if (i > 0) {
                double change = value / previous - 1;
                returns[i - 1] = change;
                double delta = change - mean;
                mean += delta / i;
                sumSquares += delta * (change - mean);
            }
            peak = Math.max(peak, value);
            drawdown = Math.min(drawdown, value / peak - 1);
            previous = value;
        }
        nav.add(interval.end(), previous);
        var measures = new AllPerformanceMeasures(interval, initial, nav, List.of(),
                new OrderBookCaches(), benchmark, null, returns);
        measures.computeForNavSeries();
        for (var measure : measures.metrics) {
            if (measure.unit.startsWith("USD")) {
                measure.unit = measure.unit.replace("USD", "NAV units");
            }
        }

        double volatility = Math.sqrt(sumSquares / (returns.length - 1) * periodsPerYear);
        // Annualized over periods, as the volatility and Sharpe ratio beside it are and as the run's own
        // statistics are (Portfolio.Stats). Elapsed calendar days gave a slightly different figure.
        var stats = new Headline(previous / initial - 1,
                Math.pow(previous / initial, (double) periodsPerYear / returns.length) - 1, drawdown,
                volatility, volatility > 1e-12 ? mean * periodsPerYear / volatility : null,
                previous, previous - initial);
        return new Account(series.name(), "NAV units", stats, List.copyOf(measures.metrics));
    }
}
