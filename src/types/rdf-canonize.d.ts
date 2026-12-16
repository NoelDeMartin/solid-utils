declare module 'rdf-canonize' {
    import type { Quad } from '@rdfjs/types';

    const rdfCanonize: {
        NQuads: {
            serializeQuad(quad: Quad): string;
        };
    };

    export default rdfCanonize;
}
