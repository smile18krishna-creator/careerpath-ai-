const normalizeSafeUrl = (rawUrl, allowContact = true) => {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;

  let url = rawUrl.trim();
  if (!/^(https?:\/\/|mailto:|tel:)/i.test(url)) url = `https://${url}`;

  try {
    const parsedUrl = new URL(url);
    const allowedProtocols = allowContact
      ? ['http:', 'https:', 'mailto:', 'tel:']
      : ['http:', 'https:'];
    if (!allowedProtocols.includes(parsedUrl.protocol)) return null;
    if (['http:', 'https:'].includes(parsedUrl.protocol) && !parsedUrl.hostname) return null;
    if (['mailto:', 'tel:'].includes(parsedUrl.protocol) && !parsedUrl.pathname) return null;
    return parsedUrl;
  } catch {
    return null;
  }
};

const linkKey = (url) => url.toLowerCase().replace(/\/+$/, '');

const getProjectLinkLabel = (url) => {
  const hostname = new URL(url).hostname.toLowerCase();
  if (hostname.includes('github.com')) return 'GitHub';
  if (hostname.includes('gitlab.com')) return 'Repository';
  return 'Live Demo';
};

const normalizeProjectData = (rawProjects) => {
  if (!Array.isArray(rawProjects)) return [];

  return rawProjects.map((project) => {
    if (typeof project === 'string') {
      return { name: project, description: '', links: [] };
    }

    const rawLinks = Array.isArray(project?.links) ? project.links : [];
    const seen = new Set();
    const links = rawLinks.flatMap((rawLink) => {
      const rawUrl = typeof rawLink === 'string' ? rawLink : rawLink?.url;
      const parsedUrl = normalizeSafeUrl(rawUrl, false);
      if (!parsedUrl) return [];

      const url = parsedUrl.href;
      const key = linkKey(url);
      if (seen.has(key)) return [];
      seen.add(key);
      return [{
        label: typeof rawLink?.label === 'string' ? rawLink.label : getProjectLinkLabel(url),
        url,
      }];
    });

    return {
      name: project?.name || project?.title || '',
      description: project?.description || '',
      links,
    };
  });
};

const normalizeProfileLinks = (parsed, aiData, structured, projectUrlKeys) => {
  const links = [];
  const seen = new Set();
  const addLink = (label, rawUrl) => {
    const parsedUrl = normalizeSafeUrl(rawUrl);
    if (!parsedUrl) return;

    const url = parsedUrl.href;
    const key = linkKey(url);
    if (seen.has(key) || projectUrlKeys.has(key)) return;
    seen.add(key);

    const hostname = parsedUrl.hostname.toLowerCase();
    const explicitLabel = typeof label === 'string' ? label.trim() : '';
    const genericLabel = ['link', 'other link', 'resume link'].includes(explicitLabel.toLowerCase());
    const inferredLabel = parsedUrl.protocol === 'mailto:'
      ? 'Email'
      : hostname.includes('github.com')
        ? (parsedUrl.pathname.split('/').filter(Boolean).length <= 1 ? 'GitHub Profile' : 'GitHub')
        : hostname.includes('linkedin.com')
          ? 'LinkedIn'
          : /portfolio|vercel\.app|netlify\.app|github\.io/.test(hostname)
            ? 'Portfolio'
            : 'Other link';
    links.push({
      label: explicitLabel && !genericLabel ? explicitLabel : inferredLabel,
      url,
    });
  };

  const profileLinkSources = [
    parsed?.profile_links,
    aiData?.profile_links,
    structured?.links,
    aiData?.links,
    parsed?.links,
  ];
  profileLinkSources.forEach((source) => {
    if (!Array.isArray(source)) return;
    source.forEach((link) => {
      if (typeof link === 'string') addLink('', link);
      else addLink(link?.label, link?.url);
    });
  });

  addLink('GitHub Profile', structured?.github_url || aiData?.github_url || parsed?.github_url);
  addLink('LinkedIn', structured?.linkedin_url || aiData?.linkedin_url || parsed?.linkedin_url);
  addLink('Portfolio', structured?.portfolio_url || aiData?.portfolio_url || parsed?.portfolio_url);

  const extractedLinks = [
    ...(Array.isArray(parsed?.extracted_links) ? parsed.extracted_links : []),
    ...(Array.isArray(aiData?.extracted_links) ? aiData.extracted_links : []),
  ];
  extractedLinks.forEach((url) => addLink('', url));
  return links;
};

