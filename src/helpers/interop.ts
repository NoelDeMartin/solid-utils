import UnauthorizedPreferencesFile from '@noeldemartin/solid-utils/errors/UnauthorizedPreferencesFile';
import type { CompleteSolidUserProfile } from '@noeldemartin/solid-utils/helpers/authentication';
import { createSolidDocument, solidDocumentExists, updateSolidDocument } from '@noeldemartin/solid-utils/helpers/io';
import type { FetchOptions } from '@noeldemartin/solid-utils/helpers/io';
import { expandIRI } from '@noeldemartin/solid-utils/helpers/vocabs';
import RDFNamedNode from '@noeldemartin/solid-utils/rdf/RDFNamedNode';
import RDFQuad from '@noeldemartin/solid-utils/rdf/RDFQuad';
import SparqlUpdate from '@noeldemartin/solid-utils/rdf/SparqlUpdate';
import { uuid } from '@noeldemartin/utils';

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

export async function findOrCreatePreferencesFile(
    user: CompleteSolidUserProfile,
    options: FetchOptions = {},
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

    const preferencesFileUrl = await mintSettingsDocumentUrl(user, 'preferences', options);

    await createSolidDocument(preferencesFileUrl, '<> a <http://www.w3.org/ns/pim/space#ConfigurationFile> .', options);
    await linkFromDocument(user.writableProfileUrl, user.webId, 'pim:preferencesFile', preferencesFileUrl, options);

    return preferencesFileUrl;
}

export async function findOrCreatePrivateProfile(
    user: CompleteSolidUserProfile,
    options: FetchOptions = {},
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
