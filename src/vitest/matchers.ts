import type { JsonLD } from '@noeldemartin/solid-utils/helpers';
import { normalizeSparql, normalizeTurtle } from '@noeldemartin/solid-utils/helpers/rdf';
import { jsonldEquals, sparqlEquals, turtleEquals } from '@noeldemartin/solid-utils/testing/helpers';
import type { EqualityResult } from '@noeldemartin/solid-utils/testing/helpers';
import type { MatcherResult, MatcherState } from 'vitest';

interface FormatResultOptions {
    state: MatcherState;
    hint: string;
    expected: unknown;
    received: unknown;
}

function formatResult(result: EqualityResult, options: FormatResultOptions) {
    const pass = result.success;
    const utils = options.state.utils;
    const message = pass
        ? () => [result.message, utils.matcherHint(options.hint)].join('\n\n')
        : () =>
              [
                  result.message,
                  utils.matcherHint(options.hint),
                  [
                      `Expected: not ${utils.printExpected(options.expected)}`,
                      `Received: ${utils.printReceived(options.received)}`,
                  ].join('\n'),
              ].join('\n\n');

    return { pass, message };
}

function safeNormalize(normalize: (document: string) => string, document: string): string {
    try {
        return normalize(document);
    } catch {
        return document;
    }
}

// oxlint-disable-next-line typescript/no-explicit-any
export type SolidMatcher = (this: MatcherState, received: any, ...expected: any[]) => MatcherResult;

export function defineMatchers<T extends Record<string, SolidMatcher>>(matchers: T): T {
    return matchers;
}

export default defineMatchers({
    async toEqualJsonLD(received, expected: JsonLD) {
        const result = await jsonldEquals(expected, received);

        return formatResult(result, {
            state: this,
            hint: 'toEqualJsonLD',
            expected,
            received,
        });
    },
    toEqualSparql(received, expected: string) {
        const result = sparqlEquals(expected, received);

        return formatResult(result, {
            state: this,
            hint: 'toEqualSparql',
            expected: safeNormalize(normalizeSparql, expected),
            received: safeNormalize(normalizeSparql, received),
        });
    },
    toEqualTurtle(received, expected: string) {
        const result = turtleEquals(expected, received);

        return formatResult(result, {
            state: this,
            hint: 'toEqualTurtle',
            expected: safeNormalize(normalizeTurtle, expected),
            received: safeNormalize(normalizeTurtle, received),
        });
    },
});
