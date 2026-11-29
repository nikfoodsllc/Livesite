import { buildHomeMenu, type HomeMenuPayload } from './buildHomeMenu';
import { getCachedHomeMenu, setCachedHomeMenu } from './homeMenuCache';

/** The live menu for server-rendered pages (the same 5-minute cache the home page uses). Null when the database cannot be read. */
export async function loadMenu(label = 'page'): Promise<HomeMenuPayload | null> {
  try {
    const cached = getCachedHomeMenu();
    if (cached) return cached;
    const data = await buildHomeMenu();
    setCachedHomeMenu(data);
    return data;
  } catch (error) {
    console.error(`[${label}] could not read the menu`, error instanceof Error ? error.message : error);
    return null;
  }
}
