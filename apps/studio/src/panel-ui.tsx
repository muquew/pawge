import { useId, useState, type JSX, type ReactNode } from 'react';

/** 面板里的一段：可以收起的小标题 + 内容（默认展开） */
export function Section({ title, aside, children, className }: { readonly title: string; readonly aside?: ReactNode; readonly children: ReactNode; readonly className?: string }): JSX.Element {
  const [open, setOpen] = useState(true);
  const body = useId();
  return (
    <section className={className === undefined ? 'sp-section' : `sp-section ${className}`} data-open={open}>
      <header className="sp-section-head">
        <h3>
          <button type="button" className="sp-fold" aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)}>
            <svg viewBox="0 0 10 10" aria-hidden="true">
              <path d="M3 2l3.5 3L3 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {title}
          </button>
        </h3>
        {aside}
      </header>
      <div className="sp-section-body" id={body} hidden={!open}>
        {children}
      </div>
    </section>
  );
}

/** 一行开关：文字在左，拨杆在右 */
export function Toggle({ checked, onChange, children, id }: { readonly checked: boolean; readonly onChange: (v: boolean) => void; readonly children: ReactNode; readonly id?: string }): JSX.Element {
  return (
    <label className="sp-toggle">
      <span>{children}</span>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
