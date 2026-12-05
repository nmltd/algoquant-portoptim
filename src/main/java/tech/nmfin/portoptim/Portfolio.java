package tech.nmfin.portoptim;

import dev.nm.algebra.linear.matrix.doubles.matrixtype.dense.DenseMatrix;
import dev.nm.algebra.linear.vector.doubles.dense.DenseVector;
import dev.nm.misc.datastructure.time.LocalDateTimeInterval;
import tech.nmfin.algoquant.model.portfoliooptimization.MarkowitzOptimizationAlgorithm;
import tech.nmfin.portfoliooptimization.PortfolioOptimizationAlgorithm;

import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

final class Portfolio {
    static final String VERSION = "3.3.2";
    record Request(String source, List<String> symbols, LocalDate start, LocalDate end,
                   double risk, double trainingShare) {
        void validate() {
            if (!Set.of("coinbase", "yahoo").contains(source))
                throw new IllegalArgumentException("Choose a supported data source.");
            if (symbols.size() < 2 || symbols.size() > 8 || new HashSet<>(symbols).size() != symbols.size())
                throw new IllegalArgumentException("Enter 2–8 distinct symbols.");
            for (String symbol : symbols) {
                if (!symbol.matches("[A-Z0-9][A-Z0-9.-]{0,14}") || (source.equals("coinbase") && !symbol.matches("[A-Z0-9]+-USD")))
                    throw new IllegalArgumentException("Check the symbol format for " + symbol + ".");
            }
            long days = ChronoUnit.DAYS.between(start, end);
            if (days < 45 || start.isBefore(LocalDate.of(1980, 1, 1))
                    || end.isAfter(LocalDate.now(ZoneOffset.UTC).minusDays(1)))
                throw new IllegalArgumentException("Choose a completed date range of at least 45 days.");
            if (days > 2500 && start.isBefore(LocalDate.of(2020, 1, 1)))
                throw new IllegalArgumentException("For a range longer than 2,500 days, start on or after January 1, 2020.");
            if (!Double.isFinite(risk) || risk < .0001 || risk > 10000
                    || !Double.isFinite(trainingShare) || trainingShare < .5 || trainingShare > .85)
                throw new IllegalArgumentException("Check risk aversion and training percentage.");
        }
    }

    record Point(String date, double optimized, double equalWeight, double drawdown, double equalDrawdown) {}
    record Stats(double totalReturn, double annualReturn, double volatility, Double sharpe, double maxDrawdown) {}
    record Report(String id, String created, Request request, String engine, String methodLabel, int periodsPerYear,
                  int trainingReturns, int testReturns, String firstDate, String trainingEnd, String lastDate,
                  double[] weights, Stats optimized, Stats equalWeight, List<Point> curve, List<String> notes) {}

