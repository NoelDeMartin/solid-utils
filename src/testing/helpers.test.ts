import { describe, expect, it } from 'vite-plus/test';

import { jsonldEquals, sparqlEquals, turtleEquals } from './helpers';

describe('Testing helpers', () => {
    it('Compares sparql', () => {
        // Arrange
        const expected = 'INSERT DATA { <#me> a <http://xmlns.com/foaf/0.1/Person> . }';
        const actual = 'INSERT DATA { <#me> a <http://xmlns.com/foaf/0.1/Person> . }';

        // Act
        const result = sparqlEquals(expected, actual);

        // Assert
        expect(result.success).toBe(true);
    });

    it('Compares sparql operations', () => {
        // Arrange
        const expected = `
            INSERT DATA { <#me> <http://xmlns.com/foaf/0.1/name> "Amy Doe" . } ;
            DELETE DATA { <#me> <http://xmlns.com/foaf/0.1/name> "John Doe" . }
        `;
        const actual = 'INSERT DATA { <#me> <http://xmlns.com/foaf/0.1/name> "Amy Doe" . }';

        // Act
        const result = sparqlEquals(expected, actual);

        // Assert
        expect(result.success).toBe(false);
    });

    it('Compares sparql triples', () => {
        // Arrange
        const expected = 'INSERT DATA { <#me> a <http://xmlns.com/foaf/0.1/Person> . }';
        const actual = 'INSERT DATA { <#me> <http://xmlns.com/foaf/0.1/name> "Amy Doe" . }';

        // Act
        const result = sparqlEquals(expected, actual);

        // Assert
        expect(result.success).toBe(false);
    });

    it('Compares expanded ordered lists in Turtle', () => {
        // Arrange
        const expected = `
            @prefix schema: <https://schema.org/> .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen" ;
                schema:recipeIngredient ( "Broth" "Noodles" ) .
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .
            @prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen" ;
                schema:recipeIngredient _:b0 .

            _:b0
                rdf:first "Broth" ;
                rdf:rest _:b1 .

            _:b1
                rdf:first "Noodles" ;
                rdf:rest rdf:nil .
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(true);
    });

    it('Compares different ordered lists in Turtle', () => {
        // Arrange
        const expected = `
            @prefix schema: <https://schema.org/> .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen" ;
                schema:recipeIngredient ( "Broth" "Noodles" ) .
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen" ;
                schema:recipeIngredient ( "Noodles" "Broth" ) .
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(false);
    });

    it('Compares different unordered lists in Turtle', () => {
        // Arrange
        const expected = `
            @prefix schema: <https://schema.org/> .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen" ;
                schema:recipeIngredient "Broth", "Noodles" .
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen" ;
                schema:recipeIngredient "Noodles", "Broth" .
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(true);
    });

    it('Compares sparql using regex patterns', () => {
        // Arrange
        const expected = `
            INSERT DATA {
                @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
                @prefix foaf: <http://xmlns.com/foaf/> .
                @prefix purl: <http://purl.org/dc/terms/> .

                <#me>
                    foaf:name "[[.*]] Doe" ;
                    foaf:age 42 .

                <#something-[[.*]]>
                    purl:created "[[.*]]"^^xsd:dateTime ;
                    purl:modified "2021-01-16T[[.*]]"^^xsd:dateTime ;
                    purl:available "2021-01-16T12:34:56Z"^^xsd:dateTime .
            }
        `;
        const actual = `
            INSERT DATA {
                @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
                @prefix foaf: <http://xmlns.com/foaf/> .
                @prefix purl: <http://purl.org/dc/terms/> .

                <#me>
                    foaf:name "John Doe" ;
                    foaf:age 42 .

                <#something-123456>
                    purl:created "2021-01-16T12:12:50.123Z"^^xsd:dateTime ;
                    purl:modified "2021-01-16T12:12:50.123Z"^^xsd:dateTime ;
                    purl:available "2021-01-16T12:34:56.000Z"^^xsd:dateTime .
            }
        `;

        // Act
        const result = sparqlEquals(expected, actual);

        // Assert
        expect(result.success).toBe(true);
    });

    it('supports aliases in regex patterns', () => {
        // Arrange
        const expected = `
            @prefix schema: <https://schema.org/> .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen" ;
                schema:recipeInstructions <#[[step-1][.*]]>, <#[[step-2][.*]]> .

            <#[[step-1][.*]]>
                a schema:HowToStep ;
                schema:text "Boil the noodles" .

            <#[[step-2][.*]]>
                a schema:HowToStep ;
                schema:text "Dip them into the broth" .
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen" ;
                schema:recipeInstructions <#ramen-step-1>, <#ramen-step-2> .

            <#ramen-step-1>
                a schema:HowToStep ;
                schema:text "Boil the noodles" .

            <#ramen-step-2>
                a schema:HowToStep ;
                schema:text "Dip them into the broth" .
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(true);
    });

    it('counts matching triples only once', () => {
        // Arrange
        const expected = `
            @prefix schema: <https://schema.org/> .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen", "Ramen" .
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen" ;
                schema:description "is life" .
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(false);
    });

    it('allows regex patterns to be mixed up', () => {
        // Arrange
        const expected = `
            @prefix schema: <https://schema.org/> .

            <#[[instruction-1][.*]]-operation-[[operation-1][.*]]> schema:object <#[[instruction-1][.*]]> .
            <#[[instruction-1][.*]]-metadata> schema:object <#[[instruction-1][.*]]> .
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .

            <#ramen-step-1-metadata> schema:object <#ramen-step-1> .
            <#ramen-step-1-operation-1> schema:object <#ramen-step-1> .
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(true);
    });

    it('rejects inconsistent aliases', () => {
        // Arrange
        const expected = `
            @prefix schema: <https://schema.org/> .

            <#[[instruction-1][.*]]-operation-[[operation-1][.*]]> schema:object <#[[instruction-1][.*]]> .
            <#[[instruction-1][.*]]-metadata> schema:object <#[[instruction-1][.*]]> .
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .

            <#ramen-step-1-metadata> schema:object <#ramen> .
            <#ramen-step-1-operation-1> schema:object <#ramen> .
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(false);
    });

    it('mixes aliased and unaliased patterns in the same value', () => {
        // Arrange
        const expected = `
            @prefix schema: <https://schema.org/> .

            <#[[.*]]-operation-[[operation][%uuid%]]> schema:object <#[[operation][%uuid%]]> .
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .

            <#ramen-operation-20421db7-0c7d-419c-b27e-2c9b3cc026b3>
                schema:object <#20421db7-0c7d-419c-b27e-2c9b3cc026b3> .
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(true);
    });

    it('matches built-in patterns', () => {
        // Arrange
        const expected = `
            @prefix schema: <https://schema.org/> .

            <#[[foobar][%uuid%]]> schema:description "Lorem ipsum" .
            <#[[%uuid%]]> schema:description "Dolor sit amet" .
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .

            <#20421db7-0c7d-419c-b27e-2c9b3cc026b3> schema:description "Lorem ipsum" .
            <#d4b41533-dd5d-4a66-9d3f-316f80f135b2> schema:description "Dolor sit amet" .
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(true);
    });

    it('aliases match regex patterns', () => {
        // Arrange
        const expected = `
            @prefix schema: <https://schema.org/> .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen" ;
                schema:recipeInstructions <#[[step-1][.*]]>, <#[[step-2][.*]]> .

            <#[[step-1][.*]]>
                a schema:HowToStep ;
                schema:text "Boil the noodles" .

            <#[[step-2][.*]]>
                a schema:HowToStep ;
                schema:text "Dip them into the broth" .
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen" ;
                schema:recipeInstructions <#ramen-step-1>, <#ramen-step-2> .

            <#ramen-step-1>
                a schema:HowToStep ;
                schema:text "Boil the noodles" .

            <#ramen-step-3>
                a schema:HowToStep ;
                schema:text "Dip them into the broth" .
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(false);
    });

    it('matches aliases regardless of triple order', () => {
        // Arrange
        const expected = `
            @prefix schema: <https://schema.org/> .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen" ;
                schema:recipeInstructions <#[[step-1][.*]]>, <#[[step-2][.*]]> .

            <#[[step-1][.*]]>
                a schema:HowToStep ;
                schema:text "Boil the noodles" .

            <#[[step-2][.*]]>
                a schema:HowToStep ;
                schema:text "Dip them into the broth" .
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .

            <#ramen-step-2>
                a schema:HowToStep ;
                schema:text "Dip them into the broth" .

            <#ramen-step-1>
                a schema:HowToStep ;
                schema:text "Boil the noodles" .

            <#ramen>
                a schema:Recipe ;
                schema:name "Ramen" ;
                schema:recipeInstructions <#ramen-step-2>, <#ramen-step-1> .
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(true);
    });

    it('matches competing patterns', () => {
        // Arrange
        const expected = `
            @prefix schema: <https://schema.org/> .

            <#[[.*]]> schema:name "Ramen" .
            <#[[%uuid%]]> schema:name "Ramen" .
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .

            <#20421db7-0c7d-419c-b27e-2c9b3cc026b3> schema:name "Ramen" .
            <#ramen> schema:name "Ramen" .
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(true);
    });

    it('shares aliases across sparql operations', () => {
        // Arrange
        const expected = `
            INSERT DATA { <#[[step][.*]]> a <https://schema.org/HowToStep> . } ;
            DELETE DATA { <#[[step][.*]]> <https://schema.org/text> "Boil the noodles" . }
        `;
        const matching = `
            INSERT DATA { <#ramen-step-1> a <https://schema.org/HowToStep> . } ;
            DELETE DATA { <#ramen-step-1> <https://schema.org/text> "Boil the noodles" . }
        `;
        const mismatching = `
            INSERT DATA { <#ramen-step-1> a <https://schema.org/HowToStep> . } ;
            DELETE DATA { <#ramen-step-2> <https://schema.org/text> "Boil the noodles" . }
        `;

        // Act
        const matchingResult = sparqlEquals(expected, matching);
        const mismatchingResult = sparqlEquals(expected, mismatching);

        // Assert
        expect(matchingResult.success).toBe(true);
        expect(mismatchingResult.success).toBe(false);
    });

    it('fails fast with interchangeable patterns', () => {
        // Arrange
        const steps = Array.from({ length: 20 }, (_, index) => index);
        const uuids = steps.map(() => crypto.randomUUID());
        const expected = `
            @prefix schema: <https://schema.org/> .

            ${steps.map(() => '<#[[%uuid%]]> a schema:HowToStep .').join('\n')}
            ${steps.map((step) => `<#[[step-${step}][%uuid%]]> schema:position ${step} .`).join('\n')}
            <#[[step-0][%uuid%]]> schema:name "Boil the noodles" .
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .

            ${steps.map(() => `<#${crypto.randomUUID()}> a schema:HowToStep .`).join('\n')}
            ${steps.map((step) => `<#${uuids[step]}> schema:position ${step} .`).join('\n')}
            <#${uuids[1]}> schema:name "Boil the noodles" .
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(false);
        expect(result.message).toContain('"Boil the noodles"');
    });

    it('matches large graphs', () => {
        // Arrange
        const steps = Array.from({ length: 6000 }, (_, index) => index);
        const expected = `
            @prefix schema: <https://schema.org/> .

            ${steps.map((step) => `<#[[step-${step}][.*]]> schema:position ${step} .`).join('\n')}
            ${steps.map((step) => `<#[[step-${step}][.*]]> schema:text "Step ${step}" .`).join('\n')}
        `;
        const actual = `
            @prefix schema: <https://schema.org/> .

            ${steps.map((step) => `<#step-${step}> schema:position ${step} .`).join('\n')}
            ${steps.map((step) => `<#step-${step}> schema:text "Step ${step}" .`).join('\n')}
        `;

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(true);
    });

    it('Reports malformed Turtle', () => {
        // Arrange
        const expected = '<#me> a <http://xmlns.com/foaf/0.1/Person> .';
        const actual = '<#me> a <http://xmlns.com/foaf/0.1/Person>';

        // Act
        const result = turtleEquals(expected, actual);

        // Assert
        expect(result.success).toBe(false);
        expect(result.message).toMatch(/^Couldn't parse actual Turtle: /);
        expect(result.message).not.toContain('expected');
    });

    it('Reports malformed sparql', () => {
        // Arrange
        const expected = 'INSERT DATA { <#me> a foaf:Person . }';
        const actual = 'INSERT DATA { <#me> a <http://xmlns.com/foaf/0.1/Person> . }';

        // Act
        const result = sparqlEquals(expected, actual);

        // Assert
        expect(result.success).toBe(false);
        expect(result.message).toMatch(/^Couldn't parse expected SPARQL: .*foaf/);
    });

    it('Reports malformed JSON-LD', async () => {
        // Arrange
        const expected = { '@context': { foaf: 42 }, '@id': '#me' };
        const actual = { '@id': '#me', '@type': 'http://xmlns.com/foaf/0.1/Person' };

        // Act
        const result = await jsonldEquals(expected, actual);

        // Assert
        expect(result.success).toBe(false);
        expect(result.message).toMatch(/^Couldn't parse expected JSON-LD: /);
    });
});
