const STORAGE_KEY_PREFIX = 'careerpath:api-cache:v1:';

const dataByUser = new Map();
const requestsByUser = new Map();
const generationsByUser = new Map();
const keyGenerationsByUser = new Map();

const normalizeUserId = (userId) => (userId == null ? '' : String(userId));

const getCurrentUserId = () => {
  try {
    const saved = JSON.parse(window.localStorage.getItem('careerpath_user') || '{}');
    return saved.id == null ? '' : String(saved.id);
  } catch {
    return '';
  }
};

const getSessionStorage = () => {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch (error) {
    console.warn('Could not access session cache storage:', error);
    return null;
  }
};

const getUserMap = (map, userId) => {
  const key = normalizeUserId(userId);
  if (!key) return null;
  if (!map.has(key)) map.set(key, new Map());
  return map.get(key);
};

const storageKey = (userId, key) => (
  `${STORAGE_KEY_PREFIX}${encodeURIComponent(normalizeUserId(userId))}:${key}`
);

const readStoredValue = (userId, key) => {
  const storage = getSessionStorage();
  if (!storage) return undefined;
  const storedKey = storageKey(userId, key);

  try {
    const stored = JSON.parse(storage.getItem(storedKey) || 'null');
    if (!stored || stored.version !== 1 || !Object.hasOwn(stored, 'data')) {
      if (storage.getItem(storedKey) !== null) storage.removeItem(storedKey);
      return undefined;
    }
    return stored.data;
  } catch (error) {
    console.warn(`Could not read cached data for "${key}":`, error);
    try {
      storage.removeItem(storedKey);
    } catch (removeError) {
      console.warn(`Could not remove invalid cached data for "${key}":`, removeError);
    }
    return undefined;
  }
};

const writeStoredValue = (userId, key, data) => {
  const storage = getSessionStorage();
  if (!storage) return;

  try {
    storage.setItem(storageKey(userId, key), JSON.stringify({ version: 1, data }));
  } catch (error) {
    console.warn(`Could not persist cached data for "${key}":`, error);
  }
};

const getKeyGeneration = (userId, key) =>
  getUserMap(keyGenerationsByUser, userId)?.get(key) || 0;

export const getCached = (key, userId = getCurrentUserId()) => {
  const userData = getUserMap(dataByUser, userId);
  if (!userData) return undefined;
  if (userData.has(key)) return userData.get(key);

  const storedValue = readStoredValue(userId, key);
  if (storedValue !== undefined) userData.set(key, storedValue);
  return storedValue;
};

export const setCached = (key, data, userId = getCurrentUserId()) => {
  const userData = getUserMap(dataByUser, userId);
  if (!userData) return data;
  userData.set(key, data);
  writeStoredValue(userId, key, data);
  return data;
};

export const fetchWithCache = (
  key,
  fetcher,
  { forceRefresh = false, userId = getCurrentUserId() } = {},
) => {
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) {
    return Promise.reject(new Error('A user ID is required to fetch cached data.'));
  }

  if (forceRefresh) invalidateCache(key, normalizedUserId);
  const cached = getCached(key, normalizedUserId);
  if (cached !== undefined) return Promise.resolve(cached);

  const userRequests = getUserMap(requestsByUser, normalizedUserId);
  if (userRequests.has(key)) return userRequests.get(key);

  const generation = generationsByUser.get(normalizedUserId) || 0;
  const keyGeneration = getKeyGeneration(normalizedUserId, key);
  let request;
  request = Promise.resolve()
    .then(fetcher)
    .then((value) => {
      if (
        (generationsByUser.get(normalizedUserId) || 0) === generation
        && getKeyGeneration(normalizedUserId, key) === keyGeneration
      ) {
        setCached(key, value, normalizedUserId);
      }
      return value;
    })
    .finally(() => {
      if (userRequests.get(key) === request) userRequests.delete(key);
    });

  userRequests.set(key, request);
  return request;
};

const removeStoredEntries = (userId, keys) => {
  const storage = getSessionStorage();
  if (!storage) return;

  const userPrefix = `${STORAGE_KEY_PREFIX}${encodeURIComponent(normalizeUserId(userId))}:`;
  try {
    const storedKeys = [];
    for (let index = 0; index < storage.length; index += 1) {
      const currentKey = storage.key(index);
      if (currentKey?.startsWith(userPrefix)) storedKeys.push(currentKey);
    }

    storedKeys.forEach((currentKey) => {
      const resourceKey = currentKey.slice(userPrefix.length);
      if (keys.some((key) => (
        key.endsWith('*')
          ? resourceKey.startsWith(key.slice(0, -1))
          : resourceKey === key
      ))) {
        storage.removeItem(currentKey);
      }
    });
  } catch (error) {
    console.warn('Could not invalidate persisted session cache:', error);
  }
};

export const invalidateCache = (prefixesOrKeys, userId = getCurrentUserId()) => {
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) return;
  const keys = Array.isArray(prefixesOrKeys) ? prefixesOrKeys : [prefixesOrKeys];
  if (keys.length === 1 && keys[0] == null) {
    generationsByUser.set(
      normalizedUserId,
      (generationsByUser.get(normalizedUserId) || 0) + 1,
    );
    dataByUser.delete(normalizedUserId);
    requestsByUser.delete(normalizedUserId);
    keyGenerationsByUser.delete(normalizedUserId);
    removeStoredEntries(normalizedUserId, ['*']);
    return;
  }

  const userData = getUserMap(dataByUser, normalizedUserId);
  const userRequests = getUserMap(requestsByUser, normalizedUserId);
  const keyGenerations = getUserMap(keyGenerationsByUser, normalizedUserId);

  keys.forEach((keyOrPrefix) => {
    if (typeof keyOrPrefix !== 'string') return;
    if (keyOrPrefix.endsWith('*')) {
      const prefix = keyOrPrefix.slice(0, -1);
      const matchingKeys = new Set([
        ...userData.keys(),
        ...userRequests.keys(),
        ...keyGenerations.keys(),
      ]);
      matchingKeys.forEach((key) => {
        if (!key.startsWith(prefix)) return;
        keyGenerations.set(key, (keyGenerations.get(key) || 0) + 1);
        userData.delete(key);
        userRequests.delete(key);
      });
    } else {
      keyGenerations.set(keyOrPrefix, (keyGenerations.get(keyOrPrefix) || 0) + 1);
      userData.delete(keyOrPrefix);
      userRequests.delete(keyOrPrefix);
    }
  });
  removeStoredEntries(normalizedUserId, keys);
};
