package tech.nmfin.portoptim;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Random;
import java.util.function.Predicate;

/**
 * Running Markowitz (issue #46): the rebalance schedule, the input checks, and the profit and loss it shares
 * with Basic Markowitz. Run with scripts/test.sh; the runs need the AlgoQuant license.
 */
public final class RunningMarkowitzTest {
    private static final Predicate<LocalDate> EVERY_DAY = date -> true;
    private static final Predicate<LocalDate> WEEKDAYS = date -> date.getDayOfWeek().getValue() < 6;

    public static void main(String[] args) throws Exception {
        rebalancesEveryIntervalOnceATrainingWindowIsFull();
        movesARebalanceOffANonTradingDayToTheNextObservation();
        keepsMonthEndRebalancesFromDrifting();
        leavesOutARebalanceWithNothingLeftToTest();
        usesEachObservationForOneRebalanceAtMost();
        checksTrainingLengthAndRebalanceFrequency();
        refusesHistoriesItCannotRefitOn();
        holdsEachSetOfWeightsUntilTheNextRebalance();
        fitsOnlyOnPricesUpToTheRebalance();
        reproducesBasicMarkowitzWhenThereIsOneRebalance();
        System.out.println("RunningMarkowitzTest passed");
    }

    private static void rebalancesEveryIntervalOnceATrainingWindowIsFull() {
        var dates = dates(LocalDate.of(2019, 1, 1), 1500, WEEKDAYS);
        check(dates.getLast().equals(LocalDate.of(2024, 9, 30)), "test data ends " + dates.getLast());
        var windows = RunningMarkowitz.schedule(dates, 24, 6);
        // Two years after the first price, then every six months until the prices run out.
        expect(rebalanceDates(dates, windows), "2021-01-01", "2021-07-01", "2022-01-03", "2022-07-01",
                "2023-01-02", "2023-07-03", "2024-01-01", "2024-07-01");
        // Each window reaches two years back from its own rebalance date.
        expect(windowStarts(dates, windows), "2019-01-01", "2019-07-01", "2020-01-03", "2020-07-01",
                "2021-01-04", "2021-07-05", "2022-01-03", "2022-07-01");
    }

    private static void movesARebalanceOffANonTradingDayToTheNextObservation() {
        // 1 January 2022 is a Saturday: the rebalance waits for Monday, and its window is counted from Monday.
        var dates = dates(LocalDate.of(2021, 1, 1), 400, WEEKDAYS);
        var first = RunningMarkowitz.schedule(dates, 12, 12).getFirst();
        check(dates.get(first.to()).equals(LocalDate.of(2022, 1, 3)), "rebalanced on " + dates.get(first.to()));
        check(dates.get(first.to()).getDayOfWeek() == DayOfWeek.MONDAY, "a Monday");
        check(dates.get(first.from()).equals(LocalDate.of(2021, 1, 4)), "window from " + dates.get(first.from()));
    }

    private static void keepsMonthEndRebalancesFromDrifting() {
        // From 31 January a monthly schedule stays on month ends, not on the 28th that February forces once.
        var dates = dates(LocalDate.of(2023, 1, 31), 200, EVERY_DAY);
        var windows = RunningMarkowitz.schedule(dates, 1, 1);
        expect(rebalanceDates(dates, windows).subList(0, 4), "2023-02-28", "2023-03-31", "2023-04-30", "2023-05-31");
        // From a leap day, a year later is 28 February, and its window reaches back to the first price.
        var leap = dates(LocalDate.of(2024, 2, 29), 400, EVERY_DAY);
        var first = RunningMarkowitz.schedule(leap, 12, 12).getFirst();
        check(leap.get(first.to()).equals(LocalDate.of(2025, 2, 28)) && first.from() == 0, "leap-day start");
    }