    static Report run(Request request) throws Exception {
        request.validate();
        var prices = MarketData.load(request);
        var dates = commonDates(request, prices);
        int n = prices.size();
        int count = dates.size() - 1;
        if (count < 40) throw new IllegalArgumentException("Fewer than 40 usable returns on common dates.");
        int split = (int) Math.floor(count * request.trainingShare());
        if (split < n * 2 || count - split < 12)
            throw new IllegalArgumentException("Use a longer history so both windows have enough observations.");
        double[][] returns = new double[count][n];
        for (int t = 0; t < count; t++)
            for (int a = 0; a < n; a++)
                returns[t][a] = prices.get(a).get(dates.get(t + 1)) / prices.get(a).get(dates.get(t)) - 1;

        var initial = new DenseVector(n, 1.0 / n);
        var lookup = new PortfolioOptimizationAlgorithm.SymbolLookup() {
            public String getSymbol(int index) { return request.symbols().get(index - 1); }
            public int getIndex(String symbol) { return request.symbols().indexOf(symbol) + 1; }
        };
        var optimizer = new MarkowitzOptimizationAlgorithm(request.risk());
        double[] weights;
        try {
            weights = optimizer.getOptimalWeights(new DenseMatrix(Arrays.copyOf(returns, split)), initial, lookup,
                    LocalDateTimeInterval.of(dates.getFirst().atStartOfDay(), dates.get(split).atStartOfDay())).toArray();
        } catch (Exception ex) {
            System.err.println("Markowitz solver failed: " + ex.getClass().getSimpleName());
            throw new IllegalArgumentException("AlgoQuant could not solve this run. Try a longer window or different assets.");
        }
        if (weights.length != n || Arrays.stream(weights).anyMatch(w -> !Double.isFinite(w))
                || Math.abs(Arrays.stream(weights).sum() - 1) > .0001)
            throw new IllegalArgumentException("The solver did not return a valid fully invested allocation.");

        int periods = request.source().equals("yahoo") ? 252 : 365;
        var strategy = new Performance(periods);
        var benchmark = new Performance(periods);
        var curve = new ArrayList<Point>();
        curve.add(new Point(dates.get(split).toString(), 1, 1, 0, 0));
        for (int t = split; t < count; t++) {
            double weighted = 0, equal = 0;
            for (int a = 0; a < n; a++) {
                weighted += weights[a] * returns[t][a];
                equal += returns[t][a] / n;
            }
            strategy.add(weighted);
            benchmark.add(equal);
            curve.add(new Point(dates.get(t + 1).toString(), strategy.value, benchmark.value,
                    strategy.drawdown, benchmark.drawdown));
        }
        var notes = new ArrayList<String>();
        notes.add("Target weights are reset each observation. Trading costs, borrow costs and taxes are excluded.");
        if (Arrays.stream(weights).anyMatch(w -> w < -1e-6)) notes.add("This allocation contains short positions.");
        return new Report(UUID.randomUUID().toString(), Instant.now().toString(), request, VERSION,
                "Markowitz mean–variance", periods, split, count - split, dates.getFirst().toString(),
                dates.get(split).toString(), dates.getLast().toString(), weights,
                strategy.stats(), benchmark.stats(), curve, notes);
    }

    static List<LocalDate> commonDates(Request request, List<NavigableMap<LocalDate, Double>> prices) {
        var common = new TreeSet<>(prices.getFirst().keySet());
        for (var series : prices) common.retainAll(series.keySet());
        if (request.source().equals("coinbase") && !common.isEmpty()) {
            LocalDate expected = common.getFirst();
            for (LocalDate date : common) {
                if (!date.equals(expected)) throw incompleteCoinbaseHistory(expected);
                expected = expected.plusDays(1);
            }
            if (!expected.isAfter(request.end())) throw incompleteCoinbaseHistory(expected);
        }
        return new ArrayList<>(common);
    }

    private static IllegalArgumentException incompleteCoinbaseHistory(LocalDate missing) {
        return new IllegalArgumentException("Coinbase history is incomplete. No common daily close on "
                + missing + ". Retry or choose a continuous date range.");
    }

    private static final class Performance {
        final int periods;
        int count;
        double value = 1, peak = 1, drawdown, worst, mean, sumSquares;
        Performance(int periods) { this.periods = periods; }
        void add(double change) {
            value *= 1 + change;
            if (!Double.isFinite(value) || value <= 0)
                throw new IllegalArgumentException("Test equity reached zero or became invalid.");
            peak = Math.max(peak, value);
            drawdown = value / peak - 1;
            worst = Math.min(worst, drawdown);
            count++;
            double delta = change - mean;
            mean += delta / count;
            sumSquares += delta * (change - mean);
        }
        Stats stats() {
            double volatility = Math.sqrt(sumSquares / (count - 1) * periods);
            return new Stats(value - 1, Math.pow(value, (double) periods / count) - 1,
                    volatility, volatility > 1e-12 ? mean * periods / volatility : null, worst);
        }
    }
}
