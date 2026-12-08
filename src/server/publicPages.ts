import type { Request } from 'express';

export function resolveRequestOrigin(req: Request): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const forwardedProto = (req.headers['x-forwarded-proto'] as string | undefined)
    ?.split(',')[0]
    ?.trim();
  const proto = forwardedProto || req.protocol || 'https';
  const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)
    ?.split(',')[0]
    ?.trim();
  const host = forwardedHost || req.get('host') || '';
  if (host) {
    return `${proto}://${host}`;
  }
  if (configured && /^https?:\/\//i.test(configured) && !configured.includes('MY_APP_URL')) {
    return configured;
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return 'http://localhost:3000';
}

export function injectOriginIntoHtml(html: string, origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return html
    .replace(/__CANONICAL_ORIGIN__/g, cleanOrigin)
    .replace(
      '<link rel="canonical" href="/" />',
      `<link rel="canonical" href="${cleanOrigin}/" />`
    )
    .replace(
      '<meta property="og:url" content="/" />',
      `<meta property="og:url" content="${cleanOrigin}/" />`
    )
    .replace(
      '<meta property="og:image" content="/og-image.jpg" />',
      `<meta property="og:image" content="${cleanOrigin}/og-image.jpg" />`
    )
    .replace(
      '<meta name="twitter:image" content="/og-image.jpg" />',
      `<meta name="twitter:image" content="${cleanOrigin}/og-image.jpg" />`
    );
}

export function buildRobotsTxt(origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    '',
    `Sitemap: ${cleanOrigin}/sitemap.xml`,
    '',
  ].join('\n');
}

