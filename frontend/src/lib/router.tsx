import {useEffect, useState, type AnchorHTMLAttributes, type MouseEvent} from 'react';

// A minimal client-side router: in-app links change the URL without reloading the page. The Java server
// serves index.html for every page path, so a reload or a pasted URL lands on the same page.

const NAVIGATE = 'portoptim:navigate';

export function navigate(href: string) {
  window.history.pushState(null, '', href);
  window.dispatchEvent(new Event(NAVIGATE));
  window.scrollTo(0, 0);
}

/**
 * The current path, plus a counter that changes on every navigation. Keying the page by the counter gives it
 * fresh state each time, as a full page load would.
 */
export function useLocation() {
  const [location, setLocation] = useState({path: window.location.pathname, visit: 0});
  useEffect(() => {
    const update = () => setLocation(current => ({path: window.location.pathname, visit: current.visit + 1}));
    window.addEventListener(NAVIGATE, update);
    window.addEventListener('popstate', update);
    return () => {
      window.removeEventListener(NAVIGATE, update);
      window.removeEventListener('popstate', update);
    };
  }, []);
  return location;
}

/** An anchor that navigates in-app for same-origin paths, and behaves normally for new tabs or other sites. */
export function Link({href, onClick, ...rest}: AnchorHTMLAttributes<HTMLAnchorElement> & {href: string}) {
  const click = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const url = new URL(href, window.location.href);
    if (url.origin !== window.location.origin) return;
    event.preventDefault();
    navigate(url.pathname + url.search + url.hash);
  };
  return <a href={href} onClick={click} {...rest}/>;
}
