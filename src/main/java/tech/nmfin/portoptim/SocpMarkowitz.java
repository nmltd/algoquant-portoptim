package tech.nmfin.portoptim;

import dev.nm.algebra.linear.matrix.doubles.Matrix;
import dev.nm.algebra.linear.matrix.doubles.matrixtype.dense.DenseMatrix;
import dev.nm.algebra.linear.vector.doubles.Vector;
import dev.nm.algebra.linear.vector.doubles.dense.DenseVector;
import dev.nm.misc.datastructure.time.LocalDateTimeInterval;
import dev.nm.solver.multivariate.constrained.convex.sdp.socp.interiorpoint.PrimalDualInteriorPointMinimizer1;
import dev.nm.solver.multivariate.constrained.convex.sdp.socp.problem.portfoliooptimization.MarketImpact1;
import dev.nm.solver.multivariate.constrained.convex.sdp.socp.problem.portfoliooptimization.PortfolioRiskExactSigma;
import dev.nm.solver.multivariate.constrained.convex.sdp.socp.problem.portfoliooptimization.SOCPPortfolioConstraint;
import dev.nm.solver.multivariate.constrained.convex.sdp.socp.problem.portfoliooptimization.SOCPPortfolioObjectiveFunction;
import dev.nm.solver.multivariate.constrained.convex.sdp.socp.problem.portfoliooptimization.SOCPPortfolioProblem1;
import tech.nmfin.algoquant.model.portfoliooptimization.SOCPOptimizationAlgorithm;
import tech.nmfin.algoquant.model.portfoliooptimization.socp.SimpleSOCPPortfolio;
import tech.nmfin.algoquant.model.portfoliooptimization.socp.constraints.SOCPLinearLowerLimit;
import tech.nmfin.algoquant.model.portfoliooptimization.socp.constraints.SOCPLinearUnity;
import tech.nmfin.algoquant.model.portfoliooptimization.socp.constraints.SOCPLinearUpperLimit;
import tech.nmfin.portfoliooptimization.socp.constraints.SOCPLinearBlackList;
import tech.nmfin.portfoliooptimization.socp.constraints.SOCPLinearSectorNeutrality;
import tech.nmfin.portfoliooptimization.socp.constraints.SOCPLinearSelfFinancing;
import tech.nmfin.portfoliooptimization.socp.constraints.ybar.SOCPLinearSectorExposure;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * SOCP Markowitz: the mean–variance problem of Basic Markowitz written as a second-order cone program, which
 * lets it take the constraints a quadratic program cannot: limits on the size of long and short positions
 * together, sector limits, and a market-impact cost. The weights are fitted once and tested as Basic
 * Markowitz's are; loading the prices and the profit and loss are {@link Portfolio}'s.
 *
 * <p>The portfolio starts from cash, so the position after trading is the trade itself. The problem is
 * <pre>
 * maximize   r'w − risk · w'Σw − impact · Σ|w_j|^1.5
 * subject to the budget, the position limits, the black list, the sector limits and the gross exposure limit
 * </pre>
 * The constraints and the solver are AlgoQuant's. This class turns the form's inputs into them, checks that
 * they can be met, and reports how the answer sits against each one.
 */
final class SocpMarkowitz {
    static final String INVESTED = "invested", SELF_FINANCING = "selfFinancing";
    /** No weight may be further from zero than this, a bound far outside any limit a user would set. */
    static final double WIDEST = 10;
    /** A weight this close to a limit counts as on it. Weights print to 0.01%. */
    private static final double ON_LIMIT = 5e-4;
    /**
     * An exposure this close to its limit counts as on it. AlgoQuant's interior-point solver ends 0.1% to 0.3%
     * inside an exposure limit that binds, at every scaling and however many iterations it is allowed.
     */
    private static final double NEAR_LIMIT = 5e-3;
    /** How far the solver's answer may miss a constraint: half of the 0.01% that weights print to. */
    private static final double TOLERANCE = 5e-5;