    private static void leavesOutARebalanceWithNothingLeftToTest() {
        // A year of training on a year of prices puts the only rebalance on the last date: no return follows it.
        var year = dates(LocalDate.of(2022, 1, 1), 366, EVERY_DAY);
        check(year.getLast().equals(LocalDate.of(2023, 1, 1)), "test data ends " + year.getLast());
        check(RunningMarkowitz.schedule(year, 12, 6).isEmpty(), "a rebalance on the last date is left out");
        check(RunningMarkowitz.schedule(dates(LocalDate.of(2022, 1, 1), 367, EVERY_DAY), 12, 6).size() == 1,
                "one more date gives it a return to hold over");
        check(RunningMarkowitz.schedule(dates(LocalDate.of(2022, 1, 1), 100, EVERY_DAY), 12, 6).isEmpty(),
                "no rebalance before a full window exists");
    }

    private static void usesEachObservationForOneRebalanceAtMost() {
        // Monthly rebalances on quarterly prices: three scheduled dates share each observation.
        var quarters = new ArrayList<LocalDate>();
        for (int i = 0; i < 40; i++) quarters.add(LocalDate.of(2015, 3, 31).plusMonths(3L * i));
        var windows = RunningMarkowitz.schedule(quarters, 12, 1);
        for (int i = 1; i < windows.size(); i++)
            check(windows.get(i).to() > windows.get(i - 1).to(), "rebalances are on distinct, later observations");
        check(windows.size() == 35, "one rebalance per quarter after the first year, got " + windows.size());
    }

    private static void checksTrainingLengthAndRebalanceFrequency() {
        request(24, 6, null).validate();
        fails(() -> request(0, 6, null).validate(), "training length");
        fails(() -> request(121, 6, null).validate(), "training length");
        fails(() -> request(24, 0, null).validate(), "rebalance frequency");
        fails(() -> request(24, 61, null).validate(), "rebalance frequency");
        // The price inputs are checked as they are for Basic Markowitz.
        fails(() -> new RunningMarkowitz.Request("yahoo", List.of("AAPL"), LocalDate.of(2020, 1, 1),
                LocalDate.of(2024, 1, 1), 10, 24, 6, null).validate(), "2–8 distinct symbols");
        fails(() -> new RunningMarkowitz.Request("yahoo", List.of("AAPL", "MSFT"), LocalDate.of(2020, 1, 1),
                LocalDate.of(2024, 1, 1), 0, 24, 6, null).validate(), "risk aversion");
        fails(() -> new RunningMarkowitz.Request("custom", List.of("A", "B"), LocalDate.of(2020, 1, 1),
                LocalDate.of(2024, 1, 1), 10, 24, 6, null).validate(), "Upload a price file");
    }

    private static void refusesHistoriesItCannotRefitOn() {
        var short1 = data(3, LocalDate.of(2022, 1, 3), 300, WEEKDAYS, 7);
        fails(() -> RunningMarkowitz.run(request(60, 6, short1)), "shorter training length");
        // Four weekly returns cannot estimate three assets: Basic Markowitz asks for two returns per asset too.
        var weekly = data(3, LocalDate.of(2020, 1, 3), 200, date -> date.getDayOfWeek() == DayOfWeek.FRIDAY, 7);
        fails(() -> RunningMarkowitz.run(request(1, 1, weekly)), "longer training length");
        // The test period needs twelve returns, as Basic Markowitz's does.
        var brief = data(3, LocalDate.of(2022, 1, 3), 270, WEEKDAYS, 7);
        fails(() -> RunningMarkowitz.run(request(12, 6, brief)), "at least 12 returns");
    }

