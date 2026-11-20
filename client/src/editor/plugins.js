import { keymap } from 'prosemirror-keymap';
import {
  baseKeymap, toggleMark, chainCommands,
  newlineInCode, createParagraphNear, liftEmptyBlock, splitBlock,
} from 'prosemirror-commands';
import { wrapInList, splitListItem, liftListItem, sinkListItem } from 'prosemirror-schema-list';
import { inputRules, wrappingInputRule, textblockTypeInputRule } from 'prosemirror-inputrules';
import { schema } from './schema.js';

function buildInputRules() {
  const rules = [];
  if (schema.nodes.heading)
    rules.push(textblockTypeInputRule(
      /^(#{1,3})\s$/,
      schema.nodes.heading,
      m => ({ level: m[1].length }),
    ));
  if (schema.nodes.blockquote)
    rules.push(wrappingInputRule(/^\s*>\s$/, schema.nodes.blockquote));
  if (schema.nodes.bullet_list)
    rules.push(wrappingInputRule(/^\s*([-*])\s$/, schema.nodes.bullet_list));
  if (schema.nodes.ordered_list)
    rules.push(wrappingInputRule(
      /^(\d+)\.\s$/,
      schema.nodes.ordered_list,
      m => ({ order: +m[1] }),
    ));
  return inputRules({ rules });
}

// Safe splitListItem — only fires when cursor is inside a list_item
function safeSplitListItem(nodeType) {
  return (state, dispatch, view) => {
    const { $from } = state.selection;
    for (let d = $from.depth; d > 0; d--) {
      if ($from.node(d).type === nodeType) {
        return splitListItem(nodeType)(state, dispatch, view);
      }
    }
    return false;
  };
}

function buildKeymap() {
  // Enter chain — standard ProseMirror behaviour for all block types.
  // NO custom fallback: the fallback that was here previously inserted
  // at the wrong position after the first Enter and broke every subsequent one.
  // splitBlock handles paragraphs, headings, blockquotes correctly on its own.
  const enterChain = chainCommands(
    newlineInCode,
    schema.nodes.list_item ? safeSplitListItem(schema.nodes.list_item) : () => false,
    createParagraphNear,
    liftEmptyBlock,
    splitBlock,
  );

  const keys = {
    ...baseKeymap,
    'Enter':       enterChain,
    'Shift-Enter': chainCommands(newlineInCode, createParagraphNear, liftEmptyBlock, splitBlock),
    'Mod-b': toggleMark(schema.marks.strong),
    'Mod-i': toggleMark(schema.marks.em),
    'Mod-`': toggleMark(schema.marks.code),
  };

  if (schema.nodes.bullet_list)
    keys['Mod-Shift-8'] = wrapInList(schema.nodes.bullet_list);
  if (schema.nodes.ordered_list)
    keys['Mod-Shift-9'] = wrapInList(schema.nodes.ordered_list);
  if (schema.nodes.list_item) {
    keys['Mod-['] = liftListItem(schema.nodes.list_item);
    keys['Mod-]'] = sinkListItem(schema.nodes.list_item);
  }

  return keymap(keys);
}

export function buildPlugins() {
  return [buildInputRules(), buildKeymap()];
}
