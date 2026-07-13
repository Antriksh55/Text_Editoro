import { keymap } from 'prosemirror-keymap';
import { baseKeymap, toggleMark } from 'prosemirror-commands';
import { wrapInList, splitListItem, liftListItem, sinkListItem } from 'prosemirror-schema-list';
import { inputRules, wrappingInputRule, textblockTypeInputRule } from 'prosemirror-inputrules';
import { schema } from './schema.js';

// NOTE: No history() plugin here — yUndoPlugin() in Editor.jsx handles undo/redo.
// Including both causes conflicts and broken Ctrl+Z behaviour.

function buildInputRules() {
  const rules = [];

  if (schema.nodes.heading) {
    rules.push(
      textblockTypeInputRule(/^(#{1,3})\s$/, schema.nodes.heading, (match) => ({
        level: match[1].length,
      })),
    );
  }
  if (schema.nodes.blockquote) {
    rules.push(wrappingInputRule(/^\s*>\s$/, schema.nodes.blockquote));
  }
  if (schema.nodes.bullet_list) {
    rules.push(wrappingInputRule(/^\s*([-*])\s$/, schema.nodes.bullet_list));
  }
  if (schema.nodes.ordered_list) {
    rules.push(
      wrappingInputRule(/^(\d+)\.\s$/, schema.nodes.ordered_list, (match) => ({
        order: +match[1],
      })),
    );
  }

  return inputRules({ rules });
}

function buildKeymap() {
  const keys = {
    ...baseKeymap,
    'Mod-b': toggleMark(schema.marks.strong),
    'Mod-i': toggleMark(schema.marks.em),
    'Mod-`': toggleMark(schema.marks.code),
  };

  if (schema.nodes.bullet_list)  keys['Mod-Shift-8'] = wrapInList(schema.nodes.bullet_list);
  if (schema.nodes.ordered_list) keys['Mod-Shift-9'] = wrapInList(schema.nodes.ordered_list);
  if (schema.nodes.list_item) {
    keys['Enter']  = splitListItem(schema.nodes.list_item);
    keys['Mod-[']  = liftListItem(schema.nodes.list_item);
    keys['Mod-]']  = sinkListItem(schema.nodes.list_item);
  }

  return keymap(keys);
}

// Called with no arguments — undo/redo are handled by yUndoPlugin
export function buildPlugins() {
  return [
    buildInputRules(),
    buildKeymap(),
  ];
}
