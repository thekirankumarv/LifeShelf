/** Drive's hidden folder for this app, where LifeShelf keeps its files. */
const HIDDEN = 'https://www.googleapis.com/auth/drive.appdata';
/** Files LifeShelf made in the visible folder it used before. Only needed to copy them over, so it is optional. */
const EARLIER = 'https://www.googleapis.com/auth/drive.file';

export const SCOPES = `openid email profile ${HIDDEN} ${EARLIER}`;
const covers = (granted: string | undefined, scope: string) => !!granted?.split(' ').includes(scope);
export const coversHidden = (granted?: string) => covers(granted, HIDDEN);
export const coversEarlier = (granted?: string) => covers(granted, EARLIER);
