import React, { useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import { EditorState, Plugin } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { ySyncPlugin, yCursorPlugin, yUndoPlugin, ySyncPluginKey } from 'y-prosemirror';
import { undo as yUndo, redo as yRedo } from 'y-prosemirror';
import { toggleMark, setBlockType, wrapIn } from 'prosemirror-commands';
import { wrapInList } from 'prosemirror-schema-list';
import { schema } from './schema.js';
import { buildPlugins } from './plugins.js';
import { downloadMarkdown } from './exportMarkdown.js';

function getActiveFormats(state) {
  const { from, $from, to, empty } = state.selection;
  const active = new Set();
  if (empty) {
    const stored = state.storedMarks || $from.marks();
    stored.forEach(m => active.add(m.type.name));
  } else {
    if (state.doc.rangeHasMark(from, to, schema.marks.strong)) active.add('strong');
    if (state.doc.rangeHasMark(from, to, schema.marks.em))     active.add('em');
    if (state.doc.rangeHasMark(from, to, schema.marks.code))   active.add('code');
  }
  const node = $from.node();
  if (node) {
    active.add(node.type.name);
    if (node.type.name === 'heading') active.add(`h${node.attrs.level}`);
  }
  return active;
}

// Detect if a transaction originated from a remote Yjs peer (not typed locally).
// Yjs always sets the ySyncPluginKey meta on remote transactions.
// We deliberately do NOT use `addToHistory === false` as the sole check —
// Enter/splitBlock can also produce transactions with addToHistory:false,
// which would cause the color plugin to skip coloring the new paragraph.
function isRemoteTr(tr) {
  try {
    if (tr.getMeta(ySyncPluginKey) != null) return true;
  } catch (_) {}
  return false;
}

// Plugin: applies the current user's color to every character they type locally.
// Remote text already carries the correct color mark from the author's editor
// and is synced via ySyncPlugin — we must NOT overwrite it.
//
// Also ensures the user_color mark is always present in storedMarks so that
// the first character in a new paragraph (after Enter) is immediately colored.
function makeColorPlugin(colorRef) {
  return new Plugin({
    appendTransaction(transactions, _oldState, newState) {
      let changed = false;
      const tr = newState.tr;

      for (const t of transactions) {
        if (!t.docChanged) continue;
        if (isRemoteTr(t)) continue; // skip remote — preserve author's color

        t.steps.forEach((step, i) => {
          t.mapping.maps[i].forEach((_of, _ot, newFrom, newTo) => {
            if (newTo <= newFrom) return; // deletion — no color needed
            const color = colorRef.current;
            if (!color) return;
            tr.addMark(newFrom, newTo, schema.marks.user_color.create({ color }));
            changed = true;
          });
        });
      }

      // Ensure the user's color is always a stored mark so the very first
      // character typed in a new paragraph (or after a block split) is colored.
      const colorMark = schema.marks.user_color.create({ color: colorRef.current });
      const currentStored = newState.storedMarks ?? newState.selection.$from.marks();
      const alreadyStored = currentStored.some(
        m => m.type === schema.marks.user_color && m.attrs.color === colorRef.current,
      );
      if (!alreadyStored) {
        tr.setStoredMarks([
          ...currentStored.filter(m => m.type !== schema.marks.user_color),
          colorMark,
        ]);
        changed = true;
      }

      return changed ? tr : null;
    },
  });
}

const Editor = forwardRef(function Editor(
  { yXmlFragment, awareness, readOnly, userColor, onActiveMarks }, ref,
) {
  const mountRef = useRef(null);
  const viewRef  = useRef(null);
  const colorRef = useRef(userColor || '#1a1814');

  useEffect(() => { colorRef.current = userColor || '#1a1814'; }, [userColor]);

  useImperativeHandle(ref, () => ({
    execCommand(cmd) {
      const view = viewRef.current;
      if (!view) return;
      const { state, dispatch } = view;
      if (cmd === 'undo')      { yUndo(state); view.focus(); return; }
      if (cmd === 'redo')      { yRedo(state); view.focus(); return; }
      if (cmd === 'export_md') { downloadMarkdown(view, 'document'); return; }
      const commands = {
        bold:         toggleMark(schema.marks.strong),
        italic:       toggleMark(schema.marks.em),
        code:         toggleMark(schema.marks.code),
        h1:           setBlockType(schema.nodes.heading, { level: 1 }),
        h2:           setBlockType(schema.nodes.heading, { level: 2 }),
        h3:           setBlockType(schema.nodes.heading, { level: 3 }),
        paragraph:    setBlockType(schema.nodes.paragraph),
        blockquote:   wrapIn(schema.nodes.blockquote),
        bullet_list:  wrapInList(schema.nodes.bullet_list),
        ordered_list: wrapInList(schema.nodes.ordered_list),
      };
      const fn = commands[cmd];
      if (fn) { fn(state, dispatch); view.focus(); }
    },
  }), []);

  useEffect(() => {
    if (!yXmlFragment || !awareness || !mountRef.current) return;
    if (viewRef.current) { viewRef.current.destroy(); viewRef.current = null; }

    const cursorBuilder = (user) => {
      const cursor = document.createElement('span');
      cursor.className = 'remote-cursor';
      cursor.style.borderColor = user?.color ?? '#999';
      const label = document.createElement('span');
      label.className = 'remote-cursor-label';
      label.textContent = user?.displayName ?? 'User';
      label.style.background = user?.color ?? '#999';
      cursor.appendChild(label);
      return cursor;
    };

    const state = EditorState.create({
      schema,
      plugins: [
        // Yjs plugins first — they set up state that the keymap needs
        ySyncPlugin(yXmlFragment),
        yCursorPlugin(awareness, { cursorBuilder }),
        yUndoPlugin(),
        // Our keymap AFTER Yjs plugins: ProseMirror calls handleKeyDown in
        // reverse plugin order (last plugin = highest priority), so placing
        // our keymap last gives it first crack at every key event — including
        // Enter — before any Yjs internal handler can swallow it.
        ...buildPlugins(),
        makeColorPlugin(colorRef),
      ],
    });

    const view = new EditorView(mountRef.current, {
      state,
      editable: () => !readOnly,
      // Do NOT override dispatchTransaction — it breaks the normal ProseMirror
      // key handling pipeline (including Enter). Let ProseMirror handle dispatch
      // internally; we hook into state changes via a plugin instead.
    });

    // Track active formats by observing state updates via a MutationObserver
    // on the editor DOM — simpler and doesn't interfere with key handling.
    const updateFormats = () => {
      if (viewRef.current) onActiveMarks?.(getActiveFormats(viewRef.current.state));
    };
    const observer = new MutationObserver(updateFormats);
    observer.observe(mountRef.current, { childList: true, subtree: true, characterData: true });
    // Also update on selection change
    mountRef.current.addEventListener('keyup',     updateFormats);
    mountRef.current.addEventListener('mouseup',   updateFormats);
    mountRef.current.addEventListener('touchend',  updateFormats);

    viewRef.current = view;
    view.focus();
    onActiveMarks?.(getActiveFormats(state));

    return () => {
      observer.disconnect();
      if (mountRef.current) {
        mountRef.current.removeEventListener('keyup',    updateFormats);
        mountRef.current.removeEventListener('mouseup',  updateFormats);
        mountRef.current.removeEventListener('touchend', updateFormats);
      }
      if (viewRef.current) { viewRef.current.destroy(); viewRef.current = null; }
    };
  }, [yXmlFragment, awareness, readOnly]); // eslint-disable-line

  return (
    <div
      ref={mountRef}
      aria-label="Document editor"
      role="textbox"
      aria-multiline="true"
    />
  );
});

export default Editor;
