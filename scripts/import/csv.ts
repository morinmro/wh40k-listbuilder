import { readFileSync } from 'node:fs';

export type Row = Record<string, string>;

export interface ParsedTable {
  file: string;
  columns: string[];
  rows: Row[];
  /** Records that had more separators than columns (a `|` inside a field). */
  overfullRecords: number;
  /** Text left at end of file that never completed a record. */
  danglingText: string;
}

/**
 * Parse a data export: `|`-separated, every line (header included)
 * ends with a trailing `|`, there's no quoting, and a UTF-8 BOM may lead the file.
 *
 * Long text fields can contain raw newlines, so a record is complete only once
 * it has as many separators as the header has columns.
 */
export function parseSourceCsv(text: string, file = '<inline>'): ParsedTable {
  const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  const headerLine = lines.shift() ?? '';
  const columns = headerLine.split('|');
  if (columns[columns.length - 1] === '') columns.pop();
  const n = columns.length;

  const rows: Row[] = [];
  let overfullRecords = 0;
  let buf: string | null = null;

  for (const line of lines) {
    buf = buf === null ? line : `${buf}\n${line}`;
    const pipes = countPipes(buf);
    if (pipes < n) continue;
    if (pipes > n) overfullRecords++;

    const parts = buf.split('|');
    const row: Row = {};
    columns.forEach((col, i) => {
      // An overfull record folds its extras into the last column so data isn't lost.
      row[col] = i === n - 1 && pipes > n ? parts.slice(i, pipes).join('|') : (parts[i] ?? '');
    });
    rows.push(row);
    buf = null;
  }

  const danglingText = (buf ?? '').trim();
  return { file, columns, rows, overfullRecords, danglingText };
}

/**
 * Leftover link markers in rules text: a 9-digit id run into a keyword, with a trailing
 * "%" ("000043265MILITARUM TEMPESTUS OFFICER%"). Only the keyword is meant.
 */
export function removeLinkMarkers(value: string): { text: string; removed: string[] } {
  const re = /\b\d{9}([A-Z][A-Z’' -]*?)%/g;
  const removed = [...value.matchAll(re)].map((m) => m[0]);
  return { text: removed.length ? value.replace(re, '$1') : value, removed };
}

export function readSourceCsv(path: string): ParsedTable {
  return parseSourceCsv(readFileSync(path, 'utf8'), path);
}

function countPipes(s: string): number {
  let c = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 124) c++;
  return c;
}