export function buildSitemapXml(origin: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const lastmod = '2026-12-05';
  const urls = [
    { loc: `${cleanOrigin}/`, changefreq: 'weekly', priority: '1.0' },
    { loc: `${cleanOrigin}/about`, changefreq: 'monthly', priority: '0.8' },
    { loc: `${cleanOrigin}/contact`, changefreq: 'monthly', priority: '0.7' },
    { loc: `${cleanOrigin}/privacy`, changefreq: 'yearly', priority: '0.6' },
    { loc: `${cleanOrigin}/terms`, changefreq: 'yearly', priority: '0.6' },
  ];

  const items = urls
    .map(
      (u) => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${items}
</urlset>
`;
}

export type PublicPageSlug = 'about' | 'contact' | 'privacy' | 'terms';

interface PublicPageDefinition {
  title: string;
  description: string;
  schemaType: string;
  h1: string;
  intro: string;
  sections: Array<{ heading: string; paragraphs: string[]; bullets?: string[] }>;
  faqs: Array<{ question: string; answer: string }>;
}

const PUBLIC_PAGES: Record<PublicPageSlug, PublicPageDefinition> = {
  about: {
    title: 'About SEO AI PRO — 5-Pillar Site Audit Guide',
    description:
      'Learn how SEO AI PRO tests live websites across SEO, Answer Engine (AEO), AI Optimization (AIO), Generative Search (GEO), and E-E-A-T trust signals.',
    schemaType: 'AboutPage',
    h1: 'About SEO AI PRO and Our 5-Pillar Method',
    intro:
      'SEO AI PRO is a web audit tool built by search engineers. In practice, a site must serve people, search bots, and AI answer tools at the same time. This page explains how our real-world tests score your live website across five core pillars.',
    sections: [
      {
        heading: 'What is SEO AI PRO built to check?',
        paragraphs: [
          'SEO AI PRO refers to a fast audit system that scans live HTML, robots rules, site maps, and page links. Step 1 validates your web link. Step 2 loads accessible pages with zero fake data. Step 3 scores five core search pillars and saves clean reports in PostgreSQL.',
          'Each page gets clear, repeatable scores out of 100 so you know what works and what needs a quick fix.',
        ],
        bullets: [
          'SEO (30% weight): Title tags, meta descriptions, one H1 tag, canonical links, image alt text, and fast load times.',
          'AEO (20% weight): Question headings, FAQPage schema, clear answers, bullet lists, and plain text.',
          'AIO (15% weight): Content depth over 500 words, H2 headings, language tags, and JSON-LD data.',
          'GEO (15% weight): Brand identity tags, schema graphs, author names, and external source links.',
          'E-E-A-T (20% weight): HTTPS lock, real-world examples, and clear About, Contact, Privacy, and Terms pages.',
        ],
      },
      {
        heading: 'How does SEO AI PRO keep real-world checks accurate?',
        paragraphs: [
          'For example, when a domain blocks sub-page crawling in robots.txt, our engine respects that rule while still scanning the page you submitted. Broken internal links, duplicate page titles, and missing alt tags show up clearly in your report.',
          'All past audits stay saved in PostgreSQL. Teams can re-scan any URL, track progress over time, and export clean PDF files.',
        ],
      },
      {
        heading: 'Why test AI search readiness along with classic SEO?',
        paragraphs: [
          'Search engines and AI tools reward clear structure. Pages with strong HTML headings, fast servers, and Schema.org markup gain more trust across web results and cited AI summaries.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Does SEO AI PRO use Firebase for storage or login?',
        answer:
          'No. SEO AI PRO keeps all user accounts, crawled pages, scores, and PDF reports inside PostgreSQL.',
      },
      {
        question: 'How is the final Overall Score built?',
        answer:
          'The score adds SEO at 30%, AEO at 20%, AIO at 15%, GEO at 15%, and E-E-A-T at 20% using live HTML checks.',
      },
    ],
  },
  contact: {
    title: 'Contact SEO AI PRO — Support & Engineering Help',
    description:
      'Contact the SEO AI PRO team for help with live site scans, Vercel setup, 5-website bridge syncing, account login, and security questions.',
    schemaType: 'ContactPage',
    h1: 'Contact SEO AI PRO Support and Team',
    intro:
      'Need help with a site scan, Vercel live deploy, or the 5-Website Connector? Our team gives fast, hands-on help for site owners, teams, and web agencies. Use the channels below to reach the right specialist.',
    sections: [
      {
        heading: 'How can you reach the SEO AI PRO support team?',
        paragraphs: [
          'Every ticket goes straight to engineers who know HTML SEO, Schema.org tags, PostgreSQL workspaces, and Google Sign-In. In practice, clear details help us test your issue fast and share a working fix.',
          'When you write to us, please share your live site link and tell us which pillar or page check showed an issue.',
        ],
        bullets: [
          'General Help and Accounts: support@seoaipro.app. Replies arrive within one work day.',
          'Technical SEO and Bridge API: engineering@seoaipro.app. Get help syncing five checker links.',
          'Security Reports: security@seoaipro.app. Report bugs safely without sharing live keys.',
          'Team Desk Hours: Monday through Friday, 09:00 to 18:00 UTC.',
        ],
      },
      {
        heading: 'What should you check before sending a scan ticket?',
        paragraphs: [
          'Step 1: Make sure your site loads with HTTP 200 over HTTPS and does not block crawlers completely. Step 2: Check that your XML site map lists valid public pages and returns clean XML.',
          'For example, many external checkers fail when a page hides all text inside client scripts instead of serving real HTML headings and JSON-LD tags.',
        ],
      },
      {
        heading: 'Where can you read public search and web rules?',
        paragraphs: [
          'SEO AI PRO follows open rules from Google Search Central, Schema.org, and the W3C web standards group. Reading those guides helps your site stay ready for both search bots and real visitors. Strong structure helps every page earn higher trust across search results and AI citations.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Can I link five separate SEO, AEO, AIO, GEO, and E-E-A-T checker tools?',
        answer:
          'Yes. Open the 5-Website Connector inside your dashboard and use your Bridge Token so every checker score stays synced.',
      },
      {
        question: 'How do I report a bug or account security concern?',
        answer:
          'Email security@seoaipro.app with your steps to reproduce. Never send passwords or secret API tokens in plain email.',
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy — SEO AI PRO Data & Security',
    description:
      'Read the SEO AI PRO Privacy Policy covering PostgreSQL storage, salted password hashing, Google Sign-In tokens, and safe website scan rules.',
    schemaType: 'WebPage',
    h1: 'SEO AI PRO Privacy Policy and Data Safety',
    intro:
      'User trust comes first on every audit we run. SEO AI PRO is a PostgreSQL workspace built to keep your account private. This Privacy Policy explains what data we store, how we lock it down, and how you control your records.',
    sections: [
      {
        heading: 'What account and site data does SEO AI PRO store?',
        paragraphs: [
          'SEO AI PRO stores only the records needed to run your dashboard and save your scan history. In practice, we never sell user lists or share your scan results with third-party ad networks.',
          'Every field in your PostgreSQL database is scoped directly to your own verified user account.',
        ],
        bullets: [
          'Profile Info: Your name, work email, and optional company label for reports.',
          'Password Safety: Passwords use salted scrypt hashing so raw passwords are never saved.',
          'Google Sign-In: Google tokens are checked directly with Google servers without Firebase.',
          'Audit Logs: Tested links, pillar scores, open issues, and PDF reports stay in your account.',
          'Session Cookies: Signed HttpOnly cookies protect your login across page loads.',
        ],
      },
      {
        heading: 'How does SEO AI PRO protect your workspace and links?',
        paragraphs: [
          'For example, every server route verifies your signed session before loading websites, issues, or Bridge Tokens. No user can read another user account.',
          'Our web scanner also enforces strict SSRF safety checks. It blocks private IP addresses and tests public DNS rules before fetching any site.',
        ],
      },
      {
        heading: 'How long do saved scans and chat logs stay stored?',
        paragraphs: [
          'Your audit reports remain available until you remove a website or clear your AI chat history. Deleting a saved website clears its linked pages, issues, keywords, and reports right away. You stay in complete control of your audit workspace and exported reports at all times.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Are passwords or API keys ever shown in browser code?',
        answer:
          'No. API keys stay on the server only, and passwords are protected with salted scrypt hashes.',
      },
      {
        question: 'Can I erase my saved websites and reports anytime?',
        answer:
          'Yes. You can delete any saved domain or clear chat history inside your workspace with one click.',
      },
    ],
  },
  terms: {
    title: 'Terms of Service — SEO AI PRO Usage Rules',
    description:
      'Read the SEO AI PRO Terms of Service, responsible web crawling rules, robots.txt compliance, and scoring notes for teams and agencies.',
    schemaType: 'WebPage',
    h1: 'SEO AI PRO Terms of Service and Fair Use',
    intro:
      'Welcome to SEO AI PRO. By signing in or scanning a URL on our platform, you agree to follow fair web rules and local laws. These Terms explain your rights, site scanning limits, and score notes in simple words.',
    sections: [
      {
        heading: 'What are the fair-use rules for scanning live sites?',
        paragraphs: [
          'SEO AI PRO is built for testing websites you own or have consent to audit. Step 1 is verifying your target link is public. Step 2 is respecting the target site rules and rate limits so servers stay fast for all users.',
          'Using the scanner to probe private networks or flood external sites is strictly blocked.',
        ],
        bullets: [
          'Robots Rules: Our crawler reads robots.txt first and skips disallowed internal URLs.',
          'Rate Limits: Fair request limits keep both target websites and cloud nodes healthy.',
          'Public URLs Only: Localhost, private IPs, and internal cloud endpoints are blocked.',
        ],
      },
      {
        heading: 'How should E-E-A-T and speed scores be read in practice?',
        paragraphs: [
          'In practice, E-E-A-T is a quality guide rather than an official Google number. Our E-E-A-T score measures real trust signals such as HTTPS, author names, Schema.org data, and policy pages.',
          'Field Core Web Vitals require real-user browser logs. Meanwhile, our scanner measures real HTML response latency, page size, and script tags directly on each run.',
        ],
      },
      {
        heading: 'When do updates to the platform terms take effect?',
        paragraphs: [
          'We update crawl checks, security rules, and AI tools to match modern web standards. Using SEO AI PRO after an update means you accept the updated Terms shown on this page. Checking this policy keeps your team aware of the latest crawl standards and best practices.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Does a 90+ score guarantee number-one search rank?',
        answer:
          'No audit tool can guarantee rank spots because search engines weigh hundreds of external signals. High scores show strong technical readiness.',
      },
      {
        question: 'Can agencies audit client websites and export PDFs?',
        answer:
          'Yes. Web teams and agencies can scan client sites and share clean PDF reports directly with clients.',
      },
    ],
  },
};

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderPublicPageHtml(slug: PublicPageSlug, origin: string): string {
  const page = PUBLIC_PAGES[slug];
  const cleanOrigin = origin.replace(/\/+$/, '');
  const pageUrl = `${cleanOrigin}/${slug}`;
  const ogImage = `${cleanOrigin}/og-image.jpg`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${cleanOrigin}/#organization`,
        name: 'SEO AI PRO',
        url: `${cleanOrigin}/`,
        logo: {
          '@type': 'ImageObject',
          url: ogImage,
          width: 1200,
          height: 675,
        },
        sameAs: [
          'https://developers.google.com/search/docs',
          'https://schema.org/',
          'https://www.w3.org/WAI/',
        ],
      },
      {
        '@type': page.schemaType,
        '@id': `${pageUrl}#webpage`,
        url: pageUrl,
        name: page.title,
        description: page.description,
        isPartOf: { '@id': `${cleanOrigin}/#website` },
        datePublished: '2026-01-15T00:00:00Z',
        dateModified: '2026-12-05T00:00:00Z',
        author: {
          '@type': 'Person',
          name: 'SEO AI PRO Editorial Team',
        },
      },
      {
        '@type': 'FAQPage',
        mainEntity: page.faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      },
    ],
  };

  const sectionsHtml = page.sections
    .map(
      (sec) => `
      <section class="card">
        <h2>${escapeHtml(sec.heading)}</h2>
        ${sec.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n        ')}
        ${
          sec.bullets
            ? `<ul>\n          ${sec.bullets
                .map((b) => `<li>${escapeHtml(b)}</li>`)
                .join('\n          ')}\n        </ul>`
            : ''
        }
      </section>`
    )
    .join('\n');

  const faqHtml = page.faqs
    .map(
      (f) => `
        <div class="faq-item">
          <h3>${escapeHtml(f.question)}</h3>
          <p>${escapeHtml(f.answer)}</p>
        </div>`
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(page.title)}</title>
    <meta name="description" content="${escapeHtml(page.description)}" />
    <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />
    <meta name="author" content="SEO AI PRO Editorial Team" />
    <meta name="theme-color" content="#070B14" />
    <link rel="canonical" href="${escapeHtml(pageUrl)}" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="SEO AI PRO" />
    <meta property="og:title" content="${escapeHtml(page.title)}" />
    <meta property="og:description" content="${escapeHtml(page.description)}" />
    <meta property="og:url" content="${escapeHtml(pageUrl)}" />
    <meta property="og:image" content="${escapeHtml(ogImage)}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="675" />
    <meta property="og:image:alt" content="SEO AI PRO 5-Pillar Platform Overview" />
    <meta property="article:published_time" content="2026-01-15T00:00:00Z" />
    <meta property="article:modified_time" content="2026-12-05T00:00:00Z" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(page.title)}" />
    <meta name="twitter:description" content="${escapeHtml(page.description)}" />
    <meta name="twitter:image" content="${escapeHtml(ogImage)}" />
    <link
      rel="icon"
      type="image/svg+xml"
      href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%232563EB'/%3E%3Ctext x='50%25' y='54%25' dominant-baseline='middle' text-anchor='middle' fill='white' font-family='system-ui,sans-serif' font-weight='700' font-size='18'%3ES%3C/text%3E%3C/svg%3E"
    />
    <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
    <style>
      :root { color-scheme: dark; }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #070B14;
        color: #E2E8F0;
        line-height: 1.65;
      }
      a { color: #60A5FA; text-decoration: none; }
      a:hover { text-decoration: underline; }
      header {
        border-bottom: 1px solid #1E293B;
        background: #0A101E;
      }
      .wrap { max-width: 980px; margin: 0 auto; padding: 0 20px; }
      .nav-bar {
        height: 64px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        flex-wrap: wrap;
      }
      .brand { font-weight: 700; color: #FFFFFF; font-size: 18px; display: inline-flex; align-items: center; gap: 10px; }
      .badge {
        width: 30px; height: 30px; border-radius: 8px; background: #2563EB;
        color: #FFFFFF; display: inline-flex; align-items: center; justify-content: center; font-weight: 800;
      }
      .nav-links { display: flex; gap: 16px; font-size: 14px; align-items: center; flex-wrap: wrap; }
      .cta {
        background: #2563EB; color: #FFFFFF; padding: 8px 14px; border-radius: 8px; font-weight: 600; font-size: 13px;
      }
      main { padding: 36px 0 48px; }
      h1 { font-size: 32px; line-height: 1.2; color: #FFFFFF; margin: 0 0 12px; }
      h2 { font-size: 20px; color: #FFFFFF; margin: 0 0 10px; }
      h3 { font-size: 16px; color: #F8FAFC; margin: 0 0 6px; }
      .meta-row { font-size: 13px; color: #94A3B8; margin-bottom: 24px; }
      .card {
        background: #0D1424; border: 1px solid #1E293B; border-radius: 14px;
        padding: 24px; margin-bottom: 20px;
      }
      ul { padding-left: 20px; margin: 12px 0 0; }
      li { margin-bottom: 8px; }
      table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 14px; }
      th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #1E293B; }
      th { color: #FFFFFF; font-weight: 600; }
      .hero-img { width: 100%; max-width: 720px; height: auto; border-radius: 12px; border: 1px solid #1E293B; display: block; margin: 16px 0; }
      .faq-item { border-top: 1px solid #1E293B; padding-top: 14px; margin-top: 14px; }
      footer {
        border-top: 1px solid #1E293B; background: #0A101E; padding: 28px 0; font-size: 13px; color: #94A3B8;
      }
      .footer-grid { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 16px; }
    </style>
  </head>
  <body>
    <header>
      <div class="wrap nav-bar">
        <a href="/" class="brand">
          <span class="badge">S</span>
          <span>SEO AI PRO</span>
        </a>
        <nav aria-label="Primary navigation" class="nav-links">
          <a href="/">Home</a>
          <a href="/about">About</a>
          <a href="/contact">Contact</a>
          <a href="/privacy">Privacy Policy</a>
          <a href="/terms">Terms</a>
          <a href="/" class="cta">Open Scanner App</a>
        </nav>
      </div>
    </header>

    <main class="wrap">
      <article>
        <h1>${escapeHtml(page.h1)}</h1>
        <div class="meta-row">
          <span rel="author">Written by SEO AI PRO Editorial Team</span>.
          <span> Last updated <time datetime="2026-12-05">December 5, 2026</time>.</span>
        </div>
        <p>${escapeHtml(page.intro)}</p>

        <img
          src="/og-image.jpg"
          alt="SEO AI PRO 5-Pillar Scoring Platform showing 98 and 96 score rings"
          width="1200"
          height="675"
          loading="lazy"
          class="hero-img"
        />

        ${sectionsHtml}

        <section class="card">
          <h2>How are the 5 Search &amp; AI Pillars weighted?</h2>
          <p>Each crawled page is scored out of 100 using clear checks based on open web rules.</p>
          <table>
            <thead>
              <tr>
                <th>Pillar.</th>
                <th>Weight.</th>
                <th>Primary Audit Focus.</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>1. SEO.</td><td>30%.</td><td>Titles, meta tags, H1 hierarchy, canonical links, alt text, and speed.</td></tr>
              <tr><td>2. AEO.</td><td>20%.</td><td>Question headings, FAQ schema, clear definitions, and bullet lists.</td></tr>
              <tr><td>3. AIO.</td><td>15%.</td><td>Content depth, H2 layout, HTML language, and JSON-LD entities.</td></tr>
              <tr><td>4. GEO.</td><td>15%.</td><td>Brand schema, entity graph, external source links, and author tags.</td></tr>
              <tr><td>5. E-E-A-T.</td><td>20%.</td><td>HTTPS lock, real examples, policy pages, and contact details.</td></tr>
            </tbody>
          </table>
        </section>

        <section class="card">
          <h2>Frequently Asked Questions</h2>
          ${faqHtml}
        </section>

        <section class="card">
          <h2>External Web Standards &amp; References</h2>
          <ul>
            <li><a href="https://developers.google.com/search/docs" target="_blank" rel="noopener noreferrer">Google Search Central Docs</a>. Official search indexing and site quality rules.</li>
            <li><a href="https://schema.org/" target="_blank" rel="noopener noreferrer">Schema.org Vocabulary</a>. Open markup types for rich search cards and AI data.</li>
            <li><a href="https://www.w3.org/WAI/" target="_blank" rel="noopener noreferrer">W3C Web Accessibility Initiative</a>. Global rules for clean, accessible web HTML.</li>
          </ul>
        </section>
      </article>
    </main>

    <footer>
      <div class="wrap footer-grid">
        <div>&copy; 2026 SEO AI PRO. All rights reserved.</div>
        <nav aria-label="Footer navigation" class="nav-links">
          <a href="/">Platform</a>
          <a href="/about">About</a>
          <a href="/contact">Contact</a>
          <a href="/privacy">Privacy Policy</a>
          <a href="/terms">Terms of Service</a>
          <a href="/sitemap.xml">XML Sitemap</a>
        </nav>
      </div>
    </footer>
  </body>
</html>`;
}
