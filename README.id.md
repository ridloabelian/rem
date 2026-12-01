<div align="center">

# REM — Reverse Engineering Marketing

**Intelijen marketing *free-first* & terverifikasi dari satu link.**

**Website & Funnel · Stack GTM & Martech · SEO & AI Search (GEO) · DNS/CT Logs · Riwayat Wayback · App Stores · Apple Search Ads (EU) · Meta Ad Library · Hacker News · Lowongan Growth (ATS) · Spec `playbook.json`**

[Mulai Cepat](#mulai-cepat) · [11 Collector Gratis](#11-collector-gratis-tanpa-api-key) · [MCP & Agent Skill](#mcp--agent-skill) · [Keamanan & Kontrak Evidence](#keamanan--kontrak-evidence) · [Status Canary Harian](COLLECTOR_STATUS.md) · [English README](README.md)

</div>

---

`@ridloabelian/rem` adalah toolkit *clean-room* berbasis TypeScript (CLI + stdio MCP server + portable `SKILL.md`) yang mengumpulkan bukti marketing publik dari satu URL atau domain — **100% gratis tanpa API key** — lalu menyusun scorecard deterministik dan `playbook.json` yang siap langsung dieksekusi.

AI agent Anda sendiri (Antigravity, Claude Code, Codex, Cursor, Gemini CLI) membaca `harness/` berversi dan menulis laporan strateginya secara langsung tanpa membutuhkan API key LLM terpisah.

## Mulai Cepat

Membutuhkan **Node.js 22+**.

```bash
git clone https://github.com/ridloabelian/rem.git
cd rem
npm install
npm run build
```

Cek kesiapan environment lokal:

```bash
node dist/cli.js doctor
```

Jalankan analisis lengkap tanpa API key dan ekspor `report.md`, `evidence.json`, serta `playbook.json`:

```bash
node dist/cli.js linear.app --spec
```

Hasil tersimpan di `./rem-reports/linear.app-<YYYY-MM-DD>/`:
- `report.md` — scorecard channel deterministik + laporan evidence terstruktur
- `evidence.json` — bundel lengkap evidence (`E1..En`, daftar `unknowns`, flag keamanan, durasi tiap collector)
- `playbook.json` — Growth Spec terstruktur dalam JSON untuk dihubungkan ke otomasi distribusi/konten

Bandingkan perubahan kompetitor antar-waktu:

```bash
node dist/cli.js diff linear.app
```

Opsional — helper Meta Ad Library tanpa API key (`meta-ads-collector`, MIT):

```bash
python3 -m venv .venv-meta
.venv-meta/bin/pip install meta-ads-collector
node dist/cli.js meta-ads "lynk.id,mayar.id,scalev" --country ID --limit 25
```

## 11 Collector Gratis (Tanpa API Key)

Seluruh collector berikut berjalan langsung tanpa biaya API (`$0`):

| # | Collector | Data Publik yang Dikumpulkan |
|---|---|---|
| 1 | `website` | Homepage + hingga 6 halaman internal penting (`/pricing`, `/about`, `/demo`, `/affiliates`, `/careers`), H1/CTA, founder dari JSON-LD, akun sosial, link toko aplikasi, model harga |
| 2 | `stack` | 50+ signature martech & pixel (iklan, analitik, MMP mobile, A/B testing, ABM visitor-ID seperti `RB2B`/`Warmly`/`Koala`, lifecycle, afiliasi) — **termasuk parsing isi script container `gtm.js`** |
| 3 | `seo_geo` | Kebijakan `robots.txt` terhadap 10 AI crawler (`GPTBot`, `OAI-SearchBot`, `ClaudeBot`, `PerplexityBot`, dll.), `/llms.txt` & `/llms-full.txt`, sitemap XML & `.xml.gz` untuk mendeteksi halaman programmatic (`/integrations/{slug}`), halaman komparasi, dan frekuensi update |
| 4 | `dns_infra` | Record DNS `TXT` / `MX` / `SPF` untuk mendeteksi ESP/CRM (`Customer.io`, `HubSpot`, `Klaviyo`, `Resend`, `SendGrid`), token verifikasi domain, dan subdomain marketing via Certificate Transparency (`crt.sh`) seperti `blog.`, `docs.`, `community.` |
| 5 | `wayback` | Snapshot historis homepage dari Wayback CDX untuk mendeteksi pivot positioning & CTA dari waktu ke waktu |
| 6 | `apps` | Apple iTunes Lookup/Search (jumlah rating App Store, skor rata-rata, tanggal rilis & update) serta metadata Google Play |
| 7 | `apple_ads` | Pemeriksaan Apple EU DSA Ad Repository (selalu mencatat wilayah non-EU secara jujur sebagai `Unknown`) |
| 8 | `hackernews` | Pencarian Algolia Hacker News yang cocok dengan domain, jumlah `Show HN`, dan skor tertinggi |
| 9 | `jobs` | Papan lowongan publik (Greenhouse, Ashby, Lever) yang diklasifikasikan menjadi `paid_acquisition`, `seo_content`, `sales_gtm`, dan `community_devrel` |
| 10 | `ad_intel` | Forensik parameter `UTM` & token atribusi Apple (`ppid`/`ct`/`pt`) pada link keluar + tautan cek manual (`manualCheck`) ke Google, LinkedIn Ad Library, dan Reddit |
| 11 | `meta_ads` | Collector Meta Ad Library tanpa API key via `meta-ads-collector` opsional (iklan aktif, pemenang 60+ hari, variasi kreatif, hook, landing URL) dengan fallback `Unknown` jujur saat ter-rate-limit atau belum terpasang |

## MCP & Agent Skill

REM menyediakan stdio MCP server resmi (`@modelcontextprotocol/sdk`) lewat `rem mcp` serta portable skill di [`skills/rem/SKILL.md`](skills/rem/SKILL.md).

### Konfigurasi MCP

```json
{
  "mcpServers": {
    "rem": {
      "command": "node",
      "args": ["/path/to/rem/dist/cli.js", "mcp"]
    }
  }
}
```

**8 MCP Tools:** `rem_collect`, `rem_search_meta_ads`, `rem_get_evidence`, `rem_get_playbook`, `rem_validate_report`, `rem_save_report`, `rem_compare_runs`, `rem_export_spec`.

**4 Guided Prompts:** `investigate_company`, `compare_competitors`, `what_changed`, `steal_the_playbook`.

## Keamanan & Kontrak Evidence

1. **Proteksi SSRF & DNS-Rebinding (`src/core/security.ts`, `src/core/http.ts`)**: Memblokir `localhost`, `.internal`/`.local`, kredensial di URL, skema non-HTTP(S), serta IP privat/loopback/CGNAT/metadata (`169.254.169.254`, `10.0.0.0/8`, `fe80::/10`, `::ffff:127.0.0.1`, dll.) pada setiap hop redirect dengan ukuran respons yang dibatasi.
2. **Sanitasi Konten Eksternal**: Menghapus karakter kontrol dan memindai pola *prompt injection* dari teks publik ke dalam `securityFlags`.
3. **Kontrak Evidence Ketat**:
   - Setiap kalimat fakta wajib menyertakan sitasi `[E#]`; kesimpulan/interpretasi wajib diawali `Likely` atau `Probably`.
   - Channel yang belum terverifikasi atau tertutup login dicatat sebagai `Unknown` lengkap dengan tautan `manualCheck` — tidak pernah diklaim sebagai `"none"`.
   - Dilarang mengarang angka nominal budget iklan (`$Xk/mo`).
4. **Harness Berversi & Eval Gate**: Setiap laporan mencatat hash SHA-256 dari `harness/` dan divalidasi lewat `npm run eval`.

## Canary Harian & Pengembangan

Workflow GitHub Actions harian menjalankan [`src/canary.ts`](src/canary.ts) terhadap domain benchmark dan memperbarui [`COLLECTOR_STATUS.md`](COLLECTOR_STATUS.md) secara otomatis jika ada perubahan struktur markup/API publik.

```bash
npm run typecheck   # Cek tipe TypeScript strict
npm test            # Unit test Vitest (SSRF, parser, scorecard, validator, diff)
npm run eval        # Validasi fixture offline
npm run build       # Build ke dist/
npm run canary      # Smoke test live 10 collector
```

## Inspirasi & Kredit

Dibangun *clean-room* dengan TypeScript dengan apresiasi kepada karya open-source di ekosistem reverse engineering & AI marketing:
- **[morluto/rea](https://github.com/morluto/rea)** — Pola kerja *Reverse Engineer Anything* (`investigate -> spec -> build -> verify`)
- **[dansugc/reverse-engineer-marketing](https://github.com/dansugc/reverse-engineer-marketing)** (MIT) — Mempopulerkan teardown marketing berbasis sitasi `[E#]`, inspeksi GTM, dan disiplin `Unknown != none`
- **[coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills)** — Pola skill marketing modular, timeline historis, dan arsitektur collector tanpa dependensi berat
- **[promisingcoder/MetaAdsCollector](https://github.com/promisingcoder/MetaAdsCollector)** — Pendekatan pengumpulan transparansi iklan tanpa API key

## Lisensi

MIT © 2026 [Ridlo Abelian](https://github.com/ridloabelian)
