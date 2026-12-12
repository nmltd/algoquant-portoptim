package tech.nmfin.portoptim;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

/**
 * Running Markowitz: the Basic Markowitz fit repeated on a schedule. At each rebalance date the weights are
 * fitted on the training length of prices before it and held until the next rebalance. Loading the prices, the
 * fit and the profit and loss are {@link Portfolio}'s, the same code Basic Markowitz runs.
 */
final class RunningMarkowitz {
    record Request(String source, List<String> symbols, LocalDate start, LocalDate end, double risk,
                   int trainingMonths, int rebalanceMonths, Portfolio.CustomData data) implements Portfolio.Inputs {
        void validate() {
            Portfolio.checkInputs(this);
            if (!Portfolio.validRisk(risk)) throw new IllegalArgumentException("Check risk aversion.");
            if (trainingMonths < 1 || trainingMonths > 120)
                throw new IllegalArgumentException("Choose a training length of 1–120 months.");
            if (rebalanceMonths < 1 || rebalanceMonths > 60)
                throw new IllegalArgumentException("Choose a rebalance frequency of 1–60 months.");
        }

        /** The request as saved in a report, without the prices. */
        Request withoutPrices() {
            return data == null ? this : new Request(source, symbols, start, end, risk, trainingMonths, rebalanceMonths,
                    data.withoutPrices());
        }
    }

    /** One rebalance as indices into the dates: fitted on the prices from dates[from] to dates[to], held from dates[to]. */
    record Window(int from, int to) {}

    /** The weights fitted at one rebalance, on the returns between {@code windowStart} and {@code date}. */
    record Rebalance(String date, String windowStart, int trainingReturns, double[] weights) {}

    record Report(String id, String created, Request request, String engine, String methodLabel, int periodsPerYear,
                  int testReturns, String firstDate, String testStart, String lastDate, List<Rebalance> rebalances,
                  Portfolio.Stats optimized, Portfolio.Stats equalWeight, List<Portfolio.Point> curve, List<String> notes)
            implements Portfolio.Tested {}

    static Report run(Request request) throws Exception {
        request.validate();
        var history = Portfolio.History.load(request);
        var dates = history.dates();
        int n = request.symbols().size();
        int count = history.returns().length;
        var windows = schedule(dates, request.trainingMonths(), request.rebalanceMonths());
        if (windows.isEmpty())
            throw new IllegalArgumentException("Use a longer history or a shorter training length: the prices end before the first rebalance.");
        int start = windows.getFirst().to();
        if (count - start < 12)
            throw new IllegalArgumentException("Use a longer history so the test period has at least 12 returns.");
        for (var window : windows)
            if (window.to() - window.from() < n * 2)
                throw new IllegalArgumentException("Use a longer training length: the window before "
                        + dates.get(window.to()) + " has too few observations.");

        // held[t] is the weights held over return t: those of the latest rebalance on or before dates[t]. A fit takes
        // under a millisecond, and monthly rebalances on prices since 1900 are about 1,500 of them at most.
        double[][] held = new double[count][];
        var rebalances = new ArrayList<Rebalance>();
        for (int i = 0; i < windows.size(); i++) {
            var window = windows.get(i);
            double[] weights = Portfolio.fit(request.symbols(), request.risk(), history, window.from(), window.to());
            Arrays.fill(held, window.to(), i + 1 < windows.size() ? windows.get(i + 1).to() : count, weights);
            rebalances.add(new Rebalance(dates.get(window.to()).toString(), dates.get(window.from()).toString(),
                    window.to() - window.from(), weights));
        }
        var pnl = Portfolio.pnl(history, start, t -> held[t]);

        var notes = new ArrayList<String>();
        notes.add("Target weights are refitted on each rebalance date and kept until the next. In between, the portfolio "
                + "is reset to them each observation, as in Basic Markowitz. Trading costs, borrow costs and taxes are excluded.");
        if (rebalances.stream().anyMatch(rebalance -> Arrays.stream(rebalance.weights()).anyMatch(w -> w < -1e-6)))
            notes.add("Some allocations contain short positions.");
        if (request.source().equals("custom")) notes.add(Portfolio.customDataNote(request, history.periods()));
        return new Report(UUID.randomUUID().toString(), Instant.now().toString(), request.withoutPrices(), Portfolio.VERSION,
                "Running Markowitz mean–variance", history.periods(), count - start, dates.getFirst().toString(),
                dates.get(start).toString(), dates.getLast().toString(), rebalances,
                pnl.optimized(), pnl.equalWeight(), pnl.curve(), notes);
    }

    /**
     * The rebalances of a price history, in date order. The first is due one training length after the first
     * date, when a full window exists, and the rest follow every rebalance interval. Each is counted from the
     * first date, so a schedule that starts at a month end stays on month ends.
     *
     * <p>A rebalance needs at least one later date to hold its weights over, so one due on the last date or
     * after it is left out. Where prices are sparser than the schedule, an observation is used once.
     */
    static List<Window> schedule(List<LocalDate> dates, int trainingMonths, int rebalanceMonths) {
        var windows = new ArrayList<Window>();
        int last = dates.size() - 1;
        for (int k = 0; ; k++) {
            LocalDate due = dates.getFirst().plusMonths(trainingMonths + (long) k * rebalanceMonths);
            int to = observation(dates, due);
            if (to >= last) return windows;
            if (!windows.isEmpty() && windows.getLast().to() == to) continue;
            windows.add(new Window(observation(dates, dates.get(to).minusMonths(trainingMonths)), to));
        }
    }

    /**
     * The observation that stands for a calendar date with no price of its own, such as a weekend or a holiday:
     * the first one on or after it. A rebalance due on a Saturday therefore happens on the Monday, and a window
     * that would open on a Saturday opens on the Monday.
     *
     * @return its index in the dates, or their size when the date is after the last of them
     */
    static int observation(List<LocalDate> dates, LocalDate date) {
        int index = Collections.binarySearch(dates, date);
        return index >= 0 ? index : -index - 1;
    }
}
