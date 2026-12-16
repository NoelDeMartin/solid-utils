import { md5 } from '@noeldemartin/utils';
import type { Quad } from '@rdfjs/types';
import rdfCanonize from 'rdf-canonize';

const FIRST_SURROGATE_CODE_UNIT = 0xd800;

function hasBlankNode(statement: Quad): boolean {
    return [statement.subject, statement.object, statement.graph].some((term) => term.termType === 'BlankNode');
}

async function sha256(text: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));

    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function compareCodeUnits(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

function compareCodePoints(a: string, b: string): number {
    const length = Math.min(a.length, b.length);

    for (let index = 0; index < length; index++) {
        const charA = a.charCodeAt(index);
        const charB = b.charCodeAt(index);

        if (charA === charB) {
            continue;
        }

        if (charA < FIRST_SURROGATE_CODE_UNIT || charB < FIRST_SURROGATE_CODE_UNIT) {
            return charA - charB;
        }

        return (a.codePointAt(index) ?? charA) - (b.codePointAt(index) ?? charB);
    }

    return a.length - b.length;
}

export type HashFunction<T extends string | Promise<string> = string> = (text: string) => T;
export type HashAlgorithm = 'md5' | 'sha256';
export type SortOrder = 'code-point' | 'code-unit';

export interface RDFHashOptions<T extends string | Promise<string> = string> {
    /**
     * How to digest the canonical statements: `md5` (synchronous), `sha256` (asynchronous, with the Web Crypto API),
     * or any other hash function.
     */
    algorithm: HashAlgorithm | HashFunction<T>;

    /**
     * Controls how statements are sorted.
     *
     * - `code-point` (default): by Unicode code point, as RDFC-1.0 specifies.
     * - `code-unit`: by UTF-16 code unit, as rdf-canonize does. This isn't spec compliant, but may be necessary for
     *   backwards compatibility.
     */
    sorting?: SortOrder;
}

export function rdfHash(statements: readonly Quad[], options: RDFHashOptions & { algorithm: 'md5' }): string;
export function rdfHash(
    statements: readonly Quad[],
    options: RDFHashOptions & { algorithm: 'sha256' },
): Promise<string>;
export function rdfHash<T extends string | Promise<string>>(
    statements: readonly Quad[],
    options: RDFHashOptions<T> & { algorithm: HashFunction<T> },
): T;
export function rdfHash(
    statements: readonly Quad[],
    options: RDFHashOptions & { algorithm: HashAlgorithm },
): string | Promise<string>;
export function rdfHash(
    statements: readonly Quad[],
    options: RDFHashOptions<string | Promise<string>>,
): string | Promise<string> {
    const canonical = canonicalNQuads(statements, options);

    switch (options.algorithm) {
        case 'md5':
            return md5(canonical);
        case 'sha256':
            return sha256(canonical);
        default:
            return options.algorithm(canonical);
    }
}

export function canonicalNQuads(statements: readonly Quad[], options: Pick<RDFHashOptions, 'sorting'> = {}): string {
    if (statements.some(hasBlankNode)) {
        throw new Error("Canonicalizing statements with blank nodes isn't supported yet");
    }

    const lines = [...new Set(statements.map((statement) => rdfCanonize.NQuads.serializeQuad(statement)))];

    return lines.sort(options.sorting === 'code-unit' ? compareCodeUnits : compareCodePoints).join('');
}
