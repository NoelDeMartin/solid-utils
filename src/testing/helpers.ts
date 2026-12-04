import MalformedSolidDocumentError from '@noeldemartin/solid-utils/errors/MalformedSolidDocument';
import type { JsonLD } from '@noeldemartin/solid-utils/helpers/jsonld';
import {
    jsonldToQuads,
    quadToTurtle,
    quadsToTurtle,
    sparqlToQuadsSync,
    turtleToQuadsSync,
} from '@noeldemartin/solid-utils/helpers/rdf';
import { stringMatchAll } from '@noeldemartin/utils';
import type { Quad, Quad_Object } from '@rdfjs/types';

const builtInPatterns: Record<string, string> = {
    '%uuid%': '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',
};

type Aliases = Record<string, string>;

type PairingChanges = [Quad, PatternQuad | undefined][];
type Parsed<T> = { value: T } | { error: string };

interface ScopedQuad {
    scope: string;
    quad: Quad;
}

interface PatternQuad extends ScopedQuad {
    count: number;
    candidates: { quad: Quad; aliases: Aliases }[];
}

interface PatternChoice {
    extensions: Generator<Aliases, void, undefined>;
    extension: Aliases;
    changes: PairingChanges;
}

interface MatchingState {
    aliases: Aliases;
    owners: Map<Quad, PatternQuad>;
    options: Map<PatternQuad, Quad[]>;
    choices: PatternChoice[];
}

interface PatternRegExp {
    regexp: RegExp;
    aliases: string[];
}

function pushTo<T>(map: Map<string, T[]>, key: string, value: T): void {
    const values = map.get(key);

    if (!values) {
        map.set(key, [value]);

        return;
    }

    values.push(value);
}

function containsPatterns(value: string): boolean {
    return /\[\[([^\]]*\]\[)?([^\]]+)\]\]/.test(value);
}

function containsAliases(value: string): boolean {
    return /\[\[[^\]]+\]\[[^\]]+\]\]/.test(value);
}

function quadContainsPatterns(quad: Quad): boolean {
    return [quad.subject, quad.predicate, quad.object].some((term) => containsPatterns(term.value));
}

function quadContainsAliases(quad: Quad): boolean {
    return [quad.subject, quad.predicate, quad.object].some((term) => containsAliases(term.value));
}

function createPatternRegexp(expected: string): PatternRegExp {
    const aliases: string[] = [];
    const patternMatches = stringMatchAll<4, 1 | 2>(expected, /\[\[(([^\]]*)\]\[)?([^\]]+)\]\]/g);
    const patterns: string[] = [];
    let expectedRegExp = expected;

    for (const patternMatch of patternMatches) {
        const alias = patternMatch[2];
        const pattern = builtInPatterns[patternMatch[3]] ?? patternMatch[3];

        if (alias) {
            aliases.push(alias);
        }

        patterns.push(alias ? `(?<alias${aliases.length - 1}>${pattern})` : pattern);

        expectedRegExp = expectedRegExp.replace(patternMatch[0], `%PATTERN${patterns.length - 1}%`);
    }

    expectedRegExp = expectedRegExp.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');

    for (const [patternIndex, pattern] of Object.entries(patterns)) {
        expectedRegExp = expectedRegExp.replace(`%PATTERN${patternIndex}%`, pattern);
    }

    return { regexp: new RegExp(expectedRegExp), aliases };
}

function objectType(object: Quad_Object): string {
    return object.termType === 'Literal' ? `Literal ${object.datatype.value}` : object.termType;
}

function objectValue(object: Quad_Object): string {
    if (object.termType !== 'Literal' || object.datatype.value !== 'http://www.w3.org/2001/XMLSchema#dateTime') {
        return object.value;
    }

    const time = new Date(object.value).getTime();

    return Number.isNaN(time) ? object.value : `${time}`;
}

function objectKey(object: Quad_Object): string {
    return `${objectType(object)} ${objectValue(object)}`;
}

function quadKey(scope: string, quad: Quad): string {
    return `${scope} ${quad.subject.value} ${quad.predicate.value} ${objectKey(quad.object)}`;
}

function candidatesKeys(scope: string, quad: Quad) {
    return {
        any: `* ${scope}`,
        predicate: `P ${scope} ${quad.predicate.value}`,
        subjectAndPredicate: `S ${scope} ${quad.subject.value} ${quad.predicate.value}`,
        predicateAndObject: `O ${scope} ${quad.predicate.value} ${objectKey(quad.object)}`,
    };
}

