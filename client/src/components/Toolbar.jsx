import React from 'react';

function Btn({ title, shortcut, children, onClick, active }) {
  return (
    <button
      className={`toolbar-btn${active ? ' active' : ''}`}
      title={shortcut ? `${title} (${shortcut})` : title}
      onMouseDown={(e) => { e.preventDefault(); onClick?.(); }}
      aria-label={title}
      aria-pressed={!!active}
    >
      {children}
    </button>
  );
}

function Sep() { return <span className="toolbar-sep" aria-hidden="true" />; }

export default function Toolbar({ onCommand, activeFormats = new Set() }) {
  const cmd = (name) => () => onCommand?.(name);
  const is  = (name) => activeFormats.has(name);

  return (
    <div className="editor-toolbar" role="toolbar" aria-label="Formatting options">
      <Btn title="Bold"   shortcut="Ctrl+B" active={is('strong')} onClick={cmd('bold')}>
        <strong>B</strong>
      </Btn>
      <Btn title="Italic" shortcut="Ctrl+I" active={is('em')} onClick={cmd('italic')}>
        <em>I</em>
      </Btn>
      <Btn title="Inline code" shortcut="Ctrl+`" active={is('code')} onClick={cmd('code')}>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>`</span>
      </Btn>

      <Sep />

      <Btn title="Heading 1" active={is('h1')} onClick={cmd('h1')}>H1</Btn>
      <Btn title="Heading 2" active={is('h2')} onClick={cmd('h2')}>H2</Btn>
      <Btn title="Heading 3" active={is('h3')} onClick={cmd('h3')}>H3</Btn>

      <Sep />

      <Btn title="Bullet list"   active={is('bullet_list')}  onClick={cmd('bullet_list')}>≡</Btn>
      <Btn title="Numbered list" active={is('ordered_list')} onClick={cmd('ordered_list')}>1.</Btn>
      <Btn title="Blockquote"    active={is('blockquote')}   onClick={cmd('blockquote')}>"</Btn>

      <Sep />

      <Btn title="Undo" shortcut="Ctrl+Z" onClick={cmd('undo')}>↩</Btn>
      <Btn title="Redo" shortcut="Ctrl+Y" onClick={cmd('redo')}>↪</Btn>

      <Sep />

      <Btn title="Export as Markdown" onClick={cmd('export_md')}>↓md</Btn>
    </div>
  );
}
