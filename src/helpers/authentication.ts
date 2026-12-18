import type { Nullable } from '@noeldemartin/utils';
import {
    arrayUnique,
    fail,
    objectWithoutEmpty,
    silenced,
    urlClean,
    urlParentDirectory,
    urlResolve,
    urlRoot,
} from '@noeldemartin/utils';

import NotFound from '../errors/NotFound';
import Unauthorized from '../errors/Unauthorized';
import type SolidDocument from '../models/SolidDocument';
import SolidStore from '../models/SolidStore';
import { fetchSolidDocument } from './io';
import type { FetchOptions, FetchSolidDocumentOptions } from './io';

type ProfileDocument = SolidDocument | 'unauthorized' | 'missing' | 'failed';

interface ProfileDocumentLinks {
    linkedUrls: string[];
    profileDocumentUrls: string[];
    preferencesFileUrls: string[];
}

interface CrawledProfileDocuments {
    documents: Record<string, ProfileDocument>;
    profileDocumentUrls: Set<string>;
    preferencesFileUrls: string[];
}

function isLoaded(document: ProfileDocument | undefined): document is SolidDocument {
    return typeof document === 'object';
}

function isUserWritable(document: ProfileDocument | undefined): boolean {
    return isLoaded(document) && document.isUserWritable();
}

function getLinkedObjectUrls(document: SolidDocument, webId: string, predicate: string): string[] {
    return document
        .statements(webId, predicate)
        .filter((quad) => quad.object.termType === 'NamedNode')
        .map((quad) => urlClean(quad.object.value, { fragment: false }));
}

function getPrimaryTopicSubjectUrls(document: SolidDocument, webId: string): string[] {
    return document
        .statements(undefined, 'foaf:primaryTopic', webId)
        .filter((quad) => quad.subject.termType === 'NamedNode')
        .map((quad) => urlClean(quad.subject.value, { fragment: false }));
}

function getProfileDocumentLinks(document: SolidDocument, webId: string): ProfileDocumentLinks {
    const seeAlsoUrls = getLinkedObjectUrls(document, webId, 'rdfs:seeAlso');
    const isPrimaryTopicOfUrls = getLinkedObjectUrls(document, webId, 'foaf:isPrimaryTopicOf');
    const preferencesFileUrls = getLinkedObjectUrls(document, webId, 'pim:preferencesFile');
    const primaryTopicSubjectUrls = getPrimaryTopicSubjectUrls(document, webId);

    return {
        linkedUrls: [...seeAlsoUrls, ...isPrimaryTopicOfUrls, ...preferencesFileUrls, ...primaryTopicSubjectUrls],
        profileDocumentUrls: [...isPrimaryTopicOfUrls, ...primaryTopicSubjectUrls],
        preferencesFileUrls,
    };
}

async function fetchProfileDocument(url: string, options?: FetchSolidDocumentOptions): Promise<ProfileDocument> {
    try {
        return await fetchSolidDocument(url, options);
    } catch (error) {
        if (error instanceof Unauthorized) {
            return 'unauthorized';
        }

        if (error instanceof NotFound) {
            return 'missing';
        }

        // oxlint-disable-next-line no-console
        console.warn(`Could not read profile document at ${url}`, error);

        return 'failed';
    }
}

async function crawlProfileDocuments(
    webId: string,
    webIdDocument: SolidDocument,
    maxDepth: number,
    options?: FetchSolidDocumentOptions,
): Promise<CrawledProfileDocuments> {
    const crawled: CrawledProfileDocuments = {
        documents: { [webIdDocument.url]: webIdDocument },
        profileDocumentUrls: new Set([webIdDocument.url]),
        preferencesFileUrls: [],
    };
    const followLinks = (document: SolidDocument): string[] => {
        const links = getProfileDocumentLinks(document, webId);

        links.profileDocumentUrls.forEach((url) => crawled.profileDocumentUrls.add(url));
        crawled.preferencesFileUrls.push(...links.preferencesFileUrls);

        return links.linkedUrls;
    };

    let pendingUrls = followLinks(webIdDocument);

    for (let depth = 1; depth <= maxDepth && pendingUrls.length > 0; depth++) {
        const linkedUrls: string[] = [];

        for (const url of arrayUnique(pendingUrls)) {
            if (url in crawled.documents) {
                continue;
            }

            const document = await fetchProfileDocument(url, options);

            crawled.documents[url] = document;

            if (isLoaded(document)) {
                linkedUrls.push(...followLinks(document));
            }
        }

        pendingUrls = linkedUrls;
    }

    return crawled;
}

function mergeProfileDocuments(documents: Record<string, ProfileDocument>): SolidStore {
    const store = new SolidStore();

    Object.values(documents)
        .filter(isLoaded)
        .forEach((document) => store.addQuads(document.getQuads()));

    return store;
}

