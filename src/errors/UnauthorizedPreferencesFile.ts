import { JSError } from '@noeldemartin/utils';

export default class UnauthorizedPreferencesFile extends JSError {
    public readonly url: string;

    constructor(url: string, message: string) {
        super(message);

        this.url = url;
    }
}