    private static void holdsEachSetOfWeightsUntilTheNextRebalance() throws Exception {
        var data = data(4, LocalDate.of(2019, 1, 1), 1500, WEEKDAYS, 42);
        var report = RunningMarkowitz.run(request(24, 6, data));

        var rebalances = report.rebalances();
        expect(rebalances.stream().map(RunningMarkowitz.Rebalance::date).toList(), "2021-01-01", "2021-07-01",
                "2022-01-03", "2022-07-01", "2023-01-02", "2023-07-03", "2024-01-01", "2024-07-01");
        check(rebalances.getFirst().windowStart().equals("2019-01-01"), "first window from the first price");
        check(rebalances.getFirst().trainingReturns() == data.dates().indexOf(LocalDate.of(2021, 1, 1)), "returns in the first window");
        for (var rebalance : rebalances) {
            check(rebalance.weights().length == 4, "one weight per asset");
            check(Math.abs(Arrays.stream(rebalance.weights()).sum() - 1) < 1e-4, "fully invested on " + rebalance.date());
        }
        check(!Arrays.equals(rebalances.get(0).weights(), rebalances.get(1).weights()), "the weights are refitted");

        // The test period starts at the first rebalance, as Basic Markowitz starts at the end of its training half.
        var curve = report.curve();
        check(report.testStart().equals("2021-01-01") && report.lastDate().equals("2024-09-30"), "test period");
        check(curve.getFirst().date().equals("2021-01-01") && curve.getFirst().optimized() == 1, "starts at 1");
        check(curve.size() == report.testReturns() + 1, "one point per test return, after the start");
        check(report.periodsPerYear() == 252, "weekday prices");

        // Worked out here from the prices: each return is earned on the weights of the latest rebalance on or
        // before the day it starts from, so a rebalance takes effect from its own date and not a day earlier.
        var dates = data.dates();
        var symbols = List.copyOf(data.series().keySet());
        double nav = 1, equal = 1;
        int held = -1, point = 0;
        for (int t = dates.indexOf(LocalDate.of(2021, 1, 1)); t < dates.size() - 1; t++) {
            while (held + 1 < rebalances.size() && !LocalDate.parse(rebalances.get(held + 1).date()).isAfter(dates.get(t))) held++;
            double weighted = 0, average = 0;
            for (int a = 0; a < 4; a++) {
                var prices = data.series().get(symbols.get(a));
                double change = prices.get(t + 1) / prices.get(t) - 1;
                weighted += rebalances.get(held).weights()[a] * change;
                average += change / 4;
            }
            nav *= 1 + weighted;
            equal *= 1 + average;
            var shown = curve.get(++point);
            check(shown.date().equals(dates.get(t + 1).toString()), "point dated " + shown.date());
            check(Math.abs(shown.optimized() / nav - 1) < 1e-12, "Markowitz value on " + shown.date());
            check(Math.abs(shown.equalWeight() / equal - 1) < 1e-12, "equal-weight value on " + shown.date());
        }
        check(held == rebalances.size() - 1 && point == curve.size() - 1, "every rebalance and point used");
        check(Math.abs(report.optimized().totalReturn() - (nav - 1)) < 1e-12, "total return matches the curve");

        // Uploaded prices are not kept in the saved report, only the file's name.
        check(report.request().data().name().equals("synthetic.csv") && report.request().data().dates() == null
                && report.request().data().series() == null, "prices not saved");
        check(report.request().trainingMonths() == 24 && report.request().rebalanceMonths() == 6, "parameters saved");
    }

    private static void fitsOnlyOnPricesUpToTheRebalance() throws Exception {
        // A fit must not see the return that follows its rebalance. Changing the very next price leaves that
        // rebalance's weights as they were, and changes the following fit, whose window holds the price.
        var data = data(4, LocalDate.of(2019, 1, 1), 1500, WEEKDAYS, 42);
        var before = RunningMarkowitz.run(request(24, 6, data));
        int next = data.dates().indexOf(LocalDate.parse(before.rebalances().getFirst().date())) + 1;
        var prices = data.series().get("Asset A");
        prices.set(next, prices.get(next) * 1.2);
        var after = RunningMarkowitz.run(request(24, 6, data));
        check(Arrays.equals(after.rebalances().get(0).weights(), before.rebalances().get(0).weights()),
                "weights on " + before.rebalances().get(0).date() + " do not depend on the next price");
        check(!Arrays.equals(after.rebalances().get(1).weights(), before.rebalances().get(1).weights()),
                "the changed price is inside the next window, so that fit moves");
    }