function getDocumentUrls(
    documents: Record<string, ProfileDocument>,
    state: Exclude<ProfileDocument, SolidDocument>,
): string[] {
    return Object.entries(documents)
        .filter(([_, document]) => document === state)
        .map(([url]) => url);
}

function getPrivateDocumentUrls(webId: string, crawled: CrawledProfileDocuments): string[] {
    const preferencesFiles = arrayUnique(crawled.preferencesFileUrls)
        .map((url) => crawled.documents[url])
        .filter(isLoaded);

    return arrayUnique(
        preferencesFiles.flatMap((preferencesFile) => getLinkedObjectUrls(preferencesFile, webId, 'rdfs:seeAlso')),
    );
}

function findWritableProfileUrl(
    webIdDocument: SolidDocument,
    crawled: CrawledProfileDocuments,
    privateDocumentUrls: string[],
): string | null {
    if (webIdDocument.isUserWritable()) {
        return webIdDocument.responseUrl;
    }

    const isPublicProfile = (url: string) => crawled.profileDocumentUrls.has(url) && !privateDocumentUrls.includes(url);

    const fallbackUrl = Object.keys(crawled.documents).find(
        (url) => isPublicProfile(url) && isUserWritable(crawled.documents[url]),
    );
    const fallback = fallbackUrl ? crawled.documents[fallbackUrl] : undefined;

    return isLoaded(fallback) ? fallback.responseUrl : null;
}

function isWritablePersonalProfile(document: ProfileDocument | undefined): boolean {
    return isLoaded(document) && document.isUserWritable() && document.isPersonalProfile();
}

function findWritablePrivateProfileUrl(crawled: CrawledProfileDocuments, privateDocumentUrls: string[]): string | null {
    const url = privateDocumentUrls.find((url) => isWritablePersonalProfile(crawled.documents[url]));
    const document = url ? crawled.documents[url] : undefined;

    return isLoaded(document) ? document.responseUrl : null;
}

async function fetchExtendedUserProfile(
    webId: string,
    webIdDocument: SolidDocument,
    maxDepth: number,
    options?: FetchSolidDocumentOptions,
): Promise<{
    store: SolidStore;
    unauthorizedDocumentUrls: string[];
    unreadableDocumentUrls: string[];
    missingDocumentUrls: string[];
    writableProfileUrl: string | null;
    writablePrivateProfileUrl: string | null;
    preferencesFileUrl?: string;
}> {
    const crawled = await crawlProfileDocuments(webId, webIdDocument, maxDepth, options);
    const privateDocumentUrls = getPrivateDocumentUrls(webId, crawled);

    return {
        store: mergeProfileDocuments(crawled.documents),
        preferencesFileUrl: crawled.preferencesFileUrls[0],
        unauthorizedDocumentUrls: getDocumentUrls(crawled.documents, 'unauthorized'),
        unreadableDocumentUrls: getDocumentUrls(crawled.documents, 'failed'),
        missingDocumentUrls: getDocumentUrls(crawled.documents, 'missing'),
        writableProfileUrl: findWritableProfileUrl(webIdDocument, crawled, privateDocumentUrls),
        writablePrivateProfileUrl: findWritablePrivateProfileUrl(crawled, privateDocumentUrls),
    };
}

async function fetchUserProfile(webId: string, options: FetchUserProfileOptions = {}): Promise<SolidUserProfile> {
    const shallow = !!options.shallow;
    const requestOptions: FetchSolidDocumentOptions = {
        fetch: options.fetch,

        // Needed for CSS v7.1.3.
        // See https://github.com/CommunitySolidServer/CommunitySolidServer/issues/1972
        cache: 'no-store',
    };

    const documentUrl = urlClean(webId, { fragment: false });
    const document = await fetchSolidDocument(documentUrl, requestOptions);

    if (!document.isPersonalProfile() && !document.contains(webId, 'solid:oidcIssuer')) {
        throw new Error(`${webId} is not a valid webId.`);
    }

    const {
        store,
        writableProfileUrl,
        writablePrivateProfileUrl,
        unauthorizedDocumentUrls,
        unreadableDocumentUrls,
        missingDocumentUrls,
        preferencesFileUrl,
    } = await fetchExtendedUserProfile(webId, document, shallow ? 0 : (options.maxDepth ?? 3), requestOptions);
    const storageUrls = store
        .statements(webId, 'pim:storage')
        .map((storage) => urlResolve(documentUrl, storage.object.value));
    const getTypeIndexUrls = (predicate: string) =>
        arrayUnique(store.statements(webId, predicate).map((statement) => statement.object.value));

    if (!shallow && storageUrls.length === 0) {
        const storageUrl = await discoverStorageUrl(urlParentDirectory(documentUrl), requestOptions);

        storageUrls.push(storageUrl ?? fail(`Could not find any storage for ${webId}.`));
    }

    await options.onLoaded?.(store);

    return {
        webId,
        shallow,
        primaryProfileUrl: document.responseUrl,
        unauthorizedDocumentUrls,
        unreadableDocumentUrls,
        missingDocumentUrls,
        writableProfileUrl,
        writablePrivateProfileUrl,
        storageUrls: arrayUnique(storageUrls),
        publicTypeIndexUrls: getTypeIndexUrls('solid:publicTypeIndex'),
        privateTypeIndexUrls: getTypeIndexUrls('solid:privateTypeIndex'),
        ...objectWithoutEmpty({
            preferencesFileUrl,
            name: store.statement(webId, 'vcard:fn')?.object.value ?? store.statement(webId, 'foaf:name')?.object.value,
            avatarUrl:
                store.statement(webId, 'vcard:hasPhoto')?.object.value ??
                store.statement(webId, 'foaf:img')?.object.value,
            oidcIssuerUrl: document.statement(webId, 'solid:oidcIssuer')?.object.value,
        }),
    } as SolidUserProfile;
}

