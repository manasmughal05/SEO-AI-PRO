import { GoogleGenAI, Type } from '@google/genai';

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function generateContentResilient(
  ai: GoogleGenAI,
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>,
  timeoutMs = 14_000
) {
  const attempts = [PRIMARY_MODEL, FALLBACK_MODEL];
  let lastError: unknown;
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await Promise.race([
        ai.models.generateContent({
          model: attempts[i],
          ...params,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`AI request timed out after ${timeoutMs}ms`)), timeoutMs)
        ),
      ]);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('429') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('timed out');
      if (!isTransient || i === attempts.length - 1) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  throw lastError;
}

export interface GeminiSiteAuditEnrichment {
  executiveSummary: string;
  aioAnalysis: {
    scoreAdjustment: number;
    entityClarity: string;
    contentClarityReport: string;
    aiReadabilityReport: string;
    semanticTopics: string[];
    strengths: string[];
    gaps: string[];
  };
  geoAnalysis: {
    scoreAdjustment: number;
    brandConsistency: string;
    citationReadiness: string;
    contentTrustAnalysis: string;
    strengths: string[];
    gaps: string[];
  };
  aeoAnalysis: {
    scoreAdjustment: number;
    snippetOpportunities: string[];
    faqSuggestions: string[];
    answerOptimizationRecommendations: string[];
  };
  eeatAnalysis: {
    scoreAdjustment: number;
    trustAssessment: string;
    experienceSignals: string;
    expertiseSignals: string;
    authoritativenessSignals: string;
    credibilityGaps: string[];
  };
  finalAssessment: {
    workingWell: string[];
    problemsDetected: string[];
    immediateAttention: string[];
    improveFirst: string;
    searchReadinessNextSteps: string[];
  };
  recommendations: Array<{
    module: 'SEO' | 'AEO' | 'AIO' | 'GEO' | 'E-E-A-T';
    priority: 'critical' | 'high' | 'medium' | 'low';
    title: string;
    rationale: string;
    actionSteps: string[];
    suggestedTitle: string;
    suggestedMetaDescription: string;
  }>;
  keywordInsights: Array<{
    keyword: string;
    intent: 'informational' | 'commercial' | 'transactional' | 'navigational';
    suggestion: string;
  }>;
}