    private static void reproducesBasicMarkowitzWhenThereIsOneRebalance() throws Exception {
        // Two years of daily prices. Basic Markowitz trains on the first half; Running Markowitz with a one-year
        // window and no second rebalance trains on the same year. The same code gives both the same report.
        var data = data(3, LocalDate.of(2022, 1, 1), 731, EVERY_DAY, 11);
        var symbols = List.copyOf(data.series().keySet());
        var basic = Portfolio.run(new Portfolio.Request("custom", symbols, data.dates().getFirst(),
                data.dates().getLast(), 10, .5, data));
        var running = RunningMarkowitz.run(request(12, 60, data));

        check(running.rebalances().size() == 1, "one rebalance, got " + running.rebalances().size());
        check(basic.trainingEnd().equals("2023-01-01") && running.testStart().equals(basic.trainingEnd()), "same split");
        check(running.rebalances().getFirst().trainingReturns() == basic.trainingReturns(), "same training returns");
        check(Arrays.equals(running.rebalances().getFirst().weights(), basic.weights()), "same weights");
        check(running.testReturns() == basic.testReturns() && running.periodsPerYear() == basic.periodsPerYear(), "same test period");
        check(running.curve().equals(basic.curve()), "same equity and drawdown on every date");
        check(running.optimized().equals(basic.optimized()), "same Markowitz statistics");
        check(running.equalWeight().equals(basic.equalWeight()), "same equal-weight statistics");
    }

    private static RunningMarkowitz.Request request(int trainingMonths, int rebalanceMonths, Portfolio.CustomData data) {
        if (data == null) return new RunningMarkowitz.Request("yahoo", List.of("AAPL", "MSFT"), LocalDate.of(2020, 1, 1),
                LocalDate.of(2024, 1, 1), 10, trainingMonths, rebalanceMonths, null);
        return new RunningMarkowitz.Request("custom", List.copyOf(data.series().keySet()), data.dates().getFirst(),
                data.dates().getLast(), 10, trainingMonths, rebalanceMonths, data);
    }

    private static List<LocalDate> dates(LocalDate start, int count, Predicate<LocalDate> open) {
        var dates = new ArrayList<LocalDate>();
        for (LocalDate date = start; dates.size() < count; date = date.plusDays(1)) if (open.test(date)) dates.add(date);
        return dates;
    }

    /** Made-up prices that drift and wander differently for each asset, the same for a given seed. */
    private static Portfolio.CustomData data(int assets, LocalDate start, int count, Predicate<LocalDate> open, long seed) {
        var random = new Random(seed);
        var dates = dates(start, count, open);
        var series = new LinkedHashMap<String, List<Double>>();
        double[] level = new double[assets];
        for (int a = 0; a < assets; a++) {
            level[a] = 50 + 25 * a;
            series.put("Asset " + (char) ('A' + a), new ArrayList<>());
        }
        for (int i = 0; i < count; i++) {
            int a = 0;
            for (var values : series.values()) {
                level[a] *= 1 + .0003 * (a + 1) + .01 * (1 + .4 * a) * random.nextGaussian();
                values.add(level[a++]);
            }
        }
        return new Portfolio.CustomData("synthetic.csv", dates, series);
    }

    private static List<String> rebalanceDates(List<LocalDate> dates, List<RunningMarkowitz.Window> windows) {
        return windows.stream().map(window -> dates.get(window.to()).toString()).toList();
    }

    private static List<String> windowStarts(List<LocalDate> dates, List<RunningMarkowitz.Window> windows) {
        return windows.stream().map(window -> dates.get(window.from()).toString()).toList();
    }

    private static void expect(List<String> actual, String... expected) {
        check(actual.equals(List.of(expected)), "expected " + List.of(expected) + " but got " + actual);
    }

    private interface Action { void run() throws Exception; }

    private static void fails(Action action, String message) {
        try {
            action.run();
        } catch (IllegalArgumentException ex) {
            check(ex.getMessage() != null && ex.getMessage().contains(message), "expected “" + message + "” but got “" + ex.getMessage() + "”");
            return;
        } catch (Exception ex) {
            throw new AssertionError("expected “" + message + "” but got " + ex, ex);
        }
        throw new AssertionError("expected failure: " + message);
    }

    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
