import type { StreamImportFormat } from './chunkTypes';

export function detectStreamFormat(fileName: string, headText: string): StreamImportFormat {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.geojsonl') || lower.endsWith('.ndjson') || lower.endsWith('.jsonl')) {
    return 'geojsonl';
  }
  if (lower.endsWith('.geojson')) {
    return 'geojson';
  }

  const trimmed = headText.trimStart();
  if (/"features"\s*:\s*\[/.test(headText)) return 'geojson';
  if (/"elements"\s*:\s*\[/.test(headText)) return 'overpass';

  // Sniff NDJSON/GeoJSONSeq: starts with a single-line Feature object
  const firstLineEnd = trimmed.indexOf('\n');
  if (firstLineEnd > 0) {
    const firstLine = trimmed.slice(0, firstLineEnd).trim();
    if (firstLine.startsWith('{') && firstLine.endsWith('}') && firstLine.includes('"Feature"')) {
      return 'geojsonl';
    }
  }
  if (trimmed.includes('"type":"Feature"') || trimmed.includes('"type": "Feature"')) {
    return 'geojson';
  }
  return 'overpass';
}

/**
 * Streaming line splitter for GeoJSONSeq (.geojsonl / .ndjson).
 * Never retains processed lines in memory.
 */
export class StreamingLineSplitter {
  private carry = '';

  push(chunk: string, onLine: (line: string) => void): void {
    let start = 0;
    while (start < chunk.length) {
      const nl = chunk.indexOf('\n', start);
      if (nl === -1) {
        this.carry += chunk.slice(start);
        return;
      }
      const piece = this.carry ? this.carry + chunk.slice(start, nl) : chunk.slice(start, nl);
      this.carry = '';
      const trimmed = piece.trim();
      if (trimmed.length > 0) {
        onLine(trimmed);
      }
      start = nl + 1;
    }
  }

  flush(onLine: (line: string) => void): void {
    const trimmed = this.carry.trim();
    this.carry = '';
    if (trimmed.length > 0) {
      onLine(trimmed);
    }
  }
}

type ExtractorState = 'seekingKey' | 'seekingColon' | 'seekingBracket' | 'scanningArray' | 'done';

/**
 * Low-memory state-machine scanner for JSON arrays of objects:
 *   - GeoJSON FeatureCollection: targetKey = "features"
 *   - Overpass API JSON:         targetKey = "elements"
 *
 * Emits one complete `{ ... }` JSON object string at a time whenever brace depth returns to 0.
 * Correctly handles quoted strings, escaped quotes (`\"`), and escaped backslashes (`\\`),
 * across arbitrary stream chunk boundaries.
 */
export class StreamingArrayObjectExtractor {
  private state: ExtractorState = 'seekingKey';
  private keyBuffer = '';
  private readonly targetToken: string;

  private depth = 0;
  private inString = false;
  private escaped = false;
  private objectParts: string[] = [];

  constructor(targetKey: 'features' | 'elements') {
    this.targetToken = `"${targetKey}"`;
  }

  isDone(): boolean {
    return this.state === 'done';
  }

  push(chunk: string, onObject: (objectJson: string) => void): void {
    if (this.state === 'done' || chunk.length === 0) return;

    let i = 0;
    while (i < chunk.length) {
      if (this.state === 'seekingKey') {
        // Keep a sliding tail window slightly larger than targetToken so keys split across chunks match
        const searchText = this.keyBuffer + chunk.slice(i);
        const idx = searchText.indexOf(this.targetToken);
        if (idx === -1) {
          const keep = Math.max(0, searchText.length - (this.targetToken.length + 4));
          this.keyBuffer = searchText.slice(keep);
          return;
        }
        const consumed = idx + this.targetToken.length - this.keyBuffer.length;
        this.keyBuffer = '';
        i += Math.max(0, consumed);
        this.state = 'seekingColon';
        continue;
      }

      if (this.state === 'seekingColon') {
        const ch = chunk.charCodeAt(i++);
        if (ch === 58 /* : */) {
          this.state = 'seekingBracket';
        }
        continue;
      }

      if (this.state === 'seekingBracket') {
        const ch = chunk.charCodeAt(i++);
        if (ch === 91 /* [ */) {
          this.state = 'scanningArray';
        } else if (ch > 32) {
          // Unexpected value after key — keep searching in case it was nested inside another string
          this.state = 'seekingKey';
        }
        continue;
      }

      if (this.state === 'scanningArray') {
        // Fast path when outside an object
        if (this.depth === 0) {
          while (i < chunk.length) {
            const ch = chunk.charCodeAt(i++);
            if (ch === 123 /* { */) {
              this.depth = 1;
              this.inString = false;
              this.escaped = false;
              this.objectParts = ['{'];
              break;
            }
            if (ch === 93 /* ] */) {
              this.state = 'done';
              return;
            }
          }
          if (this.depth === 0) return;
        }

        // Inside an object: scan until matching closing brace while skipping string internals
        const segStart = i;
        let closedAt = -1;
        while (i < chunk.length) {
          const ch = chunk.charCodeAt(i++);
          if (this.inString) {
            if (this.escaped) {
              this.escaped = false;
            } else if (ch === 92 /* \ */) {
              this.escaped = true;
            } else if (ch === 34 /* " */) {
              this.inString = false;
            }
            continue;
          }

          if (ch === 34 /* " */) {
            this.inString = true;
          } else if (ch === 123 /* { */) {
            this.depth++;
          } else if (ch === 125 /* } */) {
            this.depth--;
            if (this.depth === 0) {
              closedAt = i;
              break;
            }
          }
        }

        if (closedAt !== -1) {
          this.objectParts.push(chunk.slice(segStart, closedAt));
          const completeObj = this.objectParts.join('');
          this.objectParts = [];
          onObject(completeObj);
        } else {
          this.objectParts.push(chunk.slice(segStart));
        }
        continue;
      }

      return;
    }
  }
}
