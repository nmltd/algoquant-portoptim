package tech.nmfin.portoptim;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;

/**
 * SOCP Markowitz (issue #57): each constraint of the form holds in the fitted weights, the weights agree with
 * Basic Markowitz where the two solve the same problem, no other portfolio inside the constraints does better,
 * and constraints that cannot be met are refused with the reason. Run with scripts/test.sh; the runs need the
 * AlgoQuant license.
 */
public final class SocpMarkowitzTest {
    private static final double TOLERANCE = 1e-4;
    private static final Portfolio.CustomData DATA = data(6, LocalDate.of(2021, 1, 1), 900, 5);
    private static final List<String> SYMBOLS = List.copyOf(DATA.series().keySet());

    public static void main(String[] args) throws Exception {
        agreesWithBasicMarkowitzOnItsProblem();
        keepsEveryWeightInsideItsLimits();
        holdsNoneOfAnExcludedAsset();
        capsSectorAndGrossExposure();
        sumsToZeroWhenSelfFinancing();
        spreadsTheWeightsUnderMarketImpact();
        findsNoBetterPortfolioInsideTheConstraints();
        testsTheWeightsAsBasicMarkowitzDoes();
        refusesConstraintsThatCannotBeMet();
        System.out.println("SocpMarkowitzTest passed");
    }

    private static void agreesWithBasicMarkowitzOnItsProblem() throws Exception {
        // Fully invested and long only is the problem Basic Markowitz solves as a quadratic program.
        var socp = SocpMarkowitz.run(request(longOnly()));
        var basic = Portfolio.run(new Portfolio.Request("custom", SYMBOLS, DATA.dates().getFirst(), DATA.dates().getLast(), 10, .7, DATA));
        for (int i = 0; i < SYMBOLS.size(); i++)
            check(Math.abs(socp.weights()[i] - basic.weights()[i]) < 2e-3,
                    SYMBOLS.get(i) + ": SOCP " + socp.weights()[i] + " but Basic Markowitz " + basic.weights()[i]);
        check(Arrays.equals(socp.markowitz(), basic.weights()), "the report carries Basic Markowitz's weights for comparison");
        check(Math.abs(socp.fit().expectedReturn() - socp.markowitzFit().expectedReturn()) < 1e-3, "same fitted return");
        check(Math.abs(socp.fit().volatility() - socp.markowitzFit().volatility()) < 1e-3, "same fitted volatility");
    }

    private static void keepsEveryWeightInsideItsLimits() throws Exception {
        var free = SocpMarkowitz.run(request(longOnly()));
        check(Arrays.stream(free.weights()).max().orElseThrow() > .3, "without a cap one asset is above 30%");
        // A cap of 30% on every asset, and a floor of 5% and a cap of 10% on the first one.
        var limits = Map.of(SYMBOLS.get(0), new SocpMarkowitz.Asset(.05, .10, false, null));
        var report = SocpMarkowitz.run(request(new SocpMarkowitz.Constraints("invested", 0, .30, null, 0, limits, null)));
        double[] w = report.weights();
        check(Math.abs(Arrays.stream(w).sum() - 1) < TOLERANCE, "fully invested: " + Arrays.stream(w).sum());
        check(w[0] >= .05 - TOLERANCE && w[0] <= .10 + TOLERANCE, "the first asset keeps its own limits: " + w[0]);
        for (int i = 1; i < w.length; i++)
            check(w[i] >= -TOLERANCE && w[i] <= .30 + TOLERANCE, SYMBOLS.get(i) + " is within 0–30%: " + w[i]);
        var capped = report.positions().stream().filter(position -> position.status().equals("atMax")).count();
        check(capped >= 1, "the asset the cap cut back is reported as on its maximum");
        check(report.positions().get(1).max() == .30 && report.positions().get(0).max() == .10, "limits are reported per asset");
    }

    private static void holdsNoneOfAnExcludedAsset() throws Exception {
        var free = SocpMarkowitz.run(request(longOnly()));
        int favourite = 0;
        for (int i = 1; i < SYMBOLS.size(); i++) if (free.weights()[i] > free.weights()[favourite]) favourite = i;
        var excluded = Map.of(SYMBOLS.get(favourite), new SocpMarkowitz.Asset(null, null, true, null));
        var report = SocpMarkowitz.run(request(new SocpMarkowitz.Constraints("invested", 0, null, null, 0, excluded, null)));
        check(report.weights()[favourite] == 0, "the excluded asset has no weight: " + report.weights()[favourite]);
        check(report.positions().get(favourite).status().equals("excluded"), "and is reported as excluded");
        check(Math.abs(Arrays.stream(report.weights()).sum() - 1) < TOLERANCE, "the others are fully invested");
    }