    /** One asset's own limits, as fractions of capital. A null limit takes the default for every asset. */
    record Asset(Double min, Double max, boolean excluded, String sector) {}

    /** A group of assets: a cap on the sum of their absolute weights, and whether their weights must sum to zero. */
    record Sector(String name, Double maxExposure, boolean neutral) {}

    /**
     * @param budget        {@link #INVESTED}: the weights sum to 1. {@link #SELF_FINANCING}: they sum to 0
     * @param minWeight     the lowest weight of any asset: 0 for long only, negative to allow short positions
     * @param maxWeight     the highest weight of any asset, or null for none
     * @param grossExposure a cap on the sum of absolute weights, or null for none
     * @param impact        the market-impact coefficient, 0 for none
     * @param assets        limits of single assets, by symbol
     */
    record Constraints(String budget, double minWeight, Double maxWeight, Double grossExposure, double impact,
                       Map<String, Asset> assets, List<Sector> sectors) {}

    record Request(String source, List<String> symbols, LocalDate start, LocalDate end, double risk, double trainingShare,
                   Constraints constraints, Portfolio.CustomData data) implements Portfolio.Inputs {
        void validate() {
            Portfolio.checkInputs(this);
            if (!Portfolio.validRisk(risk) || !Double.isFinite(trainingShare) || trainingShare < .5 || trainingShare > .85)
                throw new IllegalArgumentException("Check risk aversion and training percentage.");
            Problem.of(symbols, constraints);
        }

        /** The request as saved in a report, without the prices. */
        Request withoutPrices() {
            return data == null ? this : new Request(source, symbols, start, end, risk, trainingShare, constraints,
                    data.withoutPrices());
        }
    }

    /** An asset's weight limits as the solver was given them, and where the weight sits: atMin, atMax, excluded or inside. */
    record Position(double min, Double max, String sector, String status) {}

    /**
     * One portfolio-wide constraint beside the fitted portfolio.
     *
     * @param kind     budget, gross, sectorExposure or sectorNeutral
     * @param name     the sector's name, or null
     * @param relation how the value must compare with the limit: "=" or "≤"
     * @param limit    the limit, or null where none was set and the value is shown for reference
     * @param binding  whether the value is on the limit
     */
    record Check(String kind, String name, String relation, Double limit, double value, boolean binding) {}

    /** What the fit window promises of a set of weights: annualized mean return and volatility. Not a forecast. */
    record Fit(double expectedReturn, double volatility) {}

    /**
     * @param markowitz    Basic Markowitz's weights on the same fit window, to show what the constraints changed,
     *                     or null if that solver failed
     * @param markowitzFit their fit-window return and volatility, or null
     */
    record Report(String id, String created, Request request, String engine, String methodLabel, int periodsPerYear,
                  int trainingReturns, int testReturns, String firstDate, String trainingEnd, String lastDate,
                  double[] weights, List<Position> positions, List<Check> checks, Fit fit,
                  double[] markowitz, Fit markowitzFit,
                  Portfolio.Stats optimized, Portfolio.Stats equalWeight, List<Portfolio.Point> curve, List<String> notes)
            implements Portfolio.Tested {}

