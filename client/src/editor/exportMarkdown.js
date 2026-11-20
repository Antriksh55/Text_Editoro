/**
 * exportMarkdown — converts a ProseMirror doc node to a Markdown string.
 * Handles: headings, paragraphs, bold, italic, code, blockquote, bullet/ordered lists.
 * No external deps — keeps the bundle lean.
 */

function nodeToMarkdown(node) {
  if (!node) return '';

  switch (node.type.name) {
    case 'doc':
      return node.content.content.map(nodeToMarkdown).join('\n');

    case 'paragraph': {
      const text = inlineToMarkdown(node);
      return text ? text + '\n' : '';
    }

    case 'heading': {
      const level = node.attrs.level ?? 1;
      const prefix = '#'.repeat(level);
      return `${prefix} ${inlineToMarkdown(node)}\n`;
    }

    case 'blockquote': {
      const inner = node.content.content.map(nodeToMarkdown).join('\n');
      return inner.split('\n').map(l => `> ${l}`).join('\n') + '\n';
    }

    case 'bullet_list': {
      return node.content.content.map((item) => {
        const text = item.content.content.map(nodeToMarkdown).join('').trim();
        return `- ${text}`;
      }).join('\n') + '\n';
    }

    case 'ordered_list': {
      return node.content.content.map((item, i) => {
        const text = item.content.content.map(nodeToMarkdown).join('').trim();
        return `${i + 1}. ${text}`;
      }).join('\n') + '\n';
    }

    case 'code_block': {
      const code = node.content.content.map(n => n.text ?? '').join('');
      return `\`\`\`\n${code}\n\`\`\`\n`;
    }

    case 'horizontal_rule':
      return '---\n';

    default:
      return inlineToMarkdown(node) + '\n';
  }
}

function inlineToMarkdown(node) {
  if (!node.content?.content) return node.text ?? '';
  return node.content.content.map(child => {
    let text = child.text ?? '';
    if (!text) return '';
    const marks = child.marks ?? [];
    for (const mark of marks) {
      switch (mark.type.name) {
        case 'strong': text = `**${text}**`; break;
        case 'em':     text = `*${text}*`;   break;
        case 'code':   text = `\`${text}\``; break;
        case 'link':   text = `[${text}](${mark.attrs.href})`; break;
      }
    }
    return text;
  }).join('');
}

/**
 * Export the current ProseMirror EditorView content as a downloaded .md file.
 * @param {import('prosemirror-view').EditorView} view
 * @param {string} filename
 */
export function downloadMarkdown(view, filename = 'document') {
  const md = nodeToMarkdown(view.state.doc);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename.replace(/[^a-z0-9_\-]/gi, '_')}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