export async function generateAuditAiInsights(input: {
  domain: string;
  targetKeywords: string[];
  pages: Array<{
    url: string;
    title: string | null;
    metaDescription: string | null;
    h1Text: string[];
    h2Text: string[];
    wordCount: number;
    schemaTypes: string[];
    textExcerpt: string;
    baseScores: {
      seo: number | null;
      aeo: number | null;
      aio: number | null;
      geo: number | null;
      eeat: number | null;
    };
  }>;
  topKeywords: string[];
}): Promise<GeminiSiteAuditEnrichment> {
  const ai = getAiClient();

  const prompt = `Analyze the following real crawled website data for "${input.domain}" and provide factual, actionable SEO, AEO (Answer Engine Optimization), AIO (AI Optimization), GEO (Generative Engine Optimization), and E-E-A-T intelligence.
STRICT RULES:
- Do NOT invent search-engine rankings, traffic numbers, brand mentions, citations, or backlink counts.
- Do NOT claim actual AI search rankings or visibility unless present in the crawled HTML below.
- Base every observation strictly on the provided crawled page data.

Target keywords specified by user: ${input.targetKeywords.length ? input.targetKeywords.join(', ') : 'None specified'}
Extracted high-frequency terms: ${input.topKeywords.join(', ') || 'None extracted'}

Crawled Pages (${input.pages.length}):
${input.pages
  .slice(0, 6)
  .map(
    (p, idx) => `
Page ${idx + 1}: ${p.url}
- Title: ${p.title ?? '(missing)'}
- Meta Description: ${p.metaDescription ?? '(missing)'}
- H1s: ${p.h1Text.join(' | ') || '(none)'}
- Sample H2s: ${p.h2Text.slice(0, 6).join(' | ') || '(none)'}
- Word Count: ${p.wordCount}
- Schema Types: ${p.schemaTypes.join(', ') || '(none)'}
- Base Deterministic Scores: SEO=${p.baseScores.seo ?? 'N/A'}, AEO=${p.baseScores.aeo ?? 'N/A'}, AIO=${p.baseScores.aio ?? 'N/A'}, GEO=${p.baseScores.geo ?? 'N/A'}, E-E-A-T=${p.baseScores.eeat ?? 'N/A'}
- Content Excerpt: ${p.textExcerpt.slice(0, 700)}
`
  )
  .join('\n')}

Keep scoreAdjustments strictly between -10 and +10 points based on semantic clarity, entity precision, and content authority observed in the excerpts. Provide 5 to 7 concrete, prioritized recommendations including ready-to-use suggestedTitle (50-60 chars) and suggestedMetaDescription (135-158 chars), plus a clear 5-part finalAssessment answering what is working well, what problems were detected, what needs immediate attention, what to improve first, and how to increase search readiness.`;

  const response = await generateContentResilient(ai, {
    contents: prompt,
    config: {
      systemInstruction:
        'You are a senior technical SEO, AEO, AIO, GEO, and E-E-A-T strategist. Be precise, factual, and grounded only in the crawled data provided.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          executiveSummary: { type: Type.STRING },
          aioAnalysis: {
            type: Type.OBJECT,
            properties: {
              scoreAdjustment: { type: Type.INTEGER },
              entityClarity: { type: Type.STRING },
              contentClarityReport: { type: Type.STRING },
              aiReadabilityReport: { type: Type.STRING },
              semanticTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
              strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
              gaps: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'scoreAdjustment',
              'entityClarity',
              'contentClarityReport',
              'aiReadabilityReport',
              'semanticTopics',
              'strengths',
              'gaps',
            ],
          },
          geoAnalysis: {
            type: Type.OBJECT,
            properties: {
              scoreAdjustment: { type: Type.INTEGER },
              brandConsistency: { type: Type.STRING },
              citationReadiness: { type: Type.STRING },
              contentTrustAnalysis: { type: Type.STRING },
              strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
              gaps: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'scoreAdjustment',
              'brandConsistency',
              'citationReadiness',
              'contentTrustAnalysis',
              'strengths',
              'gaps',
            ],
          },
          aeoAnalysis: {
            type: Type.OBJECT,
            properties: {
              scoreAdjustment: { type: Type.INTEGER },
              snippetOpportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
              faqSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
              answerOptimizationRecommendations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'scoreAdjustment',
              'snippetOpportunities',
              'faqSuggestions',
              'answerOptimizationRecommendations',
            ],
          },
          eeatAnalysis: {
            type: Type.OBJECT,
            properties: {
              scoreAdjustment: { type: Type.INTEGER },
              trustAssessment: { type: Type.STRING },
              experienceSignals: { type: Type.STRING },
              expertiseSignals: { type: Type.STRING },
              authoritativenessSignals: { type: Type.STRING },
              credibilityGaps: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'scoreAdjustment',
              'trustAssessment',
              'experienceSignals',
              'expertiseSignals',
              'authoritativenessSignals',
              'credibilityGaps',
            ],
          },
          finalAssessment: {
            type: Type.OBJECT,
            properties: {
              workingWell: { type: Type.ARRAY, items: { type: Type.STRING } },
              problemsDetected: { type: Type.ARRAY, items: { type: Type.STRING } },
              immediateAttention: { type: Type.ARRAY, items: { type: Type.STRING } },
              improveFirst: { type: Type.STRING },
              searchReadinessNextSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'workingWell',
              'problemsDetected',
              'immediateAttention',
              'improveFirst',
              'searchReadinessNextSteps',
            ],
          },
          recommendations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                module: { type: Type.STRING },
                priority: { type: Type.STRING },
                title: { type: Type.STRING },
                rationale: { type: Type.STRING },
                actionSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
                suggestedTitle: { type: Type.STRING },
                suggestedMetaDescription: { type: Type.STRING },
              },
              required: [
                'module',
                'priority',
                'title',
                'rationale',
                'actionSteps',
                'suggestedTitle',
                'suggestedMetaDescription',
              ],
            },
          },
          keywordInsights: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                keyword: { type: Type.STRING },
                intent: { type: Type.STRING },
                suggestion: { type: Type.STRING },
              },
              required: ['keyword', 'intent', 'suggestion'],
            },
          },
        },
        required: [
          'executiveSummary',
          'aioAnalysis',
          'geoAnalysis',
          'aeoAnalysis',
          'eeatAnalysis',
          'finalAssessment',
          'recommendations',
          'keywordInsights',
        ],
      },
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error('Empty response returned from Gemini AI analysis.');
  }

  return JSON.parse(text) as GeminiSiteAuditEnrichment;
}

export async function generateKeywordStrategy(input: {
  domain: string;
  seedKeywords: string[];
  existingKeywords: string[];
}): Promise<
  Array<{
    keyword: string;
    intent: 'informational' | 'commercial' | 'transactional' | 'navigational';
    suggestion: string;
  }>
> {
  const ai = getAiClient();

  const response = await generateContentResilient(ai, {
    contents: `Generate 8 high-value keyword opportunities and optimization recommendations for domain "${input.domain}".
Seed keywords: ${input.seedKeywords.join(', ') || 'General site topics'}
Existing extracted keywords: ${input.existingKeywords.slice(0, 15).join(', ') || 'None'}
Do not fabricate search volume or keyword difficulty numbers. Focus on search intent, topic clustering, AEO question targeting, and on-page placement advice.`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            keyword: { type: Type.STRING },
            intent: { type: Type.STRING },
            suggestion: { type: Type.STRING },
          },
          required: ['keyword', 'intent', 'suggestion'],
        },
      },
    },
  });

  const raw = response.text?.trim();
  if (!raw) throw new Error('Empty keyword strategy response from Gemini.');
  return JSON.parse(raw);
}