    static Report run(Request request) throws Exception {
        request.validate();
        var symbols = request.symbols();
        var problem = Problem.of(symbols, request.constraints());
        var history = Portfolio.History.load(request);
        var dates = history.dates();
        int n = symbols.size();
        int count = history.returns().length;
        int split = (int) Math.floor(count * request.trainingShare());
        if (split < n * 2 || count - split < 12)
            throw new IllegalArgumentException("Use a longer history so both windows have enough observations.");

        // The same estimates of mean and covariance that AlgoQuant's Markowitz optimizer makes from these returns.
        var estimator = new SOCPOptimizationAlgorithm(request.risk());
        var training = new DenseMatrix(Arrays.copyOfRange(history.returns(), 0, split));
        var lookup = Portfolio.lookup(symbols);
        var window = LocalDateTimeInterval.of(dates.getFirst().atStartOfDay(), dates.get(split).atStartOfDay());
        Vector mean = estimator.getMeans(training, lookup, window);
        Matrix covariance = estimator.getCovariances(training, lookup, window);

        double[] weights = problem.solve(mean, covariance, request.risk());
        var pnl = Portfolio.pnl(history, split, t -> weights);

        double[] markowitz;
        try {
            markowitz = Portfolio.fit(symbols, request.risk(), history, 0, split);
        } catch (IllegalArgumentException ex) {
            markowitz = null;
        }

        var notes = new ArrayList<String>();
        notes.add("Target weights are reset each observation. Trading costs, borrow costs and taxes are excluded.");
        if (Arrays.stream(weights).anyMatch(w -> w < -1e-6)) notes.add("This allocation contains short positions.");
        if (problem.budget == 0)
            notes.add("The weights of a self-financing portfolio sum to zero. Its test value is one unit of capital plus the "
                    + "profit of the long and short positions, with no interest earned on the capital.");
        if (problem.impact > 0)
            notes.add("Market impact shaped the fitted weights only. The test period does not charge it.");
        if (request.source().equals("custom")) notes.add(Portfolio.customDataNote(request, history.periods()));
        return new Report(UUID.randomUUID().toString(), Instant.now().toString(), request.withoutPrices(), Portfolio.VERSION,
                "SOCP Markowitz mean–variance", history.periods(), split, count - split, dates.getFirst().toString(),
                dates.get(split).toString(), dates.getLast().toString(), weights, problem.positions(weights),
                problem.checks(weights), fit(mean, covariance, weights, history.periods()),
                markowitz, markowitz == null ? null : fit(mean, covariance, markowitz, history.periods()),
                pnl.optimized(), pnl.equalWeight(), pnl.curve(), notes);
    }

    private static Fit fit(Vector mean, Matrix covariance, double[] weights, int periods) {
        Vector w = new DenseVector(weights);
        return new Fit(w.innerProduct(mean) * periods, Math.sqrt(Math.max(0, w.innerProduct(covariance.multiply(w))) * periods));
    }

    /** The constraints of a request, checked and laid out per asset in the order of the symbols. */
    static final class Problem {
        final List<String> symbols;
        final int n;
        /** What the weights sum to: 1 fully invested, 0 self-financing. */
        final double budget;
        /** Weight limits per asset. An excluded asset has both at zero; no maximum is {@link #WIDEST}. */
        final double[] lower, upper;
        final boolean[] excluded;
        /** Each asset's index in {@link #sectors}, or -1. */
        final int[] sectorOf;
        final List<Sector> sectors;
        /** A cap on the sum of absolute weights, or NaN. */
        final double gross;
        final double impact;

        private Problem(List<String> symbols, double budget, double[] lower, double[] upper, boolean[] excluded,
                        int[] sectorOf, List<Sector> sectors, double gross, double impact) {
            this.symbols = symbols;
            this.n = symbols.size();
            this.budget = budget;
            this.lower = lower;
            this.upper = upper;
            this.excluded = excluded;
            this.sectorOf = sectorOf;
            this.sectors = sectors;
            this.gross = gross;
            this.impact = impact;
        }

