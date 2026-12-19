package tech.nmfin.portoptim;

import dev.nm.algebra.linear.matrix.doubles.matrixtype.dense.DenseMatrix;
import dev.nm.algebra.linear.vector.doubles.dense.DenseVector;
import dev.nm.misc.datastructure.time.LocalDateTimeInterval;
import tech.nmfin.algoquant.model.portfoliooptimization.MarkowitzOptimizationAlgorithm;
import tech.nmfin.portfoliooptimization.PortfolioOptimizationAlgorithm;

import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.function.IntFunction;

final class Portfolio {
    static final String VERSION = "3.3.2";

    /** The price inputs every model takes: where the prices come from, which assets and which dates. */
    interface Inputs {
        String source();
        List<String> symbols();
        LocalDate start();
        LocalDate end();
        CustomData data();
    }

    /** Prices the user uploaded or linked, one series per symbol aligned with the dates. Not kept in saved reports. */
    record CustomData(String name, List<LocalDate> dates, Map<String, List<Double>> series) {
        List<NavigableMap<LocalDate, Double>> prices(Inputs request) {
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

        /** As saved in a report: the data's name is kept, the prices are not. */
        CustomData withoutPrices() {
            return new CustomData(PriceTable.fileLabel(name), null, null);
        }
    }

    record Request(String source, List<String> symbols, LocalDate start, LocalDate end,
                   double risk, double trainingShare, CustomData data) implements Inputs {
        void validate() {
            checkInputs(this);
            if (!validRisk(risk) || !Double.isFinite(trainingShare) || trainingShare < .5 || trainingShare > .85)
                throw new IllegalArgumentException("Check risk aversion and training percentage.");
        }

        /** The request as saved in a report, without the prices. */
        Request withoutPrices() {
            return data == null ? this : new Request(source, symbols, start, end, risk, trainingShare, data.withoutPrices());
        }
    }

    /** Checks the source, the assets and the dates, which every model takes the same way. */
    static void checkInputs(Inputs request) {
        String source = request.source();
        List<String> symbols = request.symbols();
        LocalDate start = request.start(), end = request.end();
        if (!Set.of("coinbase", "yahoo", "custom").contains(source))
            throw new IllegalArgumentException("Choose a supported data source.");
        boolean custom = source.equals("custom");
        if (symbols.size() < 2 || symbols.size() > 8 || new HashSet<>(symbols).size() != symbols.size())
            throw new IllegalArgumentException(custom ? "Choose 2–8 price columns." : "Enter 2–8 distinct symbols.");
        if (custom) checkData(request);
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
    }

    private static void checkData(Inputs request) {
        CustomData data = request.data();
        if (data == null || data.dates() == null || data.series() == null)
            throw new IllegalArgumentException("Upload a price file or load a link first.");
        int rows = data.dates().size();
        if (rows < 3 || rows > PriceTable.MAX_ROWS)
            throw new IllegalArgumentException("Your data needs between 3 and " + PriceTable.MAX_ROWS + " rows.");
        if (!data.series().keySet().equals(new HashSet<>(request.symbols())))
            throw new IllegalArgumentException("Send prices for exactly the chosen columns.");
        for (var values : data.series().values())
            if (values == null || values.size() != rows)
                throw new IllegalArgumentException("Every price column needs one value per date.");
        var sorted = new TreeSet<LocalDate>();
        for (LocalDate date : data.dates())
            if (date == null || !sorted.add(date)) throw new IllegalArgumentException("Each date must appear once.");
    }

    static boolean validRisk(double risk) {
        return Double.isFinite(risk) && risk >= .0001 && risk <= 10000;
    }

    record Point(String date, double optimized, double equalWeight, double drawdown, double equalDrawdown) {}
    record Stats(double totalReturn, double annualReturn, double volatility, Double sharpe, double maxDrawdown) {}

    /** What the store and the performance analysis read from a model's report, whichever model made it. */
    interface Tested {
        String id();
        int periodsPerYear();
        List<Point> curve();
    }

    /** Those parts of a report read back from storage. */
    record SavedTest(String id, int periodsPerYear, List<Point> curve) implements Tested {}

    record Report(String id, String created, Request request, String engine, String methodLabel, int periodsPerYear,
                  int trainingReturns, int testReturns, String firstDate, String trainingEnd, String lastDate,
                  double[] weights, Stats optimized, Stats equalWeight, List<Point> curve, List<String> notes)
            implements Tested {}

    static Report run(Request request) throws Exception {
        request.validate();
        var history = History.load(request);
        var dates = history.dates();
        int n = request.symbols().size();
        int count = history.returns().length;
        int split = (int) Math.floor(count * request.trainingShare());
        if (split < n * 2 || count - split < 12)
            throw new IllegalArgumentException("Use a longer history so both windows have enough observations.");
        double[] weights = fit(request.symbols(), request.risk(), history, 0, split);
        var pnl = pnl(history, split, t -> weights);
        var notes = new ArrayList<String>();
        notes.add("Target weights are reset each observation. Trading costs, borrow costs and taxes are excluded.");
        if (Arrays.stream(weights).anyMatch(w -> w < -1e-6)) notes.add("This allocation contains short positions.");
        if (request.source().equals("custom")) notes.add(customDataNote(request, history.periods()));
        return new Report(UUID.randomUUID().toString(), Instant.now().toString(), request.withoutPrices(), VERSION,
                "Markowitz mean–variance", history.periods(), split, count - split, dates.getFirst().toString(),
                dates.get(split).toString(), dates.getLast().toString(), weights,
                pnl.optimized(), pnl.equalWeight(), pnl.curve(), notes);
    }