    private static void capsSectorAndGrossExposure() throws Exception {
        // Short positions of up to 50% each. Without further limits the portfolio is geared.
        var open = SocpMarkowitz.run(request(new SocpMarkowitz.Constraints("invested", -.5, null, null, 0, null, null)));
        double openGross = Arrays.stream(open.weights()).map(Math::abs).sum();
        check(openGross > 1.2, "with shorts allowed the gross exposure passes 120%: " + openGross);

        var sectors = List.of(new SocpMarkowitz.Sector("Growth", .4, false), new SocpMarkowitz.Sector("Value", null, false));
        var members = new LinkedHashMap<String, SocpMarkowitz.Asset>();
        for (int i = 0; i < SYMBOLS.size(); i++)
            members.put(SYMBOLS.get(i), new SocpMarkowitz.Asset(null, null, false, i < 3 ? "Growth" : "Value"));
        var report = SocpMarkowitz.run(request(new SocpMarkowitz.Constraints("invested", -.5, null, 1.2, 0, members, sectors)));
        double[] w = report.weights();
        double growth = Math.abs(w[0]) + Math.abs(w[1]) + Math.abs(w[2]), gross = Arrays.stream(w).map(Math::abs).sum();
        check(growth <= .4 + TOLERANCE, "sector exposure is within 40%: " + growth);
        check(gross <= 1.2 + TOLERANCE, "gross exposure is within 120%: " + gross);
        check(Math.abs(Arrays.stream(w).sum() - 1) < TOLERANCE, "fully invested");

        var checks = report.checks();
        check(checks.get(0).kind().equals("budget") && Math.abs(checks.get(0).value() - 1) < TOLERANCE, "the budget is checked first");
        check(checks.get(1).kind().equals("gross") && checks.get(1).limit() == 1.2 && Math.abs(checks.get(1).value() - gross) < 1e-12,
                "the gross exposure is reported beside its limit");
        var sector = checks.stream().filter(c -> "Growth".equals(c.name())).findFirst().orElseThrow();
        check(sector.limit() == .4 && Math.abs(sector.value() - growth) < 1e-12, "the sector's exposure is reported beside its limit");
        var unlimited = checks.stream().filter(c -> "Value".equals(c.name())).findFirst().orElseThrow();
        check(unlimited.limit() == null && !unlimited.binding(), "a sector without a limit is reported for reference");
        check(report.positions().get(0).sector().equals("Growth") && report.positions().get(5).sector().equals("Value"), "sectors per asset");
    }

    private static void sumsToZeroWhenSelfFinancing() throws Exception {
        var sectors = List.of(new SocpMarkowitz.Sector("Pair", null, true));
        var members = Map.of(SYMBOLS.get(0), new SocpMarkowitz.Asset(null, null, false, "Pair"),
                SYMBOLS.get(1), new SocpMarkowitz.Asset(null, null, false, "Pair"));
        var report = SocpMarkowitz.run(request(new SocpMarkowitz.Constraints("selfFinancing", -.5, .5, 1., 0, members, sectors)));
        double[] w = report.weights();
        check(Math.abs(Arrays.stream(w).sum()) < TOLERANCE, "the weights sum to zero: " + Arrays.stream(w).sum());
        check(Math.abs(w[0] + w[1]) < TOLERANCE, "the neutral sector sums to zero: " + (w[0] + w[1]));
        check(Arrays.stream(w).map(Math::abs).sum() <= 1 + TOLERANCE, "gross exposure is within 100%");
        check(Arrays.stream(w).anyMatch(x -> x > .01) && Arrays.stream(w).anyMatch(x -> x < -.01), "it holds long and short positions");
        check(report.notes().stream().anyMatch(note -> note.contains("self-financing")), "the report explains the test value");
        check(report.checks().stream().anyMatch(c -> c.kind().equals("sectorNeutral") && Math.abs(c.value()) < TOLERANCE), "neutrality is checked");
    }

    private static void spreadsTheWeightsUnderMarketImpact() throws Exception {
        // The impact cost grows faster than the position, so it favours many small positions over a few large ones.
        var free = SocpMarkowitz.run(request(longOnly()));
        var costly = SocpMarkowitz.run(request(new SocpMarkowitz.Constraints("invested", 0, null, null, .01, null, null)));
        check(concentration(costly.weights()) < concentration(free.weights()) - .01,
                "concentration falls from " + concentration(free.weights()) + " to " + concentration(costly.weights()));
        check(Math.abs(Arrays.stream(costly.weights()).sum() - 1) < TOLERANCE, "still fully invested");
        check(costly.notes().stream().anyMatch(note -> note.contains("Market impact")), "the report says where the cost applies");
    }

