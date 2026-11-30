import {serveNativeBuildingBundle} from '../../../../server/native-building-bundle.mjs';
export const onRequestGet=({request})=>serveNativeBuildingBundle(request,{cache:globalThis.caches?.default});
