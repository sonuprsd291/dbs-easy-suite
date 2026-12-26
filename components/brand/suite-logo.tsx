/* eslint-disable @next/next/no-img-element */
/** The DBS Easy Business Suite logo (public/brand). Light and dark versions follow the theme unless `dark` is set. */
export function SuiteLogo({ className = "", dark = false }: { className?: string; dark?: boolean }) {
  if (dark) return <img src="/brand/suite-logo-dark.svg" alt="DBS Easy Business Suite" className={className} />;
  return (
    <>
      <img src="/brand/suite-logo.svg" alt="DBS Easy Business Suite" className={`dark:hidden ${className}`} />
      <img src="/brand/suite-logo-dark.svg" alt="DBS Easy Business Suite" className={`hidden dark:block ${className}`} />
    </>
  );
}

/** Just the D mark. `dark`: lighter shades for dark backgrounds (the sidebar). */
export function SuiteMark({ className = "", dark = false }: { className?: string; dark?: boolean }) {
  return <img src={dark ? "/brand/suite-mark-dark.svg" : "/brand/suite-mark.svg"} alt="" aria-hidden="true" className={className} />;
}

/** True when the workspace still uses the suite's own name, so its name isn't shown twice next to the logo. */
export const isSuiteName = (name: string) => /^dbs\s*easy(\s*business\s*suite)?$/i.test(name.trim());