function candidatesKey(scope: string, quad: Quad): string {
    const keys = candidatesKeys(scope, quad);
    const [isSubjectFixed, isPredicateFixed, isObjectFixed] = [quad.subject, quad.predicate, quad.object].map(
        (term) => !containsPatterns(term.value),
    );

    if (!isPredicateFixed) {
        return keys.any;
    }

    if (isSubjectFixed) {
        return keys.subjectAndPredicate;
    }

    if (isObjectFixed) {
        return keys.predicateAndObject;
    }

    return keys.predicate;
}

function createAliases(): Aliases {
    return Object.create(null);
}

function removeAliases(aliases: Aliases, extension: Aliases): void {
    for (const alias of Object.keys(extension)) {
        delete aliases[alias];
    }
}

function patternQuadMatcher(expected: Quad, regExps: Record<string, PatternRegExp>): (actual: Quad) => Aliases | null {
    const objectHasPatterns = containsPatterns(expected.object.value);
    const expectedObject = objectHasPatterns ? objectType(expected.object) : objectKey(expected.object);
    const terms = (['subject', 'predicate', 'object'] as const)
        .filter((term) => term !== 'object' || objectHasPatterns)
        .map((term) => {
            const value = expected[term].value;
            const pattern = containsPatterns(value) ? (regExps[value] ??= createPatternRegexp(value)) : null;

            return { term, value, pattern };
        });

    return (actual) => {
        const actualObject = objectHasPatterns ? objectType(actual.object) : objectKey(actual.object);

        if (expectedObject !== actualObject) {
            return null;
        }

        const aliases = createAliases();

        for (const { term, value, pattern } of terms) {
            const actualValue = actual[term].value;

            if (!pattern) {
                if (value !== actualValue) {
                    return null;
                }

                continue;
            }

            const match = pattern.regexp.exec(actualValue);

            if (!match) {
                return null;
            }

            for (const [index, alias] of pattern.aliases.entries()) {
                const aliasValue = match.groups?.[`alias${index}`] ?? '';

                if ((aliases[alias] ??= aliasValue) !== aliasValue) {
                    return null;
                }
            }
        }

        return aliases;
    };
}

function* aliasesExtensions(
    pattern: PatternQuad,
    aliases: Aliases,
    owners: Map<Quad, PatternQuad>,
): Generator<Aliases, void, undefined> {
    if (!quadContainsAliases(pattern.quad)) {
        yield createAliases();

        return;
    }

    const extensions = new Set<string>();

    for (const free of [true, false]) {
        candidates: for (const candidate of pattern.candidates) {
            if (owners.has(candidate.quad) === free) {
                continue;
            }

            const extension = createAliases();

            for (const [alias, value] of Object.entries(candidate.aliases)) {
                if (aliases[alias] === undefined) {
                    extension[alias] = value;
                } else if (aliases[alias] !== value) {
                    continue candidates;
                }
            }

            const key = JSON.stringify(extension);

            if (extensions.has(key)) {
                continue;
            }

            extensions.add(key);

            yield extension;
        }
    }
}

function pairThroughAugmentingPath(
    pattern: PatternQuad,
    owners: Map<Quad, PatternQuad>,
    options: Map<PatternQuad, Quad[]>,
    changes: PairingChanges,
): boolean {
    const reachedFrom = new Map<Quad, PatternQuad>();
    const releases = new Map<PatternQuad, Quad>();
    const queue = [pattern];

    for (const current of queue) {
        for (const quad of options.get(current) ?? []) {
            if (reachedFrom.has(quad)) {
                continue;
            }

            reachedFrom.set(quad, current);

            const owner = owners.get(quad);

            if (!owner) {
                let freed: Quad | undefined = quad;

                while (freed) {
                    const taker = reachedFrom.get(freed) as PatternQuad;

                    changes.push([freed, owners.get(freed)]);
                    owners.set(freed, taker);
                    freed = taker === pattern ? undefined : releases.get(taker);
                }

                return true;
            }

            if (owner === pattern || releases.has(owner)) {
                continue;
            }

            releases.set(owner, quad);
            queue.push(owner);
        }
    }

    return false;
}

function unpairPatternQuads(changes: PairingChanges, owners: Map<Quad, PatternQuad>): void {
    for (const [quad, owner] of changes.toReversed()) {
        if (owner) {
            owners.set(quad, owner);
        } else {
            owners.delete(quad);
        }
    }
}

