import { type ReactNode, ViewTransition } from "react";

/**
 * Wrap each page's content so <Link transitionTypes={["page-forward"]}> and
 * ["page-back"] navigations animate (see the ::view-transition rules in
 * globals.css). Untyped transitions do nothing.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition
      enter={{ "page-forward": "page-forward", "page-back": "page-back", default: "none" }}
      exit={{ "page-forward": "page-forward", "page-back": "page-back", default: "none" }}
      default="none"
    >
      {children}
    </ViewTransition>
  );
}
