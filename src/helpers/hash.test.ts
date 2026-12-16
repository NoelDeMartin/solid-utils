import { RDFLiteral, RDFNamedNode, RDFQuad } from '@noeldemartin/solid-utils/rdf';
import { describe, expect, it } from 'vite-plus/test';

import { canonicalNQuads, rdfHash } from './hash';
import type { HashAlgorithm } from './hash';
import { turtleToQuadsSync } from './rdf';

describe('Hash helpers', () => {
    it('hashes the minted operation of the Solid CRDTs specification example', () => {
        // Arrange
        const statements = turtleToQuadsSync(`
            @prefix crdt: <http://www.w3.org/ns/solid/crdt#> .
            @prefix schema: <https://schema.org/> .
            @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

            <https://example.org/recipes/ramen#it-operation>
                a crdt:SetPropertyOperation ;
                crdt:resource <https://example.org/recipes/ramen#it> ;
                crdt:date "2026-11-27T12:00:00.000Z"^^xsd:dateTime ;
                crdt:property schema:recipeIngredient ;
                crdt:value "Instant Ramen Cup", "Hot Water" .
        `);

        // Act
        const hash = rdfHash(statements, { algorithm: 'md5' });

        // Assert
        expect(hash).toBe('ef09d2579d26149f275b04f2de98ee35');
    });

    it('hashes with SHA-256', async () => {
        // Arrange
        const statements = turtleToQuadsSync(`
            @prefix ntf: <https://notifications.invalid/ns/v1#> .
            @prefix as: <https://www.w3.org/ns/activitystreams#> .
            @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

            <https://pods.example/alice/outbox/3c9d#it>
                a ntf:Notification, <https://example.org/ns#Invitation> ;
                ntf:counterfoil <https://pods.example/alice/outbox/3c9d#counterfoil> ;
                as:actor <https://pods.example/alice/profile/card#me> ;
                as:object <https://pods.example/alice/band/rehearsal#it> ;
                as:summary "Invited you to the rehearsal" ;
                as:to <https://pods.example/bob/profile/card#me> ;
                as:published "2026-12-10T10:00:05Z"^^xsd:dateTime .
        `);

        // Act
        const hash = await rdfHash(statements, { algorithm: 'sha256' });

        // Assert
        expect(hash).toBe('6a0489fb5a5354eac92993ba5dc57c4f7d4158866df492f6426df765338c5c2b');
    });

    it('hashes with other hash functions', () => {
        // Arrange
        const statements = turtleToQuadsSync('<https://example.com/alice> <http://xmlns.com/foaf/0.1/name> "Alice" .');

        // Act
        const hash = rdfHash(statements, { algorithm: (text) => `hash of ${text}` });

        // Assert
        expect(hash).toBe('hash of <https://example.com/alice> <http://xmlns.com/foaf/0.1/name> "Alice" .\n');
    });

    it('hashes with algorithms chosen at runtime', async () => {
        // Arrange
        const statements = turtleToQuadsSync('<https://example.com/alice> <http://xmlns.com/foaf/0.1/name> "Alice" .');
        const algorithms: HashAlgorithm[] = ['md5', 'sha256'];

        // Act
        const hashes = await Promise.all(algorithms.map(async (algorithm) => rdfHash(statements, { algorithm })));

        // Assert
        expect(hashes).toEqual([
            rdfHash(statements, { algorithm: 'md5' }),
            await rdfHash(statements, { algorithm: 'sha256' }),
        ]);
    });

    it('serializes statements in canonical form, sorted and without duplicates', () => {
        // Arrange
        const alice = new RDFNamedNode('https://example.com/alice');
        const name = new RDFNamedNode('http://xmlns.com/foaf/0.1/name');
        const nick = new RDFNamedNode('http://xmlns.com/foaf/0.1/nick');
        const statements = [
            new RDFQuad(alice, nick, new RDFLiteral('Ali')),
            new RDFQuad(alice, name, new RDFLiteral('Alice')),
            new RDFQuad(alice, nick, new RDFLiteral('Ali')),
        ];

        // Act
        const canonical = canonicalNQuads(statements);

        // Assert
        expect(canonical).toBe(
            [
                '<https://example.com/alice> <http://xmlns.com/foaf/0.1/name> "Alice" .\n',
                '<https://example.com/alice> <http://xmlns.com/foaf/0.1/nick> "Ali" .\n',
            ].join(''),
        );
    });

    it('sorts statements by code point unless asked to sort them by code unit', () => {
        // Arrange
        const statements = turtleToQuadsSync(`
            <https://example.org/recipes/ramen#it> <https://schema.org/recipeIngredient> "～ Noodles", "🍜 Broth" .
        `);

        // Act
        const codePointOrder = canonicalNQuads(statements);
        const codeUnitOrder = canonicalNQuads(statements, { sorting: 'code-unit' });

        // Assert
        expect(codePointOrder).toBe(
            [
                '<https://example.org/recipes/ramen#it> <https://schema.org/recipeIngredient> "～ Noodles" .\n',
                '<https://example.org/recipes/ramen#it> <https://schema.org/recipeIngredient> "🍜 Broth" .\n',
            ].join(''),
        );
        expect(codeUnitOrder).toBe(
            [
                '<https://example.org/recipes/ramen#it> <https://schema.org/recipeIngredient> "🍜 Broth" .\n',
                '<https://example.org/recipes/ramen#it> <https://schema.org/recipeIngredient> "～ Noodles" .\n',
            ].join(''),
        );
        expect(rdfHash(statements, { algorithm: 'md5' })).not.toBe(
            rdfHash(statements, { algorithm: 'md5', sorting: 'code-unit' }),
        );
    });

    it('removes duplicate statements in code unit order too', () => {
        // Arrange
        const alice = new RDFNamedNode('https://example.com/alice');
        const nick = new RDFNamedNode('http://xmlns.com/foaf/0.1/nick');
        const statements = [
            new RDFQuad(alice, nick, new RDFLiteral('🍜')),
            new RDFQuad(alice, nick, new RDFLiteral('～')),
            new RDFQuad(alice, nick, new RDFLiteral('🍜')),
        ];

        // Act
        const canonical = canonicalNQuads(statements, { sorting: 'code-unit' });

        // Assert
        expect(canonical).toBe(
            [
                '<https://example.com/alice> <http://xmlns.com/foaf/0.1/nick> "🍜" .\n',
                '<https://example.com/alice> <http://xmlns.com/foaf/0.1/nick> "～" .\n',
            ].join(''),
        );
    });
});
