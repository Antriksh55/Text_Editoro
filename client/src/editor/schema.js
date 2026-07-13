import { Schema } from 'prosemirror-model';
import { nodes as basicNodes, marks as basicMarks } from 'prosemirror-schema-basic';

// Add list nodes manually (avoids addListNodes version incompatibility)
const nodesWithLists = {
  ...basicNodes,
  ordered_list: {
    attrs: { order: { default: 1 } },
    parseDOM: [{ tag: 'ol', getAttrs: dom => ({ order: dom.hasAttribute('start') ? +dom.getAttribute('start') : 1 }) }],
    toDOM: node => node.attrs.order === 1 ? ['ol', 0] : ['ol', { start: node.attrs.order }, 0],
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
};

// Add user_color mark for per-user colored text
const marksWithColor = {
  ...basicMarks,
  user_color: {
    attrs: { color: { default: '#1a1814' } },
    parseDOM: [{
      tag: 'span[data-user-color]',
      getAttrs: dom => ({ color: dom.getAttribute('data-user-color') }),
    }],
    toDOM: mark => ['span', { 'data-user-color': mark.attrs.color, style: `color: ${mark.attrs.color}` }, 0],
  },
};

export const schema = new Schema({
  nodes: nodesWithLists,
  marks: marksWithColor,
});
