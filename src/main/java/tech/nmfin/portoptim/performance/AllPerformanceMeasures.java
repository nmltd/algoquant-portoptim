package tech.nmfin.portoptim.performance;

// Adapted from algoquant-examples' shared SMA2 performance catalog.

import java.time.*;
import java.util.*;
import java.util.function.DoubleSupplier;
import dev.nm.misc.datastructure.time.LocalDateTimeInterval;
import tech.nmfin.algoquant.data.cache.*;
import tech.nmfin.algoquant.execution.datatype.execution.Execution;
import tech.nmfin.algoquant.execution.datatype.fxrate.*;
import tech.nmfin.algoquant.execution.datatype.orderbook.cache.OrderBookCaches;
import tech.nmfin.algoquant.execution.datatype.product.fx.Currencies;
import tech.nmfin.algoquant.execution.datatype.trade.calculator.SimpleTradeCalculator;
import tech.nmfin.algoquant.execution.performance.measure.*;
import tech.nmfin.algoquant.execution.performance.measure.byperiod.*;
import tech.nmfin.algoquant.execution.performance.measure.ir.*;
import tech.nmfin.algoquant.execution.performance.measure.omega.*;
import tech.nmfin.algoquant.execution.performance.measure.pertradestats.*;
import tech.nmfin.algoquant.execution.performance.measure.transactionfee.*;
import tech.nmfin.algoquant.execution.performance.measure.var.*;
import tech.nmfin.algoquant.execution.performance.rolling.RollingMaxExposure.ExposureType;
import tech.nmfin.returns.ReturnsCalculators;
import tech.nmfin.algoquant.model.factormodel.capm.CAPM;
import tech.nmfin.algoquant.model.factormodel.capm.CAPMUtils;

/**
 * Explicit, reviewable library-measure catalog. No substitute formulas or silent zero fallbacks.
 *
 * <p><b>Using this example.</b>
 * Construct the catalog with the actual interval, NAV history, cash balance, blotter and
 * market caches, then evaluate the registered KeyedMeasure instances. Keep metric units and
 * availability notes with the values: undefined ratios must not be replaced by zero. Trade
 * measures require real executions and cannot be inferred from NAV alone.
 * </p>
 */
public final class AllPerformanceMeasures {
    public static final class Metric {
        public String group, label, sourceClass, unit, detail, status, display;
        public Double value;
    }
    public final List<Metric> metrics = new ArrayList<>();
    private final LocalDateTimeInterval interval;
    private final BufferCache<Double> nav;
    private final OrderBookCaches books;
    private final List<Execution> fills;
    private final ExchangeRateTable rates = new SimpleExchangeRateTable(Currencies.USD);
    private final NoTransactionFee fees = new NoTransactionFee();
    private final BenchmarkLookup benchmark;
    private final double capital;
    private final double[] daily;
    private final String benchmarkError;
    private final SimpleTradeCalculator trades = new SimpleTradeCalculator();
    private static final String PERIOD_NOTE = "Simple returns per calendar period. A period the test covers only partly is filled with unchanged values, and daily periods include non-trading days.";

    /**
     * Captures the inputs used by the library's performance-measure constructors.
     *
     * @param interval account measurement interval
     * @param capital initial account balance in the example's USD convention
     * @param nav chronological account NAV including the initial balance
     * @param fills actual simulated executions; an empty list is not evidence of no trades
     *              when analyzing an imported NAV-only account
     * @param books product order books used by execution-dependent measures
     * @param benchmark lookup used for CAPM comparisons
     * @param benchmarkError explanation when benchmark-dependent results are unavailable
     * @param daily successive daily simple returns, as fractions rather than percentages
     */
    public AllPerformanceMeasures(LocalDateTimeInterval interval, double capital,
            SequentialCache<Double> nav, List<Execution> fills, OrderBookCaches books,
            BenchmarkLookup benchmark, String benchmarkError, double[] daily) {
        this.interval = interval; this.capital = capital; this.books = books;
        this.nav = BufferCache.fromSequentialCache(nav); this.fills = fills;
        this.benchmark = benchmark; this.benchmarkError = benchmarkError; this.daily = daily.clone();
    }