    private static void findsNoBetterPortfolioInsideTheConstraints() throws Exception {
        // The weights are compared with 200,000 other portfolios that meet the same constraints, by the solver's own objective.
        var constraints = new SocpMarkowitz.Constraints("invested", -.2, .5, null, 0, null, null);
        var request = request(constraints);
        var report = SocpMarkowitz.run(request);
        var problem = SocpMarkowitz.Problem.of(SYMBOLS, constraints);
        check(problem.violation(report.weights()) < TOLERANCE, "the weights meet every constraint");

        var history = Portfolio.History.load(request);
        double[][] training = Arrays.copyOfRange(history.returns(), 0, report.trainingReturns());
        int n = SYMBOLS.size();
        double[] mean = new double[n];
        double[][] covariance = new double[n][n];
        for (double[] row : training) for (int a = 0; a < n; a++) mean[a] += row[a] / training.length;
        for (double[] row : training)
            for (int a = 0; a < n; a++)
                for (int b = 0; b < n; b++) covariance[a][b] += (row[a] - mean[a]) * (row[b] - mean[b]) / (training.length - 1);
        double best = utility(mean, covariance, report.weights());
        var random = new Random(1);
        for (int trial = 0; trial < 200_000; trial++) {
            // Small and large steps away from the answer, keeping the weights' sum.
            double[] other = report.weights().clone();
            double step = Math.pow(10, -3 * random.nextDouble());
            for (int move = 0; move < 1 + random.nextInt(3); move++) {
                int from = random.nextInt(n), to = random.nextInt(n);
                double amount = step * (random.nextDouble() - .5);
                other[from] -= amount;
                other[to] += amount;
            }
            if (problem.violation(other) > 0) continue;
            double gain = utility(mean, covariance, other) - best;
            check(gain < 1e-3 * Math.abs(best), "a portfolio inside the constraints does better by " + gain + ": " + Arrays.toString(other));
        }
    }

    private static void testsTheWeightsAsBasicMarkowitzDoes() throws Exception {
        var report = SocpMarkowitz.run(request(new SocpMarkowitz.Constraints("invested", 0, .30, null, 0, null, null)));
        var basic = Portfolio.run(new Portfolio.Request("custom", SYMBOLS, DATA.dates().getFirst(), DATA.dates().getLast(), 10, .7, DATA));
        check(report.trainingReturns() == basic.trainingReturns() && report.testReturns() == basic.testReturns(), "same split");
        check(report.trainingEnd().equals(basic.trainingEnd()) && report.lastDate().equals(basic.lastDate()), "same dates");
        check(report.equalWeight().equals(basic.equalWeight()), "same equal-weight benchmark");
        check(report.curve().size() == report.testReturns() + 1 && report.curve().getFirst().optimized() == 1, "the test value starts at 1");
        // The value on the last test date is the product of one plus each weighted return.
        var history = Portfolio.History.load(request(longOnly()));
        double value = 1;
        for (int t = report.trainingReturns(); t < history.returns().length; t++) {
            double change = 0;
            for (int a = 0; a < SYMBOLS.size(); a++) change += report.weights()[a] * history.returns()[t][a];
            value *= 1 + change;
        }
        check(Math.abs(report.curve().getLast().optimized() / value - 1) < 1e-12, "test value from the weights");
        check(report.request().data().dates() == null && report.request().constraints().maxWeight() == .30,
                "the saved report keeps the constraints, not the prices");
        check(report.methodLabel().equals("SOCP Markowitz mean–variance"), "method label");
    }