async function discoverStorageUrl(
    parentUrl: string | null,
    requestOptions: FetchSolidDocumentOptions,
): Promise<string | null> {
    if (!parentUrl) {
        return null;
    }

    const parentDocument = await silenced(fetchSolidDocument(parentUrl, requestOptions));

    if (parentDocument?.isStorage()) {
        return parentUrl;
    }

    return discoverStorageUrl(urlParentDirectory(parentUrl), requestOptions);
}

export interface SolidUserProfileBase {
    webId: string;
    primaryProfileUrl?: string;
    writableProfileUrl?: Nullable<string>;
    writablePrivateProfileUrl?: Nullable<string>;
    unauthorizedDocumentUrls: string[];
    unreadableDocumentUrls: string[];
    missingDocumentUrls: string[];
    name?: string;
    avatarUrl?: string;
    oidcIssuerUrl?: string;
    preferencesFileUrl?: string;
    publicTypeIndexUrls: string[];
    privateTypeIndexUrls: string[];
}

export interface CompleteSolidUserProfile extends SolidUserProfileBase {
    shallow: false;
    storageUrls: [string, ...string[]];
}

export interface ShallowSolidUserProfile extends SolidUserProfileBase {
    shallow: true;
    storageUrls: string[];
}

export interface FetchUserProfileOptions extends FetchOptions {
    shallow?: boolean;
    maxDepth?: number;
    onLoaded?(store: SolidStore): unknown;
}

export interface FetchLoginUserProfileOptions extends FetchUserProfileOptions {
    required?: boolean;
}

export type SolidUserProfile = CompleteSolidUserProfile | ShallowSolidUserProfile;

export type FetchLoginUserProfileOptionsShallow = { shallow: true };
export type FetchLoginUserProfileOptionsNotShallow = { shallow?: false };
export type FetchLoginUserProfileOptionsRequired = { required: true };

export async function fetchLoginUserProfile(
    loginUrl: string,
    options: FetchLoginUserProfileOptions & FetchLoginUserProfileOptionsRequired & FetchLoginUserProfileOptionsShallow,
): Promise<ShallowSolidUserProfile>;
export async function fetchLoginUserProfile(
    loginUrl: string,
    options: FetchLoginUserProfileOptions &
        FetchLoginUserProfileOptionsRequired &
        FetchLoginUserProfileOptionsNotShallow,
): Promise<CompleteSolidUserProfile>;
export async function fetchLoginUserProfile(
    loginUrl: string,
    options: FetchLoginUserProfileOptions & FetchLoginUserProfileOptionsRequired,
): Promise<SolidUserProfile>;
export async function fetchLoginUserProfile(
    loginUrl: string,
    options: FetchLoginUserProfileOptions & FetchLoginUserProfileOptionsShallow,
): Promise<ShallowSolidUserProfile | null>;
export async function fetchLoginUserProfile(
    loginUrl: string,
    options?: FetchLoginUserProfileOptions & FetchLoginUserProfileOptionsNotShallow,
): Promise<CompleteSolidUserProfile | null>;
export async function fetchLoginUserProfile(
    loginUrl: string,
    options?: FetchLoginUserProfileOptions,
): Promise<SolidUserProfile | null>;
export async function fetchLoginUserProfile(
    loginUrl: string,
    options: FetchLoginUserProfileOptions = {},
): Promise<SolidUserProfile | null> {
    if (options.required) {
        return fetchUserProfile(loginUrl, options);
    }

    const fetchProfile = silenced((url) => fetchUserProfile(url, options));

    return (
        (await fetchProfile(loginUrl)) ??
        (await fetchProfile(loginUrl.replace(/\/$/, '').concat('/profile/card#me'))) ??
        (await fetchProfile(urlRoot(loginUrl).concat('/profile/card#me')))
    );
}
