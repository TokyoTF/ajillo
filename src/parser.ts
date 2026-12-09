import { parseCompact } from './compact';
import { DocumentNode } from './dom';

/** The flat store is now the default representation for parsed documents. */
export function parse(input: string): DocumentNode {
  return parseCompact(input).asDocument();
}