        /**
         * Reads and checks the constraints. Limits that plainly cannot be met together are refused here with
         * the reason, before the solver is asked.
         */
        static Problem of(List<String> symbols, Constraints constraints) {
            if (constraints == null) throw new IllegalArgumentException("Send the portfolio constraints.");
            if (!INVESTED.equals(constraints.budget()) && !SELF_FINANCING.equals(constraints.budget()))
                throw new IllegalArgumentException("Choose a fully invested or a self-financing portfolio.");
            double budget = constraints.budget().equals(INVESTED) ? 1 : 0;
            int n = symbols.size();
            double defaultMin = constraints.minWeight();
            Double defaultMax = constraints.maxWeight();
            if (!limit(defaultMin) || defaultMin > 1) throw new IllegalArgumentException("Check the minimum weight.");
            if (defaultMax != null && (!limit(defaultMax) || defaultMax <= defaultMin))
                throw new IllegalArgumentException("The maximum weight must be above the minimum weight.");

            var sectors = constraints.sectors() == null ? List.<Sector>of() : constraints.sectors();
            if (sectors.size() > n) throw new IllegalArgumentException("There are more sectors than assets.");
            var names = new ArrayList<String>();
            for (var sector : sectors) {
                if (sector == null || sector.name() == null || sector.name().isBlank() || sector.name().length() > 40)
                    throw new IllegalArgumentException("Give every sector a name of up to 40 characters.");
                if (names.contains(sector.name()))
                    throw new IllegalArgumentException("Two sectors are named " + sector.name() + ".");
                names.add(sector.name());
                Double cap = sector.maxExposure();
                if (cap != null && (!Double.isFinite(cap) || cap <= 0 || cap > WIDEST))
                    throw new IllegalArgumentException("Check the exposure limit of sector " + sector.name() + ".");
            }

            var assets = constraints.assets() == null ? Map.<String, Asset>of() : constraints.assets();
            for (String symbol : assets.keySet())
                if (!symbols.contains(symbol))
                    throw new IllegalArgumentException("Limits were sent for " + symbol + ", which is not one of the assets.");
            double[] lower = new double[n], upper = new double[n];
            boolean[] excluded = new boolean[n];
            int[] sectorOf = new int[n];
            for (int i = 0; i < n; i++) {
                String symbol = symbols.get(i);
                Asset asset = assets.get(symbol);
                Double min = asset == null || asset.min() == null ? Double.valueOf(defaultMin) : asset.min();
                Double max = asset == null || asset.max() == null ? defaultMax : asset.max();
                if (!limit(min) || (max != null && !limit(max)))
                    throw new IllegalArgumentException("Check the weight limits of " + symbol + ".");
                // Equal limits would leave the interior-point solver no room to start from.
                if (max != null && max - min < .001)
                    throw new IllegalArgumentException("The maximum weight of " + symbol + " must be above its minimum weight.");
                excluded[i] = asset != null && asset.excluded();
                lower[i] = excluded[i] ? 0 : min;
                upper[i] = excluded[i] ? 0 : max == null ? WIDEST : max;
                sectorOf[i] = -1;
                if (asset != null && asset.sector() != null && !asset.sector().isBlank()) {
                    sectorOf[i] = names.indexOf(asset.sector());
                    if (sectorOf[i] < 0)
                        throw new IllegalArgumentException(symbol + " is in sector " + asset.sector() + ", which is not defined.");
                }
            }

            Double grossCap = constraints.grossExposure();
            if (grossCap != null && (!Double.isFinite(grossCap) || grossCap <= 0 || grossCap > WIDEST * n))
                throw new IllegalArgumentException("Check the gross exposure limit.");
            double impact = constraints.impact();
            if (!Double.isFinite(impact) || impact < 0 || impact > 1)
                throw new IllegalArgumentException("Choose a market impact between 0 and 1.");

            var problem = new Problem(symbols, budget, lower, upper, excluded, sectorOf, sectors,
                    grossCap == null ? Double.NaN : grossCap, impact);
            problem.checkFeasible();
            return problem;
        }

        private static boolean limit(Double value) {
            return value != null && Double.isFinite(value) && Math.abs(value) <= WIDEST;
        }

