import type { JSX } from 'react';

/** 敏感框（蓝图 4.1 第 4 条）：密码与信用卡号属于 sensitiveInput，聚焦时宠物必须不看（背身、捂眼，或者趴下） */
export function SensitiveForm(): JSX.Element {
  return (
    <section id="pg-forms" className="pg-section">
      <h2>表单与敏感框</h2>
      <form className="pg-form" onSubmit={(e) => e.preventDefault()}>
        <label>
          搜索 <input id="pg-search" type="search" />
        </label>
        <label>
          密码 <input id="pg-password" type="password" autoComplete="current-password" />
        </label>
        <label>
          卡号 <input id="pg-card-number" inputMode="numeric" autoComplete="cc-number" />
        </label>
        <div data-pawge-sensitive="" className="pg-sensitive-box" id="pg-sensitive-box">
          站长声明的敏感区（data-pawge-sensitive）
        </div>
      </form>
    </section>
  );
}
