import {useRef, useState, type KeyboardEvent, type ReactNode} from 'react';
import {Icon, type IconName} from './Icon';

export interface Tab {
  id: string;
  label: ReactNode;
  icon?: IconName;
  content: ReactNode;
}

interface Props {
  /** Accessible name of the tab list. */
  label: string;
  tabs: Tab[];
  /** Prefix for element IDs, unique on the page. */
  idPrefix: string;
}

/**
 * Tabs following the WAI-ARIA tabs pattern: arrow keys, Home and End move between tabs. Every panel stays
 * mounted, so a chart's zoom or a search survives switching tabs, and print styles can show all panels.
 */
export function Tabs({label, tabs, idPrefix}: Props) {
  const [selected, setSelected] = useState(tabs[0].id);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const tabId = (id: string) => idPrefix + '-tab-' + id;
  const panelId = (id: string) => idPrefix + '-panel-' + id;

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const last = tabs.length - 1;
    const next = {ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setSelected(tabs[next].id);
    buttons.current[next]?.focus();
  };

  return <div className="tabs">
    <div className="tab-list" role="tablist" aria-label={label}>
      {tabs.map((tab, i) => <button key={tab.id} ref={node => { buttons.current[i] = node; }} type="button" role="tab"
        id={tabId(tab.id)} aria-controls={panelId(tab.id)} aria-selected={selected === tab.id}
        tabIndex={selected === tab.id ? 0 : -1} onClick={() => setSelected(tab.id)} onKeyDown={event => onKeyDown(event, i)}>
        {tab.icon && <Icon name={tab.icon}/>}<span>{tab.label}</span>
      </button>)}
    </div>
    {tabs.map(tab => <div key={tab.id} className="tab-panel" role="tabpanel" id={panelId(tab.id)}
      aria-labelledby={tabId(tab.id)} hidden={selected !== tab.id}>
      {tab.content}
    </div>)}
  </div>;
}
