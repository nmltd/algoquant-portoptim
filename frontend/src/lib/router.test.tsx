import {fireEvent, render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import {Link, useLocation} from './router';

function Probe() {
  const {path, visit} = useLocation();
  return <p>{path} · {visit}</p>;
}

describe('Link', () => {
  it('navigates in the app without a page load and updates listeners', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<><Link href="/markowitz/basic">Open</Link><Probe/></>);
    expect(screen.getByText('/ · 0')).toBeTruthy();
    const click = new MouseEvent('click', {bubbles: true, cancelable: true, button: 0});
    screen.getByText('Open').dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(window.location.pathname).toBe('/markowitz/basic');
    expect(await screen.findByText('/markowitz/basic · 1')).toBeTruthy();
  });

  it('leaves modified clicks and other sites to the browser', () => {
    render(<><Link href="/markowitz/basic">Here</Link><Link href="https://nmfin.tech">Away</Link></>);
    const newTab = new MouseEvent('click', {bubbles: true, cancelable: true, button: 0, metaKey: true});
    screen.getByText('Here').dispatchEvent(newTab);
    expect(newTab.defaultPrevented).toBe(false);
    const away = new MouseEvent('click', {bubbles: true, cancelable: true, button: 0});
    away.preventDefault = vi.fn();
    fireEvent(screen.getByText('Away'), away);
    expect(away.preventDefault).not.toHaveBeenCalled();
  });
});
