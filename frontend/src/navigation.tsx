import { useSyncExternalStore, type ComponentPropsWithoutRef } from "react";

const navigationEvent = "cofate:navigate";

function subscribe(listener: () => void) {
  window.addEventListener("popstate", listener);
  window.addEventListener(navigationEvent, listener);
  return () => {
    window.removeEventListener("popstate", listener);
    window.removeEventListener(navigationEvent, listener);
  };
}

const current = () => window.location.pathname + window.location.search;

export function useAppLocation() {
  return useSyncExternalStore(subscribe, current);
}

export function navigateTo(path: string) {
  if (current() === path) return;
  window.history.pushState(null, "", path);
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event(navigationEvent));
}

export function AppLink({
  href,
  onClick,
  ...props
}: ComponentPropsWithoutRef<"a"> & { href: string }) {
  return <a {...props} href={href} onClick={(event) => {
    onClick?.(event);
    if (
      event.defaultPrevented || event.button !== 0 || event.ctrlKey ||
      event.metaKey || event.shiftKey || event.altKey ||
      props.download !== undefined || (props.target && props.target !== "_self")
    ) return;
    event.preventDefault();
    navigateTo(href);
  }} />;
}
