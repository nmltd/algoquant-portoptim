import {useEffect, type ReactNode} from 'react';
import {Icon, type IconName} from './Icon';

export const DOCS_URL = 'https://nmltd.github.io/algoquant-portoptim/';

interface Props {
  title: string;
  guide: {href: string; label: string};
  children: ReactNode;
}

export function Layout({title, guide, children}: Props) {
  useEffect(() => { document.title = title; }, [title]);
  return <>
    <header className="site-header">
      <div className="header-inner">
        <a className="brand" href="https://nmfin.tech">NM<span>FINTECH</span></a>
        <a className="product" href="https://portoptim.nmfin.tech/">PORTFOLIO LAB</a>
        <a className="guide" href={guide.href}><Icon name="book"/>{guide.label}</a>
      </div>
    </header>
    <main>{children}</main>
    <footer>NM FinTech <span>·</span> Powered by AlgoQuant</footer>
  </>;
}

interface PageHeaderProps {
  icon: IconName;
  title: string;
  tag: string;
  children: ReactNode;
  /** Shown above the title, such as a link back. */
  before?: ReactNode;
  /** Shown on the right, such as status chips. */
  aside?: ReactNode;
}

/** The card at the top of each page: icon, title, tag and a one-line description. */
export function PageHeader({icon, title, tag, children, before, aside}: PageHeaderProps) {
  return <section className="page-head card">
    <div className="page-head-main">
      <span className="page-icon"><Icon name={icon}/></span>
      <div>
        {before}
        <div className="page-title"><h1>{title}</h1><span className="tag">{tag}</span></div>
        <p>{children}</p>
      </div>
    </div>
    {aside && <div className="page-head-aside">{aside}</div>}
  </section>;
}

export function Disclaimer() {
  return <section className="disclaimer" aria-labelledby="disclaimer-heading">
    <h2 id="disclaimer-heading">Educational use only</h2>
    <p>This site, its tools and their results are provided for educational purposes only. We make no guarantees about the
      correctness, accuracy, or usefulness of the results in any circumstances. NM FinTech and its affiliates are not liable
      for losses or damages arising from use of the tools or reliance on their results. Nothing on this site constitutes an
      offer to sell, a solicitation to buy, or a recommendation regarding any security or financial product.</p>
  </section>;
}