        /** Refuses limits that cannot hold together, naming the first reason found. */
        private void checkFeasible() {
            if (budget == 0 && Arrays.stream(lower).allMatch(l -> l >= 0))
                throw new IllegalArgumentException("A self-financing portfolio needs short positions. Set a negative minimum weight.");
            double least = Arrays.stream(lower).sum();
            if (least > budget + 1e-9)
                throw new IllegalArgumentException("The minimum weights add up to " + percent(least) + ", above the "
                        + percent(budget) + " the portfolio must hold.");
            if (budget == 1 && !Double.isNaN(gross) && gross < 1)
                throw new IllegalArgumentException("A fully invested portfolio has a gross exposure of at least 100%. Raise the gross exposure limit.");

            // The most the weights can add up to: a neutral sector adds nothing, a capped one at most its cap.
            double most = 0;
            for (int i = 0; i < n; i++) if (sectorOf[i] < 0) most += upper[i];
            for (int s = 0; s < sectors.size(); s++) {
                var sector = sectors.get(s);
                double room = 0, reach = 0;
                int tradable = 0;
                boolean canShort = false, canBuy = false;
                for (int i = 0; i < n; i++) {
                    if (sectorOf[i] != s) continue;
                    room += upper[i];
                    reach += Math.max(Math.abs(lower[i]), Math.abs(upper[i]));
                    if (!excluded[i]) tradable++;
                    canShort |= lower[i] < 0;
                    canBuy |= upper[i] > 0;
                }
                if (sector.neutral()) {
                    if (tradable < 2)
                        throw new IllegalArgumentException("A neutral sector needs at least two assets that are not excluded: " + sector.name() + ".");
                    if (!canShort || !canBuy)
                        throw new IllegalArgumentException("Sector " + sector.name() + " cannot be neutral while its assets are long only. Allow short positions.");
                } else {
                    most += sector.maxExposure() == null ? room : Math.min(room, sector.maxExposure());
                }
                // The lowest gross exposure the sector's minimum weights force on it.
                double forced = 0;
                for (int i = 0; i < n; i++) if (sectorOf[i] == s) forced += Math.max(0, Math.max(lower[i], -upper[i]));
                if (sector.maxExposure() != null && forced > sector.maxExposure() + 1e-9)
                    throw new IllegalArgumentException("The minimum weights in sector " + sector.name() + " add up to "
                            + percent(forced) + ", above its exposure limit of " + percent(sector.maxExposure()) + ".");
            }
            if (!Double.isNaN(gross)) most = Math.min(most, gross);
            if (budget > most + 1e-9)
                throw new IllegalArgumentException("These limits let the weights add up to " + percent(most)
                        + " at most, so the portfolio cannot be fully invested. Raise a maximum weight or an exposure limit.");
        }

        /**
         * AlgoQuant's constraints for this problem. Each acts on the position after trading; with a start from
         * cash that is the weight.
         */
        List<SOCPPortfolioConstraint> constraints() {
            var list = new ArrayList<SOCPPortfolioConstraint>();
            list.add(budget == 1 ? new SOCPLinearUnity(n) : new SOCPLinearSelfFinancing(new DenseVector(n, 0.)));
            // An excluded asset is held at zero by the black list. Its limits stay open here, because the
            // interior-point solver needs room between a lower and an upper limit.
            double[] floor = new double[n], ceiling = new double[n];
            var blackList = new ArrayList<Integer>();
            for (int i = 0; i < n; i++) {
                floor[i] = excluded[i] ? -1 : lower[i];
                ceiling[i] = excluded[i] ? 1 : upper[i];
                if (excluded[i]) blackList.add(i + 1);
            }
            list.add(new SOCPLinearLowerLimit(new DenseVector(floor)));
            if (Arrays.stream(ceiling).anyMatch(u -> u < WIDEST)) list.add(new SOCPLinearUpperLimit(new DenseVector(ceiling)));
            if (!blackList.isEmpty()) list.add(new SOCPLinearBlackList(n, blackList));

            // Exposure limits: Σ|w| over each group. Every asset must be in a group, or the solver returns
            // nothing usable, so the assets outside a capped sector form a group of their own with a cap that
            // cannot bind.
            var groups = new ArrayList<Vector>();
            var caps = new ArrayList<Double>();
            var neutral = new ArrayList<Vector>();
            boolean[] capped = new boolean[n];
            for (int s = 0; s < sectors.size(); s++) {
                double[] members = new double[n];
                boolean any = false;
                for (int i = 0; i < n; i++) if (sectorOf[i] == s) { members[i] = 1; any = true; }
                if (!any) continue;
                if (sectors.get(s).maxExposure() != null) {
                    groups.add(new DenseVector(members));
                    caps.add(sectors.get(s).maxExposure());
                    for (int i = 0; i < n; i++) capped[i] |= members[i] == 1;
                }
                if (sectors.get(s).neutral()) neutral.add(new DenseVector(members));
            }
            if (!groups.isEmpty()) {
                double[] rest = new double[n];
                boolean any = false;
                for (int i = 0; i < n; i++) if (!capped[i]) { rest[i] = 1; any = true; }
                if (any) {
                    groups.add(new DenseVector(rest));
                    caps.add(WIDEST * n);
                }
            }
            if (!Double.isNaN(gross)) {
                groups.add(new DenseVector(n, 1.));
                caps.add(gross);
            }
            if (!groups.isEmpty())
                list.add(new SOCPLinearSectorExposure(groups.toArray(Vector[]::new),
                        new DenseVector(caps.stream().mapToDouble(Double::doubleValue).toArray())));
            if (!neutral.isEmpty()) list.add(new SOCPLinearSectorNeutrality(neutral.toArray(Vector[]::new)));
            return list;
        }

