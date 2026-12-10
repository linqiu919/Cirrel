import { createLowlight } from 'lowlight';
import { toText } from 'hast-util-to-text';
import { visit } from 'unist-util-visit';
import type { Element, ElementContent, Root } from 'hast';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

const lowlight = createLowlight({
  bash,
  css,
  diff,
  go,
  java,
  javascript,
  json,
  python,
  rust,
  sql,
  typescript,
  xml,
  yaml,
});

lowlight.registerAlias({
  bash: ['sh', 'shell', 'zsh'],
  javascript: ['js', 'jsx', 'mjs', 'cjs'],
  typescript: ['ts', 'tsx', 'mts', 'cts'],
  python: ['py'],
  xml: ['html', 'xhtml', 'svg'],
  yaml: ['yml'],
  rust: ['rs'],
  go: ['golang'],
});

function extractCodeLanguage(node: Element): string | null {
  const classes = node.properties?.className;
  if (!Array.isArray(classes)) return null;
  for (const item of classes) {
    const val = String(item);
    if (val === 'no-highlight' || val === 'nohighlight') return null;
    if (val.startsWith('language-')) return val.slice('language-'.length).toLowerCase();
    if (val.startsWith('lang-')) return val.slice('lang-'.length).toLowerCase();
  }
  return null;
}

/**
 * Lightweight rehype syntax highlighter registering only 13 high-frequency languages
 * (instead of lowlight's 37-language `common` bundle) with auto-detect disabled for
 * smooth streaming performance.
 */
export function rehypeLiteHighlight() {
  return (tree: Root) => {
    visit(tree, 'element', (node, _index, parent) => {
      if (
        node.tagName !== 'code' ||
        !parent ||
        parent.type !== 'element' ||
        parent.tagName !== 'pre'
      ) {
        return;
      }

      const lang = extractCodeLanguage(node);
      if (!lang || !lowlight.registered(lang)) return;

      const text = toText(node, { whitespace: 'pre' });
      if (!text) return;

      try {
        const result = lowlight.highlight(lang, text, { prefix: 'hljs-' });
        const existing = Array.isArray(node.properties?.className)
          ? [...node.properties.className]
          : [];
        if (!existing.includes('hljs')) existing.unshift('hljs');
        node.properties = { ...node.properties, className: existing };
        node.children = result.children as ElementContent[];
      } catch {
        // Leave code block unhighlighted if grammar throws on partial streaming input
      }
    });
  };
}
