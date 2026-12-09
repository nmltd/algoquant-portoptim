import type {ReactNode} from 'react';
import {Icon, type IconName} from './Icon';

interface Props {
  icon: IconName;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Controls shown at the right of the heading. */
  actions?: ReactNode;
  children?: ReactNode;
  id?: string;
  className?: string;
  /** Heading level inside the report, where h2 is the report title. */
  level?: 2 | 3;
  titleId?: string;
  hidden?: boolean;
}

/** A white panel: a heading row with optional subtitle and actions, a divider, then the body. */
export function SectionCard({icon, title, subtitle, actions, children, id, className, level = 3, titleId, hidden}: Props) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return <section id={id} className={'card section' + (className ? ' ' + className : '')} hidden={hidden}>
    <div className="section-head">
      <div className="section-title">
        <Heading id={titleId}><Icon name={icon}/>{title}</Heading>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="section-actions">{actions}</div>}
    </div>
    <div className="section-body">{children}</div>
  </section>;
}