    private boolean navOnly,invalidImportedNav;
    /** Imported NAV contains no execution, fee or position records. */
    public void computeForNavSeries(){navOnly=true;for(TimedEntry<Double> point:nav)if(point.data()<=0)invalidImportedNav=true;compute();}
    private void compute() {
        String g = "Balances and profit";
        measure(g,"Starting balance","USD","",new StartBalance());
        measure(g,"Ending balance","USD","",new EndBalance());
        measure(g,"Profit / loss (including open positions)","USD","",new ProfitLoss());
        measure(g,"Realized profit / loss","USD","Closed trades only.",new ProfitLossRealized());
        measure(g,"Profit before transaction fees","USD","",new ProfitNoTransactionFee());
        measure(g,"Profit after transaction fees","USD","No fees are charged in this simulation.",new ProfitAfterTransactionFee());
        measure(g,"Cumulative return","fraction","Return on the whole account, not on the invested part.",new CumulativeReturn());
        measure(g,"Sum of simple returns","fraction","Sum of the period-to-period returns, without compounding.",new SumReturn());
        unavailable(g,"Dividend-adjusted profit / loss","DividendAdjustedProfitLoss",
            "Not applicable: adjusted prices already include dividends, and separate dividend payments are not supplied.");
        g = "Drawdown and exposure";
        // One label each: the same name on both rows left only the unit to tell them apart.
        measure(g,"Maximum drawdown / value","USD","Largest fall from a previous high, in portfolio value. Shown as a positive number.",new MaxDrawdown());
        measure(g,"Maximum drawdown / percentage","fraction","Largest fall from a previous high, as a share of that high. Shown as a positive number.",new MaxDrawdownPercentage());
        measure(g,"Maximum drawdown duration","calendar days","Elapsed calendar days, not trading days.",new MaxDrawdownDuration(Duration.ofDays(1)));
        for (ExposureType type : ExposureType.values()) {
            measure(g,"Maximum exposure / "+type,"USD","Exposure as the library defines it, from cash flows.",new MaxExposure(type));
            measure(g,"Profit / maximum exposure / "+type,"ratio","",new ProfitOverMaxExposure(type));
        }
        g = "Trading and costs";
        measure(g,"Execution count","count","Fills, not completed round trips.",new ExecutionCount());
        measure(g,"Commission","USD","Commission rate = 0.",new Commission(0));
        measure(g,"Commission / profit","ratio","Commission rate = 0. No value when profit is zero.",new CommissionProfitRatio(0));
        measure(g,"Transaction fee / percentage","USD","Percentage fee = 0.",new TransactionFeeByPercentage(0));
        measure(g,"Transaction fee / contract","USD","Fee per unit = 0; lot size = 1.",new TransactionFeeByContract(0,1));
        measure(g,"Win / loss count ratio","ratio","Closed trades. Infinite when there are no losing trades.",new WinLossRatio(trades));
        measure(g,"Win / loss size ratio","ratio","Closed trades.",new WinLossSizeRatio(trades));

        LocalDateTimeInterval monthly = MeasureUtils.alignIntervalMonthly(interval);
        LocalDateTimeInterval yearly = MeasureUtils.alignIntervalYearly(interval);
        Period[] lengths = {Period.ofDays(1),Period.ofMonths(1),Period.ofYears(1)};
        String[] names = {"Calendar daily","Monthly","Yearly"};
        LocalDateTimeInterval[] windows = {interval,monthly,yearly};
        for(int i=0;i<lengths.length;i++) {
            Period p=lengths[i]; LocalDateTimeInterval w=windows[i]; g=names[i]+" returns";
            measure(g,"Average return","fraction",PERIOD_NOTE,new PeriodReturnsAverage(w,p));
            measure(g,"Compound average return","fraction",PERIOD_NOTE,new PeriodReturnsCompound(w,p));
            measure(g,"Best return","fraction",PERIOD_NOTE,new PeriodReturnsBest(w,p));
            measure(g,"Worst return","fraction",PERIOD_NOTE,new PeriodReturnsWorst(w,p));
            measure(g,"Return standard deviation","fraction",PERIOD_NOTE,new PeriodReturnsStdev(w,p));
            measure(g,"Positive-return periods","count",PERIOD_NOTE,new PeriodReturnsPositive(w,p));
            measure(g,"Negative-return periods","count",PERIOD_NOTE,new PeriodReturnsNegative(w,p));
            measure(g,"Downside deviation","fraction","Target per-period return = 0. "+PERIOD_NOTE,new DownsideDeviation(w,p,ReturnsCalculators.SIMPLE,0));
            measure(g,"Sortino ratio","ratio","Target per-period return = 0. "+PERIOD_NOTE,new SortinoRatio(0,w,p));
            measure(g,"Information ratio","ratio","Benchmark return per period = 0. "+PERIOD_NOTE,new InformationRatioForPeriods(p,ReturnsCalculators.SIMPLE,0));
            measure(g,"Omega / summation","ratio","Loss threshold = 0. "+PERIOD_NOTE,new OmegaForPeriods(p,ReturnsCalculators.SIMPLE,0,new OmegaBySummation()));
            measure(g,"Omega / option-pricing definition","ratio","Loss threshold = 0. "+PERIOD_NOTE,new OmegaForPeriods(p,ReturnsCalculators.SIMPLE,0,new OmegaByOptionPricing()));
            measure(g,"Sharpe-Omega","ratio","Loss threshold = 0. "+PERIOD_NOTE,new OmegaForPeriods(p,ReturnsCalculators.SIMPLE,0,new SharpeOmega()));
        }
        g="Annual and rolling statistics";
        measure(g,"Average annual rate of return","fraction","Average of calendar-year returns, where a year the test covers only partly is filled with unchanged values. Not the annualized return over elapsed time.",new AverageAnnualRateOfReturn(yearly));
        measure(g,"Monthly Sharpe, annualized","ratio","Risk-free rate = 0. The monthly ratio times the square root of 12.",new SharpeRatioMonthlyAnnualized(ReturnsCalculators.SIMPLE,0));
        measure(g,"Monthly Sortino, annualized","ratio","Monthly target = 0. The monthly ratio times the square root of 12.",new SortinoRatioMonthlyAnnualized(monthly,0));
        measure(g,"Calmar ratio","ratio","Average annual rate of return divided by the maximum drawdown percentage.",new CalmarRatio(yearly));
        for(int years:new int[]{1,3}) {
            String span=years==1?"1 year":years+" years", sampled=years+"-year windows, sampled once a year.";
            measure(g,"Average rolling annual return / "+span,"fraction",sampled+" No value when the history is too short.",new RollingAnnualReturnAverage(years));
            measure(g,"Minimum rolling annual return / "+span,"fraction",sampled,new RollingAnnualReturnMin(years));
            measure(g,"Maximum rolling annual return / "+span,"fraction",sampled,new RollingAnnualReturnMax(years));
            final int y=years;
            number(g,"Rolling annual-return sample count / "+span,"RollingAnnualReturns","count",
                "Completed "+sampled,()->new RollingAnnualReturns(y).values(nav).size());
        }
        g="Trade return ratios";
        measure(g,"Information ratio / trades","ratio","Benchmark trade return = 0.",new InformationRatioForTrades());
        measure(g,"Omega / trades / summation","ratio","Loss threshold = 0.",new OmegaForTrades(0,new OmegaBySummation(),trades));
        measure(g,"Omega / trades / option pricing","ratio","Loss threshold = 0.",new OmegaForTrades(0,new OmegaByOptionPricing(),trades));
        measure(g,"Sharpe-Omega / trades","ratio","Loss threshold = 0.",new OmegaForTrades(0,new SharpeOmega(),trades));
        number(g,"Information ratio / trading-day sample","InformationRatio","ratio","Benchmark return = 0; not annualized.",()->new InformationRatio().valueOf(daily.clone(),0));
        unavailable(g,"Information ratio / zero investment","InformationRatioForZeroInvestment",
            "Not applicable: the zero-investment convention assumes zero initial capital.");

        g="Per-trade distribution statistics";
        for(PerTradeValue.Common field:PerTradeValue.Common.values()) {
            String unit=field==PerTradeValue.Common.PNL?"USD":field==PerTradeValue.Common.RETURN?"fraction":field.name().substring("DURATION_IN_".length()).toLowerCase(Locale.ROOT);
            for(StatOnDistribution.Common stat:StatOnDistribution.Common.values()) {
                String u=stat==StatOnDistribution.Common.VARIANCE?unit+" squared":unit;
                measure(g,field+" / "+stat,u,"Closed trades only. Durations are elapsed time, not trading time.",
                    new PerTradeStat(field+" / "+stat,trades,field,stat));
            }
        }
        unavailable(g,"Pair-trade return","PerTradePairReturn","Not applicable: needs two traded products with matched long and short legs.");
        unavailable("Custom measure builders","Filtered performance measure","PartialPerformanceMeasure",
            "Not applicable: needs a filter on tagged trades; this app runs one untagged strategy.");
        unavailable("Custom measure builders","Linear combination of measures","LinearlyCombinedPerformanceMeasure",
            "Not applicable: needs measures and weights chosen by the user; there is no single value to report.");

        g="Benchmark-relative measures and CAPM";
        if(benchmark==null) {
            for(String name:new String[]{"AlphaCAPM","BetaCAPM","RSquaredCAPM","BenchmarkCorrelation","TreynorRatio"})
                unavailable(g,name,name,benchmarkError);
            for(Metric m:metrics) if(m.group.equals(g)) m.status="unavailable";
        } else {
            String note="Against the comparison benchmark, monthly, with a risk-free rate of 0. "+PERIOD_NOTE;
            var month = Period.ofMonths(1);
            number(g, "CAPM alpha / monthly", "AlphaCAPM", "fraction", note,
                    () -> new AlphaCAPM(interval, month, benchmark, ReturnsCalculators.SIMPLE).valueOf(capm(interval, month)));
            number(g, "CAPM beta", "BetaCAPM", "ratio", note,
                    () -> new BetaCAPM(interval, month, benchmark, ReturnsCalculators.SIMPLE).valueOf(capm(interval, month)));
            number(g, "CAPM R-squared", "RSquaredCAPM", "ratio", note,
                    () -> new RSquaredCAPM(interval, month, benchmark, ReturnsCalculators.SIMPLE).valueOf(capm(interval, month)));
            measure(g, "Portfolio / benchmark level correlation", "ratio",
                    "Correlation of portfolio and benchmark values, not of their returns.",
                    new BenchmarkCorrelation(benchmark, Period.ofDays(1)));
            number(g, "Treynor ratio / annual samples", "TreynorRatio", "ratio",
                    "Against the comparison benchmark, on calendar-year returns with a risk-free rate of 0.",
                    () -> {
                        var year = Period.ofYears(1);
                        double annualReturn = new PeriodReturnsCompound(yearly, year, ReturnsCalculators.SIMPLE).valueOf(nav);
                        double beta = new BetaCAPM(yearly, year, benchmark, ReturnsCalculators.SIMPLE).valueOf(capm(yearly, year));
                        return annualReturn / beta;
                    });
        }
        g="Value at risk and expected shortfall";
        for(double alpha:new double[]{.05,.01}) {
            String level=(alpha==.05?"95%":"99%");
            String note="Daily return in the lower tail at the "+level+" confidence level. A loss is negative: this is a return, not a loss amount.";
            number(g,"Historical VaR / "+level,"HistoricalVaR","fraction",note,()->new HistoricalVaR(alpha,capital,ReturnsCalculators.SIMPLE).valueOf(daily.clone()));
            number(g,"Analytic normal VaR / "+level,"AnalyticVaR","fraction",note,()->new AnalyticVaR(alpha,capital,ReturnsCalculators.SIMPLE).valueOf(daily.clone()));
            number(g,"Conditional VaR / "+level,"ConditionalVaR","fraction",note,()->new ConditionalVaR(alpha,capital,ReturnsCalculators.SIMPLE).valueOf(daily.clone()));
        }
    }