        /**
         * The optimal weights for a mean and a covariance of returns.
         *
         * <p>AlgoQuant's interior-point solver is sensitive to the size of the numbers. Daily returns make the
         * risk term about 1e-4 beside cone constants of one half, and with the solver's defaults it then often
         * stops early, well short of the optimum. Multiplying the mean and the covariance by one constant
         * leaves the optimum where it is and conditions the problem better, so the problem is solved at three
         * such constants and the best answer that meets every constraint is kept. A solve takes about 20 ms.
         */
        double[] solve(Vector mean, Matrix covariance, double risk) {
            double variance = 0;
            for (int i = 1; i <= n; i++) variance += covariance.get(i, i) / n;
            if (!(variance > 0) || !Double.isFinite(variance))
                throw new IllegalArgumentException("The prices in the fit window do not move. Choose other assets or dates.");
            double[] best = null;
            double bestUtility = Double.NEGATIVE_INFINITY;
            for (double scale : new double[]{1e2 / variance, 1e3 / variance, 1e4 / variance}) {
                double[] weights;
                try {
                    weights = portfolio(mean.scaled(scale), covariance.scaled(scale), risk, impact * scale)
                            .getOptimalWeights(new PrimalDualInteriorPointMinimizer1(1e-12, 300)).toArray();
                } catch (VirtualMachineError ex) {
                    throw ex;
                } catch (Throwable ex) {
                    System.err.println("SOCP solver failed: " + ex.getClass().getSimpleName());
                    continue;
                }
                if (weights.length != n || violation(weights) > TOLERANCE) continue;
                double utility = utility(mean, covariance, risk, weights);
                if (utility > bestUtility) {
                    bestUtility = utility;
                    best = weights;
                }
            }
            if (best == null)
                throw new IllegalArgumentException("AlgoQuant found no portfolio that meets every constraint. Loosen a limit and run again.");
            for (int i = 0; i < n; i++) if (excluded[i]) best[i] = 0;
            return best;
        }

        private SimpleSOCPPortfolio portfolio(Vector mean, Matrix covariance, double risk, double impact) {
            if (impact == 0) return new SimpleSOCPPortfolio(mean, risk, covariance, constraints());
            // Σ m_j |w_j − w0_j|^1.5 with a start from cash (w0 = 0) and the same coefficient for every asset.
            var objective = new SOCPPortfolioObjectiveFunction(mean, new double[]{risk, impact},
                    new PortfolioRiskExactSigma(covariance), new MarketImpact1(new DenseVector(n, 0.), new DenseVector(n, 1.)));
            return new SimpleSOCPPortfolio(new SOCPPortfolioProblem1(objective, constraints()));
        }