function pairPatternQuads(
    pattern: PatternQuad,
    aliases: Aliases,
    owners: Map<Quad, PatternQuad>,
    options: Map<PatternQuad, Quad[]>,
): PairingChanges | null {
    const changes: PairingChanges = [];
    const patternOptions = pattern.candidates
        .filter((candidate) => {
            for (const alias in candidate.aliases) {
                if (aliases[alias] === candidate.aliases[alias]) {
                    continue;
                }

                return false;
            }

            return true;
        })
        .map((candidate) => candidate.quad);
    let paired = 0;

    options.set(pattern, patternOptions);

    for (const quad of patternOptions) {
        if (paired === pattern.count) {
            break;
        }

        if (owners.has(quad)) {
            continue;
        }

        changes.push([quad, undefined]);
        owners.set(quad, pattern);
        paired++;
    }

    for (; paired < pattern.count; paired++) {
        if (pairThroughAugmentingPath(pattern, owners, options, changes)) {
            continue;
        }

        unpairPatternQuads(changes, owners);

        return null;
    }

    return changes;
}

function choosePatternExtension(pattern: PatternQuad, choice: PatternChoice, state: MatchingState): boolean {
    for (let next = choice.extensions.next(); !next.done; next = choice.extensions.next()) {
        const extension = next.value;

        Object.assign(state.aliases, extension);

        const changes = pairPatternQuads(pattern, state.aliases, state.owners, state.options);

        if (changes) {
            choice.extension = extension;
            choice.changes = changes;
            state.choices.push(choice);

            return true;
        }

        removeAliases(state.aliases, extension);
    }

    return false;
}

function backtrackPatternChoice(patterns: PatternQuad[], state: MatchingState): boolean {
    for (let choice = state.choices.pop(); choice; choice = state.choices.pop()) {
        unpairPatternQuads(choice.changes, state.owners);
        removeAliases(state.aliases, choice.extension);

        if (choosePatternExtension(patterns[state.choices.length] as PatternQuad, choice, state)) {
            return true;
        }
    }

    return false;
}

function matchPatternQuads(patterns: PatternQuad[]): PatternQuad | null {
    const state: MatchingState = {
        aliases: createAliases(),
        owners: new Map(),
        options: new Map(),
        choices: [],
    };
    let failure: PatternQuad | null = null;
    let failureDepth = -1;

    while (state.choices.length < patterns.length) {
        const pattern = patterns[state.choices.length] as PatternQuad;
        const extensions = aliasesExtensions(pattern, state.aliases, state.owners);

        if (choosePatternExtension(pattern, { extensions, extension: createAliases(), changes: [] }, state)) {
            continue;
        }

        if (state.choices.length > failureDepth) {
            failure = pattern;
            failureDepth = state.choices.length;
        }

        if (!backtrackPatternChoice(patterns, state)) {
            return failure;
        }
    }

    return null;
}

function matchQuads(expected: Record<string, Quad[]>, actual: Record<string, Quad[]>): ScopedQuad | null {
    const regExps: Record<string, PatternRegExp> = {};
    const actualQuads = new Map<string, ScopedQuad[]>();
    const expectedPatterns = new Map<string, ScopedQuad[]>();

    for (const [scope, quads] of Object.entries(actual)) {
        for (const quad of quads) {
            pushTo(actualQuads, quadKey(scope, quad), { scope, quad });
        }
    }

    for (const [scope, quads] of Object.entries(expected)) {
        for (const quad of quads) {
            if (quadContainsPatterns(quad)) {
                pushTo(expectedPatterns, quadKey(scope, quad), { scope, quad });

                continue;
            }

            if (!actualQuads.get(quadKey(scope, quad))?.pop()) {
                return { scope, quad };
            }
        }
    }

    const candidatesIndex = new Map<string, Quad[]>();

    for (const { scope, quad } of [...actualQuads.values()].flat()) {
        for (const key of Object.values(candidatesKeys(scope, quad))) {
            pushTo(candidatesIndex, key, quad);
        }
    }

    const patterns: PatternQuad[] = [];

    for (const identicalQuads of expectedPatterns.values()) {
        const { scope, quad } = identicalQuads[0] as ScopedQuad;
        const matchPatternQuad = patternQuadMatcher(quad, regExps);
        const candidates = (candidatesIndex.get(candidatesKey(scope, quad)) ?? []).flatMap((candidate) => {
            const aliases = matchPatternQuad(candidate);

            return aliases ? [{ quad: candidate, aliases }] : [];
        });

        if (candidates.length < identicalQuads.length) {
            return { scope, quad };
        }

        patterns.push({ scope, quad, count: identicalQuads.length, candidates });
    }

    patterns.sort((a, b) => a.candidates.length - b.candidates.length);

    return matchPatternQuads(patterns);
}

