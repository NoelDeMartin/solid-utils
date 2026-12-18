import jsonld from 'jsonld';
import type { JsonLdDocument } from 'jsonld';

export interface JsonLDFrame {
    '@id': string;
    '@context'?: JsonLDContext;
    '@embed'?: '@always' | '@once' | '@never';
    [term: string]: unknown;
}

export type JsonLDContextDefinition = Record<string, unknown> | string | null;
export type JsonLDContext = JsonLDContextDefinition | JsonLDContextDefinition[];

export type JsonLD = Partial<{
    '@context': JsonLDContext;
    '@id': string;
    '@type': null | string | string[];
}> & { [k: string]: unknown };

export type JsonLDResource = Omit<JsonLD, '@id'> & { '@id': string };
export type JsonLDGraph = {
    '@context'?: JsonLDContext;
    '@graph': JsonLDResource[];
};

export async function frameJsonLD(json: JsonLD, frame: JsonLDFrame): Promise<JsonLD> {
    const frameWithDefaults = {
        '@embed': '@once',
        '@context': { '@vocab': 'https://schema.org/' },
        ...frame,
    };

    return jsonld.frame(
        json as JsonLdDocument,
        frameWithDefaults as Parameters<typeof jsonld.frame>[1],
    ) as Promise<JsonLD>;
}

export async function compactJsonLDGraph(json: JsonLDGraph): Promise<JsonLDGraph> {
    const compactedJsonLD = await jsonld.compact(json as JsonLdDocument, {});

    if ('@graph' in compactedJsonLD) {
        return compactedJsonLD as JsonLDGraph;
    }

    if ('@id' in compactedJsonLD) {
        return { '@graph': [compactedJsonLD] } as JsonLDGraph;
    }

    return { '@graph': [] };
}

export function isJsonLDGraph(json: JsonLD): json is JsonLDGraph {
    return '@graph' in json;
}
