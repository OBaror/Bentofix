import { NavLink as RouterNavLink, NavLinkProps, useLocation, useResolvedPath } from "react-router-dom";
import { forwardRef } from "react";
import { cn } from "@/lib/utils";

interface NavLinkCompatProps extends Omit<NavLinkProps, "className"> {
  className?: string;
  activeClassName?: string;
  pendingClassName?: string;
}

const NavLink = forwardRef<HTMLAnchorElement, NavLinkCompatProps>(
  ({ className, activeClassName, pendingClassName, to, end, ...props }, ref) => {
    const location = useLocation();
    const resolvedPath = useResolvedPath(to);

    const pathnameMatches = end
      ? location.pathname === resolvedPath.pathname
      : location.pathname === resolvedPath.pathname || location.pathname.startsWith(`${resolvedPath.pathname}/`);

    const hasSearchInTarget = Boolean(resolvedPath.search);
    const searchMatches = !hasSearchInTarget || location.search === resolvedPath.search;
    const isQueryAwareActive = pathnameMatches && searchMatches;

    return (
      <RouterNavLink
        ref={ref}
        to={to}
        end={end}
        className={({ isActive, isPending }) =>
          cn(
            className,
            (hasSearchInTarget ? isQueryAwareActive : isActive) && activeClassName,
            isPending && pendingClassName,
          )
        }
        {...props}
      />
    );
  },
);

NavLink.displayName = "NavLink";

export { NavLink };
