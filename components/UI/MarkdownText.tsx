import React from 'react';

/**
 * Small, dependency-free Markdown renderer for AI answers.
 * Supports headings, bullet/numbered lists, code fences, inline code,
 * bold/italic, links, blockquotes and [n] citations.
 * No HTML is ever injected.
 */
export const MarkdownText: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  const blocks: React.ReactNode[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');

  let list: { ordered: boolean; items: string[] } | null = null;
  let code: { lines: string[] } | null = null;
  let key = 0;

  const flushList = () => {
    if (!list) return;
    const items = list.items.map((item, index) => (
      <li key={index} className="pl-1">
        {renderInline(item, `li-${key}-${index}`)}
      </li>
    ));
    blocks.push(
      list.ordered ? (
        <ol key={`block-${key}`} className="list-decimal pl-5 my-2 space-y-1">
          {items}
        </ol>
      ) : (
        <ul key={`block-${key}`} className="list-disc pl-5 my-2 space-y-1">
          {items}
        </ul>
      ),
    );
    key += 1;
    list = null;
  };

  const flushCode = () => {
    if (!code) return;
    blocks.push(
      <pre
        key={`block-${key}`}
        className="my-2 overflow-x-auto rounded-lg bg-slate-100 dark:bg-slate-800/80 p-3 text-xs leading-relaxed"
      >
        <code>{code.lines.join('\n')}</code>
      </pre>,
    );
    key += 1;
    code = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    const trimmed = line.trim();

    if (code) {
      if (trimmed.startsWith('```')) {
        flushCode();
      } else {
        code.lines.push(rawLine);
      }
      continue;
    }

    if (trimmed.startsWith('```')) {
      flushList();
      code = { lines: [] };
      continue;
    }

    if (trimmed.length === 0) {
      flushList();
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushList();
      blocks.push(
        <hr key={`block-${key}`} className="my-3 border-slate-200 dark:border-slate-700" />,
      );
      key += 1;
      continue;
    }

    const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      flushList();
      const level = heading[1].length;
      const sizes: Record<number, string> = {
        1: 'text-lg font-bold mt-3 mb-1.5',
        2: 'text-base font-bold mt-3 mb-1.5',
        3: 'text-sm font-bold mt-2.5 mb-1',
        4: 'text-sm font-semibold mt-2 mb-1',
      };
      blocks.push(
        <p key={`block-${key}`} className={sizes[level]}>
          {renderInline(heading[2], `h-${key}`)}
        </p>,
      );
      key += 1;
      continue;
    }

    const quote = trimmed.match(/^>\s?(.*)$/);
    if (quote) {
      flushList();
      blocks.push(
        <blockquote
          key={`block-${key}`}
          className="my-2 border-l-2 border-slate-300 dark:border-slate-600 pl-3 text-slate-600 dark:text-slate-300 italic"
        >
          {renderInline(quote[1], `q-${key}`)}
        </blockquote>,
      );
      key += 1;
      continue;
    }

    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    if (bullet) {
      if (!list || list.ordered) {
        flushList();
        list = { ordered: false, items: [] };
      }
      list.items.push(bullet[1]);
      continue;
    }

    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (numbered) {
      if (!list || !list.ordered) {
        flushList();
        list = { ordered: true, items: [] };
      }
      list.items.push(numbered[1]);
      continue;
    }

    flushList();
    blocks.push(
      <p key={`block-${key}`} className="my-1.5 leading-relaxed">
        {renderInline(line, `p-${key}`)}
      </p>,
    );
    key += 1;
  }

  flushList();
  flushCode();

  return <div className={className}>{blocks}</div>;
};

const INLINE_PATTERN =
  /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\*[^*\n]+\*|_[^_\n]+_)/g;

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  // First pull out citation markers like [1] or [2][3] so they become chips.
  const parts = text.split(/(\[\d{1,2}\])/g);
  let partIndex = 0;

  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;

    if (/^\[\d{1,2}\]$/.test(part)) {
      return (
        <span
          key={key}
          className="mx-0.5 inline-flex items-center rounded bg-blue-50 px-1 py-0.5 text-[11px] font-semibold text-blue-600 align-baseline dark:bg-blue-900/40 dark:text-blue-300"
          title="Source excerpt"
        >
          {part}
        </span>
      );
    }

    if (!part) return null;

    const nodes: React.ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    INLINE_PATTERN.lastIndex = 0;

    while ((match = INLINE_PATTERN.exec(part)) !== null) {
      if (match.index > lastIndex) {
        nodes.push(part.slice(lastIndex, match.index));
      }

      const token = match[0];
      const nodeKey = `${key}-${partIndex}`;
      partIndex += 1;

      if (token.startsWith('**') || token.startsWith('__')) {
        nodes.push(
          <strong key={nodeKey} className="font-semibold">
            {token.slice(2, -2)}
          </strong>,
        );
      } else if (token.startsWith('`')) {
        nodes.push(
          <code
            key={nodeKey}
            className="rounded bg-slate-100 px-1 py-0.5 text-[0.85em] dark:bg-slate-800"
          >
            {token.slice(1, -1)}
          </code>,
        );
      } else if (token.startsWith('[') && token.includes('](http')) {
        const link = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
        if (link) {
          nodes.push(
            <a
              key={nodeKey}
              href={link[2]}
              target="_blank"
              rel="noreferrer noopener"
              className="text-blue-600 underline underline-offset-2 dark:text-blue-400"
            >
              {link[1]}
            </a>,
          );
        } else {
          nodes.push(token);
        }
      } else if (token.startsWith('*') || token.startsWith('_')) {
        nodes.push(
          <em key={nodeKey} className="italic">
            {token.slice(1, -1)}
          </em>,
        );
      } else {
        nodes.push(token);
      }

      lastIndex = match.index + token.length;
    }

    if (lastIndex < part.length) {
      nodes.push(part.slice(lastIndex));
    }

    return <React.Fragment key={key}>{nodes}</React.Fragment>;
  });
}
