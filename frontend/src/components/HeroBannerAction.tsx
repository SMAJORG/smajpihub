import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
export default function HeroBannerAction({ to, children, style, className, ariaLabel }: { to: string; children: ReactNode; style?: CSSProperties; className?: string; ariaLabel?: string }) {
  if (!to) return null;
  return /^https:\/\//i.test(to) ? (
    <a href={to} target="_blank" rel="noopener noreferrer" style={style} className={className} aria-label={ariaLabel}>
      {children}
    </a>
  ) : (
    <Link to={to} style={style} className={className} aria-label={ariaLabel}>{children}</Link>
  );
}
