import React, { useMemo } from 'react';

interface Props {
  text: string;
  className?: string;
}

const INLINE_RE = /(`+)([\s\S]*?)\1|\*\*([\s\S]+?)\*\*|\[([^\]\n]+)\]\(([^)\s]+)\)/g;
const UNORDERED_RE = /^\s*[-*+]\s+(.*)$/;
const ORDERED_RE = /^\s*(\d+)[.)]\s+(.*)$/;
const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const HR_RE = /^\s*(?:---+|\*\*\*+|___+)\s*$/;
const TABLE_SEPARATOR_RE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/;

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = new RegExp(INLINE_RE.source, 'g');
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const key = `${keyPrefix}-i${index++}`;
    if (match[1] !== undefined) {
      nodes.push(<code className="tl-md-inline-code" key={key}>{match[2]}</code>);
    } else if (match[3] !== undefined) {
      nodes.push(<strong key={key}>{renderInline(match[3], key)}</strong>);
    } else if (match[4] !== undefined && match[5] !== undefined) {
      const url = match[5];
      if (/^https?:\/\//i.test(url)) {
        nodes.push(
          <a className="tl-md-link" key={key} href={url} target="_blank" rel="noopener noreferrer">
            {renderInline(match[4], key)}
          </a>,
        );
      } else {
        nodes.push(match[0]);
      }
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function splitTableRow(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index] ?? '';
  if (/^\s*(```|~~~)/.test(line)) return true;
  if (HEADING_RE.test(line) || HR_RE.test(line)) return true;
  if (UNORDERED_RE.test(line) || ORDERED_RE.test(line)) return true;
  if (/^\s*>\s?/.test(line)) return true;
  if (line.includes('|') && TABLE_SEPARATOR_RE.test(lines[index + 1] ?? '')) return true;
  return false;
}

function parseBlocks(text: string): React.ReactNode[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockIndex = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const key = `b${blockIndex++}`;
    if (line.trim() === '') {
      i += 1;
      continue;
    }
    const fence = line.match(/^\s*(```|~~~)\s*([^\s`]*)\s*$/);
    if (fence) {
      const marker = fence[1];
      const language = fence[2] ?? '';
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) {
        code.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre className="tl-md-code" key={key} data-lang={language || undefined}>
          {language !== '' && <span className="tl-md-code-lang">{language}</span>}
          <code>{code.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    const heading = line.match(HEADING_RE);
    if (heading) {
      const level = Math.min(6, heading[1].length);
      blocks.push(React.createElement(
        `h${level}`,
        { className: `tl-md-heading tl-md-heading--${level}`, key },
        renderInline(heading[2], key),
      ));
      i += 1;
      continue;
    }
    if (HR_RE.test(line)) {
      blocks.push(<hr className="tl-md-hr" key={key} />);
      i += 1;
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i] ?? '')) {
        quoted.push((lines[i] ?? '').replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push(<blockquote className="tl-md-quote" key={key}>{parseBlocks(quoted.join('\n'))}</blockquote>);
      continue;
    }
    if (UNORDERED_RE.test(line)) {
      const items: React.ReactNode[] = [];
      let itemIndex = 0;
      while (i < lines.length && UNORDERED_RE.test(lines[i] ?? '')) {
        const itemKey = `${key}-li${itemIndex++}`;
        const content = ((lines[i] ?? '').match(UNORDERED_RE)?.[1]) ?? '';
        items.push(<li key={itemKey}>{renderInline(content, itemKey)}</li>);
        i += 1;
      }
      blocks.push(<ul className="tl-md-list" key={key}>{items}</ul>);
      continue;
    }
    if (ORDERED_RE.test(line)) {
      const items: React.ReactNode[] = [];
      let itemIndex = 0;
      const start = Number((line.match(ORDERED_RE)?.[1]) ?? '1');
      while (i < lines.length && ORDERED_RE.test(lines[i] ?? '')) {
        const itemKey = `${key}-oli${itemIndex++}`;
        const content = ((lines[i] ?? '').match(ORDERED_RE)?.[2]) ?? '';
        items.push(<li key={itemKey}>{renderInline(content, itemKey)}</li>);
        i += 1;
      }
      blocks.push(<ol className="tl-md-list" key={key} start={start !== 1 ? start : undefined}>{items}</ol>);
      continue;
    }
    if (line.includes('|') && TABLE_SEPARATOR_RE.test(lines[i + 1] ?? '')) {
      const header = splitTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && (lines[i] ?? '').trim() !== '' && (lines[i] ?? '').includes('|')) {
        rows.push(splitTableRow(lines[i] ?? ''));
        i += 1;
      }
      blocks.push(
        <div className="tl-md-table-wrap" key={key}>
          <table className="tl-md-table">
            <thead>
              <tr>{header.map((cell, cellIndex) => (
                <th key={`${key}-th${cellIndex}`}>{renderInline(cell, `${key}-th${cellIndex}`)}</th>
              ))}</tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={`${key}-tr${rowIndex}`}>
                  {header.map((_, cellIndex) => (
                    <td key={`${key}-td${rowIndex}-${cellIndex}`}>
                      {renderInline(row[cellIndex] ?? '', `${key}-td${rowIndex}-${cellIndex}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const paragraphLines: string[] = [];
    while (i < lines.length && (lines[i] ?? '').trim() !== '' && !isBlockStart(lines, i)) {
      paragraphLines.push(lines[i] ?? '');
      i += 1;
    }
    const paragraphNodes: React.ReactNode[] = [];
    paragraphLines.forEach((paragraphLine, lineIndex) => {
      if (lineIndex > 0) paragraphNodes.push(<br key={`${key}-br${lineIndex}`} />);
      paragraphNodes.push(...renderInline(paragraphLine, `${key}-l${lineIndex}`));
    });
    blocks.push(<p className="tl-md-paragraph" key={key}>{paragraphNodes}</p>);
  }
  return blocks;
}

/** 轻量安全 Markdown 渲染（React 节点输出，不使用 HTML 注入），用于助手回复展示。 */
export function MarkdownText({ text, className }: Props) {
  const blocks = useMemo(() => parseBlocks(text), [text]);
  return <div className={className ? `tl-md ${className}` : 'tl-md'}>{blocks}</div>;
}
