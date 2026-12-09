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
    /** Prices the user uploaded or linked, one series per symbol aligned with the dates. Not kept in saved reports. */
    record CustomData(String name, List<LocalDate> dates, Map<String, List<Double>> series) {
        List<NavigableMap<LocalDate, Double>> prices(Request request) {
            var result = new ArrayList<NavigableMap<LocalDate, Double>>();
            for (String symbol : request.symbols()) {
                var values = series.get(symbol);
                var map = new TreeMap<LocalDate, Double>();
                for (int i = 0; i < dates.size(); i++) {
                    LocalDate date = dates.get(i);
                    Double price = values.get(i);
                    if (date == null || date.isBefore(request.start()) || date.isAfter(request.end())) continue;
                    if (price != null && Double.isFinite(price) && price > 0) map.put(date, price);
                }
                result.add(map);
            }
            return result;
        }
    }

    record Request(String source, List<String> symbols, LocalDate start, LocalDate end,
                   double risk, double trainingShare, CustomData data) {
        void validate() {
            if (!Set.of("coinbase", "yahoo", "custom").contains(source))
                throw new IllegalArgumentException("Choose a supported data source.");
            boolean custom = source.equals("custom");
            if (symbols.size() < 2 || symbols.size() > 8 || new HashSet<>(symbols).size() != symbols.size())
                throw new IllegalArgumentException(custom ? "Choose 2–8 price columns." : "Enter 2–8 distinct symbols.");
            if (custom) validateData();
            for (String symbol : symbols) {
                boolean valid = custom ? !symbol.isBlank() && PriceTable.cleanName(symbol).equals(symbol)
                        : symbol.matches("[A-Z0-9][A-Z0-9.-]{0,14}") && (!source.equals("coinbase") || symbol.matches("[A-Z0-9]+-USD"));
                if (!valid) throw new IllegalArgumentException("Check the " + (custom ? "column name " : "symbol format for ") + symbol + ".");
            }
            long days = ChronoUnit.DAYS.between(start, end);
            if (custom) {
                // A file can end on the user's own today, which is tomorrow in UTC for timezones east of it.
                if (days < 45 || start.isBefore(LocalDate.of(1900, 1, 1)) || end.isAfter(LocalDate.now(ZoneOffset.UTC).plusDays(1)))
                    throw new IllegalArgumentException("Choose a date range of at least 45 days within your data.");
            } else {
                if (days < 45 || start.isBefore(LocalDate.of(1980, 1, 1))
                        || end.isAfter(LocalDate.now(ZoneOffset.UTC).minusDays(1)))
                    throw new IllegalArgumentException("Choose a completed date range of at least 45 days.");
                if (days > 2500 && start.isBefore(LocalDate.of(2020, 1, 1)))
                    throw new IllegalArgumentException("For a range longer than 2,500 days, start on or after January 1, 2020.");
            }
            if (!Double.isFinite(risk) || risk < .0001 || risk > 10000
                    || !Double.isFinite(trainingShare) || trainingShare < .5 || trainingShare > .85)
                throw new IllegalArgumentException("Check risk aversion and training percentage.");
        }

        private void validateData() {
            if (data == null || data.dates() == null || data.series() == null)
                throw new IllegalArgumentException("Upload a price file or load a link first.");
            int rows = data.dates().size();
            if (rows < 3 || rows > PriceTable.MAX_ROWS)
                throw new IllegalArgumentException("Your data needs between 3 and " + PriceTable.MAX_ROWS + " rows.");
            if (!data.series().keySet().equals(new HashSet<>(symbols)))
                throw new IllegalArgumentException("Send prices for exactly the chosen columns.");
            for (var values : data.series().values())
                if (values == null || values.size() != rows)
                    throw new IllegalArgumentException("Every price column needs one value per date.");
            var sorted = new TreeSet<LocalDate>();
            for (LocalDate date : data.dates())
                if (date == null || !sorted.add(date)) throw new IllegalArgumentException("Each date must appear once.");
        }

        /** The request as saved in a report: the data's name is kept, the prices are not. */
        Request withoutPrices() {
            return data == null ? this : new Request(source, symbols, start, end, risk, trainingShare,
                    new CustomData(PriceTable.fileLabel(data.name()), null, null));
        }
    }

    record Point(String date, double optimized, double equalWeight, double drawdown, double equalDrawdown) {}
    record Stats(double totalReturn, double annualReturn, double volatility, Double sharpe, double maxDrawdown) {}
    record Report(String id, String created, Request request, String engine, String methodLabel, int periodsPerYear,
                  int trainingReturns, int testReturns, String firstDate, String trainingEnd, String lastDate,
                  double[] weights, Stats optimized, Stats equalWeight, List<Point> curve, List<String> notes) {}

    static Report run(Request request) throws Exception {
        request.validate();
        boolean custom = request.source().equals("custom");
        var prices = custom ? request.data().prices(request) : MarketData.load(request);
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

        int periods = switch (request.source()) {
            case "yahoo" -> 252;
            case "coinbase" -> 365;
            default -> periodsPerYear(dates);
        };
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
        if (custom) notes.add("Prices from " + PriceTable.fileLabel(request.data().name()) + ". Annualized with " + periods
                + " periods per year, inferred from the spacing of the dates.");
        return new Report(UUID.randomUUID().toString(), Instant.now().toString(), request.withoutPrices(), VERSION,
                "Markowitz mean–variance", periods, split, count - split, dates.getFirst().toString(),
                dates.get(split).toString(), dates.getLast().toString(), weights,
                strategy.stats(), benchmark.stats(), curve, notes);
    }

    /** Observations per year implied by the median gap between dates: daily (with or without weekends), weekly, monthly... */
    static int periodsPerYear(List<LocalDate> dates) {
        if (dates.size() < 2) return 252;
        long[] gaps = new long[dates.size() - 1];
        for (int i = 1; i < dates.size(); i++) gaps[i - 1] = ChronoUnit.DAYS.between(dates.get(i - 1), dates.get(i));
        Arrays.sort(gaps);
        long median = gaps[gaps.length / 2];
        if (median <= 1) {
            boolean weekends = dates.stream().anyMatch(d -> d.getDayOfWeek().getValue() >= 6);
            return weekends ? 365 : 252;
        }
        if (median <= 4) return 252;
        if (median <= 10) return 52;
        if (median <= 45) return 12;
        if (median <= 120) return 4;
        return 1;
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
