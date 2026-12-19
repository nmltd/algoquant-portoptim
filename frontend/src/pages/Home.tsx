import {DOCS_URL, Disclaimer, Layout} from '../components/Layout';
import {Icon, type IconName} from '../components/Icon';
import {Link} from '../lib/router';

interface Optimizer {
  name: string;
  description: string;
  href: string;
  tutorial: string;
  tags: string[];
  icon: IconName;
}

// Add an entry here when a new optimizer page is added to routes.tsx.
const families: {id: string; name: string; optimizers: Optimizer[]}[] = [{
  id: 'markowitz', name: 'Markowitz', optimizers: [{
    name: 'Basic Markowitz',
    description: 'Long-only mean–variance weights, tested out of sample against an equal-weight portfolio.',
    href: '/markowitz/basic',
    tutorial: DOCS_URL + 'markowitz.html',
    tags: ['Mean–variance', 'Stocks, crypto or your own file'],
    icon: 'frontier'
  }, {
    name: 'Running Markowitz',
    description: 'Mean–variance weights refitted on a rolling window at each rebalance date, tested against an equal-weight portfolio.',
    href: '/markowitz/running',
    tutorial: DOCS_URL + 'running.html',
    tags: ['Rolling window', 'Stocks, crypto or your own file'],
    icon: 'rolling'
  }, {
    name: 'SOCP Markowitz',
    description: 'Mean–variance weights under your own position, sector and exposure limits, tested against an equal-weight portfolio.',
    href: '/markowitz/socp',
    tutorial: DOCS_URL + 'socp.html',
    tags: ['Constraints', 'Stocks, crypto or your own file'],
    icon: 'cone'
  }]
}];

const steps: {icon: IconName; title: string; text: string}[] = [
  {icon: 'database', title: 'Choose data', text: 'Yahoo Finance, Coinbase, or your own CSV or Excel file.'},
  {icon: 'allocation', title: 'Fit weights', text: 'The optimizer learns an allocation from the earlier prices.'},
  {icon: 'performance', title: 'Test out of sample', text: 'Weights are tested on later prices against equal weight.'}
];

export function Home() {
  return <Layout title="Portfolio Optimizers · NM FinTech" guide={{href: DOCS_URL, label: 'Documentation'}}>
    <section className="hero">
      <span className="tag">Portfolio Lab</span>
      <h1>Portfolio Optimizers</h1>
      <p>Build a portfolio, test it out of sample, and compare it with a benchmark.</p>
    </section>
    <ol className="steps">
      {steps.map((step, i) => <li key={step.title} className="card step">
        <span className="step-icon"><Icon name={step.icon}/></span>
        <div><p className="step-number">Step {i + 1}</p><h2>{step.title}</h2><p>{step.text}</p></div>
      </li>)}
    </ol>
    {families.map(family => <section key={family.id} className="optimizer-family" aria-labelledby={family.id}>
      <h2 id={family.id} className="section-label">{family.name}</h2>
      <ul className="optimizer-list">
        {family.optimizers.map(optimizer => <li key={optimizer.href} className="card optimizer">
          <span className="page-icon"><Icon name={optimizer.icon}/></span>
          <div>
            <h3>{optimizer.name}</h3>
            <p>{optimizer.description}</p>
            <ul className="tags">{optimizer.tags.map(tag => <li key={tag} className="tag subtle">{tag}</li>)}</ul>
            <div className="optimizer-actions">
              <Link className="btn primary" href={optimizer.href}>Open optimizer<Icon name="arrowRight"/></Link>
              <a className="btn" href={optimizer.tutorial}><Icon name="book"/>Read tutorial</a>
            </div>
          </div>
        </li>)}
      </ul>
    </section>)}
    <Disclaimer/>
  </Layout>;
}