    private static void refusesConstraintsThatCannotBeMet() {
        fails(null, "Send the portfolio constraints");
        fails(new SocpMarkowitz.Constraints("leveraged", 0, null, null, 0, null, null), "fully invested or a self-financing");
        // Six assets at 10% each reach 60%.
        fails(new SocpMarkowitz.Constraints("invested", 0, .10, null, 0, null, null), "add up to 60% at most");
        fails(new SocpMarkowitz.Constraints("invested", .2, null, null, 0, null, null), "minimum weights add up to 120%");
        fails(new SocpMarkowitz.Constraints("invested", 0, null, .8, 0, null, null), "gross exposure of at least 100%");
        fails(new SocpMarkowitz.Constraints("selfFinancing", 0, null, null, 0, null, null), "needs short positions");
        fails(new SocpMarkowitz.Constraints("invested", 0, -.1, null, 0, null, null), "maximum weight must be above");
        fails(new SocpMarkowitz.Constraints("invested", 0, null, null, -1, null, null), "market impact");
        fails(new SocpMarkowitz.Constraints("invested", 0, null, null, 0,
                Map.of("Elsewhere", new SocpMarkowitz.Asset(null, .5, false, null)), null), "not one of the assets");
        fails(new SocpMarkowitz.Constraints("invested", 0, null, null, 0,
                Map.of(SYMBOLS.get(0), new SocpMarkowitz.Asset(.2, .2, false, null)), null), "must be above its minimum");
        fails(new SocpMarkowitz.Constraints("invested", 0, null, null, 0,
                Map.of(SYMBOLS.get(0), new SocpMarkowitz.Asset(null, null, false, "Energy")), null), "which is not defined");
        var one = List.of(new SocpMarkowitz.Sector("Energy", null, true));
        fails(new SocpMarkowitz.Constraints("invested", -.5, null, null, 0,
                Map.of(SYMBOLS.get(0), new SocpMarkowitz.Asset(null, null, false, "Energy")), one), "at least two assets");
        fails(new SocpMarkowitz.Constraints("invested", 0, null, null, 0,
                Map.of(SYMBOLS.get(0), new SocpMarkowitz.Asset(null, null, false, "Energy"),
                        SYMBOLS.get(1), new SocpMarkowitz.Asset(null, null, false, "Energy")), one), "long only");
        fails(new SocpMarkowitz.Constraints("invested", 0, null, null, 0, null,
                List.of(new SocpMarkowitz.Sector("Energy", null, false), new SocpMarkowitz.Sector("Energy", null, false))), "Two sectors are named");
        fails(new SocpMarkowitz.Constraints("invested", 0, null, null, 0, null,
                List.of(new SocpMarkowitz.Sector("Energy", -1., false))), "exposure limit of sector Energy");
        // Every asset in one sector capped at 50% cannot hold 100%.
        var all = new LinkedHashMap<String, SocpMarkowitz.Asset>();
        for (String symbol : SYMBOLS) all.put(symbol, new SocpMarkowitz.Asset(null, null, false, "Energy"));
        fails(new SocpMarkowitz.Constraints("invested", 0, null, null, 0, all,
                List.of(new SocpMarkowitz.Sector("Energy", .5, false))), "add up to 50% at most");
        // The price inputs are checked as they are for Basic Markowitz.
        try {
            new SocpMarkowitz.Request("yahoo", List.of("AAPL"), LocalDate.of(2020, 1, 1), LocalDate.of(2024, 1, 1), 10, .7, longOnly(), null).validate();
            throw new AssertionError("expected failure: one symbol");
        } catch (IllegalArgumentException ex) {
            check(ex.getMessage().contains("2–8 distinct symbols"), ex.getMessage());
        }
    }

    private static SocpMarkowitz.Constraints longOnly() {
        return new SocpMarkowitz.Constraints("invested", 0, null, null, 0, null, null);
    }

    private static SocpMarkowitz.Request request(SocpMarkowitz.Constraints constraints) {
        return new SocpMarkowitz.Request("custom", SYMBOLS, DATA.dates().getFirst(), DATA.dates().getLast(), 10, .7, constraints, DATA);
    }

    /** The sum of squared weights: 1 for a single asset, 1/n for n equal ones. */
    private static double concentration(double[] weights) {
        return Arrays.stream(weights).map(w -> w * w).sum();
    }

    private static double utility(double[] mean, double[][] covariance, double[] w) {
        double value = 0;
        for (int a = 0; a < w.length; a++) {
            value += mean[a] * w[a];
            for (int b = 0; b < w.length; b++) value -= 10 * w[a] * covariance[a][b] * w[b];
        }
        return value;
    }

    /** Made-up daily prices with a shared market move, drifting and wandering differently for each asset. */
    private static Portfolio.CustomData data(int assets, LocalDate start, int count, long seed) {
        var random = new Random(seed);
        var dates = new ArrayList<LocalDate>();
        for (LocalDate date = start; dates.size() < count; date = date.plusDays(1)) if (date.getDayOfWeek().getValue() < 6) dates.add(date);
        var series = new LinkedHashMap<String, List<Double>>();
        double[] level = new double[assets];
        for (int a = 0; a < assets; a++) {
            level[a] = 50 + 25 * a;
            series.put("Asset " + (char) ('A' + a), new ArrayList<>());
        }
        for (int i = 0; i < count; i++) {
            double market = random.nextGaussian();
            int a = 0;
            for (var values : series.values()) {
                level[a] *= 1 + .0004 * (1 + a % 3) + .01 * (1 + .3 * a) * (.5 * market + random.nextGaussian());
                values.add(level[a++]);
            }
        }
        return new Portfolio.CustomData("synthetic.csv", dates, series);
    }

    private static void fails(SocpMarkowitz.Constraints constraints, String message) {
        try {
            SocpMarkowitz.Problem.of(SYMBOLS, constraints);
        } catch (IllegalArgumentException ex) {
            check(ex.getMessage() != null && ex.getMessage().contains(message), "expected “" + message + "” but got “" + ex.getMessage() + "”");
            return;
        }
        throw new AssertionError("expected failure: " + message);
    }

    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
