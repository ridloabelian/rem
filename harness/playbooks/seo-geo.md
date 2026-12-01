# Playbook: SEO & AI Search (GEO)

1. Check total XML sitemap size (`totalUrls`), top URL folders, and whether `programmaticFamilies` exist (`>=5` siblings sharing `/prefix/{slug}`).
2. Inspect `comparisonPages` (`*-vs-*`, `*-alternative*`, `/compare/`, `/alternatives/`): bottom-of-funnel capture pages correlate with high commercial search intent.
3. Evaluate content velocity via `updatedLast30d` / `updatedLast90d` from `<lastmod>` timestamps.
4. Check CT-logged `marketingSubdomains` (`blog.`, `docs.`, `academy.`, `partners.`).
5. Inspect `robots.txt` stance for search-citation AI bots (`OAI-SearchBot`, `ChatGPT-User`, `PerplexityBot`, `Claude-Web`) vs training bots (`GPTBot`, `CCBot`) plus `/llms.txt` availability.