    /**
     * Returns of the chosen assets on the dates they share, with the periods per year used to annualize them.
     * Return t runs from dates[t] to dates[t + 1].
     */
    record History(List<LocalDate> dates, double[][] returns, int periods) {
        static History load(Inputs request) throws Exception {
            boolean custom = request.source().equals("custom");
            var prices = custom ? request.data().prices(request) : MarketData.load(request);
            var dates = commonDates(request, prices);
            int n = prices.size();
            int count = dates.size() - 1;
            if (count < 40) throw new IllegalArgumentException("Fewer than 40 usable returns on common dates.");
            double[][] returns = new double[count][n];
            for (int t = 0; t < count; t++)
                for (int a = 0; a < n; a++)
                    returns[t][a] = prices.get(a).get(dates.get(t + 1)) / prices.get(a).get(dates.get(t)) - 1;
            int periods = switch (request.source()) {
                case "yahoo" -> 252;
                case "coinbase" -> 365;
                default -> periodsPerYear(dates);
            };
            return new History(dates, returns, periods);
        }
    }

    static String customDataNote(Inputs request, int periods) {
        return "Prices from " + PriceTable.fileLabel(request.data().name()) + ". Annualized with " + periods
                + " periods per year, inferred from the spacing of the dates.";
    }

    /** Markowitz weights fitted on returns {@code from} to {@code to - 1}: the prices from dates[from] to dates[to]. */
    static double[] fit(List<String> symbols, double risk, History history, int from, int to) {
        int n = symbols.size();
        var dates = history.dates();
        var initial = new DenseVector(n, 1.0 / n);
        var lookup = lookup(symbols);
        var optimizer = new MarkowitzOptimizationAlgorithm(risk);
        double[] weights;
        try {
            weights = optimizer.getOptimalWeights(new DenseMatrix(Arrays.copyOfRange(history.returns(), from, to)), initial, lookup,
                    LocalDateTimeInterval.of(dates.get(from).atStartOfDay(), dates.get(to).atStartOfDay())).toArray();
        } catch (Exception ex) {
            System.err.println("Markowitz solver failed: " + ex.getClass().getSimpleName());
            throw new IllegalArgumentException("AlgoQuant could not solve this run. Try a longer window or different assets.");
        }
        if (weights.length != n || Arrays.stream(weights).anyMatch(w -> !Double.isFinite(w))
                || Math.abs(Arrays.stream(weights).sum() - 1) > .0001)
            throw new IllegalArgumentException("The solver did not return a valid fully invested allocation.");
        return weights;
    }

    /** AlgoQuant's way of naming the columns of a returns matrix: asset 1 is the first symbol. */
    static PortfolioOptimizationAlgorithm.SymbolLookup lookup(List<String> symbols) {
        return new PortfolioOptimizationAlgorithm.SymbolLookup() {
            public String getSymbol(int index) { return symbols.get(index - 1); }
            public int getIndex(String symbol) { return symbols.indexOf(symbol) + 1; }
        };
    }

    /** A test period's profit and loss: equity, drawdown and statistics of the model and of equal weight. */
    record Pnl(Stats optimized, Stats equalWeight, List<Point> curve) {}

    /**
     * The profit and loss of holding a model's weights from dates[from] to the last date, beside equal weight.
     * Every model's test period is computed here; a model differs only in the weights it holds over each return.
     *
     * @param weights the target weights held over return t, for each t from {@code from}
     */
    static Pnl pnl(History history, int from, IntFunction<double[]> weights) {
        var dates = history.dates();
        double[][] returns = history.returns();
        int n = returns[from].length;
        var strategy = new Performance(history.periods());
        var benchmark = new Performance(history.periods());
        var curve = new ArrayList<Point>();
        curve.add(new Point(dates.get(from).toString(), 1, 1, 0, 0));
        for (int t = from; t < returns.length; t++) {
            double[] held = weights.apply(t);
            double weighted = 0, equal = 0;
            for (int a = 0; a < n; a++) {
                weighted += held[a] * returns[t][a];
                equal += returns[t][a] / n;
            }
            strategy.add(weighted);
            benchmark.add(equal);
            curve.add(new Point(dates.get(t + 1).toString(), strategy.value, benchmark.value,
                    strategy.drawdown, benchmark.drawdown));
        }
        return new Pnl(strategy.stats(), benchmark.stats(), curve);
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

    static List<LocalDate> commonDates(Inputs request, List<NavigableMap<LocalDate, Double>> prices) {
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
