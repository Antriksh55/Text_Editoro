/**
 * Formatting toolbar — bold, italic, headings, lists, blockquote.
 * Operates by dispatching ProseMirror commands via keyboard events
 * (since we don't hold a view ref here, we use Mod-key shortcuts via the editor).
 * For the toolbar buttons we use execCommand-style approach via document.execCommand
 * fallback — instead, we emit custom events the Editor picks up.
 */
import React from 'react';

function Btn({ title, shortcut, children, onClick, active }) {
  return (
    <button
      className={`toolbar-btn${active ? ' active' : ''}`}
      title={shortcut ? `${title} (${shortcut})` : title}
      onMouseDown={(e) => {
        e.preventDefault(); // prevent editor blur
        onClick?.();
      }}
      aria-label={title}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}

function Sep() {
  return <span className="toolbar-sep" aria-hidden="true" />;
}

export default function Toolbar({ onCommand }) {
  const cmd = (name) => () => onCommand?.(name);

  return (
    <div className="editor-toolbar" role="toolbar" aria-label="Formatting options">
      <Btn title="Bold" shortcut="Ctrl+B" onClick={cmd('bold')}>
        <strong>B</strong>
      </Btn>
      <Btn title="Italic" shortcut="Ctrl+I" onClick={cmd('italic')}>
        <em>I</em>
      </Btn>
      <Btn title="Code" shortcut="Ctrl+`" onClick={cmd('code')}>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>`</span>
      </Btn>

      <Sep />

      <Btn title="Heading 1" onClick={cmd('h1')}>
        H1
      </Btn>
      <Btn title="Heading 2" onClick={cmd('h2')}>
        H2
      </Btn>
      <Btn title="Heading 3" onClick={cmd('h3')}>
        H3
      </Btn>

      <Sep />

      <Btn title="Bullet list" onClick={cmd('bullet_list')}>
        ≡
      </Btn>
      <Btn title="Numbered list" onClick={cmd('ordered_list')}>
        1.
      </Btn>
      <Btn title="Blockquote" onClick={cmd('blockquote')}>
        "
      </Btn>

      <Sep />

      <Btn title="Undo" shortcut="Ctrl+Z" onClick={cmd('undo')}>
        ↩
      </Btn>
      <Btn title="Redo" shortcut="Ctrl+Y" onClick={cmd('redo')}>
        ↪
      </Btn>
    </div>
  );
}
