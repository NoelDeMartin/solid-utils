import UnauthorizedPreferencesFile from '@noeldemartin/solid-utils/errors/UnauthorizedPreferencesFile';
import type { CompleteSolidUserProfile } from '@noeldemartin/solid-utils/helpers/authentication';
import { createSolidDocument, solidDocumentExists, updateSolidDocument } from '@noeldemartin/solid-utils/helpers/io';
import type { FetchOptions } from '@noeldemartin/solid-utils/helpers/io';
import { expandIRI } from '@noeldemartin/solid-utils/helpers/vocabs';
import RDFNamedNode from '@noeldemartin/solid-utils/rdf/RDFNamedNode';
import RDFQuad from '@noeldemartin/solid-utils/rdf/RDFQuad';
import SparqlUpdate from '@noeldemartin/solid-utils/rdf/SparqlUpdate';
import { uuid } from '@noeldemartin/utils';

const webIdProfileLinkSpecs = {
    'pim:preferencesFile': 'https://solid.github.io/webid-profile/#private-preferences',
    'solid:publicTypeIndex': 'https://solid.github.io/type-indexes/#supplying-missing-type-index-documents',
} satisfies Record<WebIdProfileLinkPredicate, string>;

export type WebIdProfileLinkPredicate = 'pim:preferencesFile' | 'solid:publicTypeIndex';

export interface WebIdProfileLinkOptions extends FetchOptions {
    allowExtendedProfile?: boolean;
}

export async function mintSettingsDocumentUrl(
    user: CompleteSolidUserProfile,
    name: string,
    options: FetchOptions = {},
): Promise<string> {
    const url = `${user.storageUrls[0]}settings/${name}`;

    return (await solidDocumentExists(url, options)) ? `${url}-${uuid()}` : url;
}

export async function linkFromDocument(
    documentUrl: string,
    webId: string,
    predicate: string,
    url: string,
    options: FetchOptions = {},
): Promise<void> {
    const update = new SparqlUpdate().insert(
        new RDFQuad(new RDFNamedNode(webId), new RDFNamedNode(expandIRI(predicate)), new RDFNamedNode(url)),
    );

    await updateSolidDocument(documentUrl, update, options);
}

export function prepareWebIdProfileLink(
    { webId, primaryProfileUrl, writableProfileUrl }: CompleteSolidUserProfile,
    predicate: WebIdProfileLinkPredicate,
    options: WebIdProfileLinkOptions = {},
): (url: string) => Promise<void> {
    if (!writableProfileUrl) {
        throw new Error(`Can't write ${predicate} without a writable profile document`);
    }

    const usesExtendedProfile = !!primaryProfileUrl && writableProfileUrl !== primaryProfileUrl;

    if (options.allowExtendedProfile === false) {
        if (!primaryProfileUrl) {
            throw new Error(`Can't write ${predicate} in strict mode because the primary WebID profile URL is unknown`);
        }

        if (usesExtendedProfile) {
            throw new Error(
                `Can't write ${predicate} because the primary WebID profile at ${primaryProfileUrl} is not writable`,
            );
        }
    }

    return async (url) => {
        await linkFromDocument(writableProfileUrl, webId, predicate, url, options);

        if (usesExtendedProfile) {
            // oxlint-disable-next-line no-console
            console.warn(
                `Wrote ${predicate} to the extended profile at ${writableProfileUrl} because the primary WebID profile ` +
                    `at ${primaryProfileUrl} is not writable. This behavior is not spec-compliant, so other clients may ` +
                    `miss the link. See ${webIdProfileLinkSpecs[predicate]}`,
            );
        }
    };
}

export async function findOrCreatePreferencesFile(
    user: CompleteSolidUserProfile,
    options: WebIdProfileLinkOptions = {},
): Promise<string> {
    if (user.preferencesFileUrl) {
        return user.preferencesFileUrl;
    }

    if (!user.writableProfileUrl) {
        throw new Error("Can't create preferences file without a writable profile document");
    }

    const unauthorizedDocumentUrl = user.unauthorizedDocumentUrls.find((url) =>
        user.storageUrls.some((storageUrl) => url.startsWith(storageUrl)),
    );

    if (unauthorizedDocumentUrl) {
        throw new UnauthorizedPreferencesFile(
            unauthorizedDocumentUrl,
            `Can't create preferences file because the document at ${unauthorizedDocumentUrl} ` +
                'could not be read (it may already link one)',
        );
    }

    const linkPreferencesFile = prepareWebIdProfileLink(user, 'pim:preferencesFile', options);
    const preferencesFileUrl = await mintSettingsDocumentUrl(user, 'preferences', options);

    await createSolidDocument(preferencesFileUrl, '<> a <http://www.w3.org/ns/pim/space#ConfigurationFile> .', options);
    await linkPreferencesFile(preferencesFileUrl);

    return preferencesFileUrl;
}

export async function findOrCreatePrivateProfile(
    user: CompleteSolidUserProfile,
    options: WebIdProfileLinkOptions = {},
): Promise<string> {
    if (user.writablePrivateProfileUrl) {
        return user.writablePrivateProfileUrl;
    }

    const preferencesFileUrl = await findOrCreatePreferencesFile(user, options);
    const privateProfileUrl = await mintSettingsDocumentUrl(user, 'privateProfile', options);

    await createSolidDocument(
        privateProfileUrl,
        `
            <> a <http://xmlns.com/foaf/0.1/PersonalProfileDocument> ;
                <http://xmlns.com/foaf/0.1/primaryTopic> <${user.webId}> .
        `,
        options,
    );
    await linkFromDocument(preferencesFileUrl, user.webId, 'rdfs:seeAlso', privateProfileUrl, options);

    return privateProfileUrl;
}
