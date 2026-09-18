import type { ReactNode } from "react";

/**
 * The one card surface the whole product uses: a mono uppercase label, an
 * optional right-hand meta readout, and a body. Using the same chrome
 * everywhere is what makes a dense grid of charts read as a single instrument
 * instead of a pile of unrelated boxes.
 */
export default function Panel({
  label,
  meta,
  children,
  className = "",
  bodyClassName = "p-4",
  id,
}: {
  label: string;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section className={`panel ${className}`} id={id}>
      <header className="panel-head">
        <h2 className="panel-label">{label}</h2>
        {meta != null && <span className="panel-meta">{meta}</span>}
      </header>
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}
