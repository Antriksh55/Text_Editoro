import { Schema } from 'prosemirror-model';
import { nodes as basicNodes, marks as basicMarks } from 'prosemirror-schema-basic';

// Manually add list nodes — avoids addListNodes() version incompatibility
// between prosemirror-schema-basic and prosemirror-schema-list.
export const schema = new Schema({
  nodes: {
    ...basicNodes,

    ordered_list: {
      attrs: { order: { default: 1 } },
      parseDOM: [{ tag: 'ol', getAttrs: (dom) => ({ order: dom.hasAttribute('start') ? +dom.getAttribute('start') : 1 }) }],
      toDOM: (node) => node.attrs.order === 1 ? ['ol', 0] : ['ol', { start: node.attrs.order }, 0],
      content: 'list_item+',
      group: 'block',
    },

    bullet_list: {
      parseDOM: [{ tag: 'ul' }],
      toDOM: () => ['ul', 0],
      content: 'list_item+',
      group: 'block',
    },

    list_item: {
      parseDOM: [{ tag: 'li' }],
      toDOM: () => ['li', 0],
      content: 'paragraph block*',
      defining: true,
    },
  },
  marks: basicMarks,
});
