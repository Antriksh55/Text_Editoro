import React, { useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { ySyncPlugin, yCursorPlugin, yUndoPlugin } from 'y-prosemirror';
import { undo as yUndo, redo as yRedo } from 'y-prosemirror';
import { toggleMark, setBlockType, wrapIn } from 'prosemirror-commands';
import { wrapInList } from 'prosemirror-schema-list';
import { schema } from './schema.js';
import { buildPlugins } from './plugins.js';

const Editor = forwardRef(function Editor({ yXmlFragment, awareness, readOnly }, ref) {
  const mountRef = useRef(null);
  const viewRef  = useRef(null);

  useImperativeHandle(ref, () => ({
    execCommand(cmd) {
      const view = viewRef.current;
      if (!view) return;
      const { state, dispatch } = view;

      // undo/redo use y-prosemirror's own functions applied to the view
      if (cmd === 'undo') { yUndo(state); view.focus(); return; }
      if (cmd === 'redo') { yRedo(state); view.focus(); return; }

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

    if (viewRef.current) {
      viewRef.current.destroy();
      viewRef.current = null;
    }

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
        ySyncPlugin(yXmlFragment),
        yCursorPlugin(awareness, { cursorBuilder }),
        yUndoPlugin(),
        ...buildPlugins(),
      ],
    });

    const view = new EditorView(mountRef.current, {
      state,
      editable: () => !readOnly,
    });

    viewRef.current = view;
    view.focus();

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [yXmlFragment, awareness, readOnly]);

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
