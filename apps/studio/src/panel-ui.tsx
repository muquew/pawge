import type { JSX, ReactNode } from 'react';

/** 面板里的一段：小标题 + 内容 */
export function Section({ title, aside, children, className }: { readonly title: string; readonly aside?: ReactNode; readonly children: ReactNode; readonly className?: string }): JSX.Element {
  return (
    <section className={className === undefined ? 'sp-section' : `sp-section ${className}`}>
      <header className="sp-section-head">
        <h3>{title}</h3>
        {aside}
      </header>
      {children}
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