function quadsEquals(
    format: string,
    expectedQuads: Quad[],
    actualQuads: Quad[],
    documents: { expected: string; actual: string },
): EqualityResult {
    const result = (success: boolean, message: string) => ({ success, message, ...documents });

    if (expectedQuads.length !== actualQuads.length) {
        return result(false, `Expected ${expectedQuads.length} triples, found ${actualQuads.length}.`);
    }

    const failure = matchQuads({ [format]: expectedQuads }, { [format]: actualQuads });

    if (failure) {
        return result(false, `Couldn't find the following triple: ${quadToTurtle(failure.quad)}`);
    }

    return result(true, `${format} matches`);
}

function parsingErrorDetails(error: unknown): string {
    if (error instanceof MalformedSolidDocumentError) {
        return error.malformationDetails;
    }

    if (error instanceof Error) {
        return error.message;
    }

    return String(error);
}

function parse<T>(operation: () => T): Parsed<T> {
    try {
        return { value: operation() };
    } catch (error) {
        return { error: parsingErrorDetails(error) };
    }
}

async function parseAsync<T>(operation: () => Promise<T>): Promise<Parsed<T>> {
    try {
        return { value: await operation() };
    } catch (error) {
        return { error: parsingErrorDetails(error) };
    }
}

function parsingFailure(
    format: string,
    expected: Parsed<unknown>,
    actual: Parsed<unknown>,
    documents: { expected: string; actual: string },
): EqualityResult {
    const errors = [
        'error' in expected && `Couldn't parse expected ${format}: ${expected.error}`,
        'error' in actual && `Couldn't parse actual ${format}: ${actual.error}`,
    ].filter(Boolean);

    return { success: false, message: errors.join('\n'), ...documents };
}

export interface EqualityResult {
    success: boolean;
    message: string;
    expected: string;
    actual: string;
}

export async function jsonldEquals(expected: JsonLD, actual: JsonLD): Promise<EqualityResult> {
    const expectedParsed = await parseAsync(() => jsonldToQuads(expected));
    const actualParsed = await parseAsync(() => jsonldToQuads(actual));

    if ('error' in expectedParsed || 'error' in actualParsed) {
        return parsingFailure('JSON-LD', expectedParsed, actualParsed, {
            expected: JSON.stringify(expected, null, 2),
            actual: JSON.stringify(actual, null, 2),
        });
    }

    return quadsEquals('jsonld', expectedParsed.value, actualParsed.value, {
        expected: quadsToTurtle(expectedParsed.value),
        actual: quadsToTurtle(actualParsed.value),
    });
}

export function sparqlEquals(expected: string, actual: string): EqualityResult {
    const expectedParsed = parse(() => sparqlToQuadsSync(expected, { normalizeBlankNodes: true }));
    const actualParsed = parse(() => sparqlToQuadsSync(actual, { normalizeBlankNodes: true }));

    if ('error' in expectedParsed || 'error' in actualParsed) {
        return parsingFailure('SPARQL', expectedParsed, actualParsed, { expected, actual });
    }

    const expectedOperations = expectedParsed.value;
    const actualOperations = actualParsed.value;
    const result = (success: boolean, message: string) => ({ success, message, expected, actual });

    for (const [operation, expectedQuads] of Object.entries(expectedOperations)) {
        const actualQuads = actualOperations[operation];

        if (!actualQuads) {
            return result(false, `Couldn't find expected ${operation} operation.`);
        }

        if (expectedQuads.length !== actualQuads.length) {
            return result(false, `Expected ${expectedQuads.length} ${operation} triples, found ${actualQuads.length}.`);
        }
    }

    const unexpectedOperation = Object.keys(actualOperations).find((operation) => !(operation in expectedOperations));

    if (unexpectedOperation) {
        return result(false, `Did not expect to find ${unexpectedOperation} triples.`);
    }

    const failure = matchQuads(expectedOperations, actualOperations);

    if (failure) {
        return result(false, `Couldn't find the following ${failure.scope} triple: ${quadToTurtle(failure.quad)}`);
    }

    return result(true, 'sparql matches');
}

export function turtleEquals(expected: string, actual: string): EqualityResult {
    const expectedParsed = parse(() => turtleToQuadsSync(expected, { normalizeBlankNodes: true }));
    const actualParsed = parse(() => turtleToQuadsSync(actual, { normalizeBlankNodes: true }));

    if ('error' in expectedParsed || 'error' in actualParsed) {
        return parsingFailure('Turtle', expectedParsed, actualParsed, { expected, actual });
    }

    return quadsEquals('turtle', expectedParsed.value, actualParsed.value, { expected, actual });
}