const normalizeSuggestedRoles = (parsed, aiData, mainSection) => {
  const importantFeatures = mainSection?.important_features;
  const roleSources = [
    parsed?.suggested_roles,
    parsed?.suggested_role_categories,
    aiData?.suggested_roles,
    aiData?.suggested_role_categories,
    importantFeatures?.suggested_roles,
    parsed?.ai_analysis?.suggested_roles,
    parsed?.ai_analysis?.suggested_role_categories,
    parsed?.ai_analysis?.main_section?.important_features?.suggested_roles,
  ];
  const roles = roleSources.flatMap((source) => Array.isArray(source) ? source : []);
  const normalizedRoles = [...new Set(
    roles.filter((role) => typeof role === 'string').map((role) => role.trim()).filter(Boolean),
  )];
  if (normalizedRoles.length) return normalizedRoles;

  const fallbackRole = mainSection?.target_role || parsed?.target_role;
  return typeof fallbackRole === 'string' && fallbackRole.trim() ? [fallbackRole.trim()] : [];
};

export const normalizeResumeAnalysis = (parsed = {}, aiData = null) => {
  const structured = aiData?.structured_resume || parsed;
  const mainSection = aiData?.main_section || parsed?.main_section;
  const projects = normalizeProjectData(
    structured?.projects || aiData?.projects || parsed?.projects,
  );
  const projectUrlKeys = new Set(
    projects.flatMap((project) => project.links.map((link) => linkKey(link.url))),
  );
  const importantFeatures = mainSection?.important_features;
  const rawStrengths = parsed?.strengths
    || aiData?.strengths
    || (Array.isArray(importantFeatures)
      ? importantFeatures
      : importantFeatures?.key_strengths);
  const extractedLinks = normalizeProfileLinks(parsed, aiData, structured, projectUrlKeys);
  const certificateLinks = extractedLinks.filter(({ label, url }) =>
    /\b(cert|certificate|certification|credential|verify|verification|badges?|credly)\b/i
      .test(`${label} ${url}`));

  return {
    strengths: Array.isArray(rawStrengths) ? rawStrengths : [],
    missingInfo: Array.isArray(mainSection?.missed_in_resume) ? mainSection.missed_in_resume : [],
    roleCategories: normalizeSuggestedRoles(parsed, aiData, mainSection),
    extractedLinks,
    profileLinks: extractedLinks.filter((link) => !certificateLinks.includes(link)),
    certificateLinks,
    projects,
  };
};

export const normalizeAtsAssessment = (parsed = {}, aiData = null) => {
  const importantFeatures = aiData?.main_section?.important_features
    || parsed?.ai_analysis?.main_section?.important_features;
  const rawScore = aiData?.ats_score ?? parsed?.ats_score ?? importantFeatures?.ats_score;
  const rawBreakdown = aiData?.ats_score_breakdown
    ?? parsed?.ats_score_breakdown
    ?? importantFeatures?.ats_score_breakdown;

  return {
    atsScore: Number.isInteger(rawScore) && rawScore >= 0 && rawScore <= 100
      ? rawScore
      : null,
    atsScoreBreakdown: Array.isArray(rawBreakdown)
      ? [...new Set(
          rawBreakdown
            .filter((item) => typeof item === 'string')
            .map((item) => item.trim())
            .filter(Boolean),
        )]
      : [],
  };
};