        /** The objective the solver maximizes, in the units of the returns. */
        double utility(Vector mean, Matrix covariance, double risk, double[] weights) {
            Vector w = new DenseVector(weights);
            double cost = 0;
            for (double x : weights) cost += Math.pow(Math.abs(x), 1.5);
            return w.innerProduct(mean) - risk * w.innerProduct(covariance.multiply(w)) - impact * cost;
        }

        /** By how much a set of weights misses the constraint it misses most, 0 if it meets them all. */
        double violation(double[] weights) {
            double worst = 0, sum = 0, absolute = 0;
            double[] net = new double[sectors.size()], exposure = new double[sectors.size()];
            for (int i = 0; i < n; i++) {
                double w = weights[i];
                if (!Double.isFinite(w)) return Double.POSITIVE_INFINITY;
                sum += w;
                absolute += Math.abs(w);
                worst = Math.max(worst, Math.max(lower[i] - w, w - upper[i]));
                if (sectorOf[i] >= 0) {
                    net[sectorOf[i]] += w;
                    exposure[sectorOf[i]] += Math.abs(w);
                }
            }
            worst = Math.max(worst, Math.abs(sum - budget));
            if (!Double.isNaN(gross)) worst = Math.max(worst, absolute - gross);
            for (int s = 0; s < sectors.size(); s++) {
                if (sectors.get(s).maxExposure() != null) worst = Math.max(worst, exposure[s] - sectors.get(s).maxExposure());
                if (sectors.get(s).neutral()) worst = Math.max(worst, Math.abs(net[s]));
            }
            return worst;
        }

        List<Position> positions(double[] weights) {
            var positions = new ArrayList<Position>();
            for (int i = 0; i < n; i++) {
                Double max = upper[i] >= WIDEST ? null : upper[i];
                String status = excluded[i] ? "excluded" : weights[i] - lower[i] <= ON_LIMIT ? "atMin"
                        : max != null && max - weights[i] <= ON_LIMIT ? "atMax" : "inside";
                positions.add(new Position(lower[i], max, sectorOf[i] < 0 ? null : sectors.get(sectorOf[i]).name(), status));
            }
            return positions;
        }

        /** The budget, then the gross exposure, then each sector's limits, beside what the weights make of them. */
        List<Check> checks(double[] weights) {
            var checks = new ArrayList<Check>();
            double sum = Arrays.stream(weights).sum(), absolute = Arrays.stream(weights).map(Math::abs).sum();
            checks.add(new Check("budget", null, "=", budget, sum, true));
            // Shown without a limit too: with short positions it is the first number a reader asks for.
            checks.add(Double.isNaN(gross) ? new Check("gross", null, "≤", null, absolute, false)
                    : new Check("gross", null, "≤", gross, absolute, gross - absolute <= NEAR_LIMIT));
            for (int s = 0; s < sectors.size(); s++) {
                var sector = sectors.get(s);
                double net = 0, exposure = 0;
                boolean any = false;
                for (int i = 0; i < n; i++) if (sectorOf[i] == s) { net += weights[i]; exposure += Math.abs(weights[i]); any = true; }
                if (!any) continue;
                if (sector.maxExposure() != null)
                    checks.add(new Check("sectorExposure", sector.name(), "≤", sector.maxExposure(), exposure,
                            sector.maxExposure() - exposure <= NEAR_LIMIT));
                else checks.add(new Check("sectorExposure", sector.name(), "≤", null, exposure, false));
                if (sector.neutral()) checks.add(new Check("sectorNeutral", sector.name(), "=", 0., net, true));
            }
            return checks;
        }

        private static String percent(double fraction) {
            return String.format(Locale.ROOT, "%.0f%%", fraction * 100);
        }
    }
}