    private CAPM capm(LocalDateTimeInterval window, Period period) {
        var observations = new PeriodByPeriodReturns(capital, ReturnsCalculators.SIMPLE)
                .values(window, period, nav);
        double[] strategy = new double[observations.size()];
        double[] market = new double[observations.size()];
        for (int i = 0; i < observations.size(); i++) {
            var observation = observations.get(i);
            var bucket = observation.interval();
            strategy[i] = observation.value();
            market[i] = ReturnsCalculators.SIMPLE.computeReturn(
                    benchmark.valueAt(bucket.start()), benchmark.valueAt(bucket.end()));
        }
        return CAPMUtils.getCAPMFromPremiums(strategy, market);
    }

    private void measure(String group,String label,String unit,String note,PerformanceMeasure m) {
        if(navOnly && !(m instanceof NavMeasure)) {
            unavailable(group,label,m.getClass().getSimpleName(),"Needs trade or position records, which this run does not have. It cannot be worked out from portfolio values alone.");
            metrics.get(metrics.size()-1).unit=unit;return;
        }
        number(group,label,m.getClass().getSimpleName(),unit,note,()->m instanceof NavMeasure
            ? ((NavMeasure)m).valueOf(nav)
            : m.valueOf(interval,capital,fees,fills,books,rates));
    }
    private void number(String group,String label,String source,String unit,String note,DoubleSupplier calc) {
        Metric m=new Metric();m.group=group;m.label=label;m.sourceClass=source;m.unit=unit;m.detail=note;
        if(invalidImportedNav&&!Arrays.asList("StartBalance","EndBalance","ProfitLoss","MaxDrawdown","MaxDrawdownPercentage","MaxDrawdownDuration").contains(source)){
            m.status="not_applicable";m.display="N/A";m.detail+=" Return statistics need portfolio values above zero throughout. Correct the data or choose another period.";metrics.add(m);return;
        }
        try {
            double v=calc.getAsDouble();
            m.status=Double.isFinite(v)?"ok":"undefined";
            m.value=Double.isFinite(v)?v:null;
            m.display=Double.isNaN(v)?"N/A":v==Double.POSITIVE_INFINITY?"+Infinity":v==Double.NEGATIVE_INFINITY?"-Infinity":Double.toString(v);
            if(!Double.isFinite(v)) m.detail+=" No value for this period: too few samples, no losing observations, zero variance or a zero denominator.";
        } catch(RuntimeException ex) {
            m.status="unavailable";m.display="N/A";m.detail+=" The library could not calculate this measure.";
            System.err.println("Measure unavailable: "+source+" / "+label+" / "+ex.getClass().getSimpleName());
        }
        metrics.add(m);
    }
    private void unavailable(String group,String label,String source,String reason) {
        Metric m=new Metric();m.group=group;m.label=label;m.sourceClass=source;m.status="not_applicable";m.display="N/A";m.detail=reason; m.unit="—";metrics.add(m);
    }
}
