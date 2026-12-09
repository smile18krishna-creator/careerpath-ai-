const dataByUser = new Map();
const requestsByUser = new Map();
const generationsByUser = new Map();
const keyGenerationsByUser = new Map();

const normalizeUserId = (userId) => (userId == null ? '' : String(userId));

const getUserMap = (map, userId) => {
  const key = normalizeUserId(userId);
  if (!key) return null;
  if (!map.has(key)) map.set(key, new Map());
  return map.get(key);
};

const getKeyGeneration = (userId, key) =>
  getUserMap(keyGenerationsByUser, userId)?.get(key) || 0;

const resumeMetadataKey = (userId) => `careerpath_resume_metadata_${normalizeUserId(userId)}`;

export const getUserCachedData = (userId, key) => {
  const userData = getUserMap(dataByUser, userId);
  return userData?.get(key);
};

export const setUserCachedData = (userId, key, value) => {
  const userData = getUserMap(dataByUser, userId);
  if (!userData) return value;
  userData.set(key, value);
  return value;
};

export const loadUserCachedData = (userId, key, loader) => {
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) return Promise.reject(new Error('A user ID is required to load cached data.'));

  const userData = getUserMap(dataByUser, normalizedUserId);
  if (userData.has(key)) return Promise.resolve(userData.get(key));

  const userRequests = getUserMap(requestsByUser, normalizedUserId);
  if (userRequests.has(key)) return userRequests.get(key);

  const generation = generationsByUser.get(normalizedUserId) || 0;
  const keyGeneration = getKeyGeneration(normalizedUserId, key);
  let request;
  request = Promise.resolve()
    .then(loader)
    .then((value) => {
      if (
        (generationsByUser.get(normalizedUserId) || 0) === generation
        && getKeyGeneration(normalizedUserId, key) === keyGeneration
      ) {
        setUserCachedData(normalizedUserId, key, value);
      }
      return value;
    })
    .finally(() => {
      if (userRequests.get(key) === request) userRequests.delete(key);
    });

  userRequests.set(key, request);
  return request;
};

export const invalidateUserDataCache = (userId, keys = null) => {
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) return;

  if (Array.isArray(keys)) {
    const userData = getUserMap(dataByUser, normalizedUserId);
    const userRequests = getUserMap(requestsByUser, normalizedUserId);
    const keyGenerations = getUserMap(keyGenerationsByUser, normalizedUserId);

    keys.forEach((keyOrPrefix) => {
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
        return;
      }

      keyGenerations.set(keyOrPrefix, (keyGenerations.get(keyOrPrefix) || 0) + 1);
      userData.delete(keyOrPrefix);
      userRequests.delete(keyOrPrefix);
    });
    return;
  }

  generationsByUser.set(
    normalizedUserId,
    (generationsByUser.get(normalizedUserId) || 0) + 1,
  );
  dataByUser.delete(normalizedUserId);
  requestsByUser.delete(normalizedUserId);
  keyGenerationsByUser.delete(normalizedUserId);
};

export const clearUserDataCache = (userId) => {
  const normalizedUserId = normalizeUserId(userId);
  if (!normalizedUserId) return;
  invalidateUserDataCache(normalizedUserId);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(resumeMetadataKey(normalizedUserId));
    } catch (error) {
      console.warn('Could not clear cached resume metadata:', error);
    }
  }
};

export const getStoredResumeMetadata = (userId) => {
  const cached = getUserCachedData(userId, 'activeResumeMetadata');
  if (cached) return cached;

  if (typeof window === 'undefined' || !normalizeUserId(userId)) return null;

  try {
    const stored = JSON.parse(window.localStorage.getItem(resumeMetadataKey(userId)) || 'null');
    return stored && typeof stored.filename === 'string' ? stored : null;
  } catch (error) {
    console.warn('Could not read cached resume metadata:', error);
    return null;
  }
};

export const setStoredResumeMetadata = (userId, metadata) => {
  if (!normalizeUserId(userId)) return;
  setUserCachedData(userId, 'activeResumeMetadata', metadata);

  if (typeof window === 'undefined') return;
  try {
    if (metadata) {
      window.localStorage.setItem(resumeMetadataKey(userId), JSON.stringify(metadata));
    } else {
      window.localStorage.removeItem(resumeMetadataKey(userId));
    }
  } catch (error) {
    console.warn('Could not persist resume metadata:', error);
  }
};
